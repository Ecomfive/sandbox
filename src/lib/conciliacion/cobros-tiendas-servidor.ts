// Cobros de tiendas: leer los comprobantes con la IA, acreditar los pedidos y deshacerlo (26 dic 2026). Solo servidor: quien llama ya revisó el permiso.

import { avisarRepartidor } from "@/lib/despacho/avisos-repartidor-servidor";
import { quitarPropina } from "@/lib/despacho/propinas-banco";
import type { SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { diaEnPanama } from "@/lib/dia-panama";
import { BUCKET_COMPROBANTES, archivosVisibles, copiarPendientes } from "@/lib/monday/comprobantes";
import { pedirIA } from "@/lib/publicaciones/ia/proveedor";
import { detectarImagen } from "@/lib/seguridad/imagen";
import { descargarPublico } from "@/lib/seguridad/url-externa";
import { listarEnShopify } from "@/lib/tienda/comprobantes-shopify";
import { cambiarEtiquetasEnShopify, marcarPagadoEnShopify, pedidoEnShopify } from "@/lib/tienda/escribir-shopify";
import { liberarAdelantado, volverAEspera } from "@/lib/tienda/adelantado-servidor";
import { ETIQUETA_ACREDITADO, ETIQUETA_NO_ACREDITADO, etiquetasAlAcreditar } from "@/lib/tienda/gestion-atc";
import type { PagoDePedido } from "@/lib/tienda/pago-anticipado";
import { mismaTiendaUnidad } from "@/lib/tienda/ordenes-finanzas";
import { appDeTienda, type AppTienda } from "@/lib/tienda/shopify-app";
import { acreditadosAMano } from "./adelantados";
import { COBROS_DESDE, type ClaveCuenta } from "./cobros-tiendas";
import { anotar, debe, porTrozos, sinAlmohadilla, soltarCobro, soltarLinea, trozos, type Quien, type TiendaCobros } from "./cobros-tiendas-datos";
import { INSTRUCCIONES_COMPROBANTE, leerLectura } from "./lectura-comprobante";

const MAX_ARCHIVO = 15 * 1024 * 1024;
/** Cuántas veces se intenta leer un comprobante antes de dejarlo para abrirlo a mano. */
const INTENTOS = 2;
type Fuente = { tipo: "archivo"; ref: string } | { tipo: "url"; url: string };

/** La dirección para abrir un comprobante (temporal si es nuestro), y si es PDF. */
export async function abrirComprobante(supabase: SupabaseClient, fuente: Fuente): Promise<{ url: string; esPdf: boolean } | null> {
  if (fuente.tipo === "url") return /^https:\/\/(servientrega\.appsiscore\.com|cdn\.shopify\.com)\//i.test(fuente.url) ? { url: fuente.url, esPdf: /\.pdf(\?|$)/i.test(fuente.url) } : null;
  const r = await archivosVisibles(supabase, [fuente.ref], BUCKET_COMPROBANTES);
  if (r.porCopiar.length) await copiarPendientes(supabase, r.porCopiar);
  const a = r.archivos[0];
  return a ? { url: a.url, esPdf: a.clase === "pdf" } : null;
}

const esPdf = (b: Uint8Array) => b.length > 5 && String.fromCharCode(...b.slice(0, 5)) === "%PDF-";

/** El archivo listo para la IA: la imagen reducida (basta para leerla) o el PDF tal cual. */
async function paraIA(bytes: Uint8Array): Promise<string | null> {
  if (esPdf(bytes)) return `data:application/pdf;base64,${Buffer.from(bytes).toString("base64")}`;
  if (!detectarImagen(bytes)) return null;
  const jpg = await sharp(Buffer.from(bytes)).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  return `data:image/jpeg;base64,${jpg.toString("base64")}`;
}

/** Lee los siguientes comprobantes pendientes. Devuelve cuántos leyó y cuántos quedan. */
export async function leerComprobantes(supabase: SupabaseClient, quien: Quien, cuantos: number): Promise<{ leidos: number; quedan: number; error?: string }> {
  const { data, error } = await supabase.from("cob_comprobantes").select("id, fuente, intentos").neq("estado", "leido").lt("intentos", INTENTOS).order("intentos").order("creado_en").limit(cuantos);
  if (error) throw new Error(error.message);
  let falla: string | undefined;
  await Promise.all(
    (data ?? []).map(async (c) => {
      const r = await leerUno(supabase, c.fuente as Fuente, quien);
      // Sin IA conectada no es culpa del comprobante: no gasta un intento.
      if ("sinIA" in r) {
        falla = r.sinIA;
        return;
      }
      await debe(
        supabase
          .from("cob_comprobantes")
          .update("error" in r ? { estado: "error", error: r.error.slice(0, 300), intentos: (c.intentos as number) + 1 } : { estado: "leido", lectura: r.lectura, error: null, intentos: (c.intentos as number) + 1, leido_en: new Date().toISOString() })
          .eq("id", c.id),
      );
    }),
  );
  const { count } = await supabase.from("cob_comprobantes").select("id", { count: "exact", head: true }).neq("estado", "leido").lt("intentos", INTENTOS);
  return { leidos: data?.length ?? 0, quedan: count ?? 0, ...(falla ? { error: falla } : {}) };
}

async function leerUno(supabase: SupabaseClient, fuente: Fuente, quien: Quien): Promise<{ lectura: Exclude<ReturnType<typeof leerLectura>, { error: string }> } | { error: string } | { sinIA: string }> {
  try {
    const donde = await abrirComprobante(supabase, fuente);
    if (!donde) return { error: "No se pudo abrir el archivo." };
    const bajado = await descargarPublico(donde.url, MAX_ARCHIVO);
    if ("error" in bajado) return { error: `No se pudo abrir el archivo: ${bajado.error}` };
    const archivo = await paraIA(bajado.bytes);
    if (!archivo) return { error: "El archivo no es una imagen ni un PDF que se pueda leer." };
    const r = await pedirIA({ instrucciones: INSTRUCCIONES_COMPROBANTE, texto: "Transcribe este comprobante.", imagenes: [archivo] }, false, { operacion: "comprobante_cobro", modulo: "cobros-tiendas", usuario: quien.id ? { id: quien.id, nombre: quien.nombre, email: "" } : null }, "crm");
    if ("error" in r) return /clave|conectar|saldo|crédito|credit/i.test(r.error) ? { sinIA: r.error } : { error: r.error };
    const lectura = leerLectura(r.texto, diaEnPanama());
    return "error" in lectura ? lectura : { lectura };
  } catch {
    return { error: "No se pudo leer el archivo." };
  }
}

/** Vuelve a poner en la cola un comprobante que no se pudo leer. */
export const reintentarComprobante = (supabase: SupabaseClient, id: string) => debe(supabase.from("cob_comprobantes").update({ estado: "pendiente", error: null, intentos: 0 }).eq("id", id).is("linea_id", null));

// ── Shopify de cada tienda ───────────────────────────────────────────────────

async function appsDe(supabase: SupabaseClient, tiendas: readonly TiendaCobros[]): Promise<Map<string, AppTienda | string>> {
  const { data } = await supabase.from("tiendas").select("nombre, estado, escribe_shopify, paises!inner(codigo)").eq("paises.codigo", "PA");
  const mapa = new Map<string, AppTienda | string>();
  for (const t of tiendas) {
    const s = (data ?? []).find((x) => mismaTiendaUnidad(x.nombre as string, t.nombre));
    const app = s && s.estado === "conectada" && s.escribe_shopify ? await appDeTienda(s.nombre as string) : null;
    mapa.set(t.id, app ?? (s?.estado === "conectada" && !s.escribe_shopify ? `${t.nombre} no tiene encendido «Escribir en Shopify»` : `${t.nombre} no está conectada a Shopify`));
  }
  return mapa;
}

/** Los comprobantes que los asesores subieron a los pedidos pagados por adelantado o con el pago reportado. Va por partes: `desde` es el siguiente. */
export async function buscarDeAsesores(supabase: SupabaseClient, tiendas: readonly TiendaCobros[], desde: number, cuantos: number): Promise<{ siguiente: number | null; nuevos: number }> {
  const { data, error } = await supabase
    .from("ven_ordenes")
    .select("id, numero, unidad_id, total")
    .in("unidad_id", tiendas.map((t) => t.id))
    .gte("fecha", "2026-11-15")
    .neq("estado_entrega", "cancelada")
    .is("acreditado_en", null)
    .or("pago_anticipado_en.not.is.null,etiquetas.ilike.*no acreditado*")
    .order("fecha")
    .order("id")
    .range(desde, desde + cuantos - 1);
  if (error) throw new Error(error.message);
  const ordenes = (data ?? []) as { id: string; numero: string; unidad_id: string; total: number }[];
  const ya = new Set((await porTrozos<{ orden_id: string }>(ordenes.map((o) => o.id), (t) => supabase.from("cob_comprobantes").select("orden_id").eq("origen", "asesor").in("orden_id", t).order("id"))).map((x) => x.orden_id));
  const apps = await appsDe(supabase, tiendas);
  const nombreDe = new Map(tiendas.map((t) => [t.id, t.nombre]));
  const nuevos = new Map<string, Record<string, unknown>>();
  await Promise.all(
    ordenes
      .filter((o) => !ya.has(o.id))
      .map(async (o) => {
        const app = apps.get(o.unidad_id);
        if (!app || typeof app === "string") return;
        const archivos = await listarEnShopify(app, o.numero).catch(() => []);
        for (const a of archivos) if (a.url) nuevos.set(`asesor|${o.id}|${a.id}`, { origen: "asesor", orden_id: o.id, tienda: nombreDe.get(o.unidad_id), fuente: { tipo: "url", url: a.url }, esperado: o.total });
      }),
  );
  return { siguiente: ordenes.length < cuantos ? null : desde + cuantos, nuevos: nuevos.size ? await anotar(supabase, nuevos) : 0 };
}

// ── Acreditar ────────────────────────────────────────────────────────────────

type Fila = Record<string, unknown>;
const uno = <T>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

/** El cambio de etiquetas de un pedido, con su evento, su nota y su historial. */
async function dejarHuella(supabase: SupabaseClient, ordenId: string, antes: string[], despues: string[], linea: string, quien: Quien): Promise<void> {
  const min = (xs: string[]) => new Set(xs.map((x) => x.toLowerCase()));
  const agregadas = despues.filter((x) => !min(antes).has(x.toLowerCase()));
  const quitadas = antes.filter((x) => !min(despues).has(x.toLowerCase()));
  await Promise.all([
    supabase.from("ven_orden_eventos").insert({ orden_id: ordenId, tipo: "etiqueta", detalle: linea.slice(0, 300), usuario: quien.nombre, usuario_id: quien.id, agregadas, quitadas }),
    supabase.from("ven_orden_notas").insert({ orden_id: ordenId, texto: linea, autor: quien.nombre }),
  ]);
}

/** Deja «acreditado» los siguientes pedidos de líneas ya conciliadas. En Shopify cambia la etiqueta, nunca el «Pagado». */
export async function acreditarSiguientes(supabase: SupabaseClient, tiendas: readonly TiendaCobros[], quien: Quien, cuantos: number): Promise<{ hechos: number; fallas: number; quedan: number }> {
  const { data, error } = await supabase
    .from("cob_pedidos")
    .select("orden_id, linea_id, numero, unidad_id, cobrado, conc_lineas!linea_id(fecha, referencia, descripcion, fin_cuentas(nombre)), ven_ordenes!orden_id(etiquetas, acreditado_en, cierre_mes, estado_entrega, pago_anticipado_en)")
    .is("acreditado_en", null)
    .is("acreditado_error", null)
    // Un pedido con «Pago incompleto» espera lo que falta.
    .eq("parcial", false)
    .in("unidad_id", tiendas.map((t) => t.id))
    .order("creado_en")
    .limit(cuantos);
  if (error) throw new Error(error.message);
  const apps = await appsDe(supabase, tiendas);
  // Un pedido con varios pagos se acredita una vez, con el último.
  const filas = [...new Map(((data ?? []) as unknown as Fila[]).map((p) => [String(p.orden_id), p])).values()];
  let fallas = 0;
  await Promise.all(
    filas.map(async (p) => {
      const ordenId = String(p.orden_id);
      const l = uno(p.conc_lineas as Fila | Fila[])!;
      const o = uno(p.ven_ordenes as Fila | Fila[])!;
      try {
        const app = apps.get(String(p.unidad_id));
        if (!app || typeof app === "string") throw new Error(app ?? "La tienda no está conectada a Shopify");
        if (o.cierre_mes) throw new Error(`El pedido ya está en el ${String(o.cierre_mes).toLowerCase()}`);
        if (o.estado_entrega === "cancelada") throw new Error("El pedido está cancelado");
        const pedido = await pedidoEnShopify(app, String(p.numero));
        const antes = pedido.tags.map((t) => t.trim()).filter(Boolean);
        const plan = etiquetasAlAcreditar(antes);
        // Se anota antes de tocar Shopify: si algo se corta después, desconciliar sabe que este pedido pudo quedar acreditado.
        const { data: suyo, error: noAnoto } = await supabase.from("cob_pedidos").update({ acreditando_en: new Date().toISOString() }).eq("orden_id", ordenId).eq("parcial", false).is("acreditado_en", null).select("linea_id");
        if (noAnoto) throw new Error(noAnoto.message);
        // Lo desconciliaron mientras tanto.
        if (!suyo?.some((x) => x.linea_id === p.linea_id)) return;
        const r = await cambiarEtiquetasEnShopify(app, String(p.numero), plan.agregar, plan.quitar, pedido);
        const final = r.etiquetas.map((t) => t.trim()).filter(Boolean);
        if (!final.some((t) => t.toLowerCase() === ETIQUETA_ACREDITADO)) throw new Error(r.error ?? "Shopify no aceptó la etiqueta «acreditado»");
        const banco = uno(l.fin_cuentas as { nombre: string } | { nombre: string }[])?.nombre ?? "Banco";
        const referencia = String(l.referencia ?? l.descripcion ?? "").slice(0, 80);
        // Uno que ya se había acreditado a mano conserva sus datos.
        const datos = o.acreditado_en ? {} : { acreditado_en: String(l.fecha).slice(0, 10), acreditado_banco: banco, acreditado_referencia: referencia, acreditado_por: quien.nombre };
        await debe(supabase.from("ven_ordenes").update({ etiquetas: final.join(", "), ...datos }).eq("id", ordenId));
        await dejarHuella(supabase, ordenId, antes, final, `Acreditado por la conciliación del banco: ${banco}, ${String(l.fecha).slice(8, 10)}/${String(l.fecha).slice(5, 7)}, ref. ${referencia}`, quien);
        await debe(supabase.from("cob_pedidos").update({ acreditado_en: new Date().toISOString() }).eq("orden_id", ordenId));
        // Lo pagado por adelantado esperaba justo esto: ahora sí lo ve Despacho. Si Shopify no suelta la espera, la carga programada lo reintenta.
        if (o.pago_anticipado_en) await liberarAdelantado(supabase, app, { id: ordenId, numero: String(p.numero), etiquetas: final }, "el pago por adelantado quedó acreditado", quien);
        // Si ya va hoy en la calle, el delivery recibe «Ya pagó · NO COBRAR» (29 dic 2026, App 7).
        if (o.pago_anticipado_en) await avisarRepartidor(supabase, ordenId, "pagado", null, quien.nombre);
      } catch (e) {
        fallas++;
        await supabase.from("cob_pedidos").update({ acreditado_error: (e instanceof Error ? e.message : "No se pudo acreditar").slice(0, 300) }).eq("orden_id", ordenId);
      }
    }),
  );
  const { count } = await supabase.from("cob_pedidos").select("orden_id", { count: "exact", head: true }).is("acreditado_en", null).is("acreditado_error", null).eq("parcial", false);
  return { hechos: filas.length - fallas, fallas, quedan: count ?? 0 };
}

/** Pasa a «Pagado» en Shopify los pedidos que eligió quien concilia: los de una línea del banco y los acreditados a mano. No se puede deshacer allá. */
export async function pagarEnShopify(supabase: SupabaseClient, tiendas: readonly TiendaCobros[], ordenIds: readonly string[], quien: Quien): Promise<{ hechos: string[]; fallas: { numero: string; error: string }[] }> {
  const delBanco = await porTrozos<Fila>(ordenIds, (t) => supabase.from("cob_pedidos").select("orden_id, numero, unidad_id").in("orden_id", t).not("acreditado_en", "is", null).is("pagado_en", null).in("unidad_id", tiendas.map((x) => x.id)).order("orden_id").order("id"));
  const aMano = await acreditadosAMano(supabase, tiendas, ordenIds);
  const filas: Fila[] = [...new Map([...delBanco, ...aMano.map((p): Fila => ({ orden_id: p.ordenId, numero: p.numero, unidad_id: p.unidadId }))].map((p) => [String(p.orden_id), p])).values()];
  const apps = await appsDe(supabase, tiendas);
  const hechos: string[] = [];
  const fallas: { numero: string; error: string }[] = [];
  await Promise.all(
    filas.map(async (p) => {
      try {
        const app = apps.get(String(p.unidad_id));
        if (!app || typeof app === "string") throw new Error(app ?? "La tienda no está conectada a Shopify");
        await marcarPagadoEnShopify(app, String(p.numero));
        await debe(supabase.from("ven_ordenes").update({ estado_pago: "paid" }).eq("id", p.orden_id));
        await debe(supabase.from("cob_pedidos").update({ pagado_en: new Date().toISOString(), pagado_por_nombre: quien.nombre }).eq("orden_id", p.orden_id));
        await supabase.from("ven_orden_notas").insert({ orden_id: p.orden_id, texto: "Marcado «Pagado» en Shopify desde Cobros de tiendas", autor: quien.nombre });
        hechos.push(String(p.orden_id));
      } catch (e) {
        fallas.push({ numero: String(p.numero), error: e instanceof Error ? e.message : "No se pudo marcar" });
      }
    }),
  );
  return { hechos, fallas };
}

/**
 * Deshace una línea: sus pedidos vuelven a «no acreditado» y sus cobros quedan libres. Shopify va primero y pedido por pedido; la línea se suelta al final y de una
 * vez, solo si todos volvieron. Si se corta, se repite y sigue donde quedó. Con `transaccion`, solo los pedidos de esa transacción de Yappy o MiPOS.
 */
export async function deshacerLinea(supabase: SupabaseClient, tiendas: readonly TiendaCobros[], lineaId: string, motivo: string, quien: Quien, transaccion: { id: string; cuenta: ClaveCuenta } | null = null): Promise<{ error: string } | { pedidos: number; pagados: string[] }> {
  const todos = await porTrozos<Fila>([lineaId], (t) => supabase.from("cob_pedidos").select("id, orden_id, cobro_id, numero, unidad_id, propina_semana, acreditado_en, acreditando_en, pagado_en, ven_ordenes!orden_id(acreditado_en, estado_pago, cierre_mes, pago_anticipado_en)").in("linea_id", t).order("orden_id").order("id"));
  const filas = transaccion ? todos.filter((p) => p.cobro_id === transaccion.id) : todos;
  const ordenDe = (p: Fila) => uno(p.ven_ordenes as Fila | Fila[]);
  const cerrados = filas.filter((p) => ordenDe(p)?.cierre_mes);
  if (cerrados.length) return { error: `${cerrados.slice(0, 5).map((p) => `#${p.numero}`).join(", ")} ya ${cerrados.length === 1 ? "está" : "están"} en el cierre del mes: no se puede desconciliar.` };
  const apps = await appsDe(supabase, tiendas);
  const fallas: string[] = [];
  // Mientras se deshace, ninguno se vuelve a acreditar: queda con este error hasta que la línea se suelte.
  await debe(supabase.from("cob_pedidos").update({ acreditado_error: "Se está desconciliando: termina de desconciliar la línea" }).eq("linea_id", lineaId).in("orden_id", filas.map((p) => String(p.orden_id))));
  // Se empezó a acreditar aunque no haya quedado la fecha: pudo cambiar en Shopify justo antes de cortarse.
  const acreditados = [...new Map(filas.filter((p) => p.acreditado_en || p.acreditando_en).map((p) => [String(p.orden_id), p])).values()];
  for (const tanda of trozos(acreditados, 5))
    await Promise.all(
      tanda.map(async (p) => {
        try {
          const app = apps.get(String(p.unidad_id));
          if (!app || typeof app === "string") throw new Error("sin Shopify");
          const pedido = await pedidoEnShopify(app, String(p.numero));
          const antes = pedido.tags.map((t) => t.trim()).filter(Boolean);
          const tiene = (e: string) => antes.some((t) => t.toLowerCase() === e);
          if (p.acreditado_en || tiene(ETIQUETA_ACREDITADO) || ordenDe(p)?.acreditado_en) {
            const r = await cambiarEtiquetasEnShopify(app, String(p.numero), tiene(ETIQUETA_NO_ACREDITADO) ? [] : [ETIQUETA_NO_ACREDITADO], antes.filter((t) => t.toLowerCase() === ETIQUETA_ACREDITADO), pedido);
            const final = r.etiquetas.map((t) => t.trim()).filter(Boolean);
            if (final.some((t) => t.toLowerCase() === ETIQUETA_ACREDITADO)) throw new Error("sin cambio");
            await debe(supabase.from("ven_ordenes").update({ etiquetas: final.join(", "), acreditado_en: null, acreditado_banco: null, acreditado_referencia: null, acreditado_por: null }).eq("id", p.orden_id));
            await dejarHuella(supabase, String(p.orden_id), antes, final, `Vuelve a «no acreditado»: se desconcilió su depósito (${motivo})`, quien);
            if (ordenDe(p)?.pago_anticipado_en) await volverAEspera(supabase, app, { id: String(p.orden_id), numero: String(p.numero) }, quien);
          }
          await debe(supabase.from("cob_pedidos").update({ acreditado_en: null, acreditando_en: null }).eq("orden_id", p.orden_id).eq("linea_id", lineaId));
        } catch {
          fallas.push(`#${sinAlmohadilla(p.numero)}`);
        }
      }),
    );
  // Mientras quede un pedido acreditado con esta línea, la línea sigue conciliada: se vuelve a intentar.
  if (fallas.length) return { error: `Shopify no dejó devolver ${fallas.slice(0, 8).join(", ")}. La línea sigue conciliada: vuelve a intentarlo.` };
  // La propina que ya estaba en el pago semanal del repartidor sale de ahí, o se le descuenta en la siguiente si ya se le mandó.
  for (const p of filas) if (p.propina_semana) await quitarPropina(supabase, String(p.id));
  const pagados = filas.filter((p) => p.pagado_en || /^paid$/i.test(String(ordenDe(p)?.estado_pago ?? ""))).map((p) => `#${sinAlmohadilla(p.numero)}`).filter((n, i, xs) => xs.indexOf(n) === i);
  const porque = `Desconciliada por ${quien.nombre}: ${motivo}`;
  if (transaccion) await soltarCobro(supabase, transaccion.id, transaccion.cuenta, tiendas, porque, pagados, quien);
  else await soltarLinea(supabase, lineaId, porque, pagados, quien);
  return { pedidos: new Set(filas.map((p) => p.orden_id)).size, pagados };
}

/** Los pedidos entregados hace más de dos días que siguen sin acreditar, por tienda. Los de Servientrega esperan su informe de la semana. */
export async function pendientesDeCobro(supabase: SupabaseClient, tiendas: readonly TiendaCobros[]): Promise<{ tienda: TiendaCobros; pedidos: number; monto: number }[]> {
  const { DIAS_INFORME_SERVIENTREGA, DIAS_SIN_ACREDITAR } = await import("@/lib/reporteria/alertas");
  const { pagoConfirmado } = await import("@/lib/tienda/pago-anticipado");
  const { traerTodasLasFilas } = await import("@/lib/supabase/paginar");
  const limite = new Date(Date.now() - DIAS_SIN_ACREDITAR * 86_400_000).toISOString();
  const limiteSE = new Date(Date.now() - (DIAS_SIN_ACREDITAR + DIAS_INFORME_SERVIENTREGA) * 86_400_000).toISOString();
  const filas = await traerTodasLasFilas<Fila>((a, b) =>
    supabase.from("ven_ordenes").select("id, unidad_id, total, etiquetas, estado_pago, pago_anticipado_en, acreditado_en, entregada_en, tienda_guias!orden_id(guia)").in("unidad_id", tiendas.map((t) => t.id)).gte("fecha", COBROS_DESDE).eq("estado_entrega", "entregada").is("acreditado_en", null).gt("total", 0).lt("entregada_en", limite).order("id").range(a, b),
  );
  const faltan = filas.filter((o) => !pagoConfirmado(o as unknown as PagoDePedido) && (!(o.tienda_guias as unknown[] | null)?.length || String(o.entregada_en) < limiteSE));
  return tiendas.map((tienda) => {
    const suyas = faltan.filter((o) => o.unidad_id === tienda.id);
    return { tienda, pedidos: suyas.length, monto: suyas.reduce((t, o) => t + (Number(o.total) || 0), 0) };
  });
}
