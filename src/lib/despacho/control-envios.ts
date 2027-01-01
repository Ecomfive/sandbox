// Envíos Delivery › Control de envíos (25 nov 2026, pedido de Hernán y Yiletsi; prototipo aprobado https://claude.ai/artifact/8mbjcbJGELtkGhvmpSdKhX).
// Lo que se le paga a cada delivery en la semana, con las tarifas de cada delivery (migración 0366): la entrega y el fallido con evidencia (alguna foto)
// a la tarifa de entrega ($3.65; Deimibel $5.00), el cambio, el complemento y el retiro a la tarifa de cambio ($2.00; Deimibel $2.50). Los pospuestos
// y los fallidos sin foto no se pagan; solo cuentan los pedidos cerrados. La semana va de jueves a miércoles y se paga el jueves siguiente. ClickSi le
// paga aparte (es otra empresa): se muestra, pero no entra en el total de Oceans ni en su recibo. Las propinas y los ajustes los anota Yiletsi y se
// suman al total de Oceans. Reglas puras, sin base ni React; con prueba.
// 28 dic 2026 (pedido de María José, con la hoja GESTION DELIVERY II): fuera de ruta a su tarifa ($4.00; Deimibel $5.00), la entrega compartida
// («3263 / 46135», un viaje con dos o tres pedidos) reparte la tarifa de entrega entre sus pedidos y tiendas, y las propinas anotadas en Envíos Delivery
// («$2 PROPINA», etiqueta PROPINAS) se suman solas. Con esto la semana del 17 al 23 de diciembre da lo mismo que la hoja en Aníbal (23/12: $56.76 y $29.20).

import { formaNormal, nombreRepartidor, sumarDias } from "./panel-repartidor";
import { repartirEnCentavos } from "./entrega-parcial";
import { tituloFicha } from "./fichas-cuenta";

/** El jueves en que empieza la semana de pago de un día (AAAA-MM-DD). */
export function inicioSemanaPago(dia: string): string {
  const d = new Date(`${dia}T12:00:00Z`).getUTCDay(); // 0 domingo … 4 jueves
  return sumarDias(dia, -((d + 3) % 7));
}

/** El miércoles en que termina la semana que empieza `jueves`. */
export const finSemanaPago = (jueves: string) => sumarDias(jueves, 6);

/** El día que cae `n` días después (para mover semanas de pago). */
export const sumarDiasPago = sumarDias;

/** La fecha de pago: el jueves siguiente al cierre. */
export const fechaPagoDe = (jueves: string) => sumarDias(jueves, 7);

/** «19/11» de un día AAAA-MM-DD. */
export const diaCorto = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

const DIAS_CORTOS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
/** «Jue 19/11» de un día AAAA-MM-DD. */
export const diaConNombre = (iso: string) => `${DIAS_CORTOS[new Date(`${iso}T12:00:00Z`).getUTCDay()]} ${diaCorto(iso)}`;

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
/** «del 19 al 25 de noviembre de 2026» (o «del 26 de noviembre al 2 de diciembre de 2026»). */
export function semanaEnLetras(jueves: string): string {
  const fin = finSemanaPago(jueves);
  const [a1, m1, d1] = jueves.split("-").map(Number);
  const [a2, m2, d2] = fin.split("-").map(Number);
  if (a1 !== a2) return `del ${d1} de ${MESES[m1 - 1]} de ${a1} al ${d2} de ${MESES[m2 - 1]} de ${a2}`;
  if (m1 !== m2) return `del ${d1} de ${MESES[m1 - 1]} al ${d2} de ${MESES[m2 - 1]} de ${a2}`;
  return `del ${d1} al ${d2} de ${MESES[m2 - 1]} de ${a2}`;
}

