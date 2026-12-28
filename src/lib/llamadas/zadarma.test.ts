import assert from "node:assert/strict";
import { test } from "node:test";
import { firmaZadarma, numeroEscrito, numeroParaLlamar, numeroPermitido, parametrosZadarma } from "./zadarma";

// Las firmas esperadas salieron del cliente oficial de Python de Zadarma (urlencode de los parámetros ordenados, md5, HMAC-SHA1 en hexadecimal, base64).
test("firma igual a la del cliente oficial", () => {
  const s = "secreto-de-prueba";
  assert.equal(firmaZadarma("/v1/info/balance/", { format: "json" }, s), "NDI1ZWZjMjE2ZGUzOWQzZmY3ZDVjNTVjYTVmMDQ4OWFjZDZjNzRkNA==");
  assert.equal(firmaZadarma("/v1/request/callback/", { to: "+50688887777", format: "json", sip: "100", from: "100" }, s), "MzllZGJjZTY5Nzk4ZjNmMWNjYTE5MTE2ZDUzMmIxZTgwMGU5Nzk4Zg==");
  assert.equal(firmaZadarma("/v1/statistics/pbx/", { format: "json", start: "2026-12-19 00:00:00", end: "2026-12-19 23:59:59", version: "2" }, s), "NjAzODAyNzUzYThlZmM1NGI2MTcyZmMxYjgxYjM5YzM4NjQ5ZTI2Mw==");
});

test("parámetros ordenados y con espacios como +", () => {
  assert.equal(parametrosZadarma({ start: "2026-12-19 00:00:00", format: "json" }), "format=json&start=2026-12-19+00%3A00%3A00");
});

test("números con el código del país", () => {
  assert.equal(numeroParaLlamar("8888-7777", "CR"), "50688887777");
  assert.equal(numeroParaLlamar("+506 8888 7777", "CR"), "50688887777");
  assert.equal(numeroParaLlamar("6123-4567", "PA"), "50761234567");
  assert.equal(numeroParaLlamar("123", "CR"), null);
});

test("solo se llama a los países donde se vende", () => {
  for (const n of ["50688887777", "50761234567", "584145180000", "573001234567", "5215512345678", "593991234567"]) assert.equal(numeroPermitido(n), true, n);
  // Estados Unidos y el Caribe (+1), Cuba, España, Reino Unido y satélite: los destinos caros o que no se usan.
  for (const n of ["18095551234", "5351234567", "34600123456", "447700900123", "881612345678", ""]) assert.equal(numeroPermitido(n), false, n);
});

test("el número escrito a mano", () => {
  assert.equal(numeroEscrito("8888 7777", "CR"), "50688887777");
  assert.equal(numeroEscrito("+58 414 518 0000", "CR"), "584145180000");
  assert.equal(numeroEscrito("0058 4145180000", "CR"), "584145180000");
  // El «+» no es obligatorio: con 10 dígitos o más se toma como que ya trae el código del país.
  assert.equal(numeroEscrito("58 414 518 0000", "CR"), "584145180000");
  assert.equal(numeroEscrito("506 8888 7777", "CR"), "50688887777");
  assert.equal(numeroEscrito("+58 41", "CR"), null);
  assert.equal(numeroEscrito("hola", "CR"), null);
  assert.equal(numeroEscrito("", "CR"), null);
});
