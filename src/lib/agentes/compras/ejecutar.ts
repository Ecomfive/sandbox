// Agente de Compras, etapa 1 (19 dic 2026): una corrida. Mira lo que se vende, lo compara con el stock y con lo que viene en compras
// abiertas, y avisa qué comprar antes de que se agote. SOLO OBSERVA Y REPORTA: nunca escribe en Compras, Dropi ni Meta; solo en sus
// propias tablas (agente_*) y en las notificaciones de quien puede decidir la compra.
//
// Quién hace qué: el código hace las cuentas (`motor.ts`), la IA solo explica lo que salió (y si falla, el reporte sale igual con un
// texto armado por código), y todo queda en la bitácora (`agente_ejecuciones` y `agente_acciones`).

import type { SupabaseClient } from "@supabase/supabase-js";
import { destinatarios } from "@/lib/compras/sin-stock-datos";
import { pedirClaudeConRespaldo } from "@/lib/publicaciones/ia/proveedor";
import { calcularAvisos, ETIQUETA_NIVEL, leerParametros, resumenSinIA, type Aviso, type Parametros } from "./avisos";
import { cargarDatosPais, diasEntre, hoyPanama, type PaisAgente } from "./datos";
import { cambioDeAviso, type Nivel } from "./motor";

export const AGENTE = "compras";
export const RUTA_AGENTE = "/compras/agente";

/** Con más de estos días de atraso, las ventas no sirven para decidir: el agente lo dice y no avisa productos. */
export const DIAS_DATOS_VIEJOS = 7;
/** Entre 3 y 7 días de atraso decide, pero lo marca en el reporte. */
export const DIAS_DATOS_ATRASADOS = 3;

const INSTRUCCIONES_IA = `Eres el agente de Compras de una empresa de dropshipping. Recibes, en JSON, los productos que según las cuentas del sistema no les alcanza el stock hasta que llegue una compra nueva.
Escribe un resumen para el equipo de Compras en español, de 80 palabras como máximo, sin saludo ni viñetas:
- Di qué es lo más urgente y por qué, en una o dos frases.
- Señala solo lo que merezca una segunda mirada: ventas que suben mucho, confianza baja, productos agotados que siguen vendiendo, cotizaciones abiertas que ya cubrirían la necesidad.
Si un producto trae pico_de_ventas_reciente, dilo en una frase: hoy vende mucho más que antes del último mes y por eso se recorta lo que se pide.
REGLAS: no menciones cuántos avisos hay en total ni cuántos recibiste (eso lo muestra el sistema); usa únicamente los números del JSON; no inventes cifras ni productos; no des órdenes de compra, solo orienta. Eres un asistente que informa, quien decide es una persona.`;

/** Pide a la IA el resumen. Nunca lanza: sin IA o con error devuelve null y el reporte usa el texto armado por código. */
async function resumirConIA(pais: string, avisos: Aviso[], evaluados: number): Promise<{ texto: string } | { error: string }> {
  const datos = avisos.slice(0, 20).map((a) => ({
    producto: a.nombre,
    nivel: a.nivel,
    stock: a.stock,
    venta_por_dia_para_calcular: a.porDia,
    venta_por_dia_hoy: a.porDiaHoy,
    venta_por_dia_antes_del_ultimo_mes: a.porDiaSostenida,
    pico_de_ventas_reciente: a.pico,
    tendencia: a.tendencia,
    confianza: a.confianza,
    agotado: a.agotado,
    dias_de_stock: a.diasStock,
    dias_con_lo_que_viene: a.diasConLoQueViene,
    dias_sin_stock_antes_de_llegar: a.huecoDias,
    plazo_de_compra_dias: a.plazoDias,
    en_camino: a.enCamino,
    cotizaciones_abiertas: a.cotizaciones.length,
    sugerido: a.sugerido,
  }));
  const r = await pedirClaudeConRespaldo(
    { instrucciones: INSTRUCCIONES_IA, texto: JSON.stringify({ pais, productos_con_ventas_revisados: evaluados, avisos: datos, avisos_totales: avisos.length }), imagenes: [] },
    false,
    { operacion: "agente-compras", modulo: "compras" },
    "analisis",
  );
  return "error" in r ? { error: r.error } : { texto: r.texto.trim().slice(0, 1200) };
}

interface Accion {
  tipo: string;
  clave?: string | null;
  titulo: string;
  detalle?: string | null;
  datos?: Record<string, unknown>;
}

export interface ResultadoCorrida {
  pais: string;
  estado: "ok" | "con_avisos" | "datos_viejos" | "error" | "apagado";
  resumen: string;
  ejecucionId: string | null;
  urgentes?: number;
  pedir?: number;
  vigilar?: number;
  nuevos?: number;
  error?: string;
}

