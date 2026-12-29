import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { motivoSinModulo, requireModulo } from "@/lib/auth";
import { tokenDeEscritura } from "@/lib/meta-ads/crear";
import { getPaisActual } from "@/lib/pais";
import { nombreCampanaTest, requisitosLanzar, urlLanding } from "@/lib/productos-test/por-lanzar";
import { DESTINO_TEST, textoSugerido, urlCampana } from "@/lib/productos-test/crear-meta";
import type { Avance } from "@/lib/productos-test/lanzar-meta";
import { PanelVentas } from "@/components/testing/panel-ventas";
import { senalesParaPantalla } from "@/lib/testing/senales-ventas";
import { cargarSenalesDeVentas } from "@/lib/testing/senales-ventas-datos";
import { createServiceClient } from "@/lib/supabase/server";
import type { OrigenVideo } from "@/lib/testing/banco-videos";
import { esApto } from "@/lib/testing/revision-video";
import { VistaPorLanzar, type TestPorLanzar } from "./vista-por-lanzar";

export const metadata = { title: "Por lanzar" };

export const dynamic = "force-dynamic";
/** «Crear en Meta» sube los videos y arma la campaña: tarda minutos. */
export const maxDuration = 300;

const num = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));

interface FilaVideo {
  id: string;
  seleccion_id: string;
  origen: string;
  anunciante: string | null;
  duracion_seg: number | null;
  archivo_ruta: string | null;
  revision?: string | null;
}

/**
 * Test productos › Por lanzar (15 dic 2026, fase 4): los productos enviados a Test desde Creación de ofertas que todavía no
 * tienen campaña, con lo que les falta (de 7 a 10 videos aptos, la landing publicada, la oferta) y lo que el sistema va a
 * crear en Meta. «Crear en Meta (en pausa)» (24 dic 2026) la crea apagada; sin la clave de escritura el botón queda apagado y dice por qué.
 */
