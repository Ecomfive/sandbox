import assert from "node:assert/strict";
import test from "node:test";
import { filtrarProductosEnvio, mismosDelPedido, normalizarTexto, palabrasDeBusqueda } from "./buscar-producto-envio";

const cepillo = { varianteId: "v1", nombre: "Cepillo Nebulizador Autolimpiante – Desenredo, Suavidad y Control del Frizz (Recargable USB)", skuMaestroId: "m1" };
const otro = { varianteId: "v2", nombre: "Plancha Alisadora Cerámica", skuMaestroId: "m2" };
const rojo = { varianteId: "v3", nombre: "Cepillo Nebulizador Autolimpiante – Rojo", skuMaestroId: "m3" };

test("cambio: se normaliza sin tildes, guiones largos ni paréntesis", () => {
  assert.equal(normalizarTexto("Autolimpiante – Desenredo (USB)"), "autolimpiante desenredo usb");
  assert.deepEqual(palabrasDeBusqueda("x1 cepillo X2 Nebulizador"), ["cepillo", "nebulizador"]);
});

test("cambio: la frase pegada con «x1» y el nombre completo encuentran el producto", () => {
  const q = "x1 cepillo Cepillo Nebulizador Autolimpiante – Desenredo, Suavidad y Control del Frizz (Recargable USB)";
  assert.deepEqual(filtrarProductosEnvio([cepillo, otro, rojo], q).map((p) => p.varianteId), ["v1"]);
});

test("cambio: las palabras valen en cualquier orden y sin tildes", () => {
  assert.deepEqual(filtrarProductosEnvio([cepillo, otro], "USB recargable CEPILLO").map((p) => p.varianteId), ["v1"]);
  assert.deepEqual(filtrarProductosEnvio([cepillo, otro], "ceramica").map((p) => p.varianteId), ["v2"]);
});

test("cambio: una terminación distinta en una palabra larga todavía lo encuentra", () => {
  assert.deepEqual(filtrarProductosEnvio([cepillo, otro], "cepillo autolimpiable").map((p) => p.varianteId), ["v1"]);
});

test("cambio: lo exacto manda sobre lo aproximado, y sin texto no hay lista", () => {
  assert.deepEqual(filtrarProductosEnvio([cepillo, rojo], "nebulizador rojo").map((p) => p.varianteId), ["v3"]);
  assert.deepEqual(filtrarProductosEnvio([cepillo, otro], "   "), []);
  assert.deepEqual(filtrarProductosEnvio([cepillo, otro], "zapatos"), []);
});

test("cambio: el mismo producto del pedido se reconoce por su producto o por su nombre", () => {
  assert.deepEqual(mismosDelPedido([cepillo, otro, rojo], [{ producto: "Otro nombre", skuMaestroId: "m1" }]).map((p) => p.varianteId), ["v1"]);
  assert.deepEqual(mismosDelPedido([cepillo, otro], [{ producto: "plancha alisadora ceramica", skuMaestroId: null }]).map((p) => p.varianteId), ["v2"]);
  assert.deepEqual(mismosDelPedido([cepillo], [{ producto: "No existe", skuMaestroId: null }]), []);
});