/** Las tiendas que paga Oceans, en el orden del recibo; ClickSi va aparte. */
export const TIENDAS_OCEANS = ["OFERFY", "KENKU", "NUVO"] as const;
/** Las que salen siempre en el control. En otro espacio, sus tiendas (las de arriba son las del Espacio 1). */
export const tiendasDelControl = (l: { principal: boolean; tiendas: string[] }): readonly string[] => (l.principal ? TIENDAS_OCEANS : l.tiendas);
export const esClickSi = (tienda: string | null | undefined) => (tienda ?? "").trim().toUpperCase() === "CLICKSI";

/** «OFERFY» → «Oferfy». */
export const nombreTienda = (t: string) => (t === "CLICKSI" ? "ClickSi" : t.charAt(0) + t.slice(1).toLowerCase());

export interface Tarifas {
  /** La entrega y el fallido con evidencia. */
  entrega: number;
  /** El cambio, el complemento y el retiro. */
  cambio: number;
  /** La entrega fuera de ruta (28 dic 2026, pedido de María José: $4.00; Deimibel $5.00; migración 1245). */
  fueraRuta: number;
}
export const TARIFAS_BASE: Tarifas = { entrega: 3.65, cambio: 2, fueraRuta: 4 };

/** La tarifa fuera de ruta de un delivery sin ella guardada (sin la migración 1245): $4.00, o la de entrega si es más alta (Deimibel, $5.00). */
export const fueraRutaPorDefecto = (entrega: number) => Math.max(TARIFAS_BASE.fueraRuta, entrega);

/** El repartidor de prueba (migración 0363): sale en el control, pero no suma en los totales. */
export const COURIER_PRUEBA = "USUARIO DE PRUEBA";

export interface FilaEnvio {
  courier: string | null;
  tienda: string | null;
  estado: string | null;
  formaPago: string | null;
  comprobantes: number;
  dia: string;
  /** La columna «Cambio / retiro / turno» de Envíos Delivery: FUERA DE RUTA o PROPINAS cuentan. */
  turno?: string | null;
  comentario?: string | null;
  /** Una entrega compartida («3263 / 46135», un solo viaje): la tienda de cada pedido. Con uno solo, vacío. */
  partes?: (string | null)[];
  itemId?: string;
  numero?: string | null;
  /**
   * La revisión de un fallido (28 dic 2026, pedido de María José; migración 1245): se paga solo con evidencia y aprobado por Despacho. null = por
   * aprobar. Sin dar (undefined: reportería, o sin la migración), como antes: con evidencia se paga.
   */
  revision?: RevisionFallido | null;
  motivoRevision?: string | null;
  revisadoPor?: string | null;
}

export type RevisionFallido = "aprobado" | "rechazado";
export const esRevisionFallido = (v: unknown): v is RevisionFallido => v === "aprobado" || v === "rechazado";

/** Un fallido con evidencia, para aprobarlo o no en Control de envíos. */
export interface FallidoRevision {
  itemId: string;
  dia: string;
  numero: string | null;
  tienda: string | null;
  comentario: string | null;
  fotos: number;
  revision: RevisionFallido | null;
  motivo: string | null;
  por: string | null;
}

export interface Ajuste {
  /** Propina (suma) o ajuste (reconocimiento, préstamo, pago retenido: con signo). */
  tipo: "propina" | "ajuste";
  monto: number;
  motivo: string;
  /** La tienda que lo paga, «OFERFY» (31 dic 2026, pedido de María José): suma dentro de ella. Los de antes no la tienen y salen aparte. */
  tienda?: string;
  /** De dónde salió, si la puso el sistema: el pago del banco con esa propina (31 dic 2026). Con ella se quita si se desconcilia. */
  clave?: string;
}

/** Lo que suma o resta de más una tienda: ya va dentro de `porTienda` (o de ClickSi). */
export interface ExtraTienda {
  propinas: number;
  ajustes: number;
}

