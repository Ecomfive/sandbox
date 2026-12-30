// Lee los videos de Anuncios Meta con lo que vendieron y guarda lo que el Generador de videos aprende de ellos (`meta_ajustes`, una fila por país). Corre con el análisis de Anuncios Meta, tres veces al día,
// y la primera vez que hace falta. Solo servidor. Solo lee los anuncios: nunca escribe en Meta.

import { after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { leerTopes } from "@/lib/meta-ads/limite-datos";
import { sinResultados, sumar, type Resultados } from "@/lib/meta-ads/metricas";
import { claveDeProducto } from "@/lib/meta-ads/nombre";
import type { AnalisisVideoVista, VideoVista } from "@/lib/meta-ads/vistas";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { aprenderDeVentas, DIAS_DE_VENTAS, leerLoGuardado, type LoQueVende } from "./aprendido";

type Fila = Record<string, unknown>;
const claveDe = (paisId: string) => `videos_que_venden:${paisId}`;
const num = (v: unknown) => Number(v ?? 0) || 0;
const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
const numero = (v: unknown) => (v === null || v === undefined ? null : num(v));

const COLUMNAS = "video_id, estado, origen, angulo, angulo_detalle, gancho, gancho_tipo, transcripcion, formato, duracion_s, version, cta_segundo, cta_tipo, oferta, recursos, estructura";

function analisisDe(f: Fila): AnalisisVideoVista {
  const partes = Array.isArray(f.estructura) ? (f.estructura as Fila[]).filter((p) => p && typeof p === "object" && typeof p.parte === "string") : [];
  return {
    estado: f.estado as AnalisisVideoVista["estado"],
    origen: f.origen as AnalisisVideoVista["origen"],
    angulo: texto(f.angulo),
    anguloDetalle: texto(f.angulo_detalle),
    anguloManual: false,
    promesa: null,
    gancho: texto(f.gancho),
    ganchoTipo: texto(f.gancho_tipo),
    resumen: null,
    transcripcion: texto(f.transcripcion),
    publico: null,
    formato: texto(f.formato),
    duracionS: numero(f.duracion_s),
    error: null,
    analizadoEn: "",
    version: num(f.version) || 1,
    cta: null,
    ctaSegundo: numero(f.cta_segundo),
    ctaTipo: texto(f.cta_tipo),
    oferta: texto(f.oferta),
    recursos: Array.isArray(f.recursos) ? f.recursos.filter((x): x is string => typeof x === "string") : [],
    estructura: partes.map((p) => ({ parte: p.parte as string, desde: numero(p.desde), hasta: numero(p.hasta), resumen: texto(p.resumen) ?? "" })),
  };
}

/** Lo aprendido de los últimos 120 días, ya guardado. `null` si el país no tiene cuentas de anuncios o algo falló: nunca lanza. */
export async function aprenderDeAnuncios(supabase: SupabaseClient, paisId: string): Promise<LoQueVende | null> {
  try {
    const { data: cuentas, error } = await supabase.from("meta_cuentas").select("id, activa").eq("pais_id", paisId);
    const ids = (cuentas ?? []).filter((c) => c.activa !== false).map((c) => c.id as string);
    if (error || !ids.length) return null;
    const ahora = new Date();
    const desde = new Date(ahora.getTime() - DIAS_DE_VENTAS * 86_400_000).toISOString().slice(0, 10);
    const [campanas, anuncios, dias, analisis, topeDe] = await Promise.all([
      traerTodasLasFilas<Fila>((a, b) => supabase.from("meta_campanas").select("id, producto").in("cuenta_id", ids).order("id").range(a, b)),
      traerTodasLasFilas<Fila>((a, b) => supabase.from("meta_anuncios").select("id, campana_id, video_id").in("cuenta_id", ids).not("video_id", "is", null).order("id").range(a, b)),
      traerTodasLasFilas<Fila>((a, b) => supabase.from("meta_resultados_dia").select("anuncio_id, gasto, impresiones, compras").in("cuenta_id", ids).gte("fecha", desde).gt("gasto", 0).order("fecha").order("anuncio_id").range(a, b)),
      traerTodasLasFilas<Fila>((a, b) => supabase.from("meta_video_analisis").select(COLUMNAS).eq("estado", "analizado").order("video_id").range(a, b)),
      leerTopes(supabase, paisId),
    ]);
    const productoDe = new Map(campanas.map((c) => [c.id as string, texto(c.producto)]));
    const porAnuncio = new Map<string, Resultados>();
    for (const f of dias) porAnuncio.set(f.anuncio_id as string, sumar(porAnuncio.get(f.anuncio_id as string) ?? sinResultados(), { ...sinResultados(), gasto: num(f.gasto), impresiones: num(f.impresiones), compras: num(f.compras) }));

    // Un video que está en campañas de varios productos cuenta con el producto donde más gastó.
    const porVideo = new Map<string, { r: Resultados; productos: Map<string, number> }>();
    for (const a of anuncios) {
      const r = porAnuncio.get(a.id as string);
      if (!r) continue;
      const v = porVideo.get(a.video_id as string) ?? { r: sinResultados(), productos: new Map<string, number>() };
      v.r = sumar(v.r, r);
      const producto = productoDe.get(a.campana_id as string);
      if (producto) v.productos.set(producto, (v.productos.get(producto) ?? 0) + r.gasto);
      porVideo.set(a.video_id as string, v);
    }
    const videos: VideoVista[] = analisis.flatMap((f) => {
      const v = porVideo.get(f.video_id as string);
      if (!v) return [];
      const producto = [...v.productos].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
      return [{ id: f.video_id as string, nombre: "", miniatura: null, producto, angulo: null, campanas: 1, anuncios: 1, numero: null, analisis: analisisDe(f), anunciosDetalle: [], r: v.r, tope: topeDe(claveDeProducto(producto)).tope }];
    });
    const valor = aprenderDeVentas(videos, ahora.toISOString());
    const { error: mal } = await supabase.from("meta_ajustes").upsert({ clave: claveDe(paisId), valor, actualizado_por_nombre: "Sistema", actualizado_en: valor.generadoEn }, { onConflict: "clave" });
    if (mal) console.error("generador-videos aprendido", mal.message);
    return valor;
  } catch (e) {
    console.error("generador-videos aprendido", e instanceof Error ? e.message : e);
    return null;
  }
}

/** Lo que se espera la primera vez, cuando todavía no hay nada guardado. */
const ESPERA_MS = 15_000;

/** Lo que ya se aprendió de los anuncios de un país. La primera vez lo prepara en el momento; si tarda, termina después de responder y sale en la siguiente. Solo desde una petición (`after`). */
export async function loQueVende(supabase: SupabaseClient, paisId: string): Promise<LoQueVende | null> {
  const { data, error } = await supabase.from("meta_ajustes").select("valor").eq("clave", claveDe(paisId)).maybeSingle();
  if (error) return null;
  const guardado = leerLoGuardado(data?.valor);
  if (guardado) return guardado;
  const preparando = aprenderDeAnuncios(supabase, paisId);
  after(preparando);
  return Promise.race([preparando, new Promise<null>((r) => setTimeout(() => r(null), ESPERA_MS))]);
}
