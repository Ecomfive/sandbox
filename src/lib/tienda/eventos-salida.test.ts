import assert from "node:assert/strict";
import test from "node:test";
import { alFallarSalida, avisarFalloSalida, textoDeFallo } from "./eventos-salida";

test("el aviso dice qué no salió, a quién y por qué", () => {
  assert.equal(textoDeFallo({ tipo: "texto", cliente: "Oliver", motivo: "Teléfono no válido." }), "No se envió el mensaje a Oliver: Teléfono no válido. Abre el chat para reintentarlo.");
  assert.equal(textoDeFallo({ tipo: "archivo", cliente: null, motivo: "El archivo pesa más de 16 MB." }), "No se envió el archivo: El archivo pesa más de 16 MB. Abre el chat para reintentarlo.");
});

test("quien escucha recibe el fallo y deja de recibirlo al darse de baja", () => {
  const vistos: string[] = [];
  const baja = alFallarSalida((f) => vistos.push(f.motivo));
  avisarFalloSalida({ tipo: "texto", cliente: null, motivo: "uno" });
  baja();
  avisarFalloSalida({ tipo: "texto", cliente: null, motivo: "dos" });
  assert.deepEqual(vistos, ["uno"]);
});
