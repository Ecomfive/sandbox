// Conciliación bancaria › Cobros de tiendas (26 dic 2026, pedido de María José para Carmen Delgado): cruza cada entrada del banco con su comprobante y con los
// pedidos que cobró. Regla de la pantalla: nada se sugiere por monto; o el cruce es exacto (su comprobante, su corte de Yappy, su lote de MiPOS) o la línea
// queda «por revisar» con el motivo. Sin base ni React. Prueba en `cobros-tiendas.test.ts`.

import { palabrasDeNombre } from "./nombres-cobros";

/** Desde cuándo las cuentas de las tiendas se concilian en esta pantalla. */
export const COBROS_DESDE = "2026-12-01";
/** Días después del reporte en que el banco todavía puede traer el depósito. */
const DIAS_YAPPY = 4;
const DIAS_MIPOS = 5;
const DIAS_DEPOSITO = 3;
const DIAS_SERVIENTREGA = 7;

export type ClaveCuenta = "general" | "bac" | "mipos";
export const NOMBRE_CUENTA: Record<ClaveCuenta, string> = { general: "Banco General", bac: "BAC Oceans", mipos: "BAC MiPOS" };
/** De quién es cada cuenta: Banco General es de Oferfy y Kenku; BAC, de Nuvo. MiPOS recibe lo de las tres. */
const TIENDAS_DE_CUENTA: Record<ClaveCuenta, readonly string[]> = { general: ["Oferfy", "Kenku"], bac: ["Nuvo"], mipos: ["Nuvo", "Oferfy", "Kenku"] };
/** Las cuentas de OCEANS ECOMMERCE, S.A., por sus 4 últimos dígitos: el número completo no va en el código (el repositorio es público). */
const FIN_DE_CUENTA: Record<string, ClaveCuenta> = { "7554": "general", "3500": "bac", "6249": "mipos" };

/** Las tiendas dueñas de una cuenta: lo que entre de otra es una deuda entre ellas. */
export const tiendasDeCuenta = (cuenta: ClaveCuenta): readonly string[] => TIENDAS_DE_CUENTA[cuenta];

export const centavos = (n: number) => Math.round(n * 100);
const r2 = (n: number) => Math.round(n * 100) / 100;
export const plata = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dia = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const masDias = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const entre = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
const normal = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toUpperCase();
const digitos = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

/** Qué cuenta nuestra es la de un comprobante, por sus 4 últimos dígitos: null si no se leen, «otra» si no es nuestra. */
export function cuentaDeComprobante(numero: string | null | undefined): ClaveCuenta | "otra" | null {
  const d = digitos(numero?.match(/[\d-]+$/)?.[0] ?? numero);
  return d.length < 4 ? null : (FIN_DE_CUENTA[d.slice(-4)] ?? "otra");
}

export interface CuentaCobros {
  id: string;
  nombre: string;
  clave: ClaveCuenta;
}

/** La cuenta de MiPOS se llama en Finanzas «BAC · Oceans · Punto de venta»: se mira antes que la de BAC, porque su nombre también dice BAC y Oceans. */
const esCuentaMipos = (n: string) => n.includes("MIPOS") || n.includes("PUNTO DE VENTA");

/** Las cuentas donde entra la plata de las tiendas, por su nombre en Finanzas. */
export function cuentasDeCobros(cuentas: readonly { id: string; nombre: string }[]): CuentaCobros[] {
  const de = (clave: ClaveCuenta, es: (n: string) => boolean) => {
    const c = cuentas.find((x) => es(normal(x.nombre)));
    return c ? [{ id: c.id, nombre: c.nombre, clave }] : [];
  };
  return [
    ...de("general", (n) => n === "BANCO GENERAL"),
    ...de("bac", (n) => n.includes("BAC") && n.includes("OCEANS") && !n.includes("TDC") && !esCuentaMipos(n)),
    ...de("mipos", (n) => esCuentaMipos(n) && !n.includes("TDC")),
  ];
}

// ── Lo que entra ─────────────────────────────────────────────────────────────

export interface LineaBanco {
  id: string;
  cuenta: ClaveCuenta;
  fecha: string;
  monto: number;
  descripcion: string;
  referencia: string | null;
}

export interface CobroInforme {
  id: string;
  fuente: "yappy" | "mipos" | "servientrega";
  fecha: string;
  hora: string | null;
  /** Confirmación (Yappy), autorización (MiPOS) o guía (Servientrega). */
  referencia: string | null;
  lote: string | null;
  orden: string | null;
  tienda: string | null;
  ultimos4: string | null;
  comentario: string | null;
  monto: number;
  anulada: boolean;
  informe: string | null;
  repetidaEn: string | null;
}

export type TipoComprobante = "yappy" | "yappy_detalle" | "mipos" | "transferencia" | "deposito" | "otro";

export interface Lectura {
  tipo: TipoComprobante;
  monto: number | null;
  cuenta: string | null;
  titular: string | null;
  fecha: string | null;
  hora: string | null;
  confirmacion: string | null;
  /** «No. Sec.» y «Referencia del cliente» de una boleta de depósito. */
  secuencia: string | null;
  autorizacion: string | null;
  ultimos4: string | null;
  orden: string | null;
  /** ACH Express: llega el mismo día. */
  inmediata: boolean;
  /** Banco desde el que salió la transferencia. */
  bancoOrigen: string | null;
}

export interface Comprobante {
  id: string;
  origen: "cierre" | "reparto" | "asesor" | "servientrega";
  ordenId: string | null;
  cierreId: string | null;
  lote: string | null;
  tienda: string | null;
  esperado: number | null;
  estado: "pendiente" | "leido" | "error";
  error: string | null;
  lectura: Lectura | null;
}