export default async function PorLanzarPage() {
  const usuario = await requireModulo("productos-test");
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);

  // Lo que ya vende en campañas de venta: con qué ángulo y gancho probar los videos y la landing de cada test.
  const senalesPromesa = cargarSenalesDeVentas(supabase, pais.id).then((s) => senalesParaPantalla(s, usuario.modulos.includes("anuncios-meta"))).catch(() => null);
  const { data: tests } = await supabase
    .from("wms_productos_test")
    .select("id, nombre, seleccion_id, categoria, pagina_producto_url, creado_en")
    .eq("pais_id", pais.id)
    .eq("estado", "pendiente")
    .not("seleccion_id", "is", null)
    .order("creado_en", { ascending: false })
    .limit(100);
  const ids = [...new Set((tests ?? []).map((t) => t.seleccion_id as string))];

  const [sels, ofertas, landings, videosR] = ids.length
    ? await Promise.all([
        supabase.from("wms_seleccion_productos").select("id, numero, nombre, foto_url, estado, url_pagina").in("id", ids),
        supabase.from("wms_seleccion_ofertas").select("seleccion_id, orden, nombre, unidades, precio").in("seleccion_id", ids).order("orden"),
        supabase.from("landings").select("seleccion_id, estado, shopify, contenido").in("seleccion_id", ids),
        supabase.from("testing_videos").select("id, seleccion_id, origen, anunciante, duracion_seg, archivo_ruta, elegido, revision").in("seleccion_id", ids),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }, { data: [], error: null }];
  // Sin la migración 1030 se leen los videos igual (ninguno cuenta como apto); sin la 1022, no hay banco.
  const videosFila = (
    "error" in videosR && videosR.error
      ? ((await supabase.from("testing_videos").select("id, seleccion_id, origen, anunciante, duracion_seg, archivo_ruta, elegido").in("seleccion_id", ids)).data ?? [])
      : (videosR.data ?? [])
  ) as (FilaVideo & { elegido: boolean })[];

  // Aparte: sin la migración 1213 la pantalla funciona igual, sin poder crear.
  const lanz = ids.length ? await supabase.from("wms_productos_test").select("id, campana_url, meta_lanzamiento").in("id", (tests ?? []).map((t) => t.id as string)) : { data: [], error: null };
  const lanzDe = new Map((lanz.data ?? []).map((l) => [String(l.id), l]));
  const sinCrear =
    motivoSinModulo(usuario, "productos-test", true) ??
    (pais.codigo.toUpperCase() !== DESTINO_TEST.pais
      ? "Por ahora solo se crean campañas de Panamá"
      : lanz.error
        ? "Falta correr la migración 1213"
        : (await tokenDeEscritura())
          ? null
          : "Falta la clave de escritura de Meta (META_ADS_ESCRITURA_TOKEN)");

  const elegidos = videosFila.filter((v) => v.elegido);
  const rutas = elegidos.map((v) => v.archivo_ruta).filter((r): r is string => !!r);
  const firmadas = new Map<string, string>();
  if (rutas.length) {
    const f = await supabase.storage.from("testing-videos").createSignedUrls(rutas, 3600);
    for (const x of f.data ?? []) if (x.path && x.signedUrl) firmadas.set(x.path, x.signedUrl);
  }

  const selDe = new Map((sels.data ?? []).map((s) => [s.id as string, s]));
  // Lo que se quitó de Selección ya no se lanza.
  const lista: TestPorLanzar[] = (tests ?? []).filter((t) => selDe.get(t.seleccion_id as string)?.estado !== "descartado").map((t) => {
    const selId = t.seleccion_id as string;
    const sel = selDe.get(selId);
    const susOfertas = (ofertas.data ?? []).filter((o) => o.seleccion_id === selId);
    const susVideos = elegidos.filter((v) => v.seleccion_id === selId);
    const listos = susVideos.filter((v) => v.archivo_ruta && esApto(v.revision));
    const aptosEnBanco = videosFila.filter((v) => v.seleccion_id === selId && v.archivo_ruta && esApto(v.revision)).length;
    const landingUrl = urlLanding(((landings.data ?? []) as { seleccion_id: string; estado: string; shopify: unknown }[]).filter((l) => l.seleccion_id === selId), (t.pagina_producto_url as string | null) ?? null, (sel?.url_pagina as string | null) ?? null);
    const estado = requisitosLanzar({ videosListos: listos.length, videosQueNoSirven: susVideos.length - listos.length, landingUrl, ofertasConPrecio: susOfertas.filter((o) => o.precio !== null).length });
    const fila = lanzDe.get(String(t.id));
    const avance = (fila?.meta_lanzamiento as Avance | null | undefined) ?? null;
    const landing = ((landings.data ?? []) as { seleccion_id: string; estado: string; contenido?: unknown }[]).filter((l) => l.seleccion_id === selId).sort((a, b) => Number(b.estado === "publicada") - Number(a.estado === "publicada"))[0];
    return {
      texto: avance?.texto ?? textoSugerido(String(t.nombre), landing?.contenido),
      meta: avance
        ? { terminada: !!avance.terminadoEn, fija: !!avance.campanaIntento, url: avance.campanaId ? urlCampana(avance.campanaId) : null, error: avance.error ?? null }
        : null,
      campanaAMano: !avance && fila?.campana_url ? String(fila.campana_url) : null,
      id: String(t.id),
      seleccionId: selId,
      codigo: sel ? `SEL-${String(sel.numero).padStart(4, "0")}` : null,
      nombre: String(t.nombre),
      categoria: (t.categoria as string | null) ?? null,
      foto: (sel?.foto_url as string | null) ?? null,
      campana: avance?.campanaIntento ? avance.nombre : nombreCampanaTest(String(t.nombre), pais.codigo, Math.max(listos.length, 1), usuario.nombre),
      landingUrl,
      ofertas: susOfertas.map((o) => ({ nombre: String(o.nombre ?? ""), unidades: num(o.unidades), precio: num(o.precio) })),
      aptosEnBanco,
      videos: susVideos.map((v) => ({
        id: v.id,
        origen: v.origen as OrigenVideo,
        anunciante: v.anunciante,
        duracionSeg: v.duracion_seg,
        url: v.archivo_ruta ? (firmadas.get(v.archivo_ruta) ?? null) : null,
        sirve: !!v.archivo_ruta && esApto(v.revision),
      })),
      listo: estado.listo,
      requisitos: estado.requisitos,
    };
  });

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-6">
      <EncabezadoPagina titulo={`Por lanzar ${pais.codigo}`} oculto />
      <PanelVentas senales={await senalesPromesa} verDinero={usuario.modulos.includes("anuncios-meta")} partes={["angulos", "ganchos", "formatos", "tests"]} titulo="Qué probar: lo que vende y lo que ya se testeó" />
      <VistaPorLanzar tests={lista} pais={pais.nombre} senales={await senalesPromesa} sinCrear={sinCrear} />
    </Pagina>
  );
}
