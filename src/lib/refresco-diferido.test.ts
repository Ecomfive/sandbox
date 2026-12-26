import assert from "node:assert/strict";
import { test } from "node:test";
import { crearRefrescoDiferido } from "./refresco-diferido";

/** Un reloj de mentira: guarda lo pendiente y se avanza a mano. */
function relojFalso() {
  let ahora = 0;
  let siguiente = 1;
  const tareas = new Map<number, { en: number; f: () => void }>();
  return {
    poner: (f: () => void, ms: number) => {
      const id = siguiente++;
      tareas.set(id, { en: ahora + ms, f });
      return id;
    },
    quitar: (t: unknown) => void tareas.delete(t as number),
    avanzar(ms: number) {
      ahora += ms;
      for (const [id, t] of [...tareas]) if (t.en <= ahora) {
        tareas.delete(id);
        t.f();
      }
    },
    cuantas: () => tareas.size,
  };
}

test("varias acciones seguidas piden una sola recarga, al liberar", () => {
  const reloj = relojFalso();
  let veces = 0;
  const r = crearRefrescoDiferido(() => veces++, 90_000, reloj);
  r.marcar();
  r.marcar();
  r.marcar();
  assert.equal(veces, 0, "no recarga mientras se trabaja");
  assert.equal(r.pendiente, true);
  assert.equal(r.liberar(), true);
  assert.equal(veces, 1);
  assert.equal(r.pendiente, false);
  assert.equal(r.liberar(), false, "sin nada anotado no recarga");
  assert.equal(veces, 1);
  assert.equal(reloj.cuantas(), 0, "el plazo se quita al liberar");
});

test("si la ficha no se cierra, la lista se rehace igual al pasar el plazo", () => {
  const reloj = relojFalso();
  let veces = 0;
  const r = crearRefrescoDiferido(() => veces++, 90_000, reloj);
  r.marcar();
  reloj.avanzar(89_999);
  assert.equal(veces, 0);
  reloj.avanzar(1);
  assert.equal(veces, 1);
  assert.equal(r.pendiente, false);
  r.marcar();
  reloj.avanzar(90_000);
  assert.equal(veces, 2, "una acción nueva después de recargar vuelve a contar");
});

test("cancelar olvida lo anotado sin recargar", () => {
  const reloj = relojFalso();
  let veces = 0;
  const r = crearRefrescoDiferido(() => veces++, 90_000, reloj);
  r.marcar();
  r.cancelar();
  reloj.avanzar(200_000);
  assert.equal(veces, 0);
  assert.equal(r.pendiente, false);
  assert.equal(reloj.cuantas(), 0);
});
