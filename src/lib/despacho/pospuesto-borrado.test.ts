import { test } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_FUERA_RUTA, MOTIVO_REPROGRAMO } from "./panel-repartidor";
import { diaCorto, fechaDelComentario, queHacerConBorrada } from "./pospuesto-borrado";

test("la fecha del comentario, como la escribe Despacho (los 12 de Deimibel, 30 dic 2026)", () => {
  assert.equal(fechaDelComentario("lunes 4", "2026-12-30"), "2027-01-04");
  assert.equal(fechaDelComentario("lunes 04", "2026-12-30"), "2027-01-04");
  assert.equal(fechaDelComentario("miercoles 06", "2026-12-30"), "2027-01-06");
  assert.equal(fechaDelComentario("viernes 8", "2026-12-30"), "2027-01-08");
  assert.equal(fechaDelComentario("martes 05/01", "2026-12-30"), "2027-01-05");
  assert.equal(fechaDelComentario("miercoles 6/01/26", "2026-12-30"), "2027-01-06");
  assert.equal(fechaDelComentario("lunes 4/01/27", "2026-12-30"), "2027-01-04");
  assert.equal(fechaDelComentario("miercoles 02/01/27", "2026-12-29"), "2027-01-02");
  assert.equal(fechaDelComentario("Miercoles 30/12", "2026-12-24"), "2026-12-30");
  assert.equal(fechaDelComentario("no responde", "2026-12-30"), null);
  assert.equal(fechaDelComentario("", "2026-12-30"), null);
  assert.equal(fechaDelComentario("día 45", "2026-12-30"), null);
});

test("qué se hace con una fila borrada en Monday", () => {
  const f = { itemId: "1", numero: "151103", fecha: "2026-12-30", estado: "POSPUESTO", comentario: "lunes 04", motivo: null, para: null };
  assert.deepEqual(queHacerConBorrada(f, false), { para: "2027-01-04", motivo: MOTIVO_REPROGRAMO });
  // Ya salió otra vez en otra fila (150570 con Andrés el 31): la vieja se archiva.
  assert.equal(queHacerConBorrada(f, true), "archivar");
  // Lo que no es un pospuesto se archiva como siempre (una unión de dos pedidos, un recolectado).
  assert.equal(queHacerConBorrada({ ...f, estado: "RECOLECTADO" }, false), "archivar");
  // Ya en Reprogramados: no se toca otra vez.
  assert.equal(queHacerConBorrada({ ...f, para: "2027-01-04" }, false), "dejar");
  // Fuera de ruta o sin fecha clara: «¿quién lo lleva?».
  assert.deepEqual(queHacerConBorrada({ ...f, comentario: "fuera de la ruta el cliente está en ancón" }, false), { para: null, motivo: MOTIVO_FUERA_RUTA });
  assert.deepEqual(queHacerConBorrada({ ...f, comentario: "no contesta" }, false), { para: null, motivo: MOTIVO_FUERA_RUTA });
});

test("el día para el aviso", () => {
  assert.equal(diaCorto("2027-01-04"), "lunes 4/01");
});
