import assert from "node:assert/strict";
import test from "node:test";
import { camposReflejados, columnasParaMonday, duplicadoEnMonday, etiquetasDe, grupoMonday, htmlActualizacion, valorColumna, type CasoParaDuplicado, type MetaTablero } from "./postventa-escribir";

const meta: MetaTablero = {
  tableroId: "1",
  columnas: { estado: "status", reembolso: "numeros", envio: "texto", fecha: "date4", notificar: "status_1", cuenta: "long_text" },
  tipos: {
    status: { tipo: "status", etiquetas: ["En Proceso", "Hecho", "No se retira aprovado por Administracion"] },
    numeros: { tipo: "numbers", etiquetas: [] },
    texto: { tipo: "text", etiquetas: [] },
    date4: { tipo: "date", etiquetas: [] },
    status_1: { tipo: "status", etiquetas: ["Notificar", "Hecho"] },
    long_text: { tipo: "long_text", etiquetas: [] },
  },
  grupos: [
    { id: "g1", titulo: "ASUNTOS DE FINANZAS" },
    { id: "g2", titulo: "Cambios/Retiros/Reembolsos/Complementos" },
    { id: "g3", titulo: "Realizados" },
  ],
};

test("un estado usa la etiqueta del tablero y no crea una que no tiene", () => {
  const col = meta.tipos.status;
  assert.deepEqual(valorColumna(col, "Hecho"), { label: "Hecho" });
  assert.deepEqual(valorColumna(col, "No se retira aprobado por Administración"), { label: "No se retira aprovado por Administracion" });
  assert.equal(valorColumna(col, "Pagado Enviar al Cliente"), undefined);
  assert.deepEqual(valorColumna(col, null), {});
});

test("al crear van solo las columnas con dato", () => {
  assert.deepEqual(columnasParaMonday(meta, { estado: "En Proceso", reembolso: 34.5, valor_envio: null, fecha: "2026-12-10", notificar: "", seguimiento: "x", cuenta: "Banco" }), {
    status: { label: "En Proceso" },
    numeros: "34.5",
    date4: { date: "2026-12-10" },
    long_text: { text: "Banco" },
  });
});

test("al cambiar van los campos pedidos, también para vaciarlos", () => {
  assert.deepEqual(columnasParaMonday(meta, { fecha: null, reembolso: null, nombre: "Kenku: x" }, ["fecha", "reembolso", "nombre"]), { date4: {}, numeros: "", name: "Kenku: x" });
});

test("solo se reflejan los campos del tablero", () => {
  assert.deepEqual(camposReflejados({ estado: "Hecho", editado_en: "x", causa: "Cliente", grupo: "Realizados" }), ["grupo", "estado"]);
  assert.deepEqual(camposReflejados({ responsable_id: "y", responsable_texto: null }), ["responsable"]);
  assert.deepEqual(valorColumna({ tipo: "people", etiquetas: [] }, "77"), { personsAndTeams: [{ id: 77, kind: "person" }] });
});

test("el grupo se busca por lo que dice su título", () => {
  assert.equal(grupoMonday(meta.grupos, "Asuntos de Finanzas"), "g1");
  assert.equal(grupoMonday(meta.grupos, "Realizados"), "g3");
  assert.equal(grupoMonday(meta.grupos, null), "g2");
});

test("las etiquetas salen del settings de la columna", () => {
  assert.deepEqual(etiquetasDe('{"labels":{"0":"Hecho","1":"En Proceso"}}'), ["Hecho", "En Proceso"]);
  assert.deepEqual(etiquetasDe("no es json"), []);
});

test("lo escrito va escapado en la actualización", () => {
  assert.equal(htmlActualizacion('<a href="x">A & B</a>\nfin'), "&lt;a href=&quot;x&quot;&gt;A &amp; B&lt;/a&gt;<br>fin");
});

test("una solicitud escrita a mano en Monday para el mismo pedido no se repite", () => {
  const caso: CasoParaDuplicado = { orden_id: "o1", numero_pedido: "#44510", tienda_texto: "KENKU", tipos: ["reembolso"], creado_monday: "2026-12-09T10:00:00Z" };
  const manual = (m: Partial<CasoParaDuplicado>): CasoParaDuplicado => ({ ...caso, item_id: "123", creado_monday: "2026-12-09T12:00:00Z", ...m });
  assert.equal(duplicadoEnMonday(caso, [manual({})]), "123");
  assert.equal(duplicadoEnMonday(caso, [manual({ orden_id: null })]), "123");
  assert.equal(duplicadoEnMonday(caso, [manual({ orden_id: null, tienda_texto: "NUVO" })]), null);
  assert.equal(duplicadoEnMonday(caso, [manual({ tipos: ["cambio"] })]), null);
  // Una de antes (otro caso del mismo pedido) no es la misma.
  assert.equal(duplicadoEnMonday(caso, [manual({ creado_monday: "2026-12-01T00:00:00Z" })]), null);
});
