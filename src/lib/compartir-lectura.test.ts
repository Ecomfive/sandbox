import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { compartida, olvidarCompartidas } from "./compartir-lectura";

beforeEach(() => olvidarCompartidas());

test("diez personas que piden lo mismo a la vez comparten un solo cálculo (17 dic 2026)", async () => {
  let calculos = 0;
  const calcular = async () => {
    calculos++;
    await new Promise((r) => setTimeout(r, 20));
    return { chats: [1, 2, 3] };
  };
  const todos = await Promise.all(Array.from({ length: 10 }, () => compartida("tienda-a", 5_000, calcular)));
  assert.equal(calculos, 1);
  assert.ok(todos.every((t) => t === todos[0]));
});

test("lo reciente se reutiliza y lo viejo se vuelve a calcular", async () => {
  let ahora = 1_000;
  let calculos = 0;
  const calcular = async () => ++calculos;
  const opciones = { ahora: () => ahora };
  assert.equal(await compartida("k", 4_000, calcular, opciones), 1);
  ahora += 3_999;
  assert.equal(await compartida("k", 4_000, calcular, opciones), 1);
  ahora += 2;
  assert.equal(await compartida("k", 4_000, calcular, opciones), 2);
});

test("«fresco» salta lo guardado pero no empieza un segundo cálculo si ya hay uno en marcha", async () => {
  let calculos = 0;
  const calcular = async () => {
    calculos++;
    await new Promise((r) => setTimeout(r, 15));
    return calculos;
  };
  assert.equal(await compartida("k", 60_000, calcular), 1);
  assert.equal(await compartida("k", 60_000, calcular, { fresco: true }), 2);
  const [a, b] = await Promise.all([compartida("k", 60_000, calcular, { fresco: true }), compartida("k", 60_000, calcular, { fresco: true })]);
  assert.equal(a, b);
  assert.equal(calculos, 3);
});

test("un error no se guarda: quien llegue después vuelve a intentar", async () => {
  let intentos = 0;
  const calcular = async () => {
    intentos++;
    if (intentos === 1) throw new Error("iComfly no respondió");
    return "listo";
  };
  await assert.rejects(compartida("k", 5_000, calcular), /iComfly no respondió/);
  assert.equal(await compartida("k", 5_000, calcular), "listo");
});

test("cada clave es independiente: otra tienda no recibe lo de esta", async () => {
  assert.equal(await compartida("a", 5_000, async () => "de a"), "de a");
  assert.equal(await compartida("b", 5_000, async () => "de b"), "de b");
});

import { vigenteEnBase } from "./compartir-lectura";

test("lo guardado en la base solo vale si es reciente y está bien formado", () => {
  const ahora = 100_000;
  assert.deepEqual(vigenteEnBase({ en: ahora - 4_000, datos: { chats: [1] } }, ahora, 5_000), { chats: [1] });
  assert.equal(vigenteEnBase({ en: ahora - 5_000, datos: { chats: [1] } }, ahora, 5_000), null);
  assert.equal(vigenteEnBase({ en: ahora + 1_000, datos: { chats: [1] } }, ahora, 5_000), null);
  assert.equal(vigenteEnBase({ en: ahora - 1, datos: null }, ahora, 5_000), null);
  assert.equal(vigenteEnBase({ en: "ayer", datos: 1 }, ahora, 5_000), null);
  assert.equal(vigenteEnBase(null, ahora, 5_000), null);
  assert.equal(vigenteEnBase("texto", ahora, 5_000), null);
});
