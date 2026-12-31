import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { test } from "node:test";
import { crearFila } from "./en-fila";

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("enFila: nunca pasan más de los permitidos, en orden, y cada uno recibe lo suyo", async () => {
  const enFila = crearFila(2);
  let ahora = 0;
  let maximo = 0;
  const orden: number[] = [];
  const r = await Promise.all(
    [1, 2, 3, 4, 5, 6, 7].map((n) =>
      enFila(async () => {
        orden.push(n);
        maximo = Math.max(maximo, ++ahora);
        await dormir(5);
        ahora--;
        return n * 10;
      }),
    ),
  );
  assert.deepEqual(r, [10, 20, 30, 40, 50, 60, 70]);
  assert.deepEqual(orden, [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(maximo, 2);
});

test("enFila: si uno falla, devuelve su error y suelta el turno", async () => {
  const enFila = crearFila(1);
  const malo = enFila(async () => {
    await dormir(2);
    throw new Error("se cortó");
  });
  const bueno = enFila(async () => "bien");
  await assert.rejects(malo, /se cortó/);
  assert.equal(await bueno, "bien");
  assert.equal(await enFila(async () => "otra vez"), "otra vez");
});

test("enFila: quien espera corre con SU espacio de trabajo, no con el de quien soltó el turno", async () => {
  const enFila = crearFila(1);
  const espacio = new AsyncLocalStorage<string>();
  const pedir = (e: string) =>
    espacio.run(e, () =>
      enFila(async () => {
        await dormir(3);
        return espacio.getStore();
      }),
    );
  assert.deepEqual(await Promise.all(["uno", "dos", "uno", "tres"].map(pedir)), ["uno", "dos", "uno", "tres"]);
});