export interface Pedido {
  id: string;
  numero: string;
  tienda: string;
  total: number;
  estado: string | null;
  /** Ya se cobró en otra línea del banco. */
  /** Ya está cerrado: lo que entró cubre la venta o alguien aceptó la diferencia. */
  cobrado: boolean;
  /** Lo que falta por entrar, cuando ya tiene un pago (31 dic 2026). Sin dato, el total. */
  falta?: number;
  /** La propina que el repartidor anotó al entregarlo. */
  propina?: number;
}

export interface Cierre {
  id: string;
  /** El id del comprobante del depósito de esa tienda. */
  tienda: string;
  courier: string;
  dia: string;
  monto: number;
  pedidos: { ordenId: string; cobrado: number }[];
  /** Repartos en efectivo del cierre que no tienen un pedido enlazado. */
  sinPedido: string[];
}

export interface Entrada {
  lineas: LineaBanco[];
  cobros: CobroInforme[];
  comprobantes: Comprobante[];
  cierres: Cierre[];
  pedidos: Pedido[];
  /** Las transacciones de Yappy y MiPOS cuyo depósito ya se concilió antes y que siguen sin pedido: se miran otra vez en cada pasada. */
  sinPedido?: { lineaId: string; cobros: CobroInforme[] }[];
  /** Transacciones que alguien desconcilió: solo una persona les pone su pedido. */
  aMano?: ReadonlySet<string>;
}

// ── Lo que sale ──────────────────────────────────────────────────────────────

export type Metodo = "cierre" | "servientrega" | "yappy" | "mipos" | "transferencia" | "a_mano";
export const NOMBRE_METODO: Record<Metodo, string> = {
  cierre: "Cierre del repartidor",
  servientrega: "Pago de Servientrega",
  yappy: "Depósito de Yappy",
  mipos: "Cierre de lote MiPOS",
  transferencia: "Transferencia",
  a_mano: "A mano",
};

/** Lo que entra a la cuenta de una tienda y no es la venta de un pedido suyo. */
export const TIPOS_INGRESO = ["Venta externa", "Traspaso entre cuentas", "Préstamo o aporte", "Devolución de un proveedor", "Reembolso del banco", "Otro"] as const;

/** «#148734, 2174 Kenku»: los pedidos que alguien escribe, con su tienda si la puso. */
export function pedidosEscritos(t: string): { numero: string; tienda: string | null }[] {
  const vistos = new Set<string>();
  return t.split(/[,;\n]+/).flatMap((parte) => {
    const numero = parte.match(/(?:[A-Z]{1,3})?\d{3,8}/i)?.[0]?.toUpperCase();
    if (!numero) return [];
    const tienda = (["Nuvo", "Oferfy", "Kenku"] as const).find((x) => parte.toLowerCase().includes(x.toLowerCase())) ?? null;
    if (vistos.has(`${numero}|${tienda}`)) return [];
    vistos.add(`${numero}|${tienda}`);
    return [{ numero, tienda }];
  });
}

/** Lo que un repartidor cobró en efectivo un día, de las tiendas de una cuenta. */
export interface RepartoEnEfectivo {
  repartidor: string;
  dia: string;
  /** Una tienda, o varias cuando deposita junto lo de la misma cuenta. */
  tiendas: string[];
  pedidos: { numero: string; tienda: string }[];
  suma: number;
  /** Entregas en efectivo que no se pueden sumar solas (sin pedido enlazado o con varios pedidos). */
  aparte: number;
}
export interface EntregaEfectivo {
  repartidor: string;
  dia: string;
  tienda: string;
  numero: string | null;
  cobrado: number;
}

/**
 * Las entregas en efectivo por repartidor y día (30 dic 2026, pedido de María José: mientras se siga con Monday, los depósitos de los deliverys no traen comprobante). Cada tienda por
 * separado y también juntas, porque el depósito puede ser uno solo. Primero las que suman lo que entró.
 */
export function repartosEnEfectivo(entregas: readonly EntregaEfectivo[], monto: number): RepartoEnEfectivo[] {
  const salida: RepartoEnEfectivo[] = [];
  const armar = (xs: readonly EntregaEfectivo[]) => {
    const buenas = xs.filter((x) => x.numero);
    if (!buenas.length) return;
    salida.push({
      repartidor: xs[0].repartidor,
      dia: xs[0].dia,
      tiendas: [...new Set(xs.map((x) => x.tienda))].sort(),
      pedidos: buenas.map((x) => ({ numero: x.numero!, tienda: x.tienda })),
      suma: buenas.reduce((t, x) => t + centavos(x.cobrado), 0) / 100,
      aparte: xs.length - buenas.length,
    });
  };
  for (const deUno of agrupar(entregas, (x) => `${x.repartidor}|${x.dia}`).values()) {
    const porTienda = [...agrupar(deUno, (x) => x.tienda).values()];
    porTienda.forEach(armar);
    if (porTienda.length > 1) armar(deUno);
  }
  const lejos = (r: RepartoEnEfectivo) => Math.abs(centavos(r.suma) - centavos(monto));
  return salida.sort((a, b) => lejos(a) - lejos(b) || b.dia.localeCompare(a.dia) || a.repartidor.localeCompare(b.repartidor, "es"));
}

export interface PedidoCobrado {
  ordenId: string;
  numero: string;
  tienda: string;
  esperado: number;
  cobrado: number;
  cobroId: string | null;
  comprobanteId: string | null;
  /** Lo que el cliente pagó de más para el repartidor: no es venta de la tienda. */
  propina?: number;
  /** Es un pago del pedido, no todo: queda «Pago incompleto» hasta que entre lo que falta. */
  parcial?: boolean;
}

/** Con menos de un dólar de más es redondeo ($30.00 por $29.99), no propina. */
export const MINIMO_PROPINA = 1;

