import assert from "node:assert/strict";
import test from "node:test";
import { mensajeTiempoEntrega, respuestasEntregaChat } from "./chat-tienda-mensajes";

test("mensajeTiempoEntrega arma el mensaje de Ciudad y de Servientrega con el primer nombre", () => {
  const c = mensajeTiempoEntrega("ciudad", "maría pérez");
  assert.match(c, /^Hola María 👋/);
  assert.match(c, /24 a 48 horas/);

  const s = mensajeTiempoEntrega("servientrega", null);
  assert.match(s, /^Hola 👋/);
  assert.match(s, /A partir de 2 días después de la confirmación, Servientrega se comunicará contigo/);
});

test("respuestasEntregaChat prioriza Servientrega cuando la zona es interior", () => {
  const interior = respuestasEntregaChat("interior", "Ana");
  assert.equal(interior[0].tipo, "servientrega");
  assert.equal(interior[1].tipo, "ciudad");

  const ciudad = respuestasEntregaChat("ciudad", "Ana");
  assert.equal(ciudad[0].tipo, "ciudad");
});
