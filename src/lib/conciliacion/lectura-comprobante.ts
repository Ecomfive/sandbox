// Lo que se le pide a la IA de un comprobante de cobro y cómo se lee su respuesta (26 dic 2026, según la «Guía de comprobantes» de María José). Sin red ni base;
// prueba en `lectura-comprobante.test.ts`. La IA solo transcribe lo que ve: quien decide el cruce es `cobros-tiendas.ts`.

import type { Lectura, TipoComprobante } from "./cobros-tiendas";

export const INSTRUCCIONES_COMPROBANTE = `Eres un asistente contable en Panamá. El archivo es el comprobante de un pago. Transcribe SOLO lo que se ve; si un dato no se lee con seguridad, null. No completes ni calcules nada. Responde SOLO un objeto JSON, sin texto antes ni después:
{"tipo": "yappy"|"yappy_detalle"|"mipos"|"transferencia"|"deposito"|"otro", "monto": number|null, "cuenta": string|null, "titular": string|null, "fecha": "AAAA-MM-DD"|null, "hora": "HH:MM"|null, "confirmacion": string|null, "secuencia": string|null, "autorizacion": string|null, "ultimos4": string|null, "orden": string|null, "inmediata": boolean, "banco_origen": string|null}

tipo:
- "yappy": pantalla de Yappy «¡Listo! Pagaste» con confirmación que empieza por letras (QSEMP-…).
- "yappy_detalle": «Detalle de transacción» de Banco General con «YAPPY BG A …» y una confirmación solo de números.
- "mipos": recibo o «Detalle de venta» de MiPOS o de tarjeta (tiene N.º de autorización).
- "transferencia": transferencia o ACH entre cuentas.
- "deposito": boleta de depósito en efectivo de Banco General o de BAC (ventanilla o cajero).
- "otro": no es un comprobante de pago.

Reglas:
- "monto": lo que recibió la cuenta de destino, sin la comisión. En una boleta de Banco General es «TOTAL PROCESADO». Punto decimal, sin símbolo.
- "cuenta": el número de la cuenta de DESTINO tal como se ve, aunque venga tapado con asteriscos. Nunca la de origen.
- "titular": el nombre de la cuenta de destino.
- "fecha": las fechas van día/mes/año. Las boletas de Banco General la imprimen mes/día/año: tenlo en cuenta.
- "hora": en 24 horas.
- "confirmacion": el número de confirmación, referencia o transacción. En BAC, la «Referencia del cliente».
- "secuencia": solo en boletas: «No. Sec.» o «SEC».
- "autorizacion" y "ultimos4": solo en recibos de tarjeta: el N.º de autorización y los 4 últimos dígitos de la tarjeta.
- "orden": el número de pedido si está escrito (en MiPOS, la línea del producto: «Productos: 150511»).
- "inmediata": true si dice ACH Express, ACH Xpress o inmediata.
- "banco_origen": el banco desde el que se pagó.`;

const TIPOS: readonly TipoComprobante[] = ["yappy", "yappy_detalle", "mipos", "transferencia", "deposito", "otro"];
const texto = (v: unknown, max: number) => (typeof v === "string" || typeof v === "number" ? String(v).replace(/\s+/g, " ").trim().slice(0, max) || null : null);

function fecha(v: unknown, hoy: string): string | null {
  const s = texto(v, 10);
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  // Una fecha futura o de hace más de un año está mal leída.
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s || s > hoy || Date.parse(hoy) - d.getTime() > 370 * 86_400_000 ? null : s;
}

/** La respuesta de la IA, revisada dato por dato. */
export function leerLectura(respuesta: string, hoy: string): Lectura | { error: string } {
  const json = respuesta.match(/\{[\s\S]*\}/)?.[0];
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(json ?? "") as Record<string, unknown>;
  } catch {
    return { error: "No se entendió el comprobante." };
  }
  const tipo = TIPOS.includes(o.tipo as TipoComprobante) ? (o.tipo as TipoComprobante) : "otro";
  const n = typeof o.monto === "number" ? o.monto : typeof o.monto === "string" ? Number(o.monto.replace(/[$,\s]/g, "")) : NaN;
  const monto = Number.isFinite(n) && n > 0 && n < 100_000 ? Math.round(n * 100) / 100 : null;
  const hora = texto(o.hora, 5);
  if (tipo === "otro") return { error: "El archivo no parece un comprobante de pago." };
  if (monto === null) return { error: "No se lee el monto del comprobante." };
  return {
    tipo,
    monto,
    cuenta: texto(o.cuenta, 40),
    titular: texto(o.titular, 80),
    fecha: fecha(o.fecha, hoy),
    hora: hora && /^([01]?\d|2[0-3]):[0-5]\d$/.test(hora) ? hora.padStart(5, "0") : null,
    confirmacion: texto(o.confirmacion, 60),
    secuencia: texto(o.secuencia, 30),
    autorizacion: texto(o.autorizacion, 30),
    ultimos4: texto(o.ultimos4, 30)?.match(/(\d{4})\D*$/)?.[1] ?? null,
    orden: texto(o.orden, 30),
    inmediata: o.inmediata === true,
    bancoOrigen: texto(o.banco_origen, 60),
  };
}
