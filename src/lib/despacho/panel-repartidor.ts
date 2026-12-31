// Panel del repartidor (24 nov 2026, pedido de Hernán; prototipo aprobado https://claude.ai/artifact/TyFwhvTgvLJjsN6cM5GyEc). Reglas puras, con prueba:
// en qué pestaña va cada pedido, las formas de pago y los motivos, y el cierre del día (lo cobrado, el efectivo por tienda —se deposita por tienda— y
// el pago de envíos: entregados + fallidos con evidencia; los pospuestos no se pagan). Sin base ni React.

/** La pestaña de «Mi ruta»: en ruta (sin estado o RECOLECTADO, que es «lo cargué en bodega»), entregados o no entregados. */
export type Seccion = "ruta" | "entregados" | "no";

export function seccionDe(estado: string | null | undefined): Seccion {
  const e = (estado ?? "").trim().toUpperCase();
  if (e === "ENTREGADO") return "entregados";
  if (e === "POSPUESTO" || e === "FALLIDO" || e === "DESINTEGRADO") return "no";
  return "ruta";
}

/** Las formas de pago que elige el repartidor, con la etiqueta de Envíos Delivery que se guarda. */
export const FORMAS_PAGO = [
  { id: "efectivo", nombre: "Efectivo", etiqueta: "EFECTIVO" },
  { id: "yappy", nombre: "Yappy", etiqueta: "YAPPY" },
  { id: "mipos", nombre: "Punto de venta", etiqueta: "MiPOS" },
  { id: "transferencia", nombre: "Transferencia", etiqueta: "TRANSFERENCIA" },
] as const;
export type FormaPago = (typeof FORMAS_PAGO)[number]["id"];
export const esFormaPago = (v: unknown): v is FormaPago => FORMAS_PAGO.some((f) => f.id === v);

/**
 * Las formas de pago que le salen al repartidor en un pedido (28 dic 2026, pedido de María José): efectivo y transferencia siempre; Yappy si la tienda
 * cobra por Yappy (Nuvo no: en diciembre hubo 7 entregas de Nuvo cobradas por Yappy por error); MiPOS solo al repartidor que tiene punto de venta
 * (July, Yoselyn y Aníbal; se activa en su cuenta) y nunca en ClickSi (el punto de venta es de Oceans).
 */
export function formasDelPedido(tienda: string | null | undefined, opciones: { yappy: boolean; usaMipos: boolean }): FormaPago[] {
  const clicksi = (tienda ?? "").trim().toUpperCase() === "CLICKSI";
  return FORMAS_PAGO.map((f) => f.id).filter((id) => (id === "yappy" ? opciones.yappy : id === "mipos" ? opciones.usaMipos && !clicksi : true));
}

/** Las formas, en palabras, para la ficha: «efectivo, Yappy o transferencia». */
export function formasEnTexto(formas: readonly FormaPago[]): string {
  const nombres = formas.map((id) => (id === "mipos" ? "punto de venta" : id === "yappy" ? "Yappy" : id));
  return nombres.length > 1 ? `${nombres.slice(0, -1).join(", ")} o ${nombres.at(-1)}` : (nombres[0] ?? "");
}

/**
 * Si una nota del pedido es para la entrega (28 dic 2026, pedido de María José): el repartidor no ve los registros internos que deja el sistema
 * («Levantó la espera en Shopify…», «Confirmado con el cliente · zona…», «Guía cargada…»), solo lo que el equipo escribe para entregar.
 */
const REGISTROS_INTERNOS =
  /^(Entró «En espera»|Confirmado con el cliente|Guía |Cancelado en Shopify|Levantó la espera|Teléfono cambiado|Marcado como entregado|Nota de Shopify cambiada|Dirección cambiada|Pago reportado|Se deshizo|Pagado por adelantado|Novedad de Servientrega|Acreditado|Pasó a |Se anul)/i;
export function esNotaParaEntrega(texto: string | null | undefined, autor: string | null | undefined): boolean {
  const t = (texto ?? "").trim();
  if (!t) return false;
  if (/^Sistema\b/i.test((autor ?? "").trim())) return false;
  return !REGISTROS_INTERNOS.test(t);
}

