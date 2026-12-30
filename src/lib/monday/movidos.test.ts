import assert from "node:assert/strict";
import { test } from "node:test";
import { diaEnPanama } from "@/lib/dia-panama";
import { buscarMovidos, compararGrupos, diaDeGrupo, moverDeDia, type FilaGuardada } from "./movidos";

const fila = (item_id: string, grupo: string | null, fecha: string | null, extra: Partial<FilaGuardada> = {}): [string, FilaGuardada] => [item_id, { item_id, tablero_id: "T1", grupo, fecha_despacho: fecha, courier: "ANA PRUEBA", orden_id: null, ...extra }];
const DESDE = "2026-12-22";
const comparar = (items: [string, string][], filas: [string, FilaGuardada][], cerradas: string[] = []) => compararGrupos(items.map(([id, grupo]) => ({ id, grupo })), new Map(filas), "T1", DESDE, new Set(cerradas));

test("el pedido que cambió de grupo en Monday pasa a su día; el que sigue igual no se toca", () => {
  const r = comparar([["1", "31/12/2026"], ["2", "30/12/2026"]], [fila("1", "30/12/2026", "2026-12-30"), fila("2", "30/12/2026", "2026-12-30")]);
  assert.deepEqual(r, { mover: [{ itemId: "1", grupo: "31/12/2026", dia: "2026-12-31", antes: "2026-12-30", conOrden: false }], traer: [], cerrados: 0 });
});

test("un grupo sin fecha no deja a sus pedidos sin día, y lo viejo que se reordena no se mueve", () => {
  assert.equal(diaDeGrupo("DICIEMBRE"), null);
  const r = comparar([["1", "DICIEMBRE"], ["2", "03/12/2026"]], [fila("1", "30/12/2026", "2026-12-30"), fila("2", "02/12/2026", "2026-12-02")]);
  assert.deepEqual(r, { mover: [], traer: [], cerrados: 0 });
});

test("si el sistema lo pasó a otro día y Monday todavía tiene el de antes, manda el sistema", () => {
  assert.equal(comparar([["1", "30/12/2026"]], [fila("1", "30/12/2026", "2026-12-31")]).mover.length, 0);
  // Cuando Monday ya lo tiene en su sitio, solo se anota el grupo.
  const r = comparar([["1", "31/12/2026"]], [fila("1", "30/12/2026", "2026-12-31")]);
  assert.deepEqual([r.mover.length, r.mover[0].antes === r.mover[0].dia], [1, true]);
});

test("lo de una semana ya enviada o firmada no se mueve: se avisa", () => {
  // El jueves 24/12 empieza la semana de pago.
  const r = comparar([["1", "31/12/2026"]], [fila("1", "30/12/2026", "2026-12-30")], ["ANA PRUEBA|2026-12-24"]);
  assert.deepEqual([r.mover.length, r.cerrados], [0, 1]);
});

test("el que falta, o está en otro tablero, se trae completo si es de estos días", () => {
  const r = comparar([["1", "30/12/2026"], ["2", "30/12/2026"], ["3", "01/11/2026"]], [fila("2", "30/12/2026", "2026-12-30", { tablero_id: "T2" })]);
  assert.deepEqual(r.traer, ["1", "2"]);
});

test("al mover solo cambia el día: nada de lo que marcó el delivery", async () => {
  const cambios: Record<string, unknown>[] = [];
  const notas: { texto: string }[] = [];
  const supabase = {
    from: (tabla: string) =>
      tabla === "mon_despachos"
        ? { update: (c: Record<string, unknown>) => ({ in: async () => (cambios.push(c), { error: null }) }) }
        : { insert: async (n: { texto: string }[]) => (notas.push(...n), { error: null }) },
  };
  const n = await moverDeDia(supabase as never, [
    { itemId: "1", grupo: "01/01/2027", dia: "2027-01-01", antes: "2026-12-31", conOrden: true },
    { itemId: "2", grupo: "01/01/2027", dia: "2027-01-01", antes: "2027-01-01", conOrden: false },
  ]);
  assert.equal(n, 1);
  assert.deepEqual(cambios, [{ grupo: "01/01/2027", fecha_despacho: "2027-01-01" }, { grupo: "01/01/2027", fecha_despacho: "2027-01-01", periodo: "2027-01-01" }]);
  assert.deepEqual(notas.map((x) => x.texto), ["En Monday pasó del 31/12/2026 al 01/01/2027"]);
});

test("lee el tablero entero aunque pase de una página, y sin tiempo no decide a medias", async () => {
  const hoy = diaEnPanama();
  const grupoHoy = hoy.split("-").reverse().join("/");
  const ids = Array.from({ length: 575 }, (_, i) => String(1000 + i));
  const pagina = (x: string[], cursor: string | null) => ({ cursor, items: x.map((id) => ({ id, group: { title: grupoHoy } })) });
  const pedidos: { query: string; variables: Record<string, unknown> }[] = [];
  const antes = { fetch: globalThis.fetch, clave: process.env.MONDAY_API_TOKEN };
  process.env.MONDAY_API_TOKEN = "clave-inventada";
  globalThis.fetch = (async (_u: unknown, o: { body: string }) => {
    const p = JSON.parse(o.body);
    pedidos.push(p);
    const data = p.variables.cursor ? { next_items_page: pagina(ids.slice(500), null) } : { boards: [{ items_page: pagina(ids.slice(0, 500), "sigue") }] };
    return new Response(JSON.stringify({ data }), { status: 200 });
  }) as never;
  // El sistema tiene los 575; el primero y el último, todavía en otro día.
  const ayer = new Date(Date.parse(`${hoy}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const filas = ids.map((id, i) => fila(id, i === 0 || i === 574 ? ayer.split("-").reverse().join("/") : grupoHoy, i === 0 || i === 574 ? ayer : hoy)[1]);
  const consulta = (data: unknown[]) => {
    const q: Record<string, unknown> = { then: (r: (v: unknown) => unknown) => Promise.resolve({ data, error: null }).then(r) };
    for (const m of ["select", "eq", "neq", "gte", "order", "range"]) q[m] = () => q;
    return q;
  };
  const supabase = { from: (t: string) => consulta(t === "mon_despachos" ? filas : []) } as never;
  try {
    const r = await buscarMovidos(supabase, "T1", Date.now() + 5_000);
    assert.deepEqual(r?.mover.map((m) => [m.itemId, m.antes, m.dia]), [["1000", ayer, hoy], ["1574", ayer, hoy]]);
    assert.equal(r?.traer.length, 0);
    assert.equal(pedidos.length, 2);
    assert.ok(pedidos.every((p) => /^query/.test(p.query) && !/column_values/.test(p.query)));
    assert.equal(await buscarMovidos(supabase, "T1", Date.now() - 1), null);
  } finally {
    globalThis.fetch = antes.fetch;
    if (antes.clave === undefined) delete process.env.MONDAY_API_TOKEN;
    else process.env.MONDAY_API_TOKEN = antes.clave;
  }
});
