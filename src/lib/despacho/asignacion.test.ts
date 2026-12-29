import { test } from "node:test";
import assert from "node:assert/strict";
import { costeDe, decidir, leerTicket, porCobrarDe, resumenRepartidor } from "./asignacion";

test("el ticket trae el número y, si es cambio, retiro o complemento, su código", () => {
  assert.deepEqual(leerTicket(" #3049 "), { numero: "3049", sufijo: null, codigo: null });
  assert.deepEqual(leerTicket("3049-cam"), { numero: "3049", sufijo: "CAM", codigo: "3049-CAM" });
  assert.deepEqual(leerTicket("3049-CAM2"), { numero: "3049", sufijo: "CAM", codigo: "3049-CAM2" });
  assert.deepEqual(leerTicket("CS1200-RET"), { numero: "CS1200", sufijo: "RET", codigo: "CS1200-RET" });
  assert.deepEqual(leerTicket("46135-COM"), { numero: "46135", sufijo: "COM", codigo: "46135-COM" });
  assert.equal(leerTicket(""), null);
  assert.equal(leerTicket("hola mundo!"), null);
});

test("un pedido que ya tiene otro repartidor ese día no se carga; con el mismo, no se repite", () => {
  const filas = [
    { itemId: "a", courier: "ANIBAL", dia: "2026-12-29", estado: null },
    { itemId: "b", courier: "JULY", dia: "2026-12-28", estado: "FALLIDO" },
  ];
  assert.deepEqual(decidir(filas, "JULY", "2026-12-29"), { tipo: "otro", courier: "ANIBAL" });
  assert.deepEqual(decidir(filas, "ANIBAL", "2026-12-29"), { tipo: "repetida", itemId: "a" });
  // Ayer fue fallido con otro: hoy sale con su fila nueva.
  assert.deepEqual(decidir(filas, "ANIBAL", "2026-12-30"), { tipo: "nueva" });
});

test("el reparto de una solicitud sin entregar se le pasa al repartidor que lo pistolea", () => {
  const filas = [{ itemId: "r", courier: null, dia: "2026-12-30", estado: null }];
  assert.deepEqual(decidir(filas, "JULY", "2026-12-29", "r"), { tipo: "mover", itemId: "r" });
  assert.deepEqual(decidir([{ itemId: "r", courier: "JULY", dia: "2026-12-27", estado: "ENTREGADO" }], "JULY", "2026-12-29", "r"), { tipo: "nueva" });
  // Una fila del día sin repartidor (creada a mano) se completa en vez de duplicarse.
  assert.deepEqual(decidir([{ itemId: "s", courier: null, dia: "2026-12-29", estado: null }], "JULY", "2026-12-29"), { tipo: "mover", itemId: "s" });
});

test("tarifa, lo que se cobra y el resumen del repartidor", () => {
  assert.equal(costeDe({ entrega: 3.65, cambio: 2 }, null), 3.65);
  assert.equal(costeDe({ entrega: 3.65, cambio: 2 }, "RET"), 2);
  assert.equal(porCobrarDe({ total: 34.99, codEsperado: null, pagado: false }), 34.99);
  assert.equal(porCobrarDe({ total: 34.99, codEsperado: 30, pagado: false }), 30);
  assert.equal(porCobrarDe({ total: 34.99, codEsperado: 30, pagado: true }), 0);
  assert.deepEqual(resumenRepartidor([{ estado: "ENTREGADO" }, { estado: null }, { estado: "FALLIDO" }]), { asignados: 3, entregados: 1, pendientes: 1 });
});

test("el mismo cliente se reconoce por teléfono o por dirección", async () => {
  const { mismoCliente, numeroUnido, numeroSin } = await import("./asignacion");
  assert.equal(mismoCliente({ telefono: "+507 6123-4567" }, { telefono: "61234567" }), true);
  assert.equal(mismoCliente({ telefono: "61234567" }, { telefono: "61234568" }), false);
  assert.equal(mismoCliente({ direccion: "Calle 50, Edificio Torre Global apto 5" }, { direccion: "calle 50 edificio torre global, apto 5" }), true);
  assert.equal(mismoCliente({ direccion: "Calle 50" }, { direccion: "calle 50" }), false);
  assert.equal(numeroUnido("150953", "CS22973"), "150953 / CS22973");
  assert.equal(numeroUnido("150953 / CS22973", "CS22973"), "150953 / CS22973");
  assert.equal(numeroSin("150953   /   CS22973", "CS22973"), "150953");
});