/** La forma de pago de un pedido que el cliente ya pagó («Pagado por adelantado» y acreditado): el repartidor no la elige, la pone el sistema (26 dic 2026). */
export const PREVIO_PAGO = "PREVIO PAGO";

/**
 * Por qué no se puede marcar entregado según cómo está el pago por adelantado (null = se puede). Con el pago en espera, o si no se pudo leer, no se entrega con NINGUNA forma de
 * pago: «efectivo» y $0 lo dejaba entregado y pagado sin que Conciliación viera el dinero (28 dic 2026, revisión de seguridad). `previo` = se está entregando como ya pagado.
 */
export function bloqueoPorPago(pago: "todo" | "parte" | "espera" | "sin_leer" | null | undefined, previo: boolean): string | null {
  if (pago === "sin_leer") return "No se pudo revisar el pago de este pedido. Espera un momento y vuelve a probar.";
  if (pago === "espera") return "Pago en espera: no lo entregues todavía. Pregunta a Despacho.";
  if (previo && pago !== "todo") return "Este pedido ya no aparece como pagado: actualiza la pantalla y mira cuánto cobrar.";
  return null;
}

/** Los motivos de un pospuesto o fallido, de lo que los repartidores anotan hoy en Envíos Delivery. */
export const MOTIVOS = ["No responde", "Me deja en visto", "No está en casa", "No tiene dinero", "Pidió otra fecha", "No lo quiso", "Dirección incompleta", "Producto equivocado"] as const;
/** Los de un retiro fallido (31 dic 2026): el cliente no entregó el producto. */
export const MOTIVOS_RETIRO = ["No lo quiso entregar", "No lo tenía listo", "No responde", "Me deja en visto", "No está en casa", "Dirección incompleta"] as const;

/**
 * Los motivos de «Por devolver a bodega» (29 dic 2026, pedido de María José; antes «Pospuesto»). «Reprogramó» pide la fecha y «Fuera de mi ruta» dónde
 * es; los demás no llevan fecha: el pedido vuelve a bodega y lo ve atención al cliente en Devoluciones.
 */
export const MOTIVOS_DEVOLVER = ["Reprogramó", "Fuera de mi ruta", "No responde", "Ya no lo quiere", "No tiene el dinero", "Dirección o teléfono malo", "Otro"] as const;
export const MOTIVO_REPROGRAMO = "Reprogramó";
export const MOTIVO_FUERA_RUTA = "Fuera de mi ruta";

/** «Ninguna» fecha en un pospuesto (25 nov 2026, pedido de Hernán): no se reprograma, el pedido vuelve como devolución. */
export const SIN_FECHA = "ninguna";

/**
 * Los repartidores a los que se les puede crear cuenta (30 dic 2026): los de la lista de Monday y los registrados en Control de envíos que no están en
 * ella (uno nuevo se registra ahí con el aviso «Repartidores nuevos» y no hace falta tocar el código).
 */
export function repartidoresParaCuenta(lista: readonly string[], registrados: readonly string[]): string[] {
  const vistos = new Set(lista.map((n) => nombreRepartidor(n)));
  const nuevos = registrados.filter((n) => {
    const clave = nombreRepartidor(n);
    if (!clave || vistos.has(clave)) return false;
    vistos.add(clave);
    return true;
  });
  return [...lista, ...nuevos.sort((a, b) => a.localeCompare(b, "es"))];
}