/** ¿Lo que entró de más es la propina que anotó el repartidor? Los centavos de redondeo van con ella. */
export const esLaPropina = (deMas: number, anotada: number | null | undefined): boolean => deMas > 0 && !!anotada && Math.abs(centavos(deMas) - centavos(anotada)) < 100;

/** Lo que entró por un pedido, separado en lo suyo y la propina. */
export function separarPropina(monto: number, falta: number): { cobrado: number; propina: number } {
  const propina = Math.max(0, centavos(monto) - centavos(falta));
  return { cobrado: (centavos(monto) - propina) / 100, propina: propina / 100 };
}

export interface Resultado {
  lineaId: string;
  estado: "conciliado" | "por_revisar";
  metodo: Metodo | null;
  motivo: string;
  avisos: string[];
  tienda: string | null;
  cobros: string[];
  comprobantes: string[];
  pedidos: PedidoCobrado[];
}

/** Lo que falta de una transacción de Yappy o MiPOS cuyo depósito ya se encontró. */
export interface CobroSuelto {
  cobroId: string;
  motivo: string;
}

export interface Cruce {
  lineas: Resultado[];
  sueltos: CobroSuelto[];
  /** Pedidos nuevos de líneas que ya estaban conciliadas. */
  agregados: { lineaId: string; pedidos: PedidoCobrado[] }[];
}

const TRANSACCIONES = /\((\d+) TRANSACCION(?:ES)?\)/;
const esYappy = (l: LineaBanco) => /DEPOSITO YAPPY/.test(normal(l.descripcion));
const esMipos = (l: LineaBanco) => /AFI LIQ|VTA-?OCEANS|\bMI ?POS\b/.test(normal(l.descripcion));
const esServientrega = (l: LineaBanco) => /RED VERDE|SERVIENTREGA/.test(normal(l.descripcion));
const esEfectivo = (l: LineaBanco) => /DEPOSITO|^DEP[._ ]|\bATM\b/.test(normal(l.descripcion)) && !esYappy(l);