/** ¿Falta la migración 1044? (tabla inexistente) */
const faltaTabla = (e: unknown) => {
  const x = e as { code?: string; message?: string } | null;
  return !!x && (x.code === "42P01" || x.code === "PGRST205" || /does not exist|Could not find the table/i.test(x.message ?? ""));
};

/**
 * Corre el agente de Compras. Sin `paisCodigo` recorre los países de su configuración (hoy solo Panamá); con él, solo ese (el botón
 * «Ejecutar ahora»). Con el agente apagado el cron no hace nada; la corrida manual de un administrador sí corre.
 */
export async function ejecutarAgenteCompras(
  supabase: SupabaseClient,
  opciones: { origen: "cron" | "manual"; paisCodigo?: string } = { origen: "cron" },
): Promise<{ resultados: ResultadoCorrida[] } | { error: string }> {
  const cfg = await supabase.from("agente_config").select("activo, parametros").eq("agente", AGENTE).maybeSingle();
  if (cfg.error) return { error: faltaTabla(cfg.error) ? "Falta correr la migración 1044 (agente de Compras)." : "No se pudo leer la configuración del agente." };
  const activo = cfg.data ? !!cfg.data.activo : true;
  if (!activo && opciones.origen === "cron") return { resultados: [{ pais: "—", estado: "apagado", resumen: "El agente está apagado.", ejecucionId: null }] };
  const params = leerParametros(cfg.data?.parametros);

  const codigos = opciones.paisCodigo ? [opciones.paisCodigo] : params.paises;
  const { data: paises, error } = await supabase.from("paises").select("id, codigo, nombre").in("codigo", codigos);
  if (error) return { error: "No se pudieron leer los países." };
  const resultados: ResultadoCorrida[] = [];
  for (const pais of (paises ?? []) as PaisAgente[]) resultados.push(await correrPais(supabase, pais, params, opciones.origen));
  return { resultados };
}

