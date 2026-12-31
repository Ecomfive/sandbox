import { test } from "node:test";
import assert from "node:assert/strict";
import {
  adelantoActivoPara,
  avisoCorto,
  avisoDelivery,
  bloqueoAdelanto,
  debeAvisarRespaldo,
  enHorarioConciliacion,
  esFinDeSemana,
  leerModoAdelanto,
  leerMontoAdelanto,
  leerRespuestaAdelanto,
  MINUTOS_PARA_RESPALDO,
} from "./pago-adelanto";

// Panamá = UTC−5. El lunes 4 de enero de 2027.
const lunes = (h: number, m = 0) => Date.UTC(2027, 0, 4, h + 5, m);

test("el interruptor: apagado por defecto; prueba solo para la cuenta de prueba", () => {
  assert.equal(leerModoAdelanto(null), "apagado");
  assert.equal(leerModoAdelanto("otra cosa"), "apagado");
  assert.equal(adelantoActivoPara("apagado", true), false);
  assert.equal(adelantoActivoPara("prueba", true), true);
  assert.equal(adelantoActivoPara("prueba", false), false);
  assert.equal(adelantoActivoPara("todos", false), true);
});

test("los colores y textos que pidió María José", () => {
  assert.deepEqual([avisoDelivery("por_confirmar").tono, avisoDelivery("por_confirmar").titulo], ["amarillo", "Pago por confirmar · no entregar todavía"]);
  assert.deepEqual([avisoDelivery("confirmado").tono, avisoDelivery("confirmado").titulo], ["verde", "Pago confirmado · puedes entregar"]);
  assert.deepEqual([avisoDelivery("no_cayo").tono, avisoDelivery("no_cayo").titulo], ["rojo", "Pago no confirmado · no entregues"]);
  assert.deepEqual([avisoDelivery("en_proceso").tono, avisoDelivery("en_proceso").titulo], ["amarillo", "Transferencia de otro banco · no entregar todavía"]);
  assert.equal(avisoDelivery("fin_semana").titulo, "Pagado por adelantado · se valida el lunes");
});

test("el monto: mayor que cero, con coma o signo", () => {
  assert.equal(leerMontoAdelanto("34.99"), 34.99);
  assert.equal(leerMontoAdelanto("$34,99"), 34.99);
  assert.equal(leerMontoAdelanto("0"), null);
  assert.equal(leerMontoAdelanto("abc"), null);
});

test("la respuesta de Conciliación: observación obligatoria si no se confirma", () => {
  assert.deepEqual(leerRespuestaAdelanto("confirmado", "", "por_confirmar"), { estado: "confirmado", observacion: null });
  assert.ok("error" in leerRespuestaAdelanto("no_cayo", "", "por_confirmar"));
  assert.deepEqual(leerRespuestaAdelanto("no_cayo", "No aparece en Yappy", "por_confirmar"), { estado: "no_cayo", observacion: "No aparece en Yappy" });
  assert.deepEqual(leerRespuestaAdelanto("en_proceso", "ACH de BAC", "por_confirmar"), { estado: "en_proceso", observacion: "ACH de BAC" });
  // En proceso, después se confirma o no cayó; no vuelve a «en proceso».
  assert.ok("error" in leerRespuestaAdelanto("en_proceso", "otra vez", "en_proceso"));
  assert.deepEqual(leerRespuestaAdelanto("confirmado", "Cayó a las 3", "en_proceso"), { estado: "confirmado", observacion: "Cayó a las 3" });
  // Del fin de semana: entró o no entró.
  assert.ok("error" in leerRespuestaAdelanto("en_proceso", "x x x", "fin_semana"));
  assert.ok("error" in leerRespuestaAdelanto("confirmado", "", "confirmado"));
  assert.ok("error" in leerRespuestaAdelanto("otra", "", "por_confirmar"));
});

test("fin de semana y horario de Carmen (lunes a viernes, 7:00 a 16:00 de Panamá)", () => {
  assert.equal(esFinDeSemana(Date.UTC(2027, 0, 2, 15)), true); // sábado 10:00
  assert.equal(esFinDeSemana(Date.UTC(2027, 0, 3, 15)), true); // domingo
  assert.equal(esFinDeSemana(lunes(10)), false);
  // El domingo 23:00 de Panamá ya es lunes en UTC, pero sigue siendo domingo.
  assert.equal(esFinDeSemana(Date.UTC(2027, 0, 4, 4)), true);
  assert.equal(enHorarioConciliacion(lunes(6, 59)), false);
  assert.equal(enHorarioConciliacion(lunes(7)), true);
  assert.equal(enHorarioConciliacion(lunes(15, 59)), true);
  assert.equal(enHorarioConciliacion(lunes(16)), false);
});

test("al respaldo: a los minutos sin respuesta, o de una vez si se pidió fuera del horario", () => {
  const pedido = new Date(lunes(9)).toISOString();
  const f = { estado: "por_confirmar" as const, pedidoEn: pedido, respaldoEn: null };
  assert.equal(debeAvisarRespaldo(f, lunes(9, MINUTOS_PARA_RESPALDO - 1)), false);
  assert.equal(debeAvisarRespaldo(f, lunes(9, MINUTOS_PARA_RESPALDO)), true);
  assert.equal(debeAvisarRespaldo({ ...f, respaldoEn: pedido }, lunes(10)), false);
  assert.equal(debeAvisarRespaldo({ ...f, estado: "en_proceso" }, lunes(10)), false);
  const tarde = new Date(lunes(16, 30)).toISOString();
  assert.equal(debeAvisarRespaldo({ ...f, pedidoEn: tarde }, lunes(16, 31)), true);
});

test("entregar con el pago por adelantado: confirmado sí; fin de semana con la foto del banco; los demás no", () => {
  assert.equal(bloqueoAdelanto(null, false), null);
  assert.equal(bloqueoAdelanto("confirmado", false), null);
  assert.ok(bloqueoAdelanto("fin_semana", false));
  assert.equal(bloqueoAdelanto("fin_semana", true), null);
  assert.ok(bloqueoAdelanto("por_confirmar", true));
  assert.ok(bloqueoAdelanto("en_proceso", true));
  assert.ok(bloqueoAdelanto("no_cayo", true));
});

test("el aviso corto lleva la regla del sábado solo el fin de semana", () => {
  assert.ok(avisoCorto(true).some((l) => l.includes("app de su banco")));
  assert.ok(!avisoCorto(false).some((l) => l.includes("app de su banco")));
});
