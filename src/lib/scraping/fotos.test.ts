import assert from "node:assert/strict";
import { test } from "node:test";
import { indexar, repetidos, yaVisto } from "./cruces";

const FOTO = "ffff0000ffff0000";
const FOTO_CASI = "ffff0000ffff0001";
const OTRA = "0123456789abcdef";
const ref = (id: string, nombre: string, huella: string | null) => ({ tipo: "compra" as const, id, nombre, huella, detalle: "" });

test("la foto encuentra lo nuestro aunque ninguna palabra sea idéntica («rodilleras» y «rodillera»)", () => {
  const indice = indexar([ref("1", "Rodillera Larga", FOTO), ref("2", "Tónico facial", OTRA)]);
  assert.equal(yaVisto("Rodilleras deportivas", FOTO_CASI, indice)?.id, "1");
  // La misma foto sin nada del nombre en común no basta.
  assert.equal(yaVisto("Suplemento magnesio", FOTO, indice), null);
});

test("una palabra que empieza igual vale por el nombre aunque la foto sea otra", () => {
  const indice = indexar([ref("1", "Rodillera Larga", OTRA)]);
  assert.equal(yaVisto("Rodilleras Largas", FOTO, indice)?.id, "1");
});

test("el mismo producto en dos proveedores se reconoce por la foto; en el mismo proveedor no cuenta", () => {
  const r = repetidos([
    { id: "a", grupo: "Uno", nombre: "Rodilleras deportivas", huella: FOTO },
    { id: "b", grupo: "Dos", nombre: "Rodillera Larga", huella: FOTO_CASI },
    { id: "c", grupo: "Uno", nombre: "Rodillera Larga", huella: null },
  ]);
  assert.deepEqual([...(r.get("a") ?? [])], ["Dos"]);
  assert.deepEqual([...(r.get("b") ?? [])], ["Uno"]);
});