async function correrPais(supabase: SupabaseClient, pais: PaisAgente, params: Parametros, origen: "cron" | "manual"): Promise<ResultadoCorrida> {
  const inicio = Date.now();
  const hoy = hoyPanama();
  // Sin `avisar` encendido, o con una corrida a mano en un país que el agente todavía no vigila, todo queda anotado pero no se le avisa a nadie.
  const puedeAvisar = params.avisar && (origen === "cron" || params.paises.includes(pais.codigo));
  const ej = await supabase.from("agente_ejecuciones").insert({ agente: AGENTE, pais_id: pais.id, origen }).select("id").single();
  if (ej.error || !ej.data) return { pais: pais.nombre, estado: "error", resumen: "No se pudo abrir la corrida.", ejecucionId: null, error: "No se pudo abrir la corrida." };
  const ejecucionId = ej.data.id as string;
  const acciones: Accion[] = [];

  const cerrarCorrida = async (estado: ResultadoCorrida["estado"], resumen: string, extra: { datosAl?: string | null; metricas?: Record<string, unknown>; error?: string } = {}) => {
    if (acciones.length)
      await supabase.from("agente_acciones").insert(
        acciones.map((a) => ({ ejecucion_id: ejecucionId, agente: AGENTE, tipo: a.tipo, clave: a.clave ?? null, titulo: a.titulo.slice(0, 300), detalle: a.detalle?.slice(0, 2000) ?? null, datos: a.datos ?? {} })),
      );
    await supabase
      .from("agente_ejecuciones")
      .update({ terminada_en: new Date().toISOString(), estado, resumen: resumen.slice(0, 2000), datos_al: extra.datosAl ?? null, metricas: { ...(extra.metricas ?? {}), duracion_ms: Date.now() - inicio }, error: extra.error ?? null })
      .eq("id", ejecucionId);
  };

  try {
    const datos = await cargarDatosPais(supabase, pais, hoy);
    if (!datos) {
      const resumen = `${pais.nombre}: todavía no hay ventas de Dropi cargadas, así que no hay nada que comparar.`;
      acciones.push({ tipo: "datos_viejos", titulo: "Sin ventas cargadas", detalle: resumen });
      await cerrarCorrida("datos_viejos", resumen);
      return { pais: pais.nombre, estado: "datos_viejos", resumen, ejecucionId };
    }

    // 1) ¿Los datos sirven? Las ventas de Dropi se cargan a mano desde «Actualizar datos»: si nadie las subió, decidir con ellas sería inventar.
    const atraso = diasEntre(datos.corte, hoy);
    if (atraso > DIAS_DATOS_VIEJOS) {
      const resumen = `${pais.nombre}: las ventas de Dropi llegan hasta el ${datos.corte} (hace ${atraso} días). Con datos tan viejos no decido nada: hay que actualizarlas en «Actualizar datos».`;
      acciones.push({ tipo: "datos_viejos", titulo: `Ventas desactualizadas (${atraso} días)`, detalle: resumen, datos: { corte: datos.corte, atraso } });
      // Avisa una sola vez por tramo de atraso: si la corrida anterior ya estaba en datos_viejos, no vuelve a molestar.
      const previa = await supabase.from("agente_ejecuciones").select("estado").eq("agente", AGENTE).eq("pais_id", pais.id).neq("id", ejecucionId).order("iniciada_en", { ascending: false }).limit(1).maybeSingle();
      if (puedeAvisar && previa.data?.estado !== "datos_viejos") {
        const n = await notificar(supabase, pais, `Agente de Compras: las ventas de ${pais.nombre} están desactualizadas`, `Llegan hasta el ${datos.corte}. Actualiza Dropi para que pueda decidir.`);
        if (n) acciones.push({ tipo: "notificacion", titulo: `Avisó a ${n} persona${n === 1 ? "" : "s"}: datos desactualizados` });
      }
      await cerrarCorrida("datos_viejos", resumen, { datosAl: datos.corte, metricas: { atraso } });
      return { pais: pais.nombre, estado: "datos_viejos", resumen, ejecucionId };
    }

    // 2) Las cuentas.
    const { avisos, evaluados, origenes } = calcularAvisos(datos.grupos, datos.plazosPais, params, hoy);

    // 3) Contra lo que ya se había avisado: solo lo nuevo o lo que empeoró es noticia.
    const previas = await supabase.from("agente_alertas").select("clave, nivel, nivel_avisado, estado").eq("agente", AGENTE).eq("pais_id", pais.id);
    if (previas.error) throw new Error("No se pudieron leer los avisos anteriores.");
    const previa = new Map((previas.data ?? []).map((a) => [String(a.clave), a]));
    const ahora = new Date().toISOString();
    const aNotificar: Aviso[] = [];
    let nuevos = 0;
    let subieron = 0;
    let siguen = 0;
    for (const a of avisos) {
      const antes = previa.get(a.clave);
      const abierta = antes?.estado === "abierta";
      const anterior = abierta ? ((antes!.nivel_avisado ?? (antes!.nivel === "vigilar" ? "vigilar" : null)) as Nivel | null) : null;
      const cambio = cambioDeAviso(anterior, a.nivel);
      // Solo se da por avisado lo que de verdad se avisa: si esta corrida no puede avisar, el aviso sigue pendiente.
      const notifica = puedeAvisar && a.nivel !== "vigilar" && (cambio === "nuevo" || cambio === "subio");
      if (notifica) aNotificar.push(a);
      if (cambio === "nuevo") nuevos++;
      else if (cambio === "subio") subieron++;
      else siguen++;
      // El nivel avisado solo sube mientras el aviso siga abierto (así un «pedir → vigilar → pedir» no vuelve a avisar).
      const avisado = notifica ? a.nivel : abierta ? (antes!.nivel_avisado ?? null) : null;
      const guardar = await supabase.from("agente_alertas").upsert(
        { agente: AGENTE, pais_id: pais.id, clave: a.clave, sku_maestro_id: a.skuId, nombre: a.nombre.slice(0, 300), nivel: a.nivel, nivel_avisado: avisado, estado: "abierta", datos: a, actualizada_en: ahora, ...(abierta ? {} : { abierta_en: ahora, cerrada_en: null }) },
        { onConflict: "agente,pais_id,clave" },
      );
      if (guardar.error) throw new Error("No se pudo guardar un aviso.");
      if (cambio === "nuevo" || cambio === "subio")
        acciones.push({ tipo: cambio === "nuevo" ? "aviso_nuevo" : "aviso_subio", clave: a.clave, titulo: `${ETIQUETA_NIVEL[a.nivel]}: ${a.nombre}`, detalle: `${a.motivo} Stock ${a.stock} u., vende ~${a.porDia}/día (${a.tendencia}, confianza ${a.confianza}); plazo de compra ${a.plazoDias} días (${a.plazoOrigen === "producto" ? "de sus compras anteriores" : a.plazoOrigen === "pais" ? "mediana del país" : "valor por defecto"}). Sugiero pedir ~${a.sugerido} u.`, datos: a as unknown as Record<string, unknown> });
    }
    // Lo que estaba avisado y ya alcanza (llegó la compra, bajó la venta…) se cierra.
    const vigentes = new Set(avisos.map((a) => a.clave));
    const cerrar = [...previa.values()].filter((a) => a.estado === "abierta" && !vigentes.has(String(a.clave)));
    if (cerrar.length) {
      await supabase.from("agente_alertas").update({ estado: "cerrada", cerrada_en: ahora, actualizada_en: ahora }).eq("agente", AGENTE).eq("pais_id", pais.id).in("clave", cerrar.map((a) => String(a.clave)));
      acciones.push({ tipo: "aviso_cerrado", titulo: `${cerrar.length} aviso${cerrar.length === 1 ? "" : "s"} cerrado${cerrar.length === 1 ? "" : "s"}: ya alcanza`, datos: { claves: cerrar.map((a) => a.clave) } });
    }
    if (siguen) acciones.push({ tipo: "aviso_sigue", titulo: `${siguen} aviso${siguen === 1 ? "" : "s"} sigue${siguen === 1 ? "" : "n"} igual (no se vuelve a avisar)` });
    if (datos.sinVincular.length)
      acciones.push({ tipo: "aviso_sigue", titulo: `${datos.sinVincular.length} producto${datos.sinVincular.length === 1 ? "" : "s"} de Dropi con ventas sin SKU vinculado: no puedo compararlos con Compras`, detalle: datos.sinVincular.slice(0, 15).map((p) => `${p.nombre} (${p.netas30} u. en 30 días)`).join("; ") });

    // 4) La explicación (IA, con respaldo).
    const urgentes = avisos.filter((a) => a.nivel === "urgente").length;
    const pedir = avisos.filter((a) => a.nivel === "pedir").length;
    const vigilar = avisos.filter((a) => a.nivel === "vigilar").length;
    let resumen = resumenSinIA(pais.nombre, avisos, evaluados);
    let conIA = false;
    if (avisos.length) {
      const ia = await resumirConIA(pais.nombre, avisos, evaluados);
      if ("texto" in ia && ia.texto) {
        conIA = true;
        resumen = ia.texto;
        acciones.push({ tipo: "resumen_ia", titulo: "Resumen escrito por la IA", detalle: ia.texto });
      } else acciones.push({ tipo: "error", titulo: "La IA no pudo escribir el resumen: usé el texto armado por el sistema", detalle: "error" in ia ? ia.error : "Sin respuesta." });
    }
    if (atraso >= DIAS_DATOS_ATRASADOS) resumen = `Ojo: las ventas llegan hasta el ${datos.corte} (hace ${atraso} días). ${resumen}`;

    // 5) El aviso a quien decide la compra: solo si hay algo nuevo.
    let avisados = 0;
    if (aNotificar.length && puedeAvisar) {
      const urg = aNotificar.filter((a) => a.nivel === "urgente").length;
      const titulo = `Agente de Compras · ${pais.nombre}: ${aNotificar.length} producto${aNotificar.length === 1 ? "" : "s"} por pedir${urg ? ` (${urg} urgente${urg === 1 ? "" : "s"})` : ""}`;
      const texto = aNotificar
        .slice(0, 5)
        .map((a) => a.nombre)
        .join(" · ") + (aNotificar.length > 5 ? "…" : "");
      avisados = await notificar(supabase, pais, titulo, texto);
      acciones.push({ tipo: "notificacion", titulo: `Avisó a ${avisados} persona${avisados === 1 ? "" : "s"}: ${aNotificar.length} aviso${aNotificar.length === 1 ? "" : "s"} nuevo${aNotificar.length === 1 ? "" : "s"}`, detalle: texto });
    }

    const estado = avisos.some((a) => a.nivel !== "vigilar") ? "con_avisos" : "ok";
    await cerrarCorrida(estado, resumen, { datosAl: datos.corte, metricas: { evaluados, urgentes, pedir, vigilar, nuevos, subieron, siguen, cerrados: cerrar.length, sin_vincular: datos.sinVincular.length, plazo_origen: origenes, ia: conIA, avisados, atraso, stock_leido_en: datos.stockLeidoEn } });
    return { pais: pais.nombre, estado, resumen, ejecucionId, urgentes, pedir, vigilar, nuevos };
  } catch (e) {
    const mensaje = e instanceof Error ? e.message : "Falló la corrida.";
    acciones.push({ tipo: "error", titulo: "La corrida falló", detalle: mensaje });
    await cerrarCorrida("error", `${pais.nombre}: no pude completar la revisión. ${mensaje}`, { error: mensaje });
    return { pais: pais.nombre, estado: "error", resumen: mensaje, ejecucionId, error: mensaje };
  }
}

/** La notificación «Para ti» de quienes pueden decidir compras en el país. Devuelve a cuántas personas les llegó. */
async function notificar(supabase: SupabaseClient, pais: PaisAgente, titulo: string, texto: string): Promise<number> {
  const personas = await destinatarios(supabase, pais.codigo);
  if (!personas.length) return 0;
  const { error } = await supabase.from("notificaciones_usuario").insert(
    // El tipo es el de los avisos de stock de Compras: la restricción de la tabla ya lo acepta y no hace falta tocarla.
    personas.map((id) => ({ usuario_id: id, tipo: "sin_stock", titulo: titulo.slice(0, 200), texto: texto.slice(0, 500), href: RUTA_AGENTE, autor_nombre: "Agente de Compras" })),
  );
  return error ? 0 : personas.length;
}