/** Lo de una ficha de un delivery que lleva varias (Deimibel: Ciudad y Zona 5): el pago es uno solo, esto es su detalle. Sin los ajustes de la semana. */
export interface FichaControl extends Pick<ResumenDelivery, "asignados" | "entregados" | "compartidas" | "fueraRuta" | "cambios" | "retiros" | "fallidos" | "porTienda" | "extras" | "clicksi" | "dias" | "lineas"> {
  courier: string;
  titulo: string;
  /** Todo lo de la ficha: Oceans + ClickSi. */
  total: number;
}

export interface DeliveryControl {
  id: string;
  nombre: string;
  couriers: string[];
  tarifas: Tarifas;
}

export type Concepto = "entrega" | "compartida" | "fuera_ruta" | "fallido" | "cambio" | "retiro";

export interface DiaControl {
  dia: string;
  asignados: number;
  entregados: number;
  /** Pedidos de entregas compartidas (cada pedido, no cada viaje). */
  compartidas: number;
  fueraRuta: number;
  cambios: number;
  fallidos: number;
  retiros: number;
  /** Las propinas anotadas en Envíos Delivery ese día. */
  propinas: number;
  /** Lo del día: envíos + propinas (como la hoja de Despacho). */
  pago: number;
}

export interface ResumenDelivery {
  deliveryId: string | null;
  nombre: string;
  couriers: string[];
  tarifas: Tarifas;
  prueba: boolean;
  asignados: number;
  /** Entregas sencillas (sin compartidas, fuera de ruta, cambios, complementos ni retiros). */
  entregados: number;
  /** Pedidos de entregas compartidas (un viaje con dos o tres pedidos: la tarifa de entrega se reparte entre ellos). */
  compartidas: number;
  /** Entregas fuera de ruta. */
  fueraRuta: number;
  /** Cambios y complementos entregados. */
  cambios: number;
  retiros: number;
  /** Fallidos con evidencia y aprobados (los que se pagan). */
  fallidos: number;
  fallidosSinEvidencia: number;
  /** Fallidos con evidencia que Despacho todavía no aprueba ni rechaza: la semana no se cierra con ellos. */
  fallidosPorAprobar: number;
  fallidosRechazados: number;
  /** Los fallidos con evidencia de la semana, con su revisión. */
  fallidosLista: FallidoRevision[];
  pospuestos: number;
  enRuta: number;
  /** Lo que paga Oceans por tienda (sin ClickSi), con las propinas y los ajustes de cada una adentro (31 dic 2026; en lo mandado antes, aparte). */
  porTienda: Record<string, number>;
  /** De eso, las propinas y los ajustes de cada tienda (ClickSi incluida). Sin este campo, el detalle es de antes del 31 dic 2026. */
  extras?: Record<string, ExtraTienda>;
  /** Las propinas y los ajustes que no dicen su tienda: van aparte, y los paga Oceans. */
  sinTienda?: number;
  /** Con dos fichas o más en la semana, el detalle de cada una. */
  fichas?: FichaControl[];
  clicksi: number;
  /** Todas las propinas de Oceans: las de Envíos Delivery («$2 PROPINA») + las que anota Yiletsi. */
  propinas: number;
  /** Las propinas que salen de Envíos Delivery (comentario «$2 PROPINA»); ya van dentro de `propinas` (o de ClickSi, si el pedido es de ClickSi). */
  propinasMonday: number;
  /** Pedidos con la etiqueta PROPINAS sin un monto en el comentario: no se pueden pagar solos (Por revisar). */
  propinasSinMonto: number;
  ajustes: number;
  /** Lo que paga Oceans: sus tiendas + propinas + ajustes. */
  totalOceans: number;
  dias: DiaControl[];
  /** «Cómo se calcula»: cada concepto con su cantidad, tarifa y total (de todas las tiendas, ClickSi incluida). */
  lineas: { concepto: Concepto; texto: string; cantidad: number; tarifa: number; total: number }[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Las propinas y los ajustes que van aparte de las tiendas: los que no dicen la suya, o todos en lo mandado antes del 31 dic 2026. */
export const sinTiendaDe = (r: Pick<ResumenDelivery, "propinas" | "ajustes" | "extras" | "sinTienda">): number => (r.extras ? (r.sinTienda ?? 0) : r2(r.propinas + r.ajustes));

/** «incluye $2.00 de propinas y −$12.00 de ajustes»; vacío si la tienda no tiene nada de más. */
export function textoExtras(e: ExtraTienda | undefined): string {
  const m = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const partes = [e?.propinas ? `${m(e.propinas)} de propinas` : "", e?.ajustes ? `${m(e.ajustes)} de ajustes` : ""].filter(Boolean);
  return partes.length ? `incluye ${partes.join(" y ")}` : "";
}

/** Si el pedido fue fuera de ruta: la etiqueta FUERA DE RUTA o el comentario («Fuera de ruta brisas norte»). */
export function esFueraDeRuta(f: Pick<FilaEnvio, "turno" | "comentario">): boolean {
  return /FUERA\s+DE\s+RUTA/i.test(f.turno ?? "") || /FUERA\s+DE\s+RUTA/i.test(f.comentario ?? "");
}

/**
 * La propina de un pedido entregado, de su comentario en Envíos Delivery: «$2 PROPINA», «$2.51 PROPINAa», «PROPINA $3» (así la anotan hoy en Monday,
 * con la etiqueta PROPINAS). 0 si no tiene; null si tiene la etiqueta PROPINAS pero no se lee el monto.
 */
export function propinaDeFila(f: Pick<FilaEnvio, "estado" | "turno" | "comentario">): number | null {
  if ((f.estado ?? "").trim().toUpperCase() !== "ENTREGADO") return 0;
  const t = f.comentario ?? "";
  const m = t.match(/\$\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*PROPIN/i) ?? t.match(/PROPIN\w*\s*(?:DE\s*)?\$\s*(\d{1,3}(?:[.,]\d{1,2})?)/i);
  if (m) {
    const n = Number(m[1].replace(",", "."));
    if (Number.isFinite(n) && n > 0 && n <= 100) return r2(n);
  }
  return /PROPINA/i.test(f.turno ?? "") ? null : 0;
}

/** Qué se le paga por un pedido, o null si no se paga (no cerrado, pospuesto o fallido sin evidencia). */
export function conceptoDeFila(f: Pick<FilaEnvio, "estado" | "formaPago" | "comprobantes"> & Partial<Pick<FilaEnvio, "turno" | "comentario" | "partes" | "revision">>): Concepto | null {
  const e = (f.estado ?? "").trim().toUpperCase();
  // Un fallido: con evidencia y, si se revisa (Control de envíos), aprobado.
  if (e === "FALLIDO") return f.comprobantes > 0 && (f.revision === undefined || f.revision === "aprobado") ? "fallido" : null;
  if (e !== "ENTREGADO") return null;
  const forma = formaNormal(f.formaPago);
  if (forma.includes("RETIRO")) return "retiro";
  if (forma.includes("CAMBIO") || forma.includes("COMPLEMENTO")) return "cambio";
  if ((f.partes?.length ?? 0) >= 2) return "compartida";
  if (esFueraDeRuta(f)) return "fuera_ruta";
  return "entrega";
}

/** La tarifa de un concepto; la de una compartida es la de cada pedido de un viaje con dos ($3.65 / 2 = $1.83; con tres, `tarifaCompartida`). */
export const tarifaDe = (c: Concepto, t: Tarifas) =>
  c === "cambio" || c === "retiro" ? t.cambio : c === "fuera_ruta" ? (t.fueraRuta ?? fueraRutaPorDefecto(t.entrega)) : c === "compartida" ? tarifaCompartida(t, 2) : t.entrega;

/** Lo de cada pedido de una entrega compartida: la tarifa de entrega repartida entre los pedidos (2 → $1.83, 3 → $1.22; Deimibel $2.50 y $1.67). */
export const tarifaCompartida = (t: Tarifas, pedidos: number) => r2(t.entrega / Math.max(1, pedidos));

const TEXTOS: Record<Concepto, [string, string]> = {
  entrega: ["entrega", "entregas"],
  compartida: ["pedido de entrega compartida", "pedidos de entregas compartidas"],
  fuera_ruta: ["entrega fuera de ruta", "entregas fuera de ruta"],
  fallido: ["fallido con evidencia", "fallidos con evidencia"],
  cambio: ["cambio o complemento", "cambios y complementos"],
  retiro: ["retiro", "retiros"],
};
const ORDEN: Concepto[] = ["entrega", "compartida", "fuera_ruta", "fallido", "cambio", "retiro"];

/** Una línea de «Cómo se calcula» en palabras: «12 entregas × $3.65»; la compartida lleva la tarifa repartida, que cambia con dos o tres pedidos. */
export function textoLinea(l: { concepto: Concepto; texto: string; cantidad: number; tarifa: number }): string {
  const m = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return l.concepto === "compartida" ? `${l.cantidad} ${l.texto} (la tarifa de entrega repartida entre los pedidos)` : `${l.cantidad} ${l.texto} × ${m(l.tarifa)}`;
}

const tiendaClave = (t: string | null | undefined) => (t ?? "").trim().toUpperCase() || "SIN TIENDA";

/**
 * El control de la semana: un renglón por delivery (sus tableros juntos) y uno por cada nombre de Envíos Delivery que no es de ningún delivery
 * registrado (con las tarifas de siempre), para que nada quede sin pagar. `ajustesDe` da las propinas y ajustes de cada delivery (por id).
 * Una entrega compartida reparte la tarifa de entrega entre sus pedidos y cada parte va a la tienda de su pedido (28 dic 2026, pedido de María José).
 * Las propinas anotadas en Envíos Delivery se suman solas a la tienda del pedido (las de ClickSi, a ClickSi).
 */
export function resumenSemana(filas: FilaEnvio[], deliverys: DeliveryControl[], ajustesDe: (id: string) => Ajuste[] = () => []): ResumenDelivery[] {
  const deQuien = new Map<string, DeliveryControl>();
  for (const d of deliverys) for (const c of d.couriers) deQuien.set(nombreRepartidor(c), d);
  type Trabajo = ResumenDelivery & { _dias: Map<string, DiaControl>; _cuenta: Record<Concepto, number>; _monto: Record<Concepto, number>; _extras: Map<string, ExtraTienda>; _filas: Map<string, FilaEnvio[]> };
  const res = new Map<string, Trabajo>();
  const nuevo = (d: DeliveryControl | undefined, courier: string): Trabajo => {
    const limpio = courier.replace(/\s+/g, " ").trim();
    const couriers = d?.couriers ?? [limpio];
    const cero = (): Record<Concepto, number> => ({ entrega: 0, compartida: 0, fuera_ruta: 0, fallido: 0, cambio: 0, retiro: 0 });
    return {
      deliveryId: d?.id ?? null,
      nombre: d?.nombre ?? limpio,
      couriers,
      tarifas: d?.tarifas ?? TARIFAS_BASE,
      prueba: couriers.some((c) => nombreRepartidor(c) === COURIER_PRUEBA),
      asignados: 0,
      entregados: 0,
      compartidas: 0,
      fueraRuta: 0,
      cambios: 0,
      retiros: 0,
      fallidos: 0,
      fallidosSinEvidencia: 0,
      fallidosPorAprobar: 0,
      fallidosRechazados: 0,
      fallidosLista: [],
      pospuestos: 0,
      enRuta: 0,
      porTienda: {},
      clicksi: 0,
      propinas: 0,
      propinasMonday: 0,
      propinasSinMonto: 0,
      ajustes: 0,
      totalOceans: 0,
      dias: [],
      lineas: [],
      _dias: new Map(),
      _cuenta: cero(),
      _monto: cero(),
      _extras: new Map(),
      _filas: new Map(),
    };
  };
  // Los deliverys registrados salen aunque no tengan pedidos en la semana (para anotarles propinas o ajustes).
  for (const d of deliverys) res.set(`d:${d.id}`, nuevo(d, d.nombre));
  for (const f of filas) {
    const clave = nombreRepartidor(f.courier);
    if (!clave) continue;
    const d = deQuien.get(clave);
    const k = d ? `d:${d.id}` : `c:${clave}`;
    let r = res.get(k);
    if (!r) {
      r = nuevo(d, f.courier ?? clave);
      res.set(k, r);
    }
    r._filas.set(clave, [...(r._filas.get(clave) ?? []), f]);
    const e = (f.estado ?? "").trim().toUpperCase();
    const dia = r._dias.get(f.dia) ?? { dia: f.dia, asignados: 0, entregados: 0, compartidas: 0, fueraRuta: 0, cambios: 0, fallidos: 0, retiros: 0, propinas: 0, pago: 0 };
    r._dias.set(f.dia, dia);
    r.asignados++;
    dia.asignados++;
    if (e === "POSPUESTO") r.pospuestos++;
    else if (e === "FALLIDO" && f.comprobantes === 0) r.fallidosSinEvidencia++;
    else if (e !== "ENTREGADO" && e !== "FALLIDO" && e !== "DESINTEGRADO") r.enRuta++;
    if (e === "FALLIDO" && f.comprobantes > 0 && f.revision !== undefined) {
      if (f.revision === null) r.fallidosPorAprobar++;
      else if (f.revision === "rechazado") r.fallidosRechazados++;
      r.fallidosLista.push({
        itemId: f.itemId ?? "",
        dia: f.dia,
        numero: f.numero ?? null,
        tienda: f.tienda,
        comentario: f.comentario ?? null,
        fotos: f.comprobantes,
        revision: f.revision,
        motivo: f.motivoRevision ?? null,
        por: f.revisadoPor ?? null,
      });
    }
    const sumar = (tienda: string | null | undefined, monto: number) => {
      if (esClickSi(tienda)) r.clicksi += monto;
      else r.porTienda[tiendaClave(tienda)] = (r.porTienda[tiendaClave(tienda)] ?? 0) + monto;
    };
    const propina = propinaDeFila(f);
    if (propina === null) r.propinasSinMonto++;
    else if (propina > 0) {
      r.propinasMonday += propina;
      dia.propinas += propina;
      dia.pago += propina;
      sumar(f.tienda, propina);
      anotarExtra(r._extras, tiendaClave(f.tienda), "propinas", propina);
    }
    const c = conceptoDeFila(f);
    if (!c) continue;
    if (c === "compartida") {
      // Al centavo (29 dic 2026, María José): $3.65 entre dos = $1.83 y $1.82; al delivery se le paga $3.65, no $3.66. Solo entre los pedidos de la
      // fila: los que no se quedó el cliente ya pasaron a su propia fila (entrega en parte, migración 1252) y pagan $0.00.
      const partes = f.partes ?? [];
      const montos = repartirEnCentavos(r.tarifas.entrega, partes.length);
      partes.forEach((t, i) => sumar(t ?? f.tienda, montos[i]));
      r._cuenta.compartida += partes.length;
      r._monto.compartida += r.tarifas.entrega;
      r.compartidas += partes.length;
      dia.compartidas += partes.length;
      dia.pago += r.tarifas.entrega;
      continue;
    }
    // Un fallido de un envío con varios pedidos (aprobado): se divide entre todos los que llevaba, porque nadie entregó.
    if (c === "fallido" && (f.partes?.length ?? 0) >= 2) {
      const tarifa = tarifaDe(c, r.tarifas);
      const montos = repartirEnCentavos(tarifa, f.partes!.length);
      f.partes!.forEach((t, i) => sumar(t ?? f.tienda, montos[i]));
      r._cuenta.fallido++;
      r._monto.fallido += tarifa;
      r.fallidos++;
      dia.fallidos++;
      dia.pago += tarifa;
      continue;
    }
    const tarifa = tarifaDe(c, r.tarifas);
    r._cuenta[c]++;
    r._monto[c] += tarifa;
    if (c === "entrega") {
      r.entregados++;
      dia.entregados++;
    } else if (c === "fuera_ruta") {
      r.fueraRuta++;
      dia.fueraRuta++;
    } else if (c === "cambio") {
      r.cambios++;
      dia.cambios++;
    } else if (c === "retiro") {
      r.retiros++;
      dia.retiros++;
    } else {
      r.fallidos++;
      dia.fallidos++;
    }
    dia.pago += tarifa;
    sumar(f.tienda, tarifa);
  }
  return [...res.values()]
    .map(({ _dias, _cuenta, _monto, _extras, _filas, ...r }) => {
      // Cada propina y cada ajuste suma dentro de su tienda (31 dic 2026, pedido de María José); los de antes, sin tienda, van aparte.
      let sinTienda = 0;
      let propinas = 0;
      let ajustes = 0;
      for (const [t, x] of _extras) if (!esClickSi(t)) propinas += x.propinas;
      for (const a of r.deliveryId ? ajustesDe(r.deliveryId) : []) {
        const monto = Number(a.monto) || 0;
        const clicksi = esClickSi(a.tienda);
        if (a.tienda) {
          anotarExtra(_extras, tiendaClave(a.tienda), a.tipo === "propina" ? "propinas" : "ajustes", monto);
          if (clicksi) r.clicksi += monto;
          else r.porTienda[tiendaClave(a.tienda)] = (r.porTienda[tiendaClave(a.tienda)] ?? 0) + monto;
        } else sinTienda += monto;
        if (clicksi) continue;
        if (a.tipo === "propina") propinas += monto;
        else ajustes += monto;
      }
      propinas = r2(propinas);
      ajustes = r2(ajustes);
      sinTienda = r2(sinTienda);
      const conFilas = r.couriers.filter((c) => _filas.has(nombreRepartidor(c)));
      const porTienda = Object.fromEntries(Object.entries(r.porTienda).map(([k, v]) => [k, r2(v)]));
      return {
        ...r,
        porTienda,
        extras: Object.fromEntries([..._extras].map(([t, x]) => [t, { propinas: r2(x.propinas), ajustes: r2(x.ajustes) }])),
        sinTienda,
        fichas: conFilas.length > 1 ? conFilas.map((c) => fichaControl(c, r, _filas.get(nombreRepartidor(c))!)) : [],
        clicksi: r2(r.clicksi),
        propinas,
        propinasMonday: r2(r.propinasMonday),
        ajustes,
        totalOceans: r2(Object.values(porTienda).reduce((s, v) => s + v, 0) + sinTienda),
        dias: [..._dias.values()].map((d) => ({ ...d, propinas: r2(d.propinas), pago: r2(d.pago) })).sort((a, b) => a.dia.localeCompare(b.dia)),
        // Las compartidas y las fuera de ruta salen solo si las hubo (los recibos de antes no las tenían).
        lineas: ORDEN.filter((c) => _cuenta[c] > 0 || (c !== "compartida" && c !== "fuera_ruta")).map((c) => {
          const cantidad = _cuenta[c];
          return { concepto: c, texto: TEXTOS[c][cantidad === 1 ? 0 : 1], cantidad, tarifa: tarifaDe(c, r.tarifas), total: r2(_monto[c]) };
        }),
      };
    })
    .sort((a, b) => Number(a.prueba) - Number(b.prueba) || b.totalOceans + b.clicksi - (a.totalOceans + a.clicksi) || a.nombre.localeCompare(b.nombre));
}

function anotarExtra(extras: Map<string, ExtraTienda>, tienda: string, que: keyof ExtraTienda, monto: number) {
  const x = extras.get(tienda) ?? { propinas: 0, ajustes: 0 };
  x[que] += monto;
  extras.set(tienda, x);
}

/** El detalle de una ficha: el mismo cálculo, solo con sus pedidos. */
function fichaControl(courier: string, d: Pick<ResumenDelivery, "nombre" | "tarifas" | "couriers">, filas: FilaEnvio[]): FichaControl {
  const [r] = resumenSemana(filas, [{ id: "ficha", nombre: d.nombre, couriers: [courier], tarifas: d.tarifas }]);
  const { asignados, entregados, compartidas, fueraRuta, cambios, retiros, fallidos, porTienda, extras, clicksi, dias, lineas } = r;
  return { courier, titulo: tituloFicha(courier, d.couriers), asignados, entregados, compartidas, fueraRuta, cambios, retiros, fallidos, porTienda, extras, clicksi, dias, lineas, total: r2(r.totalOceans + clicksi) };
}

/** Los totales de la semana, sin el repartidor de prueba. */
export function totalesSemana(rs: ResumenDelivery[]) {
  const t = { entregados: 0, compartidas: 0, fueraRuta: 0, cambios: 0, retiros: 0, fallidos: 0, porTienda: {} as Record<string, number>, sinTienda: 0, totalOceans: 0, clicksi: 0 };
  for (const r of rs) {
    if (r.prueba) continue;
    t.entregados += r.entregados;
    t.compartidas += r.compartidas ?? 0;
    t.fueraRuta += r.fueraRuta ?? 0;
    t.cambios += r.cambios;
    t.retiros += r.retiros;
    t.fallidos += r.fallidos;
    for (const [k, v] of Object.entries(r.porTienda)) t.porTienda[k] = r2((t.porTienda[k] ?? 0) + v);
    t.sinTienda = r2(t.sinTienda + sinTiendaDe(r));
    t.totalOceans = r2(t.totalOceans + r.totalOceans);
    t.clicksi = r2(t.clicksi + r.clicksi);
  }
  return t;
}

/** Una propina o un ajuste escrito por Yiletsi: monto (la propina, positiva; el ajuste con signo: − descuenta), motivo y su tienda; null si no sirve. */
export function leerAjuste(tipo: unknown, monto: unknown, motivo: unknown, tienda?: unknown): Ajuste | null {
  const t = tipo === "propina" ? "propina" : tipo === "ajuste" ? "ajuste" : null;
  const n = Number(String(monto ?? "").replace(/[$\s]/g, "").replace(",", "."));
  const m = String(motivo ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (!t || !Number.isFinite(n) || n === 0 || Math.abs(n) > 10_000) return null;
  if (t === "propina" && n < 0) return null;
  if (t === "ajuste" && !m) return null;
  const de = typeof tienda === "string" ? tienda.trim().toUpperCase().slice(0, 40) : "";
  return { tipo: t, monto: r2(n), motivo: m || "Propina", ...(de ? { tienda: de } : {}) };
}

/** Las propinas y ajustes guardados en la base (jsonb), solo los que sirven. */
export function ajustesGuardados(v: unknown): Ajuste[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((a) => {
      if (!a || typeof a !== "object") return null;
      const x = a as Ajuste;
      const leido = leerAjuste(x.tipo ?? "ajuste", x.monto, x.motivo, x.tienda);
      return leido && typeof x.clave === "string" ? { ...leido, clave: x.clave.slice(0, 80) } : leido;
    })
    .filter((a): a is Ajuste => a !== null);
}

/** El número del recibo: «ENV-20261119-JULY-CALLE». */
export function numeroRecibo(jueves: string, nombre: string): string {
  const corto = nombre
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 30);
  return `ENV-${jueves.replace(/-/g, "")}-${corto || "DELIVERY"}`;
}

export const FORMAS_PAGO_RECIBO = { transferencia: "Transferencia", efectivo: "Efectivo", yappy: "Yappy" } as const;
export type FormaPagoRecibo = keyof typeof FORMAS_PAGO_RECIBO;
export const esFormaPagoRecibo = (v: unknown): v is FormaPagoRecibo => typeof v === "string" && v in FORMAS_PAGO_RECIBO;
