// Cobros de tiendas: lo que lee y guarda (26 dic 2026). El cruce es puro (`cobros-tiendas.ts`). Solo servidor: quien llama ya revisó el permiso
// (`cobros-tiendas`) y pasa solo las tiendas que la persona puede ver.

import type { SupabaseClient } from "@supabase/supabase-js";
import { aFila, COLUMNAS_DESPACHO, tableroConsolidado } from "@/lib/despacho/datos";
import { propinaDeFila } from "@/lib/despacho/control-envios";
import { sinDuplicados } from "@/lib/despacho/etiquetas";
import { nombreRepartidor, tituloTienda } from "@/lib/despacho/panel-repartidor";
import { sinPrueba } from "@/lib/despacho/practica";
import { repasarPropinas } from "@/lib/despacho/propinas-banco";
import { formaDePago } from "@/lib/monday/columnas";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { centavos, COBROS_DESDE, cruzar, cuentasDeCobros, tiendasDeCuenta, type CuentaCobros, type Cierre, type ClaveCuenta, type CobroInforme, type Comprobante, type Cruce, type Entrada, type EntregaEfectivo, type Lectura, type LineaBanco, type Metodo, type Pedido, type PedidoCobrado, type Resultado } from "./cobros-tiendas";
import { asentarComisionesMipos } from "./comision-mipos-servidor";
import { sinRepetir, type CobroLeido } from "./leer-excel";
import { resumirIngresos, type ResumenIngresos } from "./resumen-ingresos";

export const SIN_MIGRACION_COBROS = "Falta correr en Supabase la última migración de Cobros de tiendas (1277).";
/** Un pedido de hasta mes y medio antes todavía puede cobrarse en diciembre. */
const PEDIDOS_DESDE = "2026-10-15";

