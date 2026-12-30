import assert from "node:assert/strict";
import { test } from "node:test";
import { fallidosPorDia } from "./fallidos";

const f = (itemId: string, dia: string, courier: string, comprobantes: number, estado = "FALLIDO") => ({ itemId, numero: `#${itemId}`, tienda: "KENKU", comentario: null, comprobantes, estado, courier, dia });

test("los fallidos van por día y delivery, primero los que no tienen foto, con su revisión", () => {
  const r = fallidosPorDia(
    [f("1", "2026-12-28", "ANA  PRUEBA", 3), f("2", "2026-12-28", "Ana Prueba", 0), f("3", "2026-12-29", "LUIS", 1), f("4", "2026-12-29", "LUIS", 1, "ENTREGADO")],
    new Map([["1", { revision: "aprobado" as const, motivo: null, por: "Quien aprueba" }]]),
  );
  assert.deepEqual(r.map((d) => [d.dia, d.sinFotos, d.deliverys.map((x) => x.fallidos.map((y) => y.numero).join(","))]), [
    ["2026-12-29", 0, ["3"]],
    ["2026-12-28", 1, ["2,1"]],
  ]);
  assert.equal(r[1].deliverys[0].fallidos[1].revision, "aprobado");
});
