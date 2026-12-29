"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { tokenDeEscritura } from "@/lib/meta-ads/crear";
import { getPaisActual } from "@/lib/pais";
import { DESTINO_TEST, TEXTO_MAX, TEXTO_MIN, urlCampana } from "@/lib/productos-test/crear-meta";
import { armarCampana, combinarPlan, puertasDeMeta, type Avance } from "@/lib/productos-test/lanzar-meta";
import { nombreCampanaTest, requisitosLanzar, urlLanding } from "@/lib/productos-test/por-lanzar";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { frenoDelCruce } from "@/lib/testing/cruce";
import { cruceDeUna } from "@/lib/testing/cruce-datos";
import { esApto } from "@/lib/testing/revision-video";

export type ResultadoCrear = { ok: true; termino: boolean; url: string | null } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** La página tiene 300 s; se trabaja 230 y la pantalla vuelve a llamar si falta. */
const TIEMPO_MS = 230_000;
/** Un candado más viejo que la vida de la función quedó de una llamada que se cortó. */
const CANDADO_MS = 6 * 60_000;

/** Crea en Meta, EN PAUSA, la campaña del test. No la activa: eso lo hace una persona en Ads Manager. */
export async function crearCampanaEnPausa(testId: string, textoAnuncio: string): Promise<ResultadoCrear> {
  const no = (error: string): ResultadoCrear => ({ ok: false, error });
  if (!UUID.test(String(testId))) return no("El test no es válido.");
  const acceso = await exigirAcceso({ modulo: "productos-test", escritura: true, filaDePais: { tabla: "wms_productos_test", id: testId } });
  if (acceso.error !== undefined) return no(acceso.error);
  const token = await tokenDeEscritura();
  if (!token) return no("Falta la clave de escritura de Meta (META_ADS_ESCRITURA_TOKEN).");
  const texto = String(textoAnuncio ?? "").trim();
  if (texto.length < TEXTO_MIN || texto.length > TEXTO_MAX) return no(`El texto del anuncio va de ${TEXTO_MIN} a ${TEXTO_MAX} caracteres.`);

  const inicio = Date.now();
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  if (pais.codigo.toUpperCase() !== DESTINO_TEST.pais) return no("Por ahora solo se crean campañas de test de Panamá.");
  const { data: test, error } = await supabase
    .from("wms_productos_test")
    .select("id, nombre, estado, seleccion_id, pagina_producto_url, campana_url, meta_campana_id, meta_lanzamiento")
    .eq("id", testId)
    .eq("pais_id", pais.id)
    .maybeSingle();
  if (error) return no(/meta_lanzamiento/.test(error.message) ? "Falta correr la migración 1213." : error.message);
  if (!test || !test.seleccion_id) return no("No se encontró el test en este país.");
  const previo = (test.meta_lanzamiento as Avance | null) ?? null;
  if (previo?.terminadoEn) return { ok: true, termino: true, url: previo.campanaId ? urlCampana(previo.campanaId) : null };
  if (test.estado !== "pendiente") return no("Este test ya no está por lanzar.");
  if (!previo && (test.campana_url || test.meta_campana_id)) return no("Este test ya tiene una campaña puesta a mano.");

  const sel = test.seleccion_id as string;
  const [videosR, ofertasR, landingsR, selR] = await Promise.all([
    supabase.from("testing_videos").select("id, archivo_ruta, revision").eq("seleccion_id", sel).eq("elegido", true).order("creado_en").order("id"),
    supabase.from("wms_seleccion_ofertas").select("precio").eq("seleccion_id", sel),
    supabase.from("landings").select("estado, shopify").eq("seleccion_id", sel),
    supabase.from("wms_seleccion_productos").select("estado, url_pagina").eq("id", sel).maybeSingle(),
  ]);
  const fallo = videosR.error ?? ofertasR.error ?? landingsR.error ?? selR.error;
  if (fallo) return no(fallo.message);
  if (selR.data?.estado === "descartado") return no("Este producto se quitó de Selección: devuélvelo a la lista antes de lanzarlo.");
  const elegidos = videosR.data ?? [];
  const listos = elegidos.filter((v) => v.archivo_ruta && esApto(v.revision as string | null));
  const landingUrl = urlLanding(landingsR.data ?? [], (test.pagina_producto_url as string | null) ?? null, (selR.data?.url_pagina as string | null) ?? null);
  const req = requisitosLanzar({ videosListos: listos.length, videosQueNoSirven: elegidos.length - listos.length, landingUrl, ofertasConPrecio: (ofertasR.data ?? []).filter((o) => o.precio !== null).length });
  // Con la campaña ya pedida se termina lo empezado, aunque después hayan cambiado los videos elegidos.
  if (!previo?.campanaIntento && (!req.listo || !landingUrl)) return no(`Falta: ${req.requisitos.filter((r) => !r.ok).map((r) => r.texto.toLowerCase()).join(" · ")}.`);

  // Lo que se compró o se testeó mientras esperaba tampoco se lanza, salvo que alguien diga que es otro producto.
  if (!previo?.campanaIntento) {
    const freno = frenoDelCruce((await cruceDeUna(supabase, sel))?.cruce ?? null);
    if (freno) return no(freno);
  }

  // El candado: dos personas (o dos clics) no arman la misma campaña a la vez.
  const candado = new Date(inicio).toISOString();
  const { data: tomado, error: errorCandado } = await supabase
    .from("wms_productos_test")
    .update({ meta_lanzando_en: candado })
    .eq("id", testId)
    .eq("estado", "pendiente")
    .or(`meta_lanzando_en.is.null,meta_lanzando_en.lt.${new Date(inicio - CANDADO_MS).toISOString()}`)
    .select("meta_lanzamiento");
  if (errorCandado) return no(errorCandado.message);
  if (!tomado?.length) return no("Esta campaña ya se está creando. Espera unos minutos y recarga.");

  const guardado = (tomado[0].meta_lanzamiento as Avance | null) ?? null;
  const avance = combinarPlan(guardado, {
    nombre: nombreCampanaTest(String(test.nombre), pais.codigo, listos.length, acceso.usuario.nombre),
    texto,
    landingUrl: landingUrl ?? "",
    videos: listos.map((v) => ({ id: v.id as string })),
  });
  const escribir = async (cambios: Record<string, unknown>) => {
    const r = await supabase.from("wms_productos_test").update(cambios).eq("id", testId).eq("meta_lanzando_en", candado).select("id");
    if (r.error || !r.data?.length) throw new Error("No se pudo guardar el avance: se detuvo para no duplicar. Pulsa «Continuar».");
  };
  const hasta = inicio + TIEMPO_MS;
  try {
    if (!guardado) await registrarAuditoria({ accion: "crear_campana_meta", entidad: "wms_productos_test", entidadId: testId, detalle: `Empezó a crear en pausa «${avance.nombre}»` });
    const r = guardado?.terminadoEn
      ? ({ fin: "listo" } as const)
      : await armarCampana(
          avance,
          {
            ...puertasDeMeta(token, hasta),
            guardar: (a) => escribir({ meta_lanzamiento: a, ...(a.campanaId ? { meta_campana_id: a.campanaId, campana_url: urlCampana(a.campanaId) } : {}) }),
            urlVideo: async (id) => {
              const { data: v } = await supabase.from("testing_videos").select("archivo_ruta").eq("id", id).eq("seleccion_id", sel).maybeSingle();
              if (!v?.archivo_ruta) return null;
              return (await supabase.storage.from("testing-videos").createSignedUrl(v.archivo_ruta as string, 3600)).data?.signedUrl ?? null;
            },
          },
          hasta,
        );
    if (r.fin === "error") {
      await escribir({ meta_lanzamiento: { ...avance, error: r.error } });
      return no(r.error);
    }
    if (r.fin === "listo" && !guardado?.terminadoEn) await registrarAuditoria({ accion: "crear_campana_meta", entidad: "wms_productos_test", entidadId: testId, detalle: `Creada en pausa «${avance.nombre}» (${avance.campanaId})` });
    return { ok: true, termino: r.fin === "listo", url: avance.campanaId ? urlCampana(avance.campanaId) : null };
  } catch (e) {
    return no(e instanceof Error ? e.message : "No se pudo crear la campaña.");
  } finally {
    await supabase.from("wms_productos_test").update({ meta_lanzando_en: null }).eq("id", testId).eq("meta_lanzando_en", candado);
    revalidatePath("/productos-test", "layout");
  }
}