type Fila = Record<string, unknown>;
const txt = (v: unknown) => (typeof v === "string" && v ? v : null);
const num = (v: unknown) => Number(v) || 0;
export const sinAlmohadilla = (n: unknown) => String(n ?? "").replace(/^#/, "");

export interface TiendaCobros {
  id: string;
  nombre: string;
}

export async function leerCuentas(supabase: SupabaseClient): Promise<CuentaCobros[]> {
  const { data } = await supabase.from("fin_cuentas").select("id, nombre").neq("clase", "tarjeta");
  return cuentasDeCobros((data ?? []) as { id: string; nombre: string }[]);
}

export const trozos = <T>(xs: readonly T[], n = 150): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
interface Consulta {
  range: (a: number, b: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;
}
/** Las filas de muchos ids. Cada trozo se pagina (Supabase corta en 1.000), así que la consulta lleva su `order`. */
export async function porTrozos<T>(ids: readonly string[], consulta: (t: string[]) => Consulta): Promise<T[]> {
  const partes = await Promise.all(trozos(ids).map((t) => traerTodasLasFilas<T>((a, b) => consulta(t).range(a, b) as PromiseLike<{ data: T[] | null; error: unknown }>)));
  return partes.flat();
}
export async function debe(p: PromiseLike<{ error: { message: string } | null }>): Promise<void> {
  const { error } = await p;
  if (error) throw new Error(/cob_|linea_id|informe|cruce_motivo/.test(error.message) && /does not exist|schema cache/.test(error.message) ? SIN_MIGRACION_COBROS : error.message);
}

// ── Cargar los archivos ──────────────────────────────────────────────────────

export interface InformeServientrega {
  numero: string | null;
  fecha: string;
}

/** Guarda los cobros de un reporte. Una guía que ya vino en otro informe no se cambia: queda marcada como repetida. */
export async function guardarReporte(supabase: SupabaseClient, cobros: CobroLeido[], informe: InformeServientrega | null): Promise<{ guardados: number; repetidas: number }> {
  const unicos = sinRepetir(cobros);
  if (!unicos.length) return { guardados: 0, repetidas: 0 };
  const ahora = new Date().toISOString();
  const fila = (c: CobroLeido) => ({
    fuente: c.fuente,
    fecha: c.fecha,
    fecha_deposito: c.fecha_deposito,
    referencia: c.referencia,
    lote: c.lote,
    referencia_banco: c.referencia_banco,
    orden: c.orden,
    tienda: c.tienda,
    metodo: c.metodo,
    monto_bruto: c.monto_bruto,
    comision: c.comision,
    anulada: c.anulada,
    huella: c.huella,
    hora: c.hora ?? null,
    ultimos4: c.ultimos4 ?? null,
    comentario: c.comentario ?? null,
    enlace: c.enlace ?? null,
    actualizado_en: ahora,
  });
  if (!informe) {
    await debe(supabase.from("conc_fuentes_cobro").upsert(unicos.map(fila), { onConflict: "huella" }));
    return { guardados: unicos.length, repetidas: 0 };
  }
  const n = informe.numero ?? informe.fecha;
  const ya = await porTrozos<{ huella: string; informe: string | null; linea_id: string | null }>(unicos.map((c) => c.huella), (t) => supabase.from("conc_fuentes_cobro").select("huella, informe, linea_id").in("huella", t).order("huella"));
  const antes = new Map(ya.map((x) => [x.huella, x]));
  // La que se cargó antes de esta pantalla (sin informe) se completa; la de otro informe, no.
  const propias = unicos.filter((c) => !antes.has(c.huella) || ((antes.get(c.huella)!.informe === null || antes.get(c.huella)!.informe === n) && !antes.get(c.huella)!.linea_id));
  const repetidas = unicos.filter((c) => antes.has(c.huella) && antes.get(c.huella)!.informe !== null && antes.get(c.huella)!.informe !== n);
  if (propias.length) await debe(supabase.from("conc_fuentes_cobro").upsert(propias.map((c) => ({ ...fila(c), informe: n, informe_fecha: informe.fecha })), { onConflict: "huella" }));
  for (const t of trozos(repetidas.map((c) => c.huella))) await debe(supabase.from("conc_fuentes_cobro").update({ repetida_en: n }).in("huella", t));
  return { guardados: propias.length, repetidas: repetidas.length };
}

// ── Los cierres de los repartidores ──────────────────────────────────────────

interface Deposito {
  tienda: string;
  monto: number;
  archivo: string | null;
}

/** Los cierres de la app con sus pedidos cobrados en efectivo, por tienda. */
async function leerCierres(supabase: SupabaseClient, tiendas: readonly TiendaCobros[]): Promise<{ cierre: Cierre; archivo: string | null }[]> {
  const { data: todos, error } = await supabase.from("despacho_cierres").select("id, courier, dia, estado, depositos").gte("dia", COBROS_DESDE).neq("estado", "devuelto").order("dia").limit(1000);
  // Los cierres del usuario de prueba no son dinero (31 dic 2026).
  const data = sinPrueba(todos ?? []);
  if (error || !data.length) return [];
  const dias = data.map((c) => String(c.dia));
  const [filas, consolidado] = await Promise.all([
    traerTodasLasFilas<Fila>((a, b) =>
      supabase
        .from("mon_despachos")
        .select(`${COLUMNAS_DESPACHO}, otras_ordenes`)
        .eq("clase", "ciudad")
        .is("archivado_en", null)
        .gte("fecha_despacho", dias[0])
        .lte("fecha_despacho", dias.at(-1)!)
        .order("item_id")
        .range(a, b) as unknown as PromiseLike<{ data: Fila[] | null; error: unknown }>,
    ),
    tableroConsolidado(supabase),
  ]);
  const varias = new Set(filas.filter((f) => ((f.otras_ordenes as string[] | null) ?? []).length).map((f) => String(f.item_id)));
  const porCierre = new Map<string, Fila[]>();
  for (const f of filas) {
    const k = `${nombreRepartidor(f.courier as string | null)}|${String(f.fecha_despacho).slice(0, 10)}`;
    porCierre.set(k, [...(porCierre.get(k) ?? []), f]);
  }
  const nombres = new Set(tiendas.map((t) => t.nombre));
  return data.flatMap((c) => {
    const clave = nombreRepartidor(c.courier as string);
    const dia = String(c.dia).slice(0, 10);
    // Un delivery con varias cargas (Deimibel: Ciudad y Zona 5) manda un cierre por cada una, con sus filas (30 dic 2026).
    const delCierre = porCierre.get(`${clave}|${dia}`) ?? [];
    const suyas = sinDuplicados(delCierre.map((f) => aFila(f, "ciudad")), consolidado).filter((f) => {
      const forma = formaDePago(f.formaPago);
      return (f.estado ?? "").toUpperCase() === "ENTREGADO" && (forma === "efectivo" || forma === null);
    });
    return ((c.depositos as Deposito[] | null) ?? [])
      .filter((d) => nombres.has(d.tienda))
      .map((d) => {
        const deTienda = suyas.filter((f) => tituloTienda(f.tienda) === d.tienda);
        // Una fila con dos pedidos trae un solo monto: no se reparte a ciegas.
        const buenas = deTienda.filter((f) => f.ordenId && !varias.has(f.itemId));
        return {
          archivo: d.archivo,
          cierre: {
            id: c.id as string,
            tienda: d.tienda,
            courier: c.courier as string,
            dia: String(c.dia).slice(0, 10),
            monto: num(d.monto),
            pedidos: buenas.map((f) => ({ ordenId: f.ordenId!, cobrado: num(f.cobrado ?? f.porCobrar) })),
            sinPedido: deTienda.filter((f) => !buenas.includes(f)).map((f) => f.numero ?? ""),
          },
        };
      });
  });
}

/** Lo entregado en efectivo en esos días, de esas tiendas y sin cobrar todavía en otra línea del banco. */
export async function leerEfectivo(supabase: SupabaseClient, tiendas: readonly TiendaCobros[], desde: string, hasta: string): Promise<EntregaEfectivo[]> {
  const [filas, consolidado, { data: deliverys }] = await Promise.all([
    traerTodasLasFilas<Fila>((a, b) =>
      supabase
        .from("mon_despachos")
        .select(`${COLUMNAS_DESPACHO}, otras_ordenes`)
        .eq("clase", "ciudad")
        .eq("estado", "ENTREGADO")
        .is("archivado_en", null)
        .gte("fecha_despacho", desde)
        .lte("fecha_despacho", hasta)
        .order("item_id")
        .range(a, b) as unknown as PromiseLike<{ data: Fila[] | null; error: unknown }>,
    ),
    tableroConsolidado(supabase),
    supabase.from("despacho_deliverys").select("nombre, couriers").limit(500),
  ]);
  const varias = new Set(filas.filter((f) => ((f.otras_ordenes as string[] | null) ?? []).length).map((f) => String(f.item_id)));
  // Un delivery con varios nombres (Deimibel y sus zonas) deposita junto.
  const nombreDe = new Map((deliverys ?? []).flatMap((d) => ((d.couriers as string[] | null) ?? []).map((c) => [nombreRepartidor(c), String(d.nombre)] as const)));
  const suyas = sinDuplicados(sinPrueba(filas).map((f) => aFila(f, "ciudad")), consolidado).filter((f) => [null, "efectivo"].includes(formaDePago(f.formaPago)) && f.courier && tiendas.some((t) => t.nombre === tituloTienda(f.tienda)));
  const ids = suyas.map((f) => f.ordenId).filter((x): x is string => !!x);
  const cobrados = new Set((await porTrozos<{ orden_id: string }>(ids, (t) => supabase.from("cob_pedidos").select("orden_id").eq("parcial", false).in("orden_id", t).order("orden_id").order("id"))).map((x) => x.orden_id));
  return suyas
    .filter((f) => !f.ordenId || !cobrados.has(f.ordenId))
    .map((f) => ({
      repartidor: nombreDe.get(nombreRepartidor(f.courier)) ?? String(f.courier).replace(/\s+/g, " ").trim(),
      dia: String(f.dia).slice(0, 10),
      tienda: tituloTienda(f.tienda),
      numero: f.ordenId && !varias.has(f.itemId) ? sinAlmohadilla(f.numero) : null,
      cobrado: num(f.cobrado ?? f.porCobrar),
    }));
}

// ── Encontrar los comprobantes ───────────────────────────────────────────────

/** Anota los comprobantes nuevos de los cierres, los repartos y Servientrega. Los de los asesores se piden a Shopify aparte. */
export async function descubrirComprobantes(supabase: SupabaseClient, tiendas: readonly TiendaCobros[]): Promise<number> {
  const unidades = tiendas.map((t) => t.id);
  const nombreDe = new Map(tiendas.map((t) => [t.id, t.nombre]));
  const [cierres, repartos, guias] = await Promise.all([
    leerCierres(supabase, tiendas),
    traerTodasLasFilas<Fila>((a, b) =>
      supabase
        .from("mon_despachos")
        .select("item_id, orden_id, forma_pago, comprobantes, por_cobrar, monto_cobrado, ven_ordenes!orden_id(unidad_id)")
        .eq("clase", "ciudad")
        .eq("estado", "ENTREGADO")
        .is("archivado_en", null)
        .not("orden_id", "is", null)
        .neq("comprobantes", "{}")
        .gte("fecha_despacho", COBROS_DESDE)
        .order("item_id")
        .range(a, b) as unknown as PromiseLike<{ data: Fila[] | null; error: unknown }>,
    ),
    traerTodasLasFilas<Fila>((a, b) => supabase.from("conc_fuentes_cobro").select("lote, enlace, tienda").eq("fuente", "servientrega").gte("informe_fecha", COBROS_DESDE).not("enlace", "is", null).not("lote", "is", null).order("id").range(a, b)),
  ]);
  const nuevos = new Map<string, Fila>();
  for (const { cierre, archivo } of cierres)
    if (archivo) nuevos.set(`cierre|${cierre.id}|${cierre.tienda}|${archivo}`, { origen: "cierre", cierre_id: cierre.id, tienda: cierre.tienda, fuente: { tipo: "archivo", ref: archivo }, esperado: cierre.monto });
  for (const r of repartos) {
    const u = (Array.isArray(r.ven_ordenes) ? r.ven_ordenes[0] : r.ven_ordenes) as { unidad_id: string } | null;
    const forma = formaDePago(r.forma_pago as string | null);
    if (!u || !unidades.includes(u.unidad_id) || !forma || forma === "efectivo" || forma === "otro") continue;
    for (const ref of ((r.comprobantes as string[] | null) ?? []).slice(0, 4))
      nuevos.set(`reparto|${r.item_id}|${ref}`, { origen: "reparto", orden_id: r.orden_id, tienda: nombreDe.get(u.unidad_id), fuente: { tipo: "archivo", ref }, esperado: num(r.monto_cobrado ?? r.por_cobrar) || null });
  }
  for (const g of guias) nuevos.set(`servientrega|${g.lote}`, { origen: "servientrega", lote: g.lote, tienda: tituloTienda(g.tienda as string), fuente: { tipo: "url", url: g.enlace } });
  return anotar(supabase, nuevos);
}

export async function anotar(supabase: SupabaseClient, nuevos: Map<string, Fila>): Promise<number> {
  const claves = [...nuevos.keys()];
  const ya = new Set((await traerTodasLasFilas<{ clave: string }>((a, b) => supabase.from("cob_comprobantes").select("clave").order("clave").range(a, b))).map((x) => x.clave));
  const filas = claves.filter((k) => !ya.has(k)).map((clave) => ({ orden_id: null, cierre_id: null, lote: null, esperado: null, ...nuevos.get(clave)!, clave }));
  for (const t of trozos(filas, 300)) await debe(supabase.from("cob_comprobantes").upsert(t, { onConflict: "clave", ignoreDuplicates: true }));
  // Un repartidor que cambió la foto de su cierre: vale la última.
  const reemplazadas = filas.filter((f) => (f as Fila).origen === "cierre") as unknown as { clave: string; cierre_id: string; tienda: string }[];
  for (const f of reemplazadas) await debe(supabase.from("cob_comprobantes").delete().eq("cierre_id", f.cierre_id).eq("tienda", f.tienda).neq("clave", f.clave).is("linea_id", null));
  return filas.length;
}

// ── Cruzar ───────────────────────────────────────────────────────────────────

const aCobro = (c: Fila): CobroInforme => ({
  id: String(c.id),
  fuente: c.fuente as CobroInforme["fuente"],
  fecha: String(c.fecha).slice(0, 10),
  hora: txt(c.hora),
  referencia: txt(c.referencia),
  lote: txt(c.lote),
  orden: txt(c.orden),
  tienda: txt(c.tienda),
  ultimos4: txt(c.ultimos4),
  comentario: txt(c.comentario),
  monto: num(c.monto_bruto),
  anulada: c.anulada === true,
  informe: txt(c.informe),
  repetidaEn: txt(c.repetida_en),
});
const COLUMNAS_COBRO = "id, fuente, fecha, hora, referencia, lote, orden, tienda, ultimos4, comentario, monto_bruto, anulada, informe, informe_fecha, repetida_en, cruce_motivo, enlace, linea_id";
const COLUMNAS_LINEA = "id, cuenta_id, fecha, monto, descripcion, referencia, estado, motivo";

const aComprobante = (c: Fila): Comprobante => ({
  id: String(c.id),
  origen: c.origen as Comprobante["origen"],
  ordenId: txt(c.orden_id),
  cierreId: txt(c.cierre_id),
  lote: txt(c.lote),
  tienda: txt(c.tienda),
  esperado: c.esperado === null ? null : num(c.esperado),
  estado: c.estado as Comprobante["estado"],
  error: txt(c.error),
  lectura: (c.lectura as Lectura | null) ?? null,
});

/** Lo que ya entró por cada pedido y si ya se cerró. Un pedido puede tener varios pagos (31 dic 2026). */
export async function pagosPorPedido(supabase: SupabaseClient, ordenIds: readonly string[] | null = null): Promise<Map<string, { suma: number; cerrado: boolean; cobros: string[] }>> {
  const filas = ordenIds
    ? await porTrozos<Fila>(ordenIds, (t) => supabase.from("cob_pedidos").select("orden_id, cobro_id, cobrado, parcial").in("orden_id", t).order("orden_id").order("id"))
    : await traerTodasLasFilas<Fila>((a, b) => supabase.from("cob_pedidos").select("orden_id, cobro_id, cobrado, parcial").order("orden_id").order("id").range(a, b));
  const de = new Map<string, { suma: number; cerrado: boolean; cobros: string[] }>();
  for (const f of filas) {
    const p = de.get(String(f.orden_id)) ?? { suma: 0, cerrado: false, cobros: [] };
    de.set(String(f.orden_id), { suma: (centavos(p.suma) + centavos(num(f.cobrado))) / 100, cerrado: p.cerrado || f.parcial !== true, cobros: f.cobro_id ? [...p.cobros, String(f.cobro_id)] : p.cobros });
  }
  return de;
}
/** Lo que le falta por entrar a un pedido de ese total. */
export const faltaDelPedido = (total: number, suma: number) => Math.max(0, centavos(total) - centavos(suma)) / 100;

/** Las propinas que los repartidores anotaron al entregar («$2 PROPINA»), por pedido. */
async function propinasAnotadas(supabase: SupabaseClient): Promise<Map<string, number>> {
  const filas = await traerTodasLasFilas<Fila>((a, b) =>
    supabase.from("mon_despachos").select("item_id, orden_id, otras_ordenes, estado, turno, comentario").eq("clase", "ciudad").eq("estado", "ENTREGADO").is("archivado_en", null).gte("fecha_despacho", COBROS_DESDE).ilike("comentario", "%propin%").order("item_id").range(a, b),
  );
  const de = new Map<string, number>();
  for (const f of filas) {
    const propina = propinaDeFila({ estado: txt(f.estado), turno: txt(f.turno), comentario: txt(f.comentario) });
    if (propina) for (const id of [f.orden_id, ...((f.otras_ordenes as string[] | null) ?? [])]) if (id) de.set(String(id), Math.max(de.get(String(id)) ?? 0, propina));
  }
  return de;
}

/** Todo lo que hace falta para cruzar lo que todavía no está conciliado. */
async function leerEntrada(supabase: SupabaseClient, tiendas: readonly TiendaCobros[], cuentas: readonly CuentaCobros[]): Promise<Entrada> {
  const claveDe = new Map(cuentas.map((c) => [c.id, c.clave]));
  const nombreDe = new Map(tiendas.map((t) => [t.id, t.nombre]));
  const [lineas, hechas, cobros, comprobantes, cierres, ordenes, pagos, aMano, propinas] = await Promise.all([
    traerTodasLasFilas<Fila>((a, b) => supabase.from("conc_lineas").select(COLUMNAS_LINEA).in("cuenta_id", cuentas.map((c) => c.id)).gte("fecha", COBROS_DESDE).gt("monto", 0).neq("estado", "ignorada").order("fecha").order("id").range(a, b)),
    traerTodasLasFilas<Fila>((a, b) => supabase.from("cob_lineas").select("linea_id, estado, no_cruzar").order("linea_id").range(a, b)),
    traerTodasLasFilas<Fila>((a, b) => supabase.from("conc_fuentes_cobro").select(COLUMNAS_COBRO).or(`fecha.gte.2026-11-26,informe_fecha.gte.${COBROS_DESDE}`).eq("anulada", false).order("id").range(a, b)),
    traerTodasLasFilas<Fila>((a, b) => supabase.from("cob_comprobantes").select("id, origen, orden_id, cierre_id, lote, tienda, esperado, estado, error, lectura").is("linea_id", null).eq("estado", "leido").order("id").range(a, b)),
    leerCierres(supabase, tiendas),
    traerTodasLasFilas<Fila>((a, b) => supabase.from("ven_ordenes").select("id, numero, total, unidad_id, estado_entrega").in("unidad_id", tiendas.map((t) => t.id)).gte("fecha", PEDIDOS_DESDE).order("id").range(a, b)),
    pagosPorPedido(supabase),
    noCruzar(supabase),
    propinasAnotadas(supabase),
  ]);
  const estadoDe = new Map(hechas.map((h) => [String(h.linea_id), h]));
  // Lo que Conciliación bancaria ya cerró por su lado (un movimiento del libro, un retiro) no se toca; solo lo que había cruzado sola contra cobros.
  const deAntes = lineas.filter((l) => l.estado === "conciliada" && !estadoDe.has(String(l.id))).map((l) => String(l.id));
  const paresAuto = await porTrozos<{ linea_id: string }>(deAntes, (t) => supabase.from("conc_pares").select("linea_id").eq("estado", "confirmado").eq("clase", "cobro").eq("auto", true).in("linea_id", t).order("id"));
  const rehacer = new Set(paresAuto.map((p) => p.linea_id));
  const libres: LineaBanco[] = lineas
    .filter((l) => {
      const h = estadoDe.get(String(l.id));
      return h ? h.estado === "por_revisar" && !h.no_cruzar : l.estado !== "conciliada" || rehacer.has(String(l.id));
    })
    .map((l) => ({ id: String(l.id), cuenta: claveDe.get(String(l.cuenta_id))!, fecha: String(l.fecha).slice(0, 10), monto: num(l.monto), descripcion: String(l.descripcion ?? ""), referencia: txt(l.referencia) }));
  const conPedido = new Set([...pagos.values()].flatMap((p) => p.cobros));
  const sinPedido = new Map<string, CobroInforme[]>();
  for (const c of cobros) {
    const l = txt(c.linea_id);
    if (l && c.fuente !== "servientrega" && !conPedido.has(String(c.id)) && estadoDe.get(l)?.estado === "conciliado") sinPedido.set(l, [...(sinPedido.get(l) ?? []), aCobro(c)]);
  }
  return {
    lineas: libres,
    // Servientrega: solo lo cargado en esta pantalla, que trae su informe.
    cobros: cobros.filter((c) => !c.linea_id && (c.fuente !== "servientrega" || c.informe_fecha)).map(aCobro),
    comprobantes: comprobantes.map(aComprobante),
    cierres: cierres.map((c) => c.cierre),
    pedidos: ordenes.map((o): Pedido => {
      const id = String(o.id);
      const pago = pagos.get(id);
      const total = num(o.total);
      return { id, numero: sinAlmohadilla(o.numero), tienda: nombreDe.get(String(o.unidad_id))!, total, estado: txt(o.estado_entrega), cobrado: pago?.cerrado === true, ...(pago ? { falta: faltaDelPedido(total, pago.suma) } : {}), ...(propinas.has(id) ? { propina: propinas.get(id)! } : {}) };
    }),
    sinPedido: [...sinPedido].map(([lineaId, cs]) => ({ lineaId, cobros: cs })),
    aMano,
  };
}

export interface Quien {
  id: string | null;
  nombre: string;
}
export const SISTEMA: Quien = { id: null, nombre: "Cruce automático" };

/** Cruza y guarda. Lo que alguien concilió, desconcilió o asignó a mano mientras corría se queda como lo dejó. */
export async function cruzarCobros(supabase: SupabaseClient, tiendas: readonly TiendaCobros[], cuentas: readonly CuentaCobros[]): Promise<{ conciliadas: number; porRevisar: number; sinPedido: number }> {
  const e = await leerEntrada(supabase, tiendas, cuentas);
  const r: Cruce = cruzar(e);
  const malas = r.lineas.filter((l) => l.estado === "por_revisar");
  let porRevisar = 0;
  for (const t of trozos(malas, 200))
    porRevisar += await rpc<number>(supabase, "cob_anotar_por_revisar", {
      p_lineas: t.map((l) => ({ linea_id: l.lineaId, metodo: l.metodo, motivo: l.motivo, avisos: l.avisos.slice(0, 40), tienda: l.tienda, propuesta: l.pedidos.length || l.comprobantes.length ? { cobros: l.cobros, comprobantes: l.comprobantes, pedidos: l.pedidos } : null })),
    });
  const cuentaDe = new Map(e.lineas.map((l) => [l.id, l.cuenta]));
  let conciliadas = 0;
  for (const l of r.lineas) if (l.estado === "conciliado" && (await siSigueLibre(guardarConciliada(supabase, l, cuentaDe.get(l.lineaId)!, tiendas, SISTEMA, { auto: true })))) conciliadas++;
  const cuentaPorId = new Map(cuentas.map((c) => [c.id, c.clave]));
  const deAntes = await porTrozos<{ id: string; cuenta_id: string }>(r.agregados.map((a) => a.lineaId), (t) => supabase.from("conc_lineas").select("id, cuenta_id").in("id", t).order("id"));
  const cuentaDeAntes = new Map(deAntes.map((l) => [l.id, cuentaPorId.get(l.cuenta_id)!]));
  for (const a of r.agregados) await siSigueLibre(agregarPedidos(supabase, a.lineaId, cuentaDeAntes.get(a.lineaId)!, a.pedidos, tiendas, SISTEMA, null));
  for (const t of trozos(r.sueltos, 500)) await rpc(supabase, "cob_anotar_sueltos", { p_sueltos: t.map((s) => ({ cobro_id: s.cobroId, motivo: s.motivo })) });
  await ponerAlDia(supabase, tiendas, cuentas);
  return { conciliadas, porRevisar, sinPedido: r.sueltos.length };
}

/**
 * Lo que sale de lo conciliado: las propinas van al pago semanal de su repartidor y la comisión de MiPOS, al Libro en la tienda de su
 * depósito. Si algo falla, se intenta en el próximo cruce: lo conciliado no se pierde.
 */
export async function ponerAlDia(supabase: SupabaseClient, tiendas: readonly TiendaCobros[], cuentas: readonly CuentaCobros[]): Promise<void> {
  const sinRomper = async (que: string, hacer: () => Promise<unknown>) => {
    try {
      await hacer();
    } catch (e) {
      console.error(`[cobros-tiendas] ${que}`, e instanceof Error ? e.message : e);
    }
  };
  await sinRomper("propinas", () => repasarPropinas(supabase, new Map(tiendas.map((t) => [t.id, t.nombre]))));
  await sinRomper("comisión de MiPOS", () => asentarComisionesMipos(supabase, cuentas.filter((c) => c.clave === "mipos").map((c) => c.id), COBROS_DESDE));
}

/** El pedido, la transacción o el comprobante ya es de otra línea: la base no guardó nada. */
export const yaSeUso = (e: unknown) => e instanceof Error && /^COBROS:|duplicate key/.test(e.message);
async function siSigueLibre(guardar: Promise<boolean>): Promise<boolean> {
  try {
    return await guardar;
  } catch (e) {
    if (yaSeUso(e)) return false;
    throw e;
  }
}

async function rpc<T>(supabase: SupabaseClient, funcion: string, datos: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(funcion, datos);
  if (error) throw new Error(/Could not find the function|does not exist/.test(error.message) ? SIN_MIGRACION_COBROS : error.message);
  return data as T;
}

/** De quién es la cuenta y, si es de una sola tienda, quién debe lo que entró de otra. */
function duenas(cuenta: ClaveCuenta, tiendas: readonly TiendaCobros[]): { propias: string[]; deudor: string | null; nombres: Record<string, string> } {
  const propias = tiendas.filter((t) => tiendasDeCuenta(cuenta).includes(t.nombre)).map((t) => t.id);
  return { propias, deudor: propias.length === 1 ? propias[0] : null, nombres: Object.fromEntries(tiendas.map((t) => [t.id, t.nombre])) };
}
function filasDePedidos(pedidos: readonly PedidoCobrado[], tiendas: readonly TiendaCobros[]) {
  const unidadDe = new Map(tiendas.map((t) => [t.nombre, t.id]));
  return pedidos.map((p) => ({ orden_id: p.ordenId, cobro_id: p.cobroId, comprobante_id: p.comprobanteId, numero: p.numero, unidad_id: unidadDe.get(p.tienda)!, esperado: p.esperado, cobrado: p.cobrado, propina: p.propina ?? 0, parcial: p.parcial === true }));
}

/** Suma pedidos a una línea ya conciliada, con la deuda entre tiendas. false: la línea ya no está conciliada. */
export const agregarPedidos = (supabase: SupabaseClient, lineaId: string, cuenta: ClaveCuenta, pedidos: readonly PedidoCobrado[], tiendas: readonly TiendaCobros[], quien: Quien, motivo: string | null) =>
  rpc<boolean>(supabase, "cob_agregar_pedidos", { p_linea: lineaId, p_datos: { ...duenas(cuenta, tiendas), pedidos: filasDePedidos(pedidos, tiendas), motivo_pedido: motivo, por: quien.id, por_nombre: quien.nombre } });

/** Deja la línea conciliada con todo lo suyo, de una vez. false: otra persona la concilió antes. */
export const guardarConciliada = (supabase: SupabaseClient, r: Resultado, cuenta: ClaveCuenta, tiendas: readonly TiendaCobros[], quien: Quien, extra: { ajuste?: number; motivo?: string; auto?: boolean } = {}) =>
  rpc<boolean>(supabase, "cob_guardar_linea", {
    p_linea: r.lineaId,
    p_auto: extra.auto === true,
    p_datos: {
      ...duenas(cuenta, tiendas),
      estado: "conciliado",
      metodo: r.metodo,
      motivo: [r.motivo, extra.motivo].filter(Boolean).join(" · "),
      avisos: r.avisos,
      tienda: r.tienda,
      ajuste: extra.ajuste ?? null,
      cobros: r.cobros,
      comprobantes: r.comprobantes,
      pedidos: filasDePedidos(r.pedidos, tiendas),
      motivo_pedido: extra.motivo ?? null,
      por: quien.id,
      por_nombre: quien.nombre,
    },
  });

/** Una entrada que no es la venta de un pedido. false: otra persona ya la concilió. */
export const guardarOtroIngreso = (supabase: SupabaseClient, lineaId: string, tipo: string, tienda: string, motivo: string, quien: Quien) =>
  rpc<boolean>(supabase, "cob_guardar_linea", { p_linea: lineaId, p_auto: false, p_datos: { estado: "otro_ingreso", motivo, tienda, tipo_ingreso: tipo, por: quien.id, por_nombre: quien.nombre } });

/** Anota qué tienda debe el dinero de otra que entró en una línea. */
export const elegirDeudora = (supabase: SupabaseClient, lineaId: string, cuenta: ClaveCuenta, tiendas: readonly TiendaCobros[], deudor: string, quien: Quien) =>
  rpc(supabase, "cob_deuda_de_linea", { p_linea: lineaId, p_propias: duenas(cuenta, tiendas).propias, p_deudor: deudor, p_nombres: duenas(cuenta, tiendas).nombres, p_por: quien.id, p_nombre: quien.nombre });

export const soltarLinea = (supabase: SupabaseClient, lineaId: string, motivo: string, pagados: string[], quien: Quien) => rpc(supabase, "cob_desconciliar", { p_linea: lineaId, p_motivo: motivo, p_pagados: pagados, p_por: quien.id, p_nombre: quien.nombre });

/** Suelta los pedidos de una sola transacción de Yappy o MiPOS; el depósito sigue conciliado (migración 1264). */
export const soltarCobro = (supabase: SupabaseClient, cobroId: string, cuenta: ClaveCuenta, tiendas: readonly TiendaCobros[], motivo: string, pagados: string[], quien: Quien) =>
  rpc(supabase, "cob_soltar_cobro", { p_cobro: cobroId, p_datos: { ...duenas(cuenta, tiendas), motivo, pagados, por: quien.id, por_nombre: quien.nombre } });
/** Las que alguien desconcilió: el sistema no las cruza otra vez. Sin la migración 1264, ninguna. */
async function noCruzar(supabase: SupabaseClient): Promise<Set<string>> {
  const { data } = await supabase.from("conc_fuentes_cobro").select("id").eq("no_cruzar", true).limit(1000);
  return new Set((data ?? []).map((x) => String(x.id)));
}

/** Con lo que empieza el aviso de una deuda sin dueño (lo escribe `cob_deuda_de_linea`). */
export const AVISO_AJENA = "Elige qué tienda le debe este dinero";

/** «#1, #2 siguen «Pagado» en Shopify», mientras esos pedidos no se vuelvan a cobrar en esa línea. */
const avisoPagados = (numeros: string[]) => (numeros.length ? [`${numeros.slice(0, 20).join(", ")} ${numeros.length === 1 ? "sigue" : "siguen"} «Pagado» en Shopify: allá no se puede quitar`] : []);

// ── La pantalla ──────────────────────────────────────────────────────────────

export type EstadoVista = "conciliado" | "por_revisar" | "otro_ingreso" | "sin_cruzar";

export interface LineaVista {
  id: string;
  cuentaId: string;
  fecha: string;
  monto: number;
  descripcion: string;
  referencia: string | null;
  estado: EstadoVista;
  metodo: string | null;
  motivo: string;
  avisos: string[];
  tienda: string | null;
  ajuste: number | null;
  tipoIngreso: string | null;
  delExcel: boolean;
  por: string | null;
  /** Se puede aceptar la diferencia: ya se sabe de qué comprobante y pedidos es. */
  conPropuesta: boolean;
  comprobantes: string[];
  pedidos: PedidoVista[];
  cobros: number;
  /** La fecha del informe de Servientrega con el que cruzó. */
  informe: string | null;
}
export interface PedidoVista {
  /** El pago: un pedido puede tener varios. */
  id: string;
  ordenId: string;
  numero: string;
  tienda: string;
  unidadId: string;
  mes: string;
  esperado: number;
  cobrado: number;
  /** Lo que pagó de más para el repartidor: no es venta. */
  propina: number;
  /** A quién y en qué semana se le paga. Sin nadie, todavía no se sabe quién lo entregó. */
  propinaPara: string | null;
  propinaSemana: string | null;
  /** «Pago incompleto»: todavía le falta dinero. */
  parcial: boolean;
  /** Lo que falta para completar la venta, con todos sus pagos. */
  falta: number;
  acreditado: boolean;
  error: string | null;
  pagado: boolean;
  /** Solo propuesto: la línea sigue por revisar. */
  propuesto: boolean;
  /** Quién lo puso ahí y, si fue a mano, qué escribió. */
  por: string | null;
  motivo: string | null;
  comprobanteId: string | null;
}
export interface TransaccionVista {
  id: string;
  fuente: "yappy" | "mipos";
  fecha: string;
  hora: string | null;
  referencia: string | null;
  ultimos4: string | null;
  comentario: string | null;
  monto: number;
  lineaId: string | null;
  pedidos: PedidoVista[];
  motivo: string | null;
}
export interface ComprobanteVista {
  id: string;
  origen: Comprobante["origen"];
  estado: Comprobante["estado"];
  error: string | null;
  lectura: Lectura | null;
  esperado: number | null;
  tienda: string | null;
  pedido: string | null;
  pdf: boolean;
  /** El cierre del repartidor del que salió. */
  cierreId: string | null;
}
export interface DatosCobros {
  lineas: LineaVista[];
  transacciones: TransaccionVista[];
  comprobantes: ComprobanteVista[];
  porLeer: number;
  sinLeer: ComprobanteVista[];
  /** Se leyeron, pero su cobro no aparece en el banco ni en los reportes. */
  sinCobro: ComprobanteVista[];
  archivos: { fuente: string; hasta: string; cuantos: number; monto: number }[];
}

const siguienteMes = (mes: string) => `${new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 1)).toISOString().slice(0, 7)}-01`;

export async function cargarCobros(supabase: SupabaseClient, tiendas: readonly TiendaCobros[], cuentas: readonly CuentaCobros[], mes: string): Promise<DatosCobros | { faltaMigracion: true }> {
  const desde = `${mes}-01`;
  const hasta = siguienteMes(mes);
  const nombreDe = new Map(tiendas.map((t) => [t.id, t.nombre]));
  const { error } = await supabase.from("cob_pedidos").select("propina_semana").limit(1);
  if (error) return { faltaMigracion: true };
  const [lineas, cobros, leidos] = await Promise.all([
    traerTodasLasFilas<Fila>((a, b) => supabase.from("conc_lineas").select(COLUMNAS_LINEA).in("cuenta_id", cuentas.map((c) => c.id)).gte("fecha", desde).lt("fecha", hasta).gt("monto", 0).neq("estado", "ignorada").order("fecha", { ascending: false }).order("id").range(a, b)),
    traerTodasLasFilas<Fila>((a, b) => supabase.from("conc_fuentes_cobro").select(COLUMNAS_COBRO).gte("fecha", desde).lt("fecha", hasta).eq("anulada", false).order("fecha", { ascending: false }).order("id").range(a, b)),
    traerTodasLasFilas<Fila>((a, b) => supabase.from("cob_comprobantes").select("id, origen, orden_id, cierre_id, tienda, esperado, estado, error, lectura, intentos, linea_id, creado_en, fuente, ven_ordenes!orden_id(numero, estado_entrega)").order("creado_en", { ascending: false }).order("id").range(a, b)),
  ]);
  const ids = lineas.map((l) => String(l.id));
  // El depósito de una transacción de fin de mes puede ser del mes siguiente: sus pedidos también se leen.
  const deFuera = [...new Set(cobros.filter((c) => c.linea_id && c.fuente !== "servientrega").map((c) => String(c.linea_id)))].filter((id) => !ids.includes(id));
  const [hechas, pedidos, informes] = await Promise.all([
    porTrozos<Fila>(ids, (t) => supabase.from("cob_lineas").select("*").in("linea_id", t).order("linea_id")),
    porTrozos<Fila>([...ids, ...deFuera], (t) => supabase.from("cob_pedidos").select("id, orden_id, linea_id, cobro_id, comprobante_id, numero, unidad_id, esperado, cobrado, propina, propina_para, propina_semana, parcial, motivo, por_nombre, acreditado_en, acreditado_error, pagado_en, ven_ordenes!orden_id(fecha, estado_pago)").in("linea_id", t).order("orden_id").order("id")),
    porTrozos<{ linea_id: string; informe_fecha: string | null }>(ids, (t) => supabase.from("conc_fuentes_cobro").select("linea_id, informe_fecha").eq("fuente", "servientrega").in("linea_id", t).order("id")),
  ]);
  // Lo que falta sale de todos los pagos del pedido, también los de otro mes.
  const propuestosDe = (h: Fila | undefined) => ((h?.propuesta as { pedidos?: PedidoCobrado[] } | null)?.pedidos ?? []).map((p) => p.ordenId);
  const cortos = [...new Set([...pedidos.filter((p) => num(p.cobrado) < num(p.esperado)).map((p) => String(p.orden_id)), ...hechas.flatMap(propuestosDe)])];
  const pagos = await pagosPorPedido(supabase, cortos);
  const informeDe = new Map(informes.map((x) => [x.linea_id, x.informe_fecha?.slice(0, 10) ?? null]));
  const hechaDe = new Map(hechas.map((h) => [String(h.linea_id), h]));
  const pedidosDe = new Map<string, Fila[]>();
  for (const p of pedidos) pedidosDe.set(String(p.linea_id), [...(pedidosDe.get(String(p.linea_id)) ?? []), p]);
  const cobrosDe = new Map<string, number>();
  for (const c of cobros) if (c.linea_id) cobrosDe.set(String(c.linea_id), (cobrosDe.get(String(c.linea_id)) ?? 0) + 1);
  const comprobantesDe = new Map<string, string[]>();
  for (const c of leidos) if (c.linea_id) comprobantesDe.set(String(c.linea_id), [...(comprobantesDe.get(String(c.linea_id)) ?? []), String(c.id)]);
  const laOrden = (p: Fila) => (Array.isArray(p.ven_ordenes) ? p.ven_ordenes[0] : p.ven_ordenes) as { fecha: string; estado_pago: string | null } | null;
  const mesDe = (p: Fila) => String(laOrden(p)?.fecha ?? desde).slice(0, 7);
  const aPedido = (p: Fila): PedidoVista => ({ id: String(p.id), propina: num(p.propina), propinaPara: txt(p.propina_para), propinaSemana: txt(p.propina_semana)?.slice(0, 10) ?? null, parcial: p.parcial === true, falta: pagos.has(String(p.orden_id)) ? faltaDelPedido(num(p.esperado), pagos.get(String(p.orden_id))!.suma) : 0, ordenId: String(p.orden_id), numero: String(p.numero), tienda: nombreDe.get(String(p.unidad_id)) ?? "", unidadId: String(p.unidad_id), mes: mesDe(p), esperado: num(p.esperado), cobrado: num(p.cobrado), acreditado: !!p.acreditado_en, error: txt(p.acreditado_error), pagado: !!p.pagado_en || /^paid$/i.test(laOrden(p)?.estado_pago ?? ""), propuesto: false, por: txt(p.por_nombre), motivo: txt(p.motivo), comprobanteId: txt(p.comprobante_id) });
  const usados = new Set<string>();
  const vista = lineas.map((l): LineaVista => {
    const id = String(l.id);
    const h = hechaDe.get(id);
    const propuesta = (h?.propuesta as { comprobantes?: string[]; pedidos?: PedidoCobrado[] } | null) ?? null;
    const comprobantes = [...new Set([...(comprobantesDe.get(id) ?? []), ...(propuesta?.comprobantes ?? [])])];
    for (const c of comprobantes) usados.add(c);
    const propios = (pedidosDe.get(id) ?? []).map(aPedido);
    const propuestos = propios.length ? [] : (propuesta?.pedidos ?? []).map((p): PedidoVista => ({ id: `${p.ordenId}:${p.cobroId ?? ""}`, propina: p.propina ?? 0, propinaPara: null, propinaSemana: null, parcial: p.parcial === true, falta: pagos.has(p.ordenId) ? faltaDelPedido(p.esperado, pagos.get(p.ordenId)!.suma) : p.esperado, ordenId: p.ordenId, numero: p.numero, tienda: p.tienda, unidadId: tiendas.find((t) => t.nombre === p.tienda)?.id ?? "", mes, esperado: p.esperado, cobrado: p.cobrado, acreditado: false, error: null, pagado: false, propuesto: true, por: null, motivo: null, comprobanteId: p.comprobanteId }));
    return {
      id,
      cuentaId: String(l.cuenta_id),
      fecha: String(l.fecha).slice(0, 10),
      monto: num(l.monto),
      descripcion: String(l.descripcion ?? ""),
      referencia: txt(l.referencia),
      estado: h ? (h.estado as EstadoVista) : l.estado === "conciliada" ? "conciliado" : "sin_cruzar",
      metodo: txt(h?.metodo),
      motivo: h ? String(h.motivo ?? "") : l.estado === "conciliada" ? "Se concilió en la pestaña Conciliación" : "Todavía no se ha cruzado",
      avisos: [...((h?.avisos as string[] | null) ?? []).filter(Boolean), ...avisoPagados((h?.siguen_pagados as string[] | null) ?? [])],
      tienda: txt(h?.tienda),
      ajuste: h?.ajuste === null || h?.ajuste === undefined ? null : num(h.ajuste),
      tipoIngreso: txt(h?.tipo_ingreso),
      delExcel: h?.del_excel === true,
      por: txt(h?.por_nombre),
      conPropuesta: !!propuesta?.pedidos?.length,
      comprobantes,
      pedidos: [...propios, ...propuestos],
      cobros: cobrosDe.get(id) ?? 0,
      informe: informeDe.get(id) ?? null,
    };
  });
  for (const p of pedidos) if (p.comprobante_id) usados.add(String(p.comprobante_id));
  const pedidosDeCobro = new Map<string, PedidoVista[]>();
  for (const p of pedidos) if (p.cobro_id) pedidosDeCobro.set(String(p.cobro_id), [...(pedidosDeCobro.get(String(p.cobro_id)) ?? []), aPedido(p)]);
  const aVista = (c: Fila): ComprobanteVista => ({ id: String(c.id), origen: c.origen as Comprobante["origen"], estado: c.estado as Comprobante["estado"], error: txt(c.error), lectura: (c.lectura as Lectura | null) ?? null, esperado: c.esperado === null ? null : num(c.esperado), tienda: txt(c.tienda), cierreId: txt(c.cierre_id), pedido: ordenDe(c) ? sinAlmohadilla(ordenDe(c)!.numero) : null, pdf: /\.pdf(\?|$)/i.test((c.fuente as { url?: string; ref?: string } | null)?.url ?? (c.fuente as { ref?: string } | null)?.ref ?? "") });
  const ordenDe = (c: Fila) => (Array.isArray(c.ven_ordenes) ? c.ven_ordenes[0] : c.ven_ordenes) as { numero: string; estado_entrega: string | null } | null;
  const haceTres = new Date(Date.now() - 3 * 86_400_000).toISOString();
  const archivos = new Map<string, { hasta: string; cuantos: number; monto: number }>();
  for (const c of cobros) {
    const k = String(c.fuente);
    const a = archivos.get(k) ?? { hasta: "", cuantos: 0, monto: 0 };
    archivos.set(k, { hasta: a.hasta > String(c.fecha) ? a.hasta : String(c.fecha), cuantos: a.cuantos + 1, monto: a.monto + num(c.monto_bruto) });
  }
  return {
    lineas: vista,
    transacciones: cobros
      .filter((c) => c.fuente !== "servientrega")
      .map((c) => ({ id: String(c.id), fuente: c.fuente as "yappy" | "mipos", fecha: String(c.fecha).slice(0, 10), hora: txt(c.hora), referencia: txt(c.referencia), ultimos4: txt(c.ultimos4), comentario: txt(c.comentario), monto: num(c.monto_bruto), lineaId: txt(c.linea_id), pedidos: pedidosDeCobro.get(String(c.id)) ?? [], motivo: txt(c.cruce_motivo) })),
    comprobantes: leidos.filter((c) => usados.has(String(c.id))).map(aVista),
    porLeer: leidos.filter((c) => c.estado === "pendiente" || (c.estado === "error" && num(c.intentos) < 2)).length,
    sinLeer: leidos.filter((c) => c.estado === "error" && num(c.intentos) >= 2 && !c.linea_id).slice(0, 200).map(aVista),
    sinCobro: leidos.filter((c) => c.estado === "leido" && !c.linea_id && !usados.has(String(c.id)) && String(c.creado_en) < haceTres).slice(0, 200).map(aVista),
    archivos: [...archivos].map(([fuente, a]) => ({ fuente, ...a })),
  };
}

// ── Resumen de ingresos ──────────────────────────────────────────────────────

/** Lo conciliado de un mes por tienda, al lado de lo que da la Reportería. No va al libro. */
export async function cargarResumenIngresos(supabase: SupabaseClient, tiendas: readonly TiendaCobros[], cuentas: readonly CuentaCobros[], mes: string): Promise<ResumenIngresos | { faltaMigracion: true }> {
  const desde = `${mes}-01`;
  const hasta = siguienteMes(mes);
  const { error } = await supabase.from("cob_pedidos").select("propina_semana").limit(1);
  if (error) return { faltaMigracion: true };
  const nombreDe = new Map(tiendas.map((t) => [t.id, t.nombre]));
  const [lineas, acreditadas] = await Promise.all([
    traerTodasLasFilas<Fila>((a, b) => supabase.from("conc_lineas").select("id, monto").in("cuenta_id", cuentas.map((c) => c.id)).gte("fecha", desde).lt("fecha", hasta).gt("monto", 0).order("id").range(a, b)),
    traerTodasLasFilas<Fila>((a, b) => supabase.from("ven_ordenes").select("id, unidad_id, total, estado_entrega").in("unidad_id", tiendas.map((t) => t.id)).gte("acreditado_en", desde).lt("acreditado_en", hasta).neq("estado_entrega", "cancelada").order("id").range(a, b)),
  ]);
  const ids = lineas.map((l) => String(l.id));
  const [hechas, pedidos] = await Promise.all([
    porTrozos<Fila>(ids, (t) => supabase.from("cob_lineas").select("linea_id, estado, metodo, tienda, tipo_ingreso").in("linea_id", t).in("estado", ["conciliado", "otro_ingreso"]).order("linea_id")),
    porTrozos<Fila>(ids, (t) => supabase.from("cob_pedidos").select("orden_id, linea_id, unidad_id, cobrado, propina").in("linea_id", t).order("orden_id").order("id")),
  ]);
  const montoDe = new Map(lineas.map((l) => [String(l.id), num(l.monto)]));
  const metodoDe = new Map(hechas.map((h) => [String(h.linea_id), h.metodo as Metodo | null]));
  return resumirIngresos(
    tiendas.map((t) => t.nombre),
    pedidos.map((p) => ({ tienda: nombreDe.get(String(p.unidad_id)) ?? "", metodo: metodoDe.get(String(p.linea_id)) ?? null, cobrado: num(p.cobrado), propina: num(p.propina), orden: String(p.orden_id) })),
    hechas.map((h) => ({ estado: h.estado as "conciliado" | "otro_ingreso", monto: montoDe.get(String(h.linea_id)) ?? 0, tienda: txt(h.tienda), tipoIngreso: txt(h.tipo_ingreso) })),
    acreditadas.map((o) => ({ tienda: nombreDe.get(String(o.unidad_id)) ?? "", total: num(o.total), entregado: o.estado_entrega === "entregada" })),
  );
}
