import { test } from "node:test";
import assert from "node:assert/strict";
import { campoProductoVinculado, textoProductoVinculado } from "./buscar-producto";

test("junta SKU, nombre, N.º y código de barras", () => {
  const t = textoProductoVinculado({ codigo: "ACEITE/ANTICELULITICO", nombre: "Aceite de Masaje", numero: 484, barras: "2000000004841" });
  assert.match(t, /ACEITE\/ANTICELULITICO/);
  assert.match(t, /Aceite de Masaje/);
  assert.match(t, /#0484/);
  assert.match(t, /2000000004841/);
});

test("sin producto vinculado queda vacío", () => {
  assert.equal(textoProductoVinculado(null), "");
  assert.equal(textoProductoVinculado(undefined), "");
});

test("el campo encuentra la fila por el SKU aunque el nombre de la publicación sea otro", () => {
  type F = { nombre: string; sku: { codigo: string; nombre: string } | null };
  const campo = campoProductoVinculado<F>((f) => f.sku);
  const fila: F = { nombre: "Aceite M3 Naturals 240ml Anticelulitico", sku: { codigo: "ACEITE/ANTICELULITICO", nombre: "Aceite de Masaje" } };
  assert.equal(campo.sinCsv, true);
  assert.ok(campo.valor(fila).includes("ACEITE/ANTICELULITICO"));
});
