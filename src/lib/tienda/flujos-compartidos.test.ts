import { test } from "node:test";
import assert from "node:assert/strict";
import { memoriaDeFlujos, REVISAR_BASE_MS, VIGENCIA_FLUJOS_MS, type FlujosGuardados, type FuentesDeFlujos } from "./flujos-compartidos";
import { esDeUnFlujo } from "./flujos-icomfly";

const TEXTO = "Gracias por tu compra, que tengas un excelente día";

/** Una base y un iComfly de mentira, compartidos entre las «copias del servidor». */
function mundo(textos: string[] = [TEXTO]) {
  const base = new Map<string, FlujosGuardados>();
  const tareas: Promise<void>[] = [];
  const estado = { ahora: 1_000_000, pedidos: 0, textos };
  const fuentes: FuentesDeFlujos<null> = {
    leerBase: async (t) => base.get(t) ?? null,
    guardarBase: async (t, d) => void base.set(t, d),
    leerIcomfly: async () => {
      estado.pedidos++;
      return estado.textos;
    },
    enSegundoPlano: (p) => void tareas.push(p),
    ahora: () => estado.ahora,
  };
  const copia = () => {
    const leer = memoriaDeFlujos(fuentes);
    return (tienda: string) => leer(tienda, null);
  };
  return { base, estado, copia, terminar: () => Promise.all(tareas.splice(0)) };
}

test("lo que lee una copia del servidor lo usa otra desde su primera lectura", async () => {
  const m = mundo();
  const primera = m.copia();
  assert.equal(await primera("kenku"), null);
  await m.terminar();
  const segunda = m.copia();
  const reconocedores = await segunda("kenku");
  assert.ok(reconocedores && esDeUnFlujo(TEXTO, reconocedores));
  assert.equal(m.estado.pedidos, 1);
});

test("lo guardado ya viejo se usa mientras se vuelve a pedir: la etiqueta no se pierde", async () => {
  const m = mundo();
  await m.copia()("kenku");
  await m.terminar();
  m.estado.ahora += VIGENCIA_FLUJOS_MS + 1;
  assert.ok(await m.copia()("kenku"));
  await m.terminar();
  assert.equal(m.estado.pedidos, 2);
});

test("una lectura de iComfly sin nada no borra lo que ya se sabía", async () => {
  const m = mundo();
  const copia = m.copia();
  await copia("kenku");
  await m.terminar();
  m.estado.textos = [];
  m.estado.ahora += VIGENCIA_FLUJOS_MS + 1;
  assert.ok(await copia("kenku"));
  await m.terminar();
  assert.ok(await copia("kenku"));
  assert.deepEqual(m.base.get("kenku")?.textos, [TEXTO]);
});

test("cada tienda tiene lo suyo y no se vuelve a preguntar antes de tiempo", async () => {
  const m = mundo();
  const copia = m.copia();
  await copia("kenku");
  await m.terminar();
  assert.equal(await copia("oferfy"), null);
  await m.terminar();
  assert.equal(m.estado.pedidos, 2);
  m.estado.ahora += REVISAR_BASE_MS - 1;
  assert.ok(await copia("kenku"));
  assert.equal(m.estado.pedidos, 2);
});
