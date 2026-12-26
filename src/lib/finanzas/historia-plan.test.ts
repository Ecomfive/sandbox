import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { avisoHistoria, cargarHistoriaPlan, tramosDeMeses } from "./historia-plan";

const base = (falla?: string) => {
  const pedidos: Record<string, unknown>[] = [];
  const rpc = async (_: string, p: Record<string, unknown>) => {
    pedidos.push(p);
    return p.p_desde === falla ? { data: null, error: { message: "canceling statement due to statement timeout", code: "57014" } } : { data: [{ periodo: p.p_desde }], error: null };
  };
  return { db: { rpc } as unknown as SupabaseClient, pedidos };
};

test("24 meses: ocho trimestres seguidos, sin huecos ni meses repetidos", () => {
  const t = tramosDeMeses("2025-01-01", "2026-12-01");
  assert.equal(t.length, 8);
  assert.deepEqual(t[0], { desde: "2025-01-01", hasta: "2025-03-01" });
  assert.deepEqual(t[7], { desde: "2026-10-01", hasta: "2026-12-01" });
});

test("el último tramo termina en el mes pedido, y un solo mes es un tramo", () => {
  assert.deepEqual(tramosDeMeses("2026-01-01", "2026-04-01"), [
    { desde: "2026-01-01", hasta: "2026-03-01" },
    { desde: "2026-04-01", hasta: "2026-04-01" },
  ]);
  assert.deepEqual(tramosDeMeses("2026-11-01", "2026-11-01"), [{ desde: "2026-11-01", hasta: "2026-11-01" }]);
});

test("junta los tramos y pasa las tiendas permitidas a cada uno", async () => {
  const { db, pedidos } = base();
  const r = await cargarHistoriaPlan(db, "2026-01-01", "2026-06-01", ["a"]);
  assert.deepEqual(r.data, [{ periodo: "2026-01-01" }, { periodo: "2026-04-01" }]);
  assert.ok(pedidos.every((p) => JSON.stringify(p.p_unidades) === '["a"]'));
});

test("si un tramo falla no devuelve una historia incompleta, y el aviso dice la causa", async () => {
  const r = await cargarHistoriaPlan(base("2026-04-01").db, "2026-01-01", "2026-06-01", null);
  assert.equal(r.data, null);
  assert.match(avisoHistoria(r.error!, "Falta la migración"), /tardó demasiado/);
  assert.equal(avisoHistoria({ code: "PGRST202" }, "Falta la migración"), "Falta la migración");
});
