import { test } from "node:test";
import assert from "node:assert/strict";
import { analizarLogs, analizarSaldo, decidirAviso, entradasDeLogs, PATRON_SIN_CREDITOS, resumenDeLogs, textoDelAviso, textoDelAvisoDeSaldo } from "./ia-icomfly";

const AHORA = Date.parse("2026-12-30T15:00:00Z");

test("reconoce lo que dicen los proveedores cuando se acaba el saldo", () => {
  for (const t of [
    "Error 402: Insufficient Balance",
    "insufficient_quota: You exceeded your current quota",
    "Payment Required",
    "Saldo insuficiente en tu proveedor de IA",
    "Los créditos de IA se agotaron",
    "Se agotaron los créditos",
    "Créditos de IA agotados",
    "Tu proveedor de IA (deepseek) reportó que se agotaron los créditos",
    "out of credits",
  ]) assert.match(t, PATRON_SIN_CREDITOS, t);
  for (const t of ["timeout al llamar al modelo", "El cliente pregunta por el saldo de su pedido", "error 500", "rate limit"]) assert.doesNotMatch(t, PATRON_SIN_CREDITOS, t);
});

test("lee las entradas de los dos registros del bot", () => {
  const e = entradasDeLogs({ rango_dias: 1, chatbot_logs: { total: 1, entries: [{ id: 1, created_at: "2026-12-30T14:30:00Z", error: "x" }] }, ai_agent_logs: { total: 1, entries: ["a"] } });
  assert.deepEqual(e.map((x) => [x.fuente, x.en !== null]), [["chatbot_logs", true], ["ai_agent_logs", false]]);
  assert.deepEqual(entradasDeLogs({ ok: true }), []);
  assert.deepEqual(entradasDeLogs(null), []);
});

test("sin créditos: una entrada reciente que lo dice; las viejas no cuentan", () => {
  const reciente = { ai_agent_logs: { entries: [{ created_at: "2026-12-30T14:50:00Z", error: "Error 402: Insufficient Balance (deepseek)" }] } };
  const a = analizarLogs(reciente, AHORA);
  assert.equal(a.sinCreditos, true);
  assert.match(a.ejemplo ?? "", /Insufficient Balance/);
  const vieja = { ai_agent_logs: { entries: [{ created_at: "2026-12-30T08:00:00Z", error: "Insufficient Balance" }] } };
  assert.equal(analizarLogs(vieja, AHORA).sinCreditos, false);
  // Una entrada sin fecha cuenta como reciente.
  assert.equal(analizarLogs({ chatbot_logs: { entries: ["insufficient_quota"] } }, AHORA).sinCreditos, true);
  assert.equal(analizarLogs({ chatbot_logs: { entries: [] }, ai_agent_logs: { entries: [] } }, AHORA).sinCreditos, false);
});

test("el ejemplo no lleva teléfonos, correos ni enlaces", () => {
  const a = analizarLogs({ ai_agent_logs: { entries: [{ error: "Insufficient Balance para +507 6123 4567 ana@correo.com https://x.com/a" }] } }, AHORA);
  assert.doesNotMatch(a.ejemplo ?? "", /6123|ana@|https/);
});

test("avisa la primera vez, repite cada 6 horas y da por resuelto cuando ya no hay señal", () => {
  const primera = decidirAviso(null, true, AHORA);
  assert.equal(primera.avisar, true);
  assert.equal(primera.estado.desde, AHORA);
  const luego = decidirAviso(primera.estado, true, AHORA + 3_600_000);
  assert.equal(luego.avisar, false);
  assert.equal(luego.estado.desde, AHORA);
  const repetido = decidirAviso(luego.estado, true, AHORA + 7 * 3_600_000);
  assert.equal(repetido.avisar, true);
  const bien = decidirAviso(repetido.estado, false, AHORA + 8 * 3_600_000);
  assert.deepEqual([bien.avisar, bien.resuelto, bien.estado.sinCreditos], [false, true, false]);
  assert.equal(decidirAviso(null, false, AHORA).resuelto, false);
});

