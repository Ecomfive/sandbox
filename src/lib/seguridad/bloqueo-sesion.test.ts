// Contraseña temporal en la puerta (auditoría de seguridad, 7 dic 2026): `getUsuarioActual` no da módulos mientras la sesión tenga
// algo pendiente, y el orden es primero los dos pasos y después la contraseña (sin vueltas en redondo entre las dos pantallas).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { tieneContrasenaTemporal } from "../cuenta/contrasena";
import { RUTA_DOS_PASOS, destinoTrasDosPasos, type EstadoDosPasos } from "./dos-pasos";
import { RUTA_ELEGIR_CONTRASENA, bloqueoDeSesion } from "./bloqueo-sesion";

test("con la contraseña temporal y los dos pasos al día, la sesión queda bloqueada hasta elegirla", () => {
  for (const dosPasos of ["listo", "invitar", "libre"] as EstadoDosPasos[]) {
    assert.equal(bloqueoDeSesion({ dosPasos, claveTemporal: true }), "clave-temporal", dosPasos);
    assert.equal(bloqueoDeSesion({ dosPasos, claveTemporal: false }), null, dosPasos);
  }
});

test("los dos pasos pendientes van antes que la contraseña temporal", () => {
  for (const dosPasos of ["pedir-codigo", "activar"] as EstadoDosPasos[]) {
    assert.equal(bloqueoDeSesion({ dosPasos, claveTemporal: true }), "dos-pasos", dosPasos);
    assert.equal(bloqueoDeSesion({ dosPasos, claveTemporal: false }), "dos-pasos", dosPasos);
  }
});

test("sin poder leer el estado de los dos pasos no se abre", () => {
  assert.equal(bloqueoDeSesion({ dosPasos: null, claveTemporal: false }), "dos-pasos");
  assert.equal(bloqueoDeSesion({ dosPasos: undefined, claveTemporal: true }), "dos-pasos");
});

test("solo la marca `clave_temporal === true` del app_metadata cuenta como temporal", () => {
  assert.equal(tieneContrasenaTemporal({ app_metadata: { clave_temporal: true } }), true);
  assert.equal(tieneContrasenaTemporal({ app_metadata: { clave_temporal: false } }), false);
  assert.equal(tieneContrasenaTemporal({ app_metadata: { clave_temporal: "true" } }), false);
  assert.equal(tieneContrasenaTemporal({ app_metadata: {} }), false);
  assert.equal(tieneContrasenaTemporal(null), false);
});

test("después de los dos pasos se puede volver a /elegir-contrasena (sin caer en /dos-pasos otra vez)", () => {
  assert.equal(destinoTrasDosPasos(RUTA_ELEGIR_CONTRASENA), RUTA_ELEGIR_CONTRASENA);
  assert.notEqual(RUTA_ELEGIR_CONTRASENA, RUTA_DOS_PASOS);
});

// Lo que no se puede probar sin servidor, revisado en el código: la regla está en la puerta y no solo en el layout.
const leer = (ruta: string) => readFileSync(resolve(__dirname, ruta), "utf8");

test("getUsuarioActual pasa por bloqueoDeSesion y mira la marca de contraseña temporal", () => {
  const auth = leer("../auth.ts");
  const puerta = auth.slice(auth.indexOf("export const getUsuarioActual"), auth.indexOf("export const getCuentaParaCambiarContrasena"));
  assert.match(puerta, /acceso\.bloqueo === null \? acceso\.usuario : null/);
  assert.match(puerta, /bloqueoDeSesion\(\{ dosPasos: dos\?\.estado, claveTemporal: tieneContrasenaTemporal\(sesion\) \}\)/);
  // irSinPerfil manda a elegir la contraseña después de los dos pasos.
  const ir = auth.slice(auth.indexOf("export async function irSinPerfil"));
  assert.ok(ir.indexOf("irADosPasosSiFalta()") < ir.indexOf("irAElegirContrasenaSiFalta()"));
});

test("cambiarMiContrasena y /elegir-contrasena no dependen de getUsuarioActual (que es null con la temporal)", () => {
  const accion = leer("../cuenta/contrasena-actions.ts");
  assert.doesNotMatch(accion, /getUsuarioActual\(|registrarAuditoria\(/);
  assert.match(accion, /getCuentaParaCambiarContrasena\(\)/);
  const pagina = leer("../../app/elegir-contrasena/page.tsx");
  assert.doesNotMatch(pagina, /getUsuarioActual\(|requireModulo\(/);
  assert.match(pagina, /getCuentaParaCambiarContrasena\(\)/);
});
