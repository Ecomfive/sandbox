import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { soloDeEsosPaises, type Corrida } from "@/app/(app)/publicaciones-dropi/actualizar/datos";
import { guardarCobros } from "@/lib/conciliacion/guardar";
import { huellaDeServientrega } from "@/lib/conciliacion/leer-excel";
import type { CobroLeido } from "@/lib/conciliacion/leer-excel";
import { leerHasta } from "@/lib/testing/leer-hasta";
import { dondeSeGuarda } from "@/lib/testing/origen-seleccion";
import { soloDeUnidades, unidadesDeSusPaises } from "@/lib/ventas/unidades-de-sus-paises";
import { estaEliminada } from "./eliminar-cuenta";

// Los hallazgos bajos de la revisión del 28 dic 2026.

type Fila = Record<string, unknown>;
/** Una base de mentira: filtra por `eq` e `in`, y anota lo que se guarda. */
function base(tablas: Record<string, Fila[]>, error: { code: string; message: string } | null = null) {
  const guardado: Fila[] = [];
  const from = (tabla: string) => {
    let filas = tablas[tabla] ?? [];
    const q = {
      select: () => q,
      eq: (c: string, v: unknown) => ((filas = filas.filter((f) => f[c] === v)), q),
      in: (c: string, v: unknown[]) => ((filas = filas.filter((f) => v.includes(f[c]))), q),
      maybeSingle: async () => ({ data: error ? null : (filas[0] ?? null), error }),
      upsert: async (x: Fila[]) => (guardado.push(...x), { error: null }),
      then: (r: (x: unknown) => unknown) => Promise.resolve({ data: error ? null : filas, error }).then(r),
    };
    return q;
  };
  return { supabase: { from } as unknown as SupabaseClient, guardado };
}
const PAISES = [{ id: "pa", codigo: "PA" }, { id: "cr", codigo: "CR" }, { id: "mx", codigo: "MX" }];

test("Selección: sin ver Panamá se guarda en el país de origen solo si es de la persona", () => {
  assert.equal(dondeSeGuarda("pa", "mx", false), "pa");
  assert.equal(dondeSeGuarda(null, "cr", true), "cr");
  assert.equal(dondeSeGuarda(null, "mx", false), null);
  assert.equal(dondeSeGuarda(null, "", true), null);
  // Un país de origen que no está en Configuración (Ecuador, 29 dic 2026): entra al panel si la persona lo ve.
  assert.equal(dondeSeGuarda("pa", null, true), "pa");
  assert.equal(dondeSeGuarda(null, null, true), null);
});

test("reportes de ventas: solo las tiendas de sus países, y si no se pueden leer, nunca todas", async () => {
  const { supabase } = base({ paises: PAISES, fin_unidades: [{ id: "u1", pais_id: "pa" }, { id: "u2", pais_id: "cr" }] });
  assert.equal(await unidadesDeSusPaises(supabase, null), null);
  assert.deepEqual(await unidadesDeSusPaises(supabase, ["CR"]), ["u2"]);
  const pedido: unknown[] = [];
  const q = { in: (c: string, v: string[]) => (pedido.push([c, v]), q) };
  assert.equal(soloDeUnidades(q, null), q);
  soloDeUnidades(q, []);
  assert.deepEqual(pedido, [["unidad_id", []]]);
});

test("cuenta eliminada: sin la columna nadie lo está; con otro error no se decide", async () => {
  assert.equal(await estaEliminada(base({ perfiles: [{ id: "a", eliminado_en: "2026-12-28" }] }).supabase, "a"), true);
  assert.equal(await estaEliminada(base({ perfiles: [{ id: "a", eliminado_en: null }] }).supabase, "a"), false);
  assert.equal(await estaEliminada(base({}, { code: "42703", message: "column" }).supabase, "a"), false);
  await assert.rejects(estaEliminada(base({}, { code: "57014", message: "timeout" }).supabase, "a"));
});

test("Reportería: no pisa un cobro que ya está en el banco ni uno de otra fuente", async () => {
  const cobro = (guia: string) => ({ fuente: "servientrega", referencia: guia, huella: huellaDeServientrega(guia) }) as unknown as CobroLeido;
  const ya = [
    { huella: huellaDeServientrega("1"), fuente: "servientrega", linea_id: "l1" },
    { huella: huellaDeServientrega("2"), fuente: "yappy", linea_id: null },
    { huella: huellaDeServientrega("3"), fuente: "servientrega", linea_id: null },
  ];
  const libres = base({ conc_fuentes_cobro: ya });
  assert.equal(await guardarCobros(libres.supabase, ["1", "2", "3", "4"].map(cobro), { soloLibres: true }), 2);
  assert.deepEqual(libres.guardado.map((x) => x.referencia), ["3", "4"]);
});

test("Actualizar Dropi: lo de otro país no llega al navegador", () => {
  const corrida = (id: string, claves: string[]) => ({ id, pedidas: claves, partes: Object.fromEntries(claves.map((k) => [k, { estado: "listo", resumen: "saldo $100" }])) }) as unknown as Corrida;
  const todas = [corrida("a", ["retiros"]), corrida("b", ["retiros", "retiros_cr"])];
  const ultima = { retiros: { fecha: "x", estado: "listo" as const, detalle: "saldo $100", porTarea: false } };
  assert.equal(soloDeEsosPaises(todas, ultima, null).corridas, todas);
  const cr = soloDeEsosPaises(todas, ultima, ["cr"]);
  assert.deepEqual(cr.corridas.map((c) => [c.id, c.pedidas, Object.keys(c.partes)]), [["b", ["retiros_cr"], ["retiros_cr"]]]);
  assert.deepEqual(cr.ultima, {});
  assert.deepEqual(soloDeEsosPaises(todas, ultima, []).corridas, []);
});

test("un video sin tamaño declarado se corta al pasar del tope", async () => {
  let leidos = 0;
  const sinFin = new Response(new ReadableStream({ pull: (c) => (leidos++, c.enqueue(new Uint8Array(10))) }));
  await assert.rejects(leerHasta(sinFin, 35), /pesa más/);
  assert.ok(leidos < 10);
  assert.deepEqual([...(await leerHasta(new Response(new Uint8Array([1, 2, 3])), 3))], [1, 2, 3]);
});