test("el aviso dice la tienda y qué hacer", () => {
  const t = textoDelAviso(["Kenku", "Nuvo"], "Insufficient Balance");
  assert.match(t.titulo, /todas las tiendas/);
  assert.match(t.texto, /Kenku, Nuvo/);
  assert.match(t.texto, /requerimiento humano/);
  assert.doesNotMatch(textoDelAviso([], null).texto, /Se vio en/);
  assert.match(t.texto, /Insufficient Balance/);
  assert.ok(t.texto.length <= 600);
});

test("el resumen para la prueba no trae datos de clientes", () => {
  assert.equal(resumenDeLogs({ ai_agent_logs: { entries: [] } }), "sin entradas");
  assert.doesNotMatch(resumenDeLogs({ chatbot_logs: { entries: ["error con +50761234567 y x@y.com"] } }), /50761234567|x@y/);
  assert.match(resumenDeLogs({ ai_agent_logs: { entries: ["ok", "Insufficient Balance"] } }), /con señal de saldo: 1/);
});

test("el saldo de DeepSeek: ok, pocos créditos, agotado y lo que no se entiende", () => {
  const con = (total: string, moneda = "USD", disponible = true) => ({ is_available: disponible, balance_infos: [{ currency: moneda, total_balance: total, granted_balance: "0.00", topped_up_balance: total }] });
  assert.deepEqual(analizarSaldo(con("12.34")), { nivel: "ok", texto: "12.34 USD" });
  assert.equal(analizarSaldo(con("4.99")).nivel, "bajo");
  assert.equal(analizarSaldo(con("5.00")).nivel, "ok");
  assert.equal(analizarSaldo(con("0.00")).nivel, "agotado");
  assert.equal(analizarSaldo(con("20.00", "USD", false)).nivel, "agotado");
  // En yuanes el umbral es otro (35), no los 5 de los dólares.
  assert.equal(analizarSaldo(con("20.00", "CNY")).nivel, "bajo");
  assert.equal(analizarSaldo(con("80.00", "CNY")).nivel, "ok");
  // Si hay dólares y yuanes, manda el dólar.
  assert.equal(analizarSaldo({ is_available: true, balance_infos: [{ currency: "CNY", total_balance: "1.00" }, { currency: "USD", total_balance: "30.00" }] }).nivel, "ok");
  // Lo que no se entiende nunca avisa.
  for (const raro of [null, "x", {}, { balance_infos: [] }, { balance_infos: [{ currency: "USD", total_balance: "mucho" }] }]) assert.equal(analizarSaldo(raro).nivel, "desconocido");
});

test("el aviso del saldo dice cuánto queda y no menciona ninguna llave", () => {
  const agotado = textoDelAvisoDeSaldo({ nivel: "agotado", texto: "0.00 USD" });
  assert.match(agotado.titulo, /sin créditos/);
  assert.match(agotado.texto, /0\.00 USD/);
  const bajo = textoDelAvisoDeSaldo({ nivel: "bajo", texto: "3.20 USD" });
  assert.match(bajo.titulo, /3\.20 USD/);
  assert.doesNotMatch(bajo.texto + agotado.texto, /sk-|Bearer|llave de la API/i);
});

test("pocos créditos avisa cada 24 horas y, si después se acaban, avisa otra vez al momento", () => {
  const primera = decidirAviso(null, true, AHORA, "bajo");
  assert.equal(primera.avisar, true);
  assert.equal(decidirAviso(primera.estado, true, AHORA + 7 * 3_600_000, "bajo").avisar, false);
  assert.equal(decidirAviso(primera.estado, true, AHORA + 25 * 3_600_000, "bajo").avisar, true);
  const seAcabo = decidirAviso(primera.estado, true, AHORA + 3_600_000, "agotado");
  assert.equal(seAcabo.avisar, true);
  assert.equal(seAcabo.estado.nivel, "agotado");
  // Ya agotado, no vuelve a avisar hasta las 6 horas.
  assert.equal(decidirAviso(seAcabo.estado, true, AHORA + 2 * 3_600_000, "agotado").avisar, false);
  // Un estado guardado antes de existir el nivel se trata como agotado.
  assert.equal(decidirAviso({ sinCreditos: true, desde: AHORA, avisadoEn: AHORA }, true, AHORA + 3_600_000, "agotado").avisar, false);
});
