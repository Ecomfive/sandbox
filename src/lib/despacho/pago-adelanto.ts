// App del delivery › «El cliente pagó por adelantado» (31 dic 2026, pedido de María José; armado y APAGADO: se enciende hacia el 18 ene 2027, cuando los
// deliverys ya estén acostumbrados a la app; hasta entonces sigue el grupo de WhatsApp). Puro: lo usan la app, Cobros de tiendas, la carga programada y las pruebas.
//
// Hoy el cliente le manda el comprobante al delivery antes de la entrega, el delivery lo pasa al grupo, Carmen mira que entró el dinero y le da el visto bueno.
// Aquí: el delivery sube la foto con el monto y la forma; a Carmen (quien edita Cobros de tiendas) le llega el aviso grande de pago por adelantado; ella
// responde y el delivery lo ve al momento. Lunes a viernes de 7:00 a 16:00; si en `MINUTOS_PARA_RESPALDO` no responde (o se pide fuera de ese horario), el aviso
// le llega también al respaldo (Gabriela: quien edita `cobros-adelanto-delivery`). Sábado y domingo no hay quien confirme: se valida el lunes.

/** Interruptor (en `mon_config.adelanto_app`): apagado, solo la cuenta de prueba (con los avisos solo a administradores) o todos. */
export type ModoAdelanto = "apagado" | "prueba" | "todos";
export const MODOS_ADELANTO: { id: ModoAdelanto; texto: string }[] = [
  { id: "apagado", texto: "Apagado (siguen con el grupo de WhatsApp)" },
  { id: "prueba", texto: "Solo el usuario de prueba (los avisos, solo a administradores)" },
  { id: "todos", texto: "Encendido para todos los deliverys" },
];
export const leerModoAdelanto = (v: unknown): ModoAdelanto => (v === "prueba" || v === "todos" ? v : "apagado");

/** ¿Le sale el botón a esta cuenta? */
export const adelantoActivoPara = (modo: ModoAdelanto, esPrueba: boolean): boolean => modo === "todos" || (modo === "prueba" && esPrueba);

/** El módulo del respaldo: confirma pagos de los deliverys (sin acreditar nada) y recibe el aviso si Carmen no responde. */
export const MODULO_RESPALDO_ADELANTO = "cobros-adelanto-delivery";

export type EstadoAdelanto = "por_confirmar" | "en_proceso" | "confirmado" | "no_cayo" | "fin_semana";
export const ESTADOS_ADELANTO: readonly EstadoAdelanto[] = ["por_confirmar", "en_proceso", "confirmado", "no_cayo", "fin_semana"];
export const esEstadoAdelanto = (v: unknown): v is EstadoAdelanto => ESTADOS_ADELANTO.includes(v as EstadoAdelanto);

/** Los que esperan algo de Conciliación (salen en su lista). */
export const ESPERAN_CONCILIACION: readonly EstadoAdelanto[] = ["por_confirmar", "en_proceso", "fin_semana"];

export type Tono = "amarillo" | "verde" | "rojo" | "morado";

/** Lo que ve el delivery en la ficha y en «Mi ruta». */
export function avisoDelivery(estado: EstadoAdelanto): { tono: Tono; titulo: string; detalle: string } {
  switch (estado) {
    case "por_confirmar":
      return { tono: "amarillo", titulo: "Pago por confirmar · no entregar todavía", detalle: "Carmen está revisando que entró el dinero. La respuesta sale aquí mismo." };
    case "en_proceso":
      return { tono: "amarillo", titulo: "Transferencia de otro banco · no entregar todavía", detalle: "Cae más tarde (si pagó en la mañana, en la tarde). Cuando caiga, Carmen lo confirma y sale en verde." };
    case "confirmado":
      return { tono: "verde", titulo: "Pago confirmado · puedes entregar", detalle: "No cobres nada: el comprobante ya está en el pedido." };
    case "no_cayo":
      return { tono: "rojo", titulo: "Pago no confirmado · no entregues", detalle: "El dinero no ha caído. Un Yappy o un ACH Express cae al momento: si no aparece, el comprobante puede ser falso." };
    case "fin_semana":
      return { tono: "morado", titulo: "Pagado por adelantado · se valida el lunes", detalle: "Al llegar, pídele al cliente que te muestre el pago en la app de su banco, en su teléfono (no una captura), y tómale una foto. Si no puede, no entregues: reprográmalo para el lunes." };
  }
}

/** Las formas de un pago por adelantado (de las del pedido: Nuvo no cobra por Yappy). */
export const FORMAS_ADELANTO = [
  { id: "yappy", nombre: "Yappy", etiqueta: "YAPPY" },
  { id: "transferencia", nombre: "Transferencia", etiqueta: "TRANSFERENCIA" },
] as const;
export type FormaAdelanto = (typeof FORMAS_ADELANTO)[number]["id"];
export const esFormaAdelanto = (v: unknown): v is FormaAdelanto => FORMAS_ADELANTO.some((f) => f.id === v);
export const etiquetaFormaAdelanto = (f: string | null | undefined): string => FORMAS_ADELANTO.find((x) => x.id === f)?.etiqueta ?? "TRANSFERENCIA";

/** El monto que escribe el delivery («34.99», «$34,99»), mayor que cero. */
export function leerMontoAdelanto(texto: unknown): number | null {
  const t = String(texto ?? "").trim().replace(/[$\s]/g, "").replace(",", ".");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(t)) return null;
  const n = Math.round(Number(t) * 100) / 100;
  return n > 0 ? n : null;
}

export type DecisionAdelanto = "confirmado" | "no_cayo" | "en_proceso";

