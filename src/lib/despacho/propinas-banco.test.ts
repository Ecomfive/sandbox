import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hoyPanama } from "@/lib/af4/fecha";
import { inicioSemanaPago } from "./control-envios";
import { sumarDias } from "./panel-repartidor";
import { pagarPropina, propinaPorSumar, quitarPropina, semanaDeLaPropina } from "./propinas-banco";

test("en qué semana se paga: la de la entrega o, si es vieja, la anterior a la de hoy", () => {
  assert.equal(semanaDeLaPropina("2026-12-30", "2026-12-31"), "2026-12-24");
  assert.equal(semanaDeLaPropina("2026-12-31", "2026-12-31"), "2026-12-31");
  assert.equal(semanaDeLaPropina("2026-12-05", "2026-12-31"), "2026-12-24");
});

test("lo que el repartidor ya anotó no se paga otra vez", () => {
  assert.equal(propinaPorSumar(2.01, null), 2.01);
  assert.equal(propinaPorSumar(2.01, 2), 0);
  assert.equal(propinaPorSumar(5, 2), 3);
  assert.equal(propinaPorSumar(2, 5), 0);
});

type Fila = Record<string, unknown>;
/** Una base de mentira con lo justo: las semanas, el pago y la entrega. */
function base(comentario: string | null) {
  const tablas: Record<string, Fila[]> = {
    cob_pedidos: [{ id: "p", propina_semana: null, propina_para: null }],
    mon_despachos: [{ courier: "JULY", fecha_despacho: hoyPanama(), estado: "ENTREGADO", turno: null, comentario }],
    despacho_deliverys: [{ id: "d", nombre: "July", couriers: ["JULY"], activo: true }],
    despacho_semanas: [],
  };
  const from = (tabla: string) => {
    const filtros: ((f: Fila) => boolean)[] = [];
    let cambio: Fila | null = null;
    const hacer = () => {
      const filas = tablas[tabla].filter((f) => filtros.every((x) => x(f)));
      if (cambio) for (const f of filas) Object.assign(f, cambio);
      return { data: filas.map((f) => ({ ...f })), error: null };
    };
    const q: Record<string, unknown> = {
      update: (c: Fila) => ((cambio = c), q),
      insert: async (f: Fila) => (tablas[tabla].push({ id: `s${tablas[tabla].length}`, estado: "abierta", ...f }), { error: null }),
      eq: (k: string, v: unknown) => (filtros.push((f) => f[k] === v || tabla === "mon_despachos" || tabla === "despacho_deliverys"), q),
      is: (k: string, v: unknown) => (filtros.push((f) => (f[k] ?? null) === v), q),
      contains: (k: string, v: string) => (filtros.push((f) => (f[k] as Fila[]).some((a) => a.clave === JSON.parse(v)[0].clave)), q),
      maybeSingle: async () => ({ data: hacer().data[0] ?? null, error: null }),
      then: (ok: (r: unknown) => unknown) => Promise.resolve(hacer()).then(ok),
    };
    for (const k of ["select", "or", "not", "order", "limit"]) q[k] = () => q;
    return q;
  };
  return { tablas, supabase: { from } as unknown as SupabaseClient };
}
const pago = { id: "p", ordenId: "o", numero: "1", tienda: "Oferfy", propina: 2.01 };

test("la propina entra una sola vez al pago semanal y sale al desconciliar", async () => {
  const { tablas, supabase } = base(null);
  const jueves = inicioSemanaPago(hoyPanama());
  assert.deepEqual(await pagarPropina(supabase, pago), { para: "July", semana: jueves });
  assert.equal(await pagarPropina(supabase, pago), null);
  const [s] = tablas.despacho_semanas;
  assert.deepEqual(s.ajustes, [{ tipo: "propina", monto: 2.01, motivo: "#1, pagada con el pedido", tienda: "OFERFY", clave: "cobro:p" }]);
  // Con la semana ya mandada, se descuenta en la siguiente, y repetirlo no descuenta otra vez.
  s.estado = "enviada";
  await quitarPropina(supabase, "p");
  await quitarPropina(supabase, "p");
  assert.equal(tablas.despacho_semanas.length, 2);
  assert.equal(tablas.despacho_semanas[1].semana, sumarDias(jueves, 7));
  assert.deepEqual((tablas.despacho_semanas[1].ajustes as Fila[]).map((a) => a.monto), [-2.01]);
  assert.equal(tablas.cob_pedidos[0].propina_semana, null);
});

test("si él la anotó al entregar, no se suma otra vez; y en una semana abierta se quita del todo", async () => {
  const anotada = base("$2 PROPINA");
  assert.equal((await pagarPropina(anotada.supabase, pago))?.para, "July");
  assert.equal(anotada.tablas.despacho_semanas.length, 0);
  const abierta = base(null);
  await pagarPropina(abierta.supabase, pago);
  await quitarPropina(abierta.supabase, "p");
  assert.deepEqual(abierta.tablas.despacho_semanas[0].ajustes, []);
});