/** El nombre del repartidor sin espacios de más ni mayúsculas distintas («YOSELYN    VIAÑA» = «Yoselyn Viaña»). */
export const nombreRepartidor = (t: string | null | undefined) =>
  (t ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();

/** La forma de pago guardada, en una sola grafía («MiPOS.» y «MIPOS» = MIPOS). */
export const formaNormal = (t: string | null | undefined) => (t ?? "").replace(/\./g, "").trim().toUpperCase();

/** Un reparto de Cambios y reembolsos: su forma de pago en Envíos Delivery es CAMBIO, RETIRO o COMPLEMENTO (no cómo pagó el cliente). */
export type TipoReparto = "CAMBIO" | "RETIRO" | "COMPLEMENTO";
export function tipoReparto(formaPago: string | null | undefined): TipoReparto | null {
  const f = formaNormal(formaPago);
  if (f.includes("RETIRO")) return "RETIRO";
  if (f.includes("COMPLEMENTO")) return "COMPLEMENTO";
  if (f.includes("CAMBIO")) return "CAMBIO";
  return null;
}

/** Lo que hay que hacer en un cambio, retiro o complemento («CAMBIO: Retirar: … · Entregar: …» → «Retirar: … · Entregar: …»). */
export const instruccionesReparto = (comentario: string | null | undefined) => (comentario ?? "").replace(/^\s*(CAMBIO|RETIRO|COMPLEMENTO)\s*:\s*/i, "").trim() || null;

/** Qué se retira y qué se entrega, de «CAMBIO: Retirar: talla M · Entregar: talla L · Cobró…». Lo que no dice, vacío. */
export function detalleReparto(comentario: string | null | undefined): { retirar: string | null; entregar: string | null } {
  const t = comentario ?? "";
  const de = (palabra: string) => t.match(new RegExp(`${palabra}:\\s*(.+?)(?=\\s+·\\s|$)`, "is"))?.[1].trim() || null;
  return { retirar: de("Retirar"), entregar: de("Entregar") };
}

/** Lo que hay que retirar o entregar, para no perderlo al anotar otra cosa en el comentario (un retiro que se pospone sale otro día y se necesita). */
export function instruccionesQueSeQuedan(formaPago: string | null | undefined, comentario: string | null | undefined): string | null {
  const tipo = tipoReparto(formaPago);
  const { retirar, entregar } = detalleReparto(comentario);
  if (!tipo || (!retirar && !entregar)) return null;
  return `${tipo}: ${[retirar && `Retirar: ${retirar}`, entregar && `Entregar: ${entregar}`].filter(Boolean).join(" · ")}`;
}

/** Cómo pagó el cliente: en un cambio, retiro o complemento la forma de pago dice el tipo de viaje, y cómo pagó va en el comentario («Cobró $5.00 por EFECTIVO»). */
export function formaCobrada(formaPago: string | null | undefined, comentario: string | null | undefined): string | null {
  if (!tipoReparto(formaPago)) return formaPago ?? null;
  return [...(comentario ?? "").matchAll(/Cobró \$[\d.,]+ por ([\p{L}]+)/giu)].at(-1)?.[1] ?? formaPago ?? null;
}

const NOMBRES_FORMA: Record<string, string> = { EFECTIVO: "Efectivo", YAPPY: "Yappy", MIPOS: "Punto de venta", TRANSFERENCIA: "Transf." };

/** La tienda como se lee en el panel («NUVO» → «Nuvo», «CLICKSI» → «ClickSi»). */
export function tituloTienda(t: string | null | undefined): string {
  const n = (t ?? "").trim().toUpperCase();
  if (!n) return "Sin tienda";
  if (n === "CLICKSI") return "ClickSi";
  return n.charAt(0) + n.slice(1).toLowerCase();
}

export interface FilaPanel {
  tienda: string | null;
  estado: string | null;
  formaPago: string | null;
  porCobrar: number | null;
  cobrado: number | null;
  costeEnvio: number | null;
  /** «todo» = el cliente ya pagó: no se cobra nada. */
  prepago?: "todo" | "parte" | "espera" | null;
  /** Cuántas fotos tiene (comprobante del pago o evidencia del fallido). */
  comprobantes: number;
  /** La propina que le dieron en ese pedido (de su comentario, `propinaDeFila`). */
  propina?: number;
  /** En un cambio, retiro o complemento dice cómo pagó el cliente lo que se le cobró. */
  comentario?: string | null;
}

/** Lo de cada tienda en el cierre (31 dic 2026, pedido de María José: además del total). */
export interface CierrePorTienda {
  tienda: string;
  entregados: number;
  porDevolver: number;
  fallidos: number;
  propinas: number;
}

export interface ResumenCierre {
  pedidos: number;
  enRuta: number;
  entregados: number;
  pospuestos: number;
  fallidos: number;
  fallidosConEvidencia: number;
  efectivo: { tienda: string; pedidos: number; monto: number }[];
  efectivoTotal: number;
  digitales: { tienda: string; detalle: string; monto: number }[];
  digitalesTotal: number;
  digitalesPedidos: number;
  digitalesConComprobante: number;
  /** Los cierres guardados antes del 31 dic 2026 no lo tienen. */
  porTienda?: CierrePorTienda[];
  /** `porAprobar`: los fallidos con evidencia que Despacho todavía no revisa y lo que suman si los aprueba. */
  pago: { pedidos: number; monto: number; tarifa: number | null; detalle?: string[]; porAprobar?: { fallidos: number; monto: number } };
  /** Efectivo de Oferfy y Kenku en un solo depósito (28 dic 2026): las dos tiendas van a la misma cuenta. */
  depositoJunto?: boolean;
}

/** Las tiendas que se pueden depositar juntas, en un solo depósito y una sola foto (28 dic 2026, pedido de María José: van a la misma cuenta de Banco General). */
export const TIENDAS_DEPOSITO_JUNTO = ["Oferfy", "Kenku"] as const;

const redondo = (n: number) => Math.round(n * 100) / 100;

/**
 * El cierre del día del repartidor. Lo cobrado de un entregado es «$ Cobrado» y, si no se anotó (los de Yappy de Monday), lo que había por cobrar.
 * El efectivo y lo digital van por tienda (cada tienda se deposita aparte). Se pagan los entregados y los fallidos con evidencia (alguna foto), cada uno
 * con su coste de envío; `tarifa` es el coste si todos los pagados tienen el mismo.
 */
export function resumenCierre(filas: FilaPanel[]): ResumenCierre {
  const r: ResumenCierre = {
    pedidos: filas.length,
    enRuta: 0,
    entregados: 0,
    pospuestos: 0,
    fallidos: 0,
    fallidosConEvidencia: 0,
    efectivo: [],
    efectivoTotal: 0,
    digitales: [],
    digitalesTotal: 0,
    digitalesPedidos: 0,
    digitalesConComprobante: 0,
    pago: { pedidos: 0, monto: 0, tarifa: null },
  };
  const efectivo = new Map<string, { pedidos: number; monto: number }>();
  const digitales = new Map<string, Map<string, { pedidos: number; monto: number }>>();
  const tarifas = new Set<number>();
  const porTienda = new Map<string, CierrePorTienda>();
  for (const f of filas) {
    const nombre = tituloTienda(f.tienda);
    const t = porTienda.get(nombre) ?? { tienda: nombre, entregados: 0, porDevolver: 0, fallidos: 0, propinas: 0 };
    porTienda.set(nombre, t);
    t.propinas = redondo(t.propinas + (f.propina ?? 0));
    const estado = (f.estado ?? "").toUpperCase();
    const seccion = seccionDe(estado);
    if (seccion === "ruta") r.enRuta++;
    if (estado === "ENTREGADO") t.entregados++;
    if (estado === "POSPUESTO") {
      r.pospuestos++;
      t.porDevolver++;
    }
    if (estado === "FALLIDO") {
      r.fallidos++;
      t.fallidos++;
      if (f.comprobantes > 0) r.fallidosConEvidencia++;
    }
    const pagado = estado === "ENTREGADO" || (estado === "FALLIDO" && f.comprobantes > 0);
    if (pagado) {
      r.pago.pedidos++;
      r.pago.monto += f.costeEnvio ?? 0;
      tarifas.add(f.costeEnvio ?? 0);
    }
    if (estado !== "ENTREGADO") continue;
    r.entregados++;
    // Lo que el cliente ya pagó no pasó por el repartidor: cuenta como entrega (se le paga), pero no como plata cobrada ni le falta comprobante.
    if (f.prepago === "todo" || (formaNormal(f.formaPago) === PREVIO_PAGO && !(f.cobrado ?? 0))) continue;
    const monto = f.cobrado ?? f.porCobrar ?? 0;
    // Un cambio, retiro o complemento sin cobro no es plata; con cobro (31 dic 2026), va a efectivo o a digital según cómo pagó el cliente.
    if (tipoReparto(f.formaPago) && !monto) continue;
    const tienda = tituloTienda(f.tienda);
    const forma = formaNormal(formaCobrada(f.formaPago, f.comentario));
    if (forma === "EFECTIVO" || !forma) {
      const e = efectivo.get(tienda) ?? { pedidos: 0, monto: 0 };
      e.pedidos++;
      e.monto += monto;
      efectivo.set(tienda, e);
      r.efectivoTotal += monto;
    } else {
      const porForma = digitales.get(tienda) ?? new Map<string, { pedidos: number; monto: number }>();
      const d = porForma.get(forma) ?? { pedidos: 0, monto: 0 };
      d.pedidos++;
      d.monto += monto;
      porForma.set(forma, d);
      digitales.set(tienda, porForma);
      r.digitalesTotal += monto;
      r.digitalesPedidos++;
      if (f.comprobantes > 0) r.digitalesConComprobante++;
    }
  }
  r.efectivo = [...efectivo.entries()].map(([tienda, e]) => ({ tienda, pedidos: e.pedidos, monto: redondo(e.monto) })).sort((a, b) => b.monto - a.monto);
  r.digitales = [...digitales.entries()]
    .map(([tienda, porForma]) => ({
      tienda,
      detalle: [...porForma.entries()].map(([forma, d]) => `${NOMBRES_FORMA[forma] ?? forma} ${d.pedidos}`).join(" · "),
      monto: redondo([...porForma.values()].reduce((t, d) => t + d.monto, 0)),
    }))
    .sort((a, b) => b.monto - a.monto);
  r.porTienda = [...porTienda.values()].sort((a, b) => a.tienda.localeCompare(b.tienda));
  r.efectivoTotal = redondo(r.efectivoTotal);
  r.digitalesTotal = redondo(r.digitalesTotal);
  r.pago.monto = redondo(r.pago.monto);
  r.pago.tarifa = tarifas.size === 1 ? [...tarifas][0] : null;
  return r;
}

const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

/** «Lunes 23/11» de un día AAAA-MM-DD. */
export function diaLargo(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  return `${DIAS[d.getUTCDay()]} ${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

/** El día AAAA-MM-DD que cae `n` días después. */
export function sumarDias(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Las fechas rápidas de un pospuesto: mañana y pasado mañana («Mié 26/11»). */
export function fechasRapidas(hoy: string): { iso: string; texto: string }[] {
  const pasado = sumarDias(hoy, 2);
  return [
    { iso: sumarDias(hoy, 1), texto: "Mañana" },
    { iso: pasado, texto: `${diaLargo(pasado).slice(0, 3)} ${pasado.slice(8, 10)}/${pasado.slice(5, 7)}` },
  ];
}

/** Un monto como se lee en el panel: «$1,132.64». */
export const plata = (n: number | null | undefined) => `${(n ?? 0) < 0 ? "−" : ""}$${Math.abs(n ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** El lunes de la semana de un día (la semana del panel va de lunes a domingo; cada lunes empieza de nuevo). */
export function inicioSemana(iso: string): string {
  const dia = new Date(`${iso}T12:00:00Z`).getUTCDay();
  return sumarDias(iso, -((dia + 6) % 7));
}

/** Hasta cuántos días atrás deja mirar el selector de fecha de la app. */
export const DIAS_ATRAS = 90;

/** El primer día que se puede mirar en la app. */
export const primerDiaVisible = (hoy: string) => sumarDias(hoy, -DIAS_ATRAS);

/** Si un día se puede marcar desde el panel: hoy y los dos anteriores, sin salir de la semana en curso. */
export function puedeMarcar(dia: string, hoy: string): boolean {
  const desde = [inicioSemana(hoy), sumarDias(hoy, -2)].sort().at(-1)!;
  return dia >= desde && dia <= hoy;
}

/**
 * El día que mira el panel: siempre hoy, salvo que elija otro en el selector de fecha (31 dic 2026, pedido de María José: poder volver a cualquier día y ver su
 * cierre; antes solo la semana en curso). Los días que ya no se marcan (`puedeMarcar`) se ven en solo lectura.
 */
export function diaVisible(pedido: unknown, hoy: string): string {
  if (typeof pedido !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(pedido) || Number.isNaN(Date.parse(`${pedido}T12:00:00Z`))) return hoy;
  return pedido <= hoy && pedido >= primerDiaVisible(hoy) ? pedido : hoy;
}
