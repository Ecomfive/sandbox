import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { alertaDeBloqueo, alertaDeLimitado, esCuentaBloqueada, interpretarSalud, TIPOS_ALERTA_CUENTA, tituloBloqueo } from "./cuenta-bloqueada";
import { errorDeEntrega, errorEnEspanol } from "./ventana";

describe("cuenta bloqueada (131031)", () => {
  it("reconoce el error de un mensaje fallido", () => {
    assert.equal(esCuentaBloqueada("131031: Business account has been locked."), true);
    assert.equal(esCuentaBloqueada("130497: Business account is restricted"), false);
    assert.equal(esCuentaBloqueada(null), false);
  });
  it("lo dice en español en el chat y en el envío directo", () => {
    assert.match(errorDeEntrega("131031: Business account has been locked.") ?? "", /Business Support Home/);
    assert.match(errorEnEspanol(131031, "Account has been locked"), /131031/);
  });
  it("la alerta es crítica y el título no cambia entre mensajes", () => {
    const a = alertaDeBloqueo("+507 6198 6830", null);
    assert.equal(a.severidad, "critica");
    assert.equal(a.titulo, tituloBloqueo("+507 6198 6830"));
    assert.ok(TIPOS_ALERTA_CUENTA.includes(a.tipo as (typeof TIPOS_ALERTA_CUENTA)[number]));
    assert.equal(alertaDeLimitado("+507", null).severidad, "aviso");
  });
});

describe("interpretarSalud", () => {
  it("una cuenta sin problemas está disponible", () => {
    assert.deepEqual(interpretarSalud({ health_status: { can_send_message: "AVAILABLE", entities: [{ entity_type: "PHONE_NUMBER", id: "1", can_send_message: "AVAILABLE" }] } }), { estado: "disponible", detalle: null });
  });
  it("una cuenta bloqueada trae qué parte y la solución", () => {
    const s = interpretarSalud({
      health_status: {
        can_send_message: "BLOCKED",
        entities: [
          { entity_type: "PHONE_NUMBER", can_send_message: "AVAILABLE" },
          { entity_type: "WABA", can_send_message: "BLOCKED", errors: [{ error_code: 141010, error_description: "La cuenta está restringida", possible_solution: "Pide una revisión" }] },
        ],
      },
    });
    assert.equal(s.estado, "bloqueado");
    assert.match(s.detalle ?? "", /Bloqueado: la cuenta de WhatsApp \(La cuenta está restringida → Pide una revisión\)/);
  });
  it("si el general no viene, manda lo peor de las partes", () => {
    assert.equal(interpretarSalud({ health_status: { entities: [{ entity_type: "WABA", can_send_message: "LIMITED", additional_info: ["Tope diario"] }] } }).estado, "limitado");
  });
  it("lo que no se entiende queda desconocido, nunca bloqueado", () => {
    assert.equal(interpretarSalud({}).estado, "desconocido");
    assert.equal(interpretarSalud("error").estado, "desconocido");
    assert.equal(interpretarSalud({ health_status: { can_send_message: "ALGO_NUEVO" } }).estado, "desconocido");
  });
});
