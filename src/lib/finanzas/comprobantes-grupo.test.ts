import assert from "node:assert/strict";
import { test } from "node:test";
import { aplicarCambios, CARPETA_GRUPO, leerCambiosComprobantes, leerComprobantes, rutaDeGrupo, seEditaEntero } from "./comprobantes-grupo";

const r = (n: string) => `${CARPETA_GRUPO}${n}`;
const c = (n: string) => ({ ruta: r(n), nombre: n, tipo: "application/pdf" });

test("rutaDeGrupo: solo su carpeta y sin salirse de ella", () => {
  assert.equal(rutaDeGrupo(r("a-1.pdf")), true);
  for (const mala of [CARPETA_GRUPO, "financiamientos/pagos/a.pdf", r("../otro.pdf"), r("a b.pdf"), r("%2e%2e/x"), null, 3]) assert.equal(rutaDeGrupo(mala), false);
});

test("leerComprobantes: ignora lo que no sirve y pone nombre", () => {
  assert.deepEqual(leerComprobantes([c("a.pdf"), { ruta: "otra/x.pdf" }, null, { ruta: r("b.png") }]), [c("a.pdf"), { ruta: r("b.png"), nombre: "comprobante", tipo: "" }]);
  assert.deepEqual(leerComprobantes(null), []);
});

test("leerCambiosComprobantes: vacío, válido, repetido y malo", () => {
  assert.deepEqual(leerCambiosComprobantes(null, ""), { nuevos: [], quitar: [] });
  assert.deepEqual(leerCambiosComprobantes(JSON.stringify([c("a.pdf"), c("a.pdf")]), JSON.stringify([r("b.pdf")])), { nuevos: [{ ruta: r("a.pdf"), nombre: "a.pdf" }], quitar: [r("b.pdf")] });
  assert.ok("error" in leerCambiosComprobantes("{", null));
  assert.ok("error" in leerCambiosComprobantes(JSON.stringify([{ ruta: "financiamientos/pagos/x.pdf" }]), null));
  assert.ok("error" in leerCambiosComprobantes(null, JSON.stringify(["../x"])));
  assert.ok("error" in leerCambiosComprobantes(JSON.stringify(Array.from({ length: 11 }, (_, i) => c(`${i}.pdf`))), null));
});

test("aplicarCambios: quita, agrega y respeta el máximo", () => {
  assert.deepEqual(aplicarCambios([c("a"), c("b")], [c("x")], [r("a"), r("no-esta")]), { lista: [c("b"), c("x")], sobran: [r("a")] });
  const diez = Array.from({ length: 10 }, (_, i) => c(String(i)));
  assert.ok("error" in aplicarCambios(diez, [c("x")], []));
  assert.ok("lista" in aplicarCambios(diez, [c("x")], [r("0")]));
});

test("seEditaEntero: a mano y del Excel sí; lo que nace en otra parte, no", () => {
  const m = { origen: "manual", financiamiento: null, vinculoDe: null, pagoId: null };
  assert.equal(seEditaEntero(m), true);
  assert.equal(seEditaEntero({ ...m, origen: "excel" }), true);
  for (const x of [{ origen: "libro" }, { origen: "clickup" }, { origen: "sistema" }, { vinculoDe: "v" }, { pagoId: "p" }, { financiamiento: "f" }]) assert.equal(seEditaEntero({ ...m, ...x }), false);
});