/** El n.º de pedido como se escribe en cualquier parte: sin «#», espacios ni ceros de más. */
export const numeroLimpio = (v: string | null | undefined) => normal(v ?? "").replace(/[#\s-]/g, "");
/** «CS19288»: los pedidos de ClickSi, que no se cobra en nuestras cuentas. */
export const esDeClickSi = (v: string | null | undefined) => /^CS\d+$/.test(numeroLimpio(v));

/** Compara lo cobrado con lo que vale el pedido. null si cuadra. */
export function diferenciaDePedido(p: { numero: string; total: number }, cobrado: number): string | null {
  const d = centavos(cobrado) - centavos(p.total);
  if (d === 0) return null;
  if (d < 0 && centavos(cobrado) % 100 === 0 && -d < 100) return `#${p.numero}: se cobró ${plata(cobrado)}, sin los centavos (vale ${plata(p.total)})`;
  return `#${p.numero}: se cobró ${plata(cobrado)} y vale ${plata(p.total)}`;
}

/** Los días en que una transferencia puede aparecer en el banco: la inmediata y la del mismo banco, ese día; la normal, según la hora y los días hábiles. */
export function diasDeTransferencia(l: Pick<Lectura, "fecha" | "hora" | "inmediata" | "bancoOrigen">, cuenta: ClaveCuenta): { desde: string; hasta: string } | null {
  if (!l.fecha) return null;
  const mismoBanco = cuenta === "general" ? /GENERAL/.test(normal(l.bancoOrigen ?? "")) : /\bBAC\b/.test(normal(l.bancoOrigen ?? ""));
  if (l.inmediata || mismoBanco) return { desde: l.fecha, hasta: habil(l.fecha) };
  // Hasta el mediodía entra la misma tarde; después, el siguiente día hábil. Sin la hora valen los dos.
  const siguiente = habil(masDias(l.fecha, 1));
  if (!l.hora) return { desde: l.fecha, hasta: siguiente };
  return Number(l.hora.slice(0, 2)) < 12 && habil(l.fecha) === l.fecha ? { desde: l.fecha, hasta: l.fecha } : { desde: habil(masDias(l.fecha, 1)), hasta: siguiente };
}

/** Ese día o el siguiente que no sea fin de semana. */
function habil(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`).getUTCDay();
  return d === 6 ? masDias(iso, 2) : d === 0 ? masDias(iso, 1) : iso;
}

const referencia = (v: string | null | undefined) => digitos(v).replace(/^0+/, "");

/** La referencia del banco y la del comprobante son la misma si una termina en la otra (al menos 4 dígitos). */
export function mismaReferencia(banco: string | null, ...delComprobante: (string | null | undefined)[]): boolean {
  const b = referencia(banco);
  return b.length >= 4 && delComprobante.map(referencia).some((c) => c.length >= 4 && (b.endsWith(c) || c.endsWith(b)));
}

/** Las dos traen referencia y no es la misma: devuelve el aviso. null si coinciden o si a alguna le falta. */
export function otraReferencia(banco: string | null, ...delComprobante: (string | null | undefined)[]): string | null {
  const suyas = delComprobante.filter((x): x is string => referencia(x).length >= 4);
  return referencia(banco).length >= 4 && suyas.length && !mismaReferencia(banco, ...suyas) ? `La referencia no coincide: el banco dice ${banco} y el comprobante, ${suyas.join(" o ")}` : null;
}

/** Cuál de las dos referencias falta (o tiene menos de 4 dígitos), para decirlo en la línea. */
function faltaReferencia(banco: string | null, comprobante: string | null): string {
  const faltan = [referencia(banco).length < 4 ? "el banco" : null, referencia(comprobante).length < 4 ? "el comprobante" : null].filter(Boolean);
  return `Sin referencia en ${faltan.join(" ni en ")}: coinciden el monto y la fecha, pero eso no prueba que sea este pago`;
}

/** ¿La descripción del banco nombra a la persona? Dos palabras de su nombre, aunque el banco lo corte. */
export function nombraA(descripcion: string, persona: string): boolean {
  const nombre = palabrasDeNombre(persona);
  const banco = palabrasDeNombre(descripcion);
  const iguales = nombre.filter((n) => banco.some((b) => b === n || (b.length >= 3 && n.startsWith(b)))).length;
  return nombre.length > 0 && iguales >= Math.min(2, nombre.length);
}

/**
 * Cruza las líneas. Cada comprobante, corte, lote y pedido se usa una sola vez; en cuanto hay dos líneas posibles para el mismo comprobante (o al revés), ninguna
 * se concilia y las dos dicen por qué.
 */
/** Un pago con su pedido: cuánto le cubre, cuánto es propina y si todavía queda debiendo. */
interface PedidoDePago {
  pedido: Pedido;
  comprobanteId: string | null;
  cobrado: number;
  propina: number;
  parcial: boolean;
}

export function cruzar(e: Entrada): Cruce {
  const pedidoDe = new Map(e.pedidos.map((p) => [p.id, p]));
  const porNumero = new Map<string, Pedido[]>();
  for (const p of e.pedidos) porNumero.set(numeroLimpio(p.numero), [...(porNumero.get(numeroLimpio(p.numero)) ?? []), p]);
  const usados = new Set<string>(e.pedidos.filter((p) => p.cobrado).map((p) => p.id));
  const faltas = new Map(e.pedidos.map((p) => [p.id, p.falta ?? (p.cobrado ? 0 : p.total)]));
  const faltaDe = (p: Pedido) => faltas.get(p.id) ?? 0;
  const cobrar = (p: PedidoCobrado) => {
    faltas.set(p.ordenId, Math.max(0, centavos(faltas.get(p.ordenId) ?? 0) - centavos(p.cobrado)) / 100);
    if (!p.parcial) usados.add(p.ordenId);
  };
  const lineas = [...e.lineas].filter((l) => l.monto > 0).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const hechas = new Map<string, Resultado>();
  const sueltos: CobroSuelto[] = [];
  const libres = () => lineas.filter((l) => !hechas.has(l.id));
  const revisar = (l: LineaBanco, metodo: Metodo | null, motivo: string, extra: Partial<Resultado> = {}) =>
    hechas.set(l.id, { lineaId: l.id, estado: "por_revisar", metodo, motivo, avisos: [], tienda: null, cobros: [], comprobantes: [], pedidos: [], ...extra });
  const conciliar = (l: LineaBanco, metodo: Metodo, motivo: string, extra: Partial<Resultado>) => {
    const pedidos = extra.pedidos ?? [];
    if (metodo !== "yappy" && metodo !== "mipos") for (const p of pedidos) cobrar(p);
    const tiendas = [...new Set(pedidos.map((p) => p.tienda))];
    hechas.set(l.id, { lineaId: l.id, estado: "conciliado", metodo, motivo, avisos: [], tienda: tiendas.length === 1 ? tiendas[0] : null, cobros: [], comprobantes: [], ...extra, pedidos });
  };

  const agregados = (e.sinPedido ?? []).map((x) => ({ lineaId: x.lineaId, pedidos: transacciones(x.cobros) })).filter((x) => x.pedidos.length);
  yappy();
  mipos();
  servientrega();
  cierres();
  transferencias();
  for (const l of libres()) revisar(l, null, sinCruce(l));
  return { lineas: lineas.map((l) => hechas.get(l.id)!), sueltos, agregados };

  function sinCruce(l: LineaBanco): string {
    if (esServientrega(l)) return "Ningún comprobante de Servientrega tiene este pago. Revisa si falta cargar el informe de la semana.";
    if (esEfectivo(l)) return "Ningún cierre de repartidor tiene esta boleta de depósito.";
    return "Entró al banco y ningún comprobante la explica.";
  }

  /** El pedido de una transacción, o por qué no se puede acreditar. */
  function pedidoDeCobro(c: CobroInforme, comprobantesDe: Comprobante[]): PedidoDePago | { motivo: string } {
    const adjuntos = [...new Set(comprobantesDe.map((x) => x.ordenId).filter((x): x is string => !!x))];
    if (c.fuente === "mipos") {
      if (esDeClickSi(c.orden)) return { motivo: `El cobro dice ${c.orden}: es un pedido de ClickSi y entró en nuestro MiPOS` };
      if (!c.orden) return { motivo: "El cobro no dice de qué pedido es" };
      const hay = porNumero.get(numeroLimpio(c.orden)) ?? [];
      if (hay.length !== 1) return { motivo: hay.length ? `El pedido ${c.orden} está en más de una tienda` : `El pedido ${c.orden} no está en el sistema` };
      const otro = adjuntos.find((id) => id !== hay[0].id);
      if (otro) return { motivo: `El recibo está adjunto en #${pedidoDe.get(otro)?.numero ?? "otro pedido"} y el cobro dice #${hay[0].numero}` };
      return revisarPedido(hay[0], c.monto, comprobantesDe[0]?.id ?? null);
    }
    if (!adjuntos.length) {
      // El «Detalle de transacción» no trae la confirmación del reporte: se dice de quién puede ser y elige la persona.
      const parecidos = e.comprobantes.filter((x) => x.ordenId && x.lectura?.tipo === "yappy_detalle" && x.lectura.fecha === c.fecha && centavos(x.lectura.monto ?? 0) === centavos(c.monto));
      const quienes = [...new Set(parecidos.map((x) => pedidoDe.get(x.ordenId!)).filter((p): p is Pedido => !!p && !usados.has(p.id)).map((p) => `#${p.numero}`))];
      if (quienes.length) return { motivo: `Puede ser ${quienes.slice(0, 5).join(" o ")}: el comprobante es del mismo día y monto, pero no trae la confirmación. Elige el pedido.` };
    }
    if (!adjuntos.length) return { motivo: c.comentario && /\d{4,}/.test(c.comentario) ? `Sin comprobante. El cliente escribió «${c.comentario.slice(0, 60)}»` : "Ningún pedido tiene su comprobante" };
    if (adjuntos.length > 1) return { motivo: `El mismo comprobante está en ${adjuntos.map((id) => `#${pedidoDe.get(id)?.numero ?? "?"}`).join(" y ")}` };
    const p = pedidoDe.get(adjuntos[0]);
    return p ? revisarPedido(p, c.monto, comprobantesDe[0].id) : { motivo: "El pedido del comprobante no es de estas tiendas" };
  }

  /**
   * Lo que un pago probado le cubre a su pedido. Si es menos de lo que falta, entra como un pago parcial: no se acredita hasta completar la venta. Si es más, solo pasa
   * solo cuando el cliente redondeó los centavos o el repartidor anotó esa propina; lo demás lo decide una persona.
   */
  function revisarPedido(p: Pedido, monto: number, comprobanteId: string | null): PedidoDePago | { motivo: string } {
    const falta = faltaDe(p);
    const deMas = (centavos(monto) - centavos(falta)) / 100;
    if (falta <= 0 || (usados.has(p.id) && deMas !== 0)) return { motivo: `#${p.numero} ya se cobró en otra línea del banco` };
    if (p.estado === "cancelada") return { motivo: `#${p.numero} está cancelado` };
    // $30.00 por $29.99: el cliente redondeó. No es propina ni hay nada que decidir.
    if (deMas > 0 && deMas < MINIMO_PROPINA && centavos(monto) % 100 === 0 && !p.propina) return { pedido: p, comprobanteId, cobrado: monto, propina: 0, parcial: false };
    if (deMas > 0 && !esLaPropina(deMas, p.propina)) return { motivo: falta < p.total ? `#${p.numero}: entró ${plata(monto)} y solo le faltaban ${plata(falta)}` : diferenciaDePedido(p, monto)! };
    return { pedido: p, comprobanteId, ...separarPropina(monto, falta), parcial: deMas < 0 };
  }
  function filaDePago(r: PedidoDePago, cobroId: string | null): PedidoCobrado {
    return { ordenId: r.pedido.id, numero: r.pedido.numero, tienda: r.pedido.tienda, esperado: r.pedido.total, cobrado: r.cobrado, cobroId, comprobanteId: r.comprobanteId, ...(r.propina ? { propina: r.propina } : {}), ...(r.parcial ? { parcial: true } : {}) };
  }

  /** Segundo nivel de Yappy y MiPOS: cada transacción con su pedido. Lo que no cruza queda suelto y no frena a los demás. */
  function transacciones(cobros: CobroInforme[]): PedidoCobrado[] {
    const pedidos: PedidoCobrado[] = [];
    for (const c of cobros) {
      if (e.aMano?.has(c.id)) continue;
      const suyos = e.comprobantes.filter((x) => {
        const l = x.lectura;
        if (!l) return false;
        if (c.fuente === "yappy") return l.tipo === "yappy" && !!l.confirmacion && normal(l.confirmacion) === normal(c.referencia ?? "") && centavos(l.monto ?? 0) === centavos(c.monto);
        return l.tipo === "mipos" && !!l.autorizacion && numeroLimpio(l.autorizacion) === numeroLimpio(c.referencia) && centavos(l.monto ?? 0) === centavos(c.monto);
      });
      const r = pedidoDeCobro(c, suyos);
      if ("motivo" in r) {
        sueltos.push({ cobroId: c.id, motivo: r.motivo });
        continue;
      }
      const fila = filaDePago(r, c.id);
      cobrar(fila);
      pedidos.push(fila);
    }
    return pedidos;
  }

  function yappy() {
    const cobros = e.cobros.filter((c) => c.fuente === "yappy" && !c.anulada);
    const porDia = agrupar(cobros, (c) => c.fecha);
    const gastados = new Set<string>();
    for (const l of libres().filter(esYappy)) {
      const n = Number(normal(l.descripcion).match(TRANSACCIONES)?.[1] ?? 0);
      const dias = [1, 2, 3, DIAS_YAPPY].map((d) => masDias(l.fecha, -d)).filter((d) => porDia.has(d) && !gastados.has(d));
      const iguales = dias.filter((d) => total(porDia.get(d)!) === centavos(l.monto) && (!n || porDia.get(d)!.length === n));
      if (iguales.length === 1) {
        const suyos = porDia.get(iguales[0])!;
        gastados.add(iguales[0]);
        conciliar(l, "yappy", `Es el total del reporte de Yappy del ${dia(iguales[0])}: ${suyos.length} transacciones`, { cobros: suyos.map((c) => c.id), pedidos: transacciones(suyos) });
        continue;
      }
      const ayer = dias[0];
      revisar(l, "yappy", ayer ? `El reporte de Yappy del ${dia(ayer)} suma ${plata(total(porDia.get(ayer)!) / 100)} en ${porDia.get(ayer)!.length} transacciones y el banco depositó ${plata(l.monto)}${n ? ` por ${n}` : ""}` : `Falta cargar el reporte de Yappy del ${dia(masDias(l.fecha, -1))}`);
    }
  }

  function mipos() {
    const lotes = agrupar(e.cobros.filter((c) => c.fuente === "mipos" && !c.anulada && c.lote), (c) => c.lote!);
    const gastados = new Set<string>();
    for (const l of libres().filter(esMipos)) {
      // «<afiliado> AFI LIQ63…» trae el afiliado; «VTA-OCEANS…» lo trae en la referencia.
      const afiliado = normal(l.descripcion).match(/^(\d{6,12}) AFI/)?.[1] ?? null;
      const posibles = [...lotes].filter(([k, cs]) => {
        if (gastados.has(k) || total(cs) !== centavos(l.monto)) return false;
        if (afiliado && !k.startsWith(`${afiliado}/`)) return false;
        const ultimo = cs.map((c) => c.fecha).sort().at(-1)!;
        const d = entre(ultimo, l.fecha);
        return d >= 0 && d <= DIAS_MIPOS;
      });
      if (posibles.length === 1) {
        const [k, suyos] = posibles[0];
        gastados.add(k);
        conciliar(l, "mipos", `Es el lote ${k.split("/")[1]} de MiPOS: ${suyos.length} ${suyos.length === 1 ? "cobro" : "cobros"}`, { cobros: suyos.map((c) => c.id), pedidos: transacciones(suyos) });
      } else revisar(l, "mipos", posibles.length ? "Hay más de un lote de MiPOS con este total" : "Ningún lote del panel de MiPOS suma este depósito. Revisa si falta cargarlo.");
    }
  }

  function servientrega() {
    const guias = e.cobros.filter((c) => c.fuente === "servientrega" && !c.anulada && c.lote);
    const porLote = agrupar(guias, (c) => c.lote!);
    const pagos: { comprobante: Comprobante; lectura: Lectura; suyas: CobroInforme[]; cuenta: ClaveCuenta }[] = [];
    const conProblema: { lote: string; motivo: string; monto: number; comprobante: Comprobante }[] = [];
    for (const c of e.comprobantes.filter((x) => x.origen === "servientrega" && x.lectura && x.lote)) {
      const suyas = porLote.get(c.lote!) ?? [];
      const l = c.lectura!;
      if (!suyas.length || l.monto === null) continue;
      const cuenta = cuentaDeComprobante(l.cuenta);
      if (cuenta === "otra") conProblema.push({ lote: c.lote!, monto: l.monto, comprobante: c, motivo: `El comprobante de Servientrega ${c.lote} pagó en una cuenta que no es nuestra: hay que reclamarlo` });
      else if (total(suyas) !== centavos(l.monto)) conProblema.push({ lote: c.lote!, monto: l.monto, comprobante: c, motivo: `Las guías de ${c.lote} suman ${plata(total(suyas) / 100)} y el comprobante dice ${plata(l.monto)}` });
      else pagos.push({ comprobante: c, lectura: l, suyas, cuenta: cuenta ?? (c.tienda === "Nuvo" ? "bac" : "general") });
    }
    const candidatas = (p: { lectura: Lectura; cuenta: ClaveCuenta }) =>
      libres().filter((l) => {
        if (esYappy(l) || esMipos(l) || l.cuenta !== p.cuenta || centavos(l.monto) !== centavos(p.lectura.monto!)) return false;
        if (!p.lectura.fecha) return mismaReferencia(l.referencia, p.lectura.confirmacion, p.lectura.secuencia);
        const d = entre(p.lectura.fecha, l.fecha);
        return d >= 0 && d <= DIAS_SERVIENTREGA;
      });
    asignar(pagos, candidatas, (p, l) => mismaReferencia(l.referencia, p.lectura.confirmacion, p.lectura.secuencia), (p) => [p.lectura.confirmacion, p.lectura.secuencia], (p, l, aviso) => {
      const problemas: string[] = [];
      const cobrados: PedidoCobrado[] = [];
      for (const g of p.suyas) {
        const hay = (porNumero.get(numeroLimpio(g.orden)) ?? []).filter((x) => !p.comprobante.tienda || x.tienda === p.comprobante.tienda);
        const deOtra = porNumero.get(numeroLimpio(g.orden)) ?? [];
        if (g.repetidaEn) {
          problemas.push(`La guía ${g.referencia} (#${g.orden}) ya venía en el informe ${g.informe ?? "anterior"}: se acredita una sola vez`);
          if (hay[0] && usados.has(hay[0].id)) continue;
        }
        if (hay.length !== 1) {
          problemas.push(deOtra.length ? `El pedido #${g.orden} de la guía ${g.referencia} es de ${deOtra[0].tienda}, no de ${p.comprobante.tienda}` : `La guía ${g.referencia} dice el pedido ${g.orden ?? "sin número"}, que no está en el sistema`);
          continue;
        }
        if (usados.has(hay[0].id)) problemas.push(`#${hay[0].numero} ya se cobró en otra línea del banco`);
        else {
          const d = diferenciaDePedido({ ...hay[0], total: faltaDe(hay[0]) }, g.monto);
          if (d) problemas.push(d);
          cobrados.push({ ordenId: hay[0].id, numero: hay[0].numero, tienda: hay[0].tienda, esperado: hay[0].total, cobrado: g.monto, cobroId: g.id, comprobanteId: p.comprobante.id });
        }
      }
      const pendientes = problemas.length;
      if (aviso) problemas.unshift(aviso);
      const comun = { cobros: p.suyas.map((g) => g.id), comprobantes: [p.comprobante.id] };
      if (problemas.length) revisar(l, "servientrega", !pendientes ? "El monto es el del pago de Servientrega, pero la referencia no coincide" : `El pago de Servientrega coincide, pero hay ${pendientes === 1 ? "un pedido" : `${pendientes} pedidos`} por revisar`, { ...comun, avisos: problemas, pedidos: cobrados, tienda: p.comprobante.tienda });
      else conciliar(l, "servientrega", `Es el pago de Servientrega de ${p.suyas.length} ${p.suyas.length === 1 ? "guía" : "guías"} (comprobante del ${dia(p.lectura.fecha ?? l.fecha)})`, { ...comun, pedidos: cobrados });
    }, (l) => revisar(l, "servientrega", "Hay más de una línea del banco con el monto de este comprobante de Servientrega y ninguna trae su referencia"));
    for (const x of conProblema) {
      const suyas = libres().filter((l) => centavos(l.monto) === centavos(x.monto) && esServientrega(l));
      if (suyas.length === 1) revisar(suyas[0], "servientrega", x.motivo, { comprobantes: [x.comprobante.id] });
    }
  }

  function cierres() {
    const pagos: { cierre: Cierre; comprobante: Comprobante; lectura: Lectura; cuenta: ClaveCuenta }[] = [];
    const conProblema: { cierre: Cierre; comprobante: Comprobante; monto: number; motivo: string }[] = [];
    for (const c of e.comprobantes.filter((x) => x.origen === "cierre" && x.lectura)) {
      const cierre = e.cierres.find((x) => x.id === c.cierreId && x.tienda === c.tienda);
      const l = c.lectura!;
      if (!cierre || l.monto === null) continue;
      const cuenta = cuentaDeComprobante(l.cuenta);
      const quien = `Cierre de ${cierre.courier} del ${dia(cierre.dia)}, ${cierre.tienda}`;
      if (cuenta === "otra") conProblema.push({ cierre, comprobante: c, monto: l.monto, motivo: `${quien}: el depósito fue a una cuenta que no es nuestra` });
      else if (centavos(l.monto) !== centavos(cierre.monto)) conProblema.push({ cierre, comprobante: c, monto: l.monto, motivo: `${quien}: el cierre dice ${plata(cierre.monto)} y depositó ${plata(l.monto)} (${plata(Math.abs(r2(l.monto - cierre.monto)))} ${l.monto < cierre.monto ? "de menos" : "de más"})` });
      else pagos.push({ cierre, comprobante: c, lectura: l, cuenta: cuenta ?? (c.tienda === "Nuvo" ? "bac" : "general") });
    }
    const enFecha = (l: LineaBanco, p: { lectura: Lectura; cierre: Cierre }) => {
      const d = entre(p.lectura.fecha ?? p.cierre.dia, l.fecha);
      return d >= 0 && d <= DIAS_DEPOSITO;
    };
    asignar(
      pagos,
      (p) => libres().filter((l) => !esYappy(l) && !esMipos(l) && !esServientrega(l) && l.cuenta === p.cuenta && centavos(l.monto) === centavos(p.lectura.monto!) && enFecha(l, p)),
      (p, l) => mismaReferencia(l.referencia, p.lectura.secuencia, p.lectura.confirmacion) || nombraA(l.descripcion, p.cierre.courier),
      (p) => [p.lectura.secuencia, p.lectura.confirmacion],
      (p, l, aviso) => {
        const problemas = p.cierre.sinPedido.map((n) => `El reparto ${n || "sin número"} del cierre no tiene un pedido enlazado`);
        const cobrados: PedidoCobrado[] = [];
        for (const x of p.cierre.pedidos) {
          const ped = pedidoDe.get(x.ordenId);
          if (!ped) continue;
          if (usados.has(ped.id)) {
            problemas.push(`#${ped.numero} ya se cobró en otra línea del banco`);
            continue;
          }
          const d = diferenciaDePedido({ ...ped, total: faltaDe(ped) }, x.cobrado);
          if (d) problemas.push(d);
          cobrados.push({ ordenId: ped.id, numero: ped.numero, tienda: ped.tienda, esperado: ped.total, cobrado: x.cobrado, cobroId: null, comprobanteId: p.comprobante.id });
        }
        const quien = `Cierre de ${p.cierre.courier} del ${dia(p.cierre.dia)}, ${p.cierre.tienda}`;
        const suma = cobrados.reduce((t, x) => t + centavos(x.cobrado), 0);
        if (!problemas.length && suma !== centavos(l.monto)) problemas.push(`Los pedidos del cierre suman ${plata(suma / 100)} y se depositaron ${plata(l.monto)}`);
        const conPedidos = problemas.length > 0;
        if (aviso) problemas.unshift(aviso);
        if (problemas.length) revisar(l, "cierre", conPedidos ? `${quien}: el depósito coincide, pero hay pedidos por revisar` : `${quien}: el monto coincide, pero la referencia no`, { avisos: problemas, comprobantes: [p.comprobante.id], pedidos: cobrados, tienda: p.cierre.tienda });
        else conciliar(l, "cierre", `${quien}: el cierre, la boleta y el banco dicen ${plata(l.monto)}`, { comprobantes: [p.comprobante.id], pedidos: cobrados });
      },
      (l) => revisar(l, "cierre", "Hay más de un depósito igual ese día y ninguno trae la referencia ni el nombre del repartidor"),
    );
    for (const x of conProblema) {
      const suyas = libres().filter((l) => centavos(l.monto) === centavos(x.monto) && enFecha(l, { lectura: x.comprobante.lectura!, cierre: x.cierre }) && !esYappy(l) && !esMipos(l));
      // Sus pedidos quedan listos por si se acepta la diferencia, salvo que el dinero se fuera a otra cuenta.
      const pedidos = x.cierre.pedidos.flatMap((y): PedidoCobrado[] => {
        const p = pedidoDe.get(y.ordenId);
        return p && !usados.has(p.id) ? [{ ordenId: p.id, numero: p.numero, tienda: p.tienda, esperado: p.total, cobrado: y.cobrado, cobroId: null, comprobanteId: x.comprobante.id }] : [];
      });
      if (suyas.length === 1) revisar(suyas[0], "cierre", x.motivo, { comprobantes: [x.comprobante.id], tienda: x.cierre.tienda, pedidos });
    }
  }

  function transferencias() {
    const pagos: { comprobante: Comprobante; lectura: Lectura; cuenta: ClaveCuenta; pedido: Pedido }[] = [];
    for (const c of e.comprobantes.filter((x) => (x.origen === "asesor" || x.origen === "reparto") && x.ordenId && x.lectura?.tipo === "transferencia")) {
      const l = c.lectura!;
      const pedido = pedidoDe.get(c.ordenId!);
      if (!pedido || l.monto === null) continue;
      const cuenta = cuentaDeComprobante(l.cuenta);
      if (cuenta === "otra") continue;
      // El mismo comprobante subido por el asesor y por el repartidor es uno solo.
      if (pagos.some((p) => p.pedido.id === pedido.id && centavos(p.lectura.monto!) === centavos(l.monto!) && p.lectura.fecha === l.fecha)) continue;
      pagos.push({ comprobante: c, lectura: l, pedido, cuenta: cuenta ?? (pedido.tienda === "Nuvo" ? "bac" : "general") });
    }
    asignar(
      pagos,
      (p) => {
        const v = diasDeTransferencia(p.lectura, p.cuenta);
        return libres().filter((l) => !esYappy(l) && !esMipos(l) && !esServientrega(l) && !esEfectivo(l) && l.cuenta === p.cuenta && centavos(l.monto) === centavos(p.lectura.monto!) && !!v && l.fecha >= v.desde && l.fecha <= v.hasta);
      },
      (p, l) => mismaReferencia(l.referencia, p.lectura.confirmacion),
      (p) => [p.lectura.confirmacion],
      (p, l, aviso) => {
        const r = revisarPedido(p.pedido, p.lectura.monto!, p.comprobante.id);
        const fila: PedidoCobrado = "motivo" in r ? { ordenId: p.pedido.id, numero: p.pedido.numero, tienda: p.pedido.tienda, esperado: p.pedido.total, cobrado: p.lectura.monto!, cobroId: null, comprobanteId: p.comprobante.id } : filaDePago(r, null);
        // Sin la misma referencia en los dos lados no se concilia sola (28 dic 2026, revisión de seguridad): una imagen recortada o falsa con el monto y el día de otro depósito
        // acreditaría el pedido con el dinero de otro cliente. Queda propuesta y la persona la confirma.
        const sinPrueba = aviso || mismaReferencia(l.referencia, p.lectura.confirmacion) ? null : faltaReferencia(l.referencia, p.lectura.confirmacion);
        const avisos = [aviso, sinPrueba, "motivo" in r ? r.motivo : null].filter((x): x is string => !!x);
        if (avisos.length) revisar(l, "transferencia", sinPrueba ? `Puede ser la transferencia de #${p.pedido.numero}, pero falta la referencia que lo pruebe` : aviso ? `Puede ser la transferencia de #${p.pedido.numero}, pero la referencia no coincide` : `Es la transferencia de #${p.pedido.numero}, pero hay algo por revisar`, { avisos, comprobantes: [p.comprobante.id], pedidos: usados.has(p.pedido.id) ? [] : [fila], tienda: p.pedido.tienda });
        else conciliar(l, "transferencia", `Es la transferencia de #${p.pedido.numero}, por el comprobante del ${dia(p.lectura.fecha!)}${fila.parcial ? ". Es un pago del pedido: falta el resto" : ""}`, { comprobantes: [p.comprobante.id], pedidos: [fila] });
      },
      (l) => revisar(l, "transferencia", "Hay más de una transferencia igual y ninguna trae la confirmación del comprobante"),
    );
  }

  /**
   * Une cada pago con su línea. Primero los que traen la referencia o el nombre; después, los que tienen una sola línea posible y esa línea no le sirve a otro
   * pago. Lo que queda con varias opciones no se adivina, y una referencia del banco distinta a la del comprobante nunca se
   * concilia sola: la línea queda por revisar con ese aviso.
   */
  function asignar<P>(pagos: P[], candidatas: (p: P) => LineaBanco[], conPrueba: (p: P, l: LineaBanco) => boolean, referencias: (p: P) => (string | null)[], unir: (p: P, l: LineaBanco, aviso: string | null) => void, dudosa: (l: LineaBanco) => void) {
    const aviso = (p: P, l: LineaBanco) => otraReferencia(l.referencia, ...referencias(p));
    const faltan = new Set(pagos);
    for (const p of pagos) {
      const con = candidatas(p).filter((l) => conPrueba(p, l) && !aviso(p, l));
      const rivales = con.length === 1 ? pagos.filter((q) => q !== p && faltan.has(q) && candidatas(q).some((l) => l.id === con[0].id && conPrueba(q, l) && !aviso(q, l))) : [];
      if (con.length === 1 && !rivales.length) {
        faltan.delete(p);
        unir(p, con[0], null);
      }
    }
    const opciones = new Map([...faltan].map((p) => [p, candidatas(p)]));
    const veces = new Map<string, number>();
    for (const ls of opciones.values()) for (const l of ls) veces.set(l.id, (veces.get(l.id) ?? 0) + 1);
    const dudosas = new Map<string, LineaBanco>();
    for (const [p, ls] of opciones) {
      if (ls.length === 1 && veces.get(ls[0].id) === 1) unir(p, ls[0], aviso(p, ls[0]));
      else for (const l of ls) dudosas.set(l.id, l);
    }
    for (const l of dudosas.values()) if (!hechas.has(l.id)) dudosa(l);
  }
}

const total = (cs: CobroInforme[]) => cs.reduce((t, c) => t + centavos(c.monto), 0);

function agrupar<T>(xs: readonly T[], clave: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of xs) m.set(clave(x), [...(m.get(clave(x)) ?? []), x]);
  return m;
}
