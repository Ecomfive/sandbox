import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { chatsQueNombran, descartarChats, restaurarChats } from "./chats-pedido";

// Una tabla de `tienda_chat_conversaciones` en memoria con lo justo del cliente de Supabase: select/eq/limit/maybeSingle y update/eq. `sinColumnas`: las que «no existen» (migraciones sin correr).
type Fila = Record<string, unknown>;
function base(filas: Fila[], sinColumnas: string[] = []) {
  const falla = (columnas: string) => sinColumnas.find((c) => columnas.includes(c));
  const construir = (columnas: string) => {
    const filtros: [string, unknown][] = [];
    const resultado = () => {
      const mala = falla(columnas);
      if (mala) return { data: null, error: { message: `column tienda_chat_conversaciones.${mala} does not exist` } };
      return { data: filas.filter((f) => filtros.every(([k, v]) => f[k] === v)).map((f) => ({ ...f })), error: null };
    };
    const consulta = {
      eq: (k: string, v: unknown) => (filtros.push([k, v]), consulta),
      limit: () => consulta,
      maybeSingle: async () => {
        const r = resultado();
        return r.error ? r : { data: r.data![0] ?? null, error: null };
      },
      then: (ok: (r: unknown) => unknown) => Promise.resolve(resultado()).then(ok),
    };
    return consulta;
  };
  const cliente = {
    from: () => ({
      select: (columnas: string) => construir(columnas),
      update: (cambios: Fila) => {
        const filtros: [string, unknown][] = [];
        const q = {
          eq: (k: string, v: unknown) => (filtros.push([k, v]), q),
          then: (ok: (r: unknown) => unknown) => {
            const mala = Object.keys(cambios).find((c) => sinColumnas.includes(c));
            if (mala) return Promise.resolve({ error: { message: `column "${mala}" of relation does not exist` } }).then(ok);
            for (const f of filas) if (filtros.every(([k, v]) => f[k] === v)) Object.assign(f, cambios);
            return Promise.resolve({ error: null }).then(ok);
          },
        };
        return q;
      },
    }),
  };
  return cliente as unknown as SupabaseClient;
}
const fila = (conversacion: number, extra: Fila = {}): Fila => ({ tienda_id: "T", conversacion_id: conversacion, pedido_citado: "3126", cola: "8062", telefono: "50761118062", pedidos_descartados: [], descartados_en: {}, ...extra });

test("sin pedir los quitados, solo salen los que nadie quitó (como antes)", async () => {
  const db = base([fila(1), fila(2, { pedidos_descartados: ["3126"] })]);
  assert.deepEqual((await chatsQueNombran(db, "T", "3126")).map((c) => c.conversacion), [1]);
});

test("pidiendo los quitados, salen marcados y con la fecha en que se quitaron", async () => {
  const db = base([fila(1), fila(2, { pedidos_descartados: ["3126"], descartados_en: { "3126": "2026-12-19T12:00:00.000Z" } }), fila(3, { pedidos_descartados: ["3126"] })]);
  const todos = await chatsQueNombran(db, "T", "3126", 5, { conDescartados: true });
  assert.deepEqual(todos.map((c) => [c.conversacion, c.descartado, c.descartadoEn]), [[1, false, null], [2, true, "2026-12-19T12:00:00.000Z"], [3, true, null]]);
});

test("un chat quitado por otro pedido no cuenta como quitado de este", async () => {
  const db = base([fila(1, { pedidos_descartados: ["9999"], descartados_en: { "9999": "2026-12-19T12:00:00.000Z" } })]);
  const [c] = await chatsQueNombran(db, "T", "3126", 5, { conDescartados: true });
  assert.equal(c.descartado, false);
  assert.equal(c.descartadoEn, null);
});

test("quitar un chat guarda cuándo, sin tocar lo de otros pedidos; quitarlo otra vez renueva la fecha", async () => {
  const filas = [fila(1, { pedidos_descartados: ["1111"], descartados_en: { "1111": "2026-11-01T00:00:00.000Z" } })];
  const db = base(filas);
  assert.equal(await descartarChats(db, "T", "3126", [1]), 1);
  assert.deepEqual(filas[0].pedidos_descartados, ["1111", "3126"]);
  const antes = (filas[0].descartados_en as Record<string, string>)["3126"];
  assert.ok(Number.isFinite(Date.parse(antes)));
  assert.equal((filas[0].descartados_en as Record<string, string>)["1111"], "2026-11-01T00:00:00.000Z");
  filas[0].descartados_en = { ...(filas[0].descartados_en as object), "3126": "2020-01-01T00:00:00.000Z" };
  assert.equal(await descartarChats(db, "T", "3126", [1]), 1);
  assert.deepEqual(filas[0].pedidos_descartados, ["1111", "3126"]);
  assert.notEqual((filas[0].descartados_en as Record<string, string>)["3126"], "2020-01-01T00:00:00.000Z");
});

test("volver a poner un chat lo saca de los quitados de ese pedido y deja los demás", async () => {
  const filas = [fila(1, { pedidos_descartados: ["1111", "3126"], descartados_en: { "1111": "2026-11-01T00:00:00.000Z", "3126": "2026-12-19T12:00:00.000Z" } })];
  const db = base(filas);
  assert.equal(await restaurarChats(db, "T", "3126", [1]), 1);
  assert.deepEqual(filas[0].pedidos_descartados, ["1111"]);
  assert.deepEqual(filas[0].descartados_en, { "1111": "2026-11-01T00:00:00.000Z" });
  assert.deepEqual((await chatsQueNombran(db, "T", "3126")).map((c) => c.conversacion), [1]);
});

test("sin la migración 1076 (sin fecha) se quita y se vuelve a poner igual", async () => {
  const filas = [fila(1)];
  const db = base(filas, ["descartados_en"]);
  assert.equal(await descartarChats(db, "T", "3126", [1]), 1);
  assert.deepEqual(filas[0].pedidos_descartados, ["3126"]);
  const [c] = await chatsQueNombran(db, "T", "3126", 5, { conDescartados: true });
  assert.deepEqual([c.descartado, c.descartadoEn], [true, null]);
  assert.equal(await restaurarChats(db, "T", "3126", [1]), 1);
  assert.deepEqual(filas[0].pedidos_descartados, []);
});

test("sin la migración 1040 nadie está quitado y quitar no hace nada", async () => {
  const filas = [fila(1)];
  const db = base(filas, ["pedidos_descartados", "descartados_en"]);
  assert.deepEqual((await chatsQueNombran(db, "T", "3126", 5, { conDescartados: true })).map((c) => c.descartado), [false]);
  assert.equal(await descartarChats(db, "T", "3126", [1]), 0);
});
