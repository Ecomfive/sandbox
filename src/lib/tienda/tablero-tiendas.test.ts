import assert from "node:assert/strict";
import test from "node:test";
import type { EstadoPedido } from "./resumen";
import { juntarDias, resumirTienda } from "./tablero-tiendas";

/** Pedidos de mentira: `porDia` pedidos cada día desde `desde`, con los estados repartidos en orden. */
function pedidos(desde: string, dias: number[], estados: EstadoPedido[], total = 40) {
  const fuera: { estado: EstadoPedido; total: number; creado: string; unidades: number }[] = [];
  let k = 0;
  dias.forEach((n, i) => {
    const dia = new Date(Date.parse(`${desde}T17:00:00Z`) + i * 86_400_000).toISOString();
    for (let j = 0; j < n; j++) fuera.push({ estado: estados[k++ % estados.length], total, creado: dia, unidades: 1 });
  });
  return fuera;
}

test("cada tienda: el periodo, el anterior y los pedidos por día (con los días vacíos en 0)", () => {
  const antes = pedidos("2026-10-01", Array(14).fill(2), ["entregado"]);
  const ahora = pedidos("2026-10-15", [3, 0, 5], ["entregado", "nuevo", "cancelado"]);
  const r = resumirTienda({ id: "k", nombre: "Kenku" }, [...antes, ...ahora], "2026-10-15", "2026-10-18");
  assert.equal(r.actual.pedidos, 8);
  assert.equal(r.anterior.pedidos, 28);
  assert.deepEqual(r.dias.map((d) => d.pedidos), [3, 0, 5, 0]);
  assert.equal(r.porConfirmar, r.actual.porEstado.nuevo);
  // Con «Todo», la gráfica empieza en el primer día con pedidos y las cuentas no cambian.
  const todo = resumirTienda({ id: "k", nombre: "Kenku" }, ahora, "2020-01-01", "2026-10-18", "2026-10-15");
  assert.deepEqual([todo.dias.length, todo.actual.pedidos], [4, 8]);
});

test("la gráfica va por día, por semana o por mes según lo largo del periodo, sin perder pedidos", () => {
  const dias = (n: number) => Array.from({ length: n }, (_, i) => ({ dia: new Date(Date.parse("2026-01-01T12:00:00Z") + i * 86_400_000).toISOString().slice(0, 10), pedidos: 1 }));
  for (const [n, paso, puntos] of [[30, "día", 30], [90, "semana", 13], [396, "mes", 13]] as const) {
    const j = juntarDias(dias(n));
    assert.deepEqual([j.paso, j.puntos.length, j.puntos.reduce((t, p) => t + p.pedidos, 0)], [paso, puntos, n]);
  }
  assert.deepEqual(juntarDias([]), { paso: "día", puntos: [] });
});
