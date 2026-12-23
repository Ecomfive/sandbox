import { test } from "node:test";
import assert from "node:assert/strict";
import { ajustarOnConflict } from "./on-conflict";

const mapa = { fin_config: [["clave"]], fin_dropi_mensual: [["periodo", "pais_id", "plataforma"]] };

test("una llave natural que pasó a ser por espacio recibe workspace_id", () => assert.deepEqual(ajustarOnConflict("fin_config", ["clave"], mapa), ["workspace_id", "clave"]));
test("el orden de las columnas no importa", () => assert.deepEqual(ajustarOnConflict("fin_dropi_mensual", ["plataforma", "periodo", "pais_id"], mapa), ["workspace_id", "plataforma", "periodo", "pais_id"]));
test("lo que ya lleva workspace_id no se toca", () => assert.deepEqual(ajustarOnConflict("fin_config", ["workspace_id", "clave"], mapa), ["workspace_id", "clave"]));
test("otra llave o otra tabla: igual que antes", () => {
  assert.deepEqual(ajustarOnConflict("fin_config", ["id"], mapa), ["id"]);
  assert.deepEqual(ajustarOnConflict("otra", ["clave"], mapa), ["clave"]);
});
test("el mapa generado trae las llaves cambiadas por la migración 1207", () => {
  assert.deepEqual(ajustarOnConflict("fin_config", ["clave"]), ["workspace_id", "clave"]);
});