/**
 * La respuesta de Conciliación. Entre semana: confirmado, no ha caído o transferencia en proceso (esta, solo si todavía no lo estaba). De un fin de semana
 * (ya entregado): entró o no entró. La observación es obligatoria cuando no se confirma.
 */
export function leerRespuestaAdelanto(decision: unknown, observacion: unknown, estado: EstadoAdelanto): { estado: DecisionAdelanto; observacion: string | null } | { error: string } {
  if (!ESPERAN_CONCILIACION.includes(estado)) return { error: "Ese pago ya se respondió." };
  if (decision !== "confirmado" && decision !== "no_cayo" && decision !== "en_proceso") return { error: "Elige una respuesta." };
  if (decision === "en_proceso" && estado !== "por_confirmar") return { error: estado === "fin_semana" ? "Uno del fin de semana se confirma o no: ya se entregó." : "Ya está como transferencia en proceso: confírmalo o di que no cayó." };
  const texto = String(observacion ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (decision !== "confirmado" && texto.length < 3) return { error: "Escribe la observación: el delivery la ve." };
  return { estado: decision, observacion: texto || null };
}

/** Panamá no cambia de hora: UTC−5. */
const enPanama = (iso: string | number | Date) => new Date(new Date(iso).getTime() - 5 * 3_600_000);

/** Sábado o domingo en Panamá: no hay quien confirme. */
export const esFinDeSemana = (iso: string | number | Date): boolean => {
  const d = enPanama(iso).getUTCDay();
  return d === 0 || d === 6;
};

/** El horario de Conciliación (Carmen): lunes a viernes, de 7:00 a 16:00 en Panamá. */
export const HORA_ENTRA = 7;
export const HORA_SALE = 16;
export function enHorarioConciliacion(iso: string | number | Date): boolean {
  if (esFinDeSemana(iso)) return false;
  const h = enPanama(iso).getUTCHours();
  return h >= HORA_ENTRA && h < HORA_SALE;
}

/** Si en este tiempo nadie responde, el aviso le llega también al respaldo (María José pidió de 10 a 15 minutos). */
export const MINUTOS_PARA_RESPALDO = 12;

/** ¿Hay que avisarle al respaldo? Uno por confirmar, sin avisarle todavía: pasaron los minutos o se pidió fuera del horario de Conciliación. */
export function debeAvisarRespaldo(f: { estado: EstadoAdelanto | null; pedidoEn: string | null; respaldoEn: string | null }, ahora: number): boolean {
  if (f.estado !== "por_confirmar" || !f.pedidoEn || f.respaldoEn) return false;
  const pedido = Date.parse(f.pedidoEn);
  if (!Number.isFinite(pedido)) return false;
  return !enHorarioConciliacion(pedido) || ahora - pedido >= MINUTOS_PARA_RESPALDO * 60_000;
}

/**
 * ¿Se puede entregar con el pago por adelantado? Confirmado, sí. Del fin de semana, sí, con la foto del pago en la app del banco del cliente. Los demás, no.
 * null = se puede; si no, lo que se le dice al delivery.
 */
export function bloqueoAdelanto(estado: EstadoAdelanto | null, conFotoBanco: boolean): string | null {
  if (!estado) return null;
  if (estado === "confirmado") return null;
  if (estado === "fin_semana") return conFotoBanco ? null : "Toma la foto del pago en la app del banco del cliente, en su teléfono. Si no puede mostrarlo, no entregues: reprográmalo para el lunes.";
  return avisoDelivery(estado).titulo + ".";
}

/** Las reglas, para la sección de reglas de la app. */
export const REGLAS_ADELANTO: readonly string[] = [
  "Si el cliente te manda el comprobante antes de la entrega, abre el pedido y toca «El cliente pagó por adelantado»: sube la foto del comprobante y pon el monto y la forma de pago. Ya no lo mandes al grupo.",
  "No entregues hasta que el pedido salga en verde: «Pago confirmado · puedes entregar».",
  "En amarillo, «Pago por confirmar»: Carmen lo está revisando. Espera la respuesta en la app.",
  "En rojo, «Pago no confirmado»: el dinero no ha caído. Un Yappy o un ACH Express cae al momento; si no aparece, lo más probable es que el comprobante sea falso. No entregues.",
  "En amarillo, «Transferencia de otro banco»: cae más tarde (si pagan en la mañana, en la tarde). No entregues hasta que salga en verde.",
  "Sábados y domingos no hay quien confirme: márcalo igual con el comprobante. Al llegar, pídele al cliente que te muestre el pago en la app de su banco, en su teléfono (no una captura), tómale una foto y entrega. Si no puede mostrarlo, no entregues y reprográmalo para el lunes.",
  "Al entregar, el comprobante ya está en el pedido: no lo vuelvas a subir. En tu cierre del día cuenta como pago digital.",
];

/** El aviso corto al tocar «El cliente pagó por adelantado» (con la regla del fin de semana si es sábado o domingo). */
export function avisoCorto(finDeSemana: boolean): string[] {
  return finDeSemana
    ? [
        "Hoy no hay quien confirme: el pago se valida el lunes.",
        "Al llegar, pídele al cliente que te muestre el pago en la app de su banco, en su teléfono (no una captura), y tómale una foto.",
        "Si no puede mostrarlo, no entregues: reprográmalo para el lunes.",
      ]
    : ["Sube la foto del comprobante con el monto y la forma de pago.", "No entregues hasta que salga en verde: «Pago confirmado».", "Si sale en rojo, el dinero no ha caído: no entregues."];
}
