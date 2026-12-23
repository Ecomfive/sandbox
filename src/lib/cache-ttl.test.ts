import { test } from "node:test";
import assert from "node:assert/strict";
import { conTtl } from "./cache-ttl";

test("dentro de un espacio se reutiliza lo guardado", async () => {
  let llamadas = 0;
  const f = conTtl(60_000, (k: string) => k, async (k: string) => (llamadas++, `v-${k}`), { espacio: async () => "A" });
  assert.equal(await f("x"), "v-x");
  assert.equal(await f("x"), "v-x");
  assert.equal(llamadas, 1);
});

test("un espacio NUNCA lee lo que guardó otro, aunque la clave sea la misma", async () => {
  let actual: string | null = "A";
  let llamadas = 0;
  const f = conTtl(60_000, (k: string) => k, async (k: string) => `${k}-${actual}-${++llamadas}`, { espacio: async () => actual });
  const a = await f("tiendas");
  actual = "B";
  const b = await f("tiendas");
  assert.notEqual(a, b);
  assert.equal(llamadas, 2);
  actual = "A";
  assert.equal(await f("tiendas"), a); // el de A sigue guardado y es el suyo
});

test("el resultado no válido no se guarda", async () => {
  let n = 0;
  const f = conTtl<[string], number>(60_000, (k: string) => k, async (_k: string) => ++n, { esValido: (r) => r > 1, espacio: async () => "A" });
  await f("x");
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(await f("x"), 2);
});
