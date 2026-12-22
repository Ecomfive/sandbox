import { strict as assert } from "node:assert";
import { test } from "node:test";
import { motivoDeFallo } from "./fallo-whatsapp";

test("el código de Meta se dice en español, venga donde venga", () => {
  for (const m of [
    { error_code: 130472 },
    { error: { code: "130472", title: "User's number is part of an experiment" } },
    { errors: [{ code: 130472 }] },
    { failed_reason: "(#130472) User's number is part of an experiment" },
    { error_details: '{"code":130472}' },
  ])
    assert.match(motivoDeFallo(m)!, /experimento de WhatsApp/, JSON.stringify(m));
  assert.match(motivoDeFallo({ error_code: 131047 })!, /más de 24 h/);
});

test("sin código conocido sale lo que diga iComfly", () => {
  const texto = "Este usuario es parte de un experimento de WhatsApp y no recibe ciertos mensajes.";
  assert.match(motivoDeFallo({ error_message: texto })!, /experimento de WhatsApp/);
  assert.equal(motivoDeFallo({ error_message: "No se pudo entregar el archivo" }), "No se pudo entregar el archivo");
  assert.equal(motivoDeFallo({ error: { code: 139999, message: "Algo raro" } }), "Algo raro (código 139999)");
});

test("sin motivo no se inventa, y lo que no es de error no se lee", () => {
  assert.equal(motivoDeFallo({ status: "failed", content: "Hola, tu código es 131047" }), null);
  assert.equal(motivoDeFallo({ error: null, error_message: "" }), null);
});
