import assert from "node:assert/strict";
import test from "node:test";
import { filasDeDetalle } from "./detalle-ordenes";

test("el detalle de una orden de 3 unidades guarda la cantidad leída, el pago esperado y el flete", () => {
  const { montos, lineas } = filasDeDetalle("pa", [{ id: 498972, ganancia: 29.97, flete: 9.35, descuento: 9.35, lineas: [{ product_id: 8980, variation_id: null, quantity: 3, precio_proveedor: 9.99 }] }]);
  assert.equal(montos.length, 1);
  assert.deepEqual([montos[0].orden_referencia, montos[0].ganancia_proveedor, montos[0].flete], ["498972", 29.97, 9.35]);
  assert.deepEqual(lineas.map((l) => [l.orden_referencia, l.linea, l.dropi_producto_id, l.cantidad, l.cantidad_leida, l.precio_proveedor]), [["498972", 1, 8980, 3, true, 9.99]]);
});

test("una cantidad rara (cero, decimal, vacía) vale 1 y nunca deja la línea en cero; una orden sin número se omite", () => {
  const { montos, lineas } = filasDeDetalle("pa", [
    { id: 1, ganancia: null, flete: null, descuento: null, lineas: [{ product_id: 5, variation_id: 7, quantity: 0, precio_proveedor: null }, { product_id: 6, variation_id: null, quantity: 2.5, precio_proveedor: 4 }, { product_id: 7, variation_id: null, quantity: null, precio_proveedor: 4 }] },
    { id: 0, ganancia: 1, flete: 1, descuento: 1, lineas: [] },
    { id: Number.NaN, ganancia: 1, flete: 1, descuento: 1, lineas: [] },
  ]);
  assert.equal(montos.length, 1);
  assert.equal(montos[0].ganancia_proveedor, null);
  assert.deepEqual(lineas.map((l) => l.cantidad), [1, 1, 1]);
  assert.deepEqual(lineas.map((l) => l.linea), [1, 2, 3]);
});

test("la misma orden dos veces deja una sola fila de montos (la última)", () => {
  const { montos } = filasDeDetalle("pa", [
    { id: 9, ganancia: 5, flete: 1, descuento: 1, lineas: [] },
    { id: 9, ganancia: 6, flete: 1, descuento: 1, lineas: [] },
  ]);
  assert.equal(montos.length, 1);
  assert.equal(montos[0].ganancia_proveedor, 6);
});

test("cargarOrdenesSinDetalle pide por páginas de 1.000 (el tope de Supabase) hasta juntar todas", async () => {
  const { cargarOrdenesSinDetalle, MAX_DETALLES } = await import("./detalle-ordenes");
  const total = 2500;
  const rangos: [number, number][] = [];
  const falso = {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "pais" } }) }) }) }),
    rpc: () => ({
      range: async (desde: number, hasta: number) => {
        rangos.push([desde, hasta]);
        const filas = Array.from({ length: Math.max(0, Math.min(hasta + 1, total) - desde) }, (_, i) => ({ referencia: String(100000 + desde + i) }));
        return { data: filas, error: null };
      },
    }),
  };
  const ids = await cargarOrdenesSinDetalle(falso as never, "pa", "2026-12-21");
  assert.equal(ids.length, total);
  assert.ok(ids.length <= MAX_DETALLES);
  assert.deepEqual(rangos.slice(0, 3), [[0, 999], [1000, 1999], [2000, 2999]]);
});
