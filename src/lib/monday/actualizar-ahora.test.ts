import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ultimaLecturaMonday } from "./actualizar-ahora";

/** Un cliente de mentira: cada tabla responde lo que se le diga, sin importar el filtro. */
function clienteDe(tablas: Record<string, unknown>): SupabaseClient {
  const cadena = (data: unknown): unknown =>
    new Proxy({}, { get: (_t, nombre) => (nombre === "maybeSingle" ? () => Promise.resolve({ data }) : () => cadena(data)) });
  return { from: (tabla: string) => cadena(tablas[tabla] ?? null) } as unknown as SupabaseClient;
}

test("la última lectura es la más reciente entre la tarea programada y el botón", async () => {
  const c = clienteDe({ fin_tareas_ejecuciones: { fin: "2026-12-17T15:15:30.000Z" }, ven_config: { valor: { en: "2026-12-17T15:40:00.000Z" } } });
  assert.equal(await ultimaLecturaMonday(c), "2026-12-17T15:40:00.000Z");
  const d = clienteDe({ fin_tareas_ejecuciones: { fin: "2026-12-17T16:15:30.000Z" }, ven_config: { valor: { en: "2026-12-17T15:40:00.000Z" } } });
  assert.equal(await ultimaLecturaMonday(d), "2026-12-17T16:15:30.000Z");
});

test("con solo uno de los dos se usa ese, y sin ninguno no hay lectura", async () => {
  assert.equal(await ultimaLecturaMonday(clienteDe({ fin_tareas_ejecuciones: { fin: "2026-12-17T10:00:00.000Z" } })), "2026-12-17T10:00:00.000Z");
  assert.equal(await ultimaLecturaMonday(clienteDe({ ven_config: { valor: { en: "2026-12-17T11:00:00.000Z" } } })), "2026-12-17T11:00:00.000Z");
  assert.equal(await ultimaLecturaMonday(clienteDe({})), null);
  assert.equal(await ultimaLecturaMonday(clienteDe({ ven_config: { valor: { en: "no es fecha" } } })), null);
});
