import { test } from "node:test";
import assert from "node:assert/strict";
import { DE_PLATAFORMA, SERVICIOS_CONEXION, TAREAS_ESPACIO, cualNormal, esDeConexion, rutaDe, servicioDe, valorLimpio, variableDe } from "./catalogo-conexiones";

const s = (c: string) => servicioDe(c)!;
test("lo que distingue una conexión queda como en el nombre de la variable", () => {
  assert.equal(cualNormal(s("shopify"), " Mí Tienda PA "), "MI_TIENDA_PA");
  assert.equal(cualNormal(s("shopify"), "!"), null);
  assert.equal(cualNormal(s("whatsapp"), "+507 6123-4567"), "50761234567");
  assert.equal(cualNormal(s("whatsapp"), "123"), null);
  assert.equal(cualNormal(s("zadarma"), "pa"), "PA");
  assert.equal(cualNormal(s("monday"), "lo que sea"), "");
});
test("un dato mal escrito no entra, y uno que rompería una cabecera tampoco", () => {
  const dominio = s("shopify").campos[0], clave = s("monday").campos[0];
  assert.deepEqual(valorLimpio(dominio, "https://Mi-Tienda.myshopify.com/admin"), { valor: "mi-tienda.myshopify.com" });
  assert.deepEqual(valorLimpio(dominio, "mi-tienda"), { valor: "mi-tienda.myshopify.com" });
  for (const malo of ["mitienda.com", "x.myshopify.com.malo.com", "127.0.0.1", "a b.myshopify.com"]) assert.ok("error" in valorLimpio(dominio, malo), malo);
  for (const malo of ["abc\r\nX-Otra: 1", "clavé-larga", "ab"]) assert.ok("error" in valorLimpio(clave, malo), JSON.stringify(malo));
});
test("ninguna conexión está entre lo que se comparte de la plataforma", () => assert.deepEqual(DE_PLATAFORMA.filter(esDeConexion), []));
test("cada dato de la pantalla se reconoce como conexión, y cada tarea pide un servicio que existe", () => {
  for (const x of SERVICIOS_CONEXION) for (const v of [...x.campos.map((c) => c.variable), ...(x.inventa ?? [])]) assert.ok(esDeConexion(variableDe(v, "PA")) || esDeConexion(variableDe(v, "50761234567")), v);
  assert.deepEqual(TAREAS_ESPACIO.flatMap((t) => t.necesita).filter((n) => !servicioDe(n)), []);
});
test("el mismo celular de México, con o sin el 1, es una sola ruta", () => {
  assert.equal(rutaDe(s("whatsapp"), "5215540921878", {})!.ruta, rutaDe(s("whatsapp"), "525540921878", {})!.ruta);
});
