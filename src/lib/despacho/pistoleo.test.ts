import { test } from "node:test";
import assert from "node:assert/strict";
import { avisoDeSeccion, COLUMNAS_GUIA,
  provinciaDeGuia,
  provinciaQueNoCoincide,
  telefonoDeGuia, conteoPorTipo, esTipoPistoleo, guiaComoTexto, guiaDe, normalizarNumero, porDia, TIPOS_PISTOLEO, type LecturaGuia } from "./pistoleo";

test("la pistola: se limpia el número y se rechaza lo que no es un pedido", () => {
  assert.equal(normalizarNumero(" #1234 "), "1234");
  assert.equal(normalizarNumero("cs19288"), "CS19288");
  assert.equal(normalizarNumero("##NV 1985"), "NV1985");
  assert.equal(normalizarNumero(""), null);
  assert.equal(normalizarNumero("12;34"), null);
  assert.equal(normalizarNumero("1".repeat(31)), null);
});

test("cinco tipos, cada uno con su grupo y su explicación", () => {
  assert.equal(TIPOS_PISTOLEO.length, 5);
  assert.ok(TIPOS_PISTOLEO.every((t) => t.explicacion.length > 10));
  assert.ok(esTipoPistoleo("no_salio"));
  assert.ok(!esTipoPistoleo("otro"));
});

test("a qué guía va cada asignación", () => {
  assert.equal(guiaDe("asignacion_servientrega", false), "recaudo");
  assert.equal(guiaDe("asignacion_servientrega", true), "pagado");
  assert.equal(guiaDe("asignacion_servientrega_cambio", false), "cambios");
  assert.equal(guiaDe("devolucion_servientrega", false), null);
  assert.equal(guiaDe("no_salio", true), null);
});

test("la guía como texto: títulos, sin tabuladores dentro y el recaudo solo en Recaudo", () => {
  const l: LecturaGuia = {
    numero: "1234",
    tienda: "Kenku",
    destinatario: "Ana\tPérez",
    telefono: "6000-0000",
    direccion: "Calle 1\ncasa 2",
    corregimiento: "David",
    provincia: "Chiriquí",
    valorRecaudo: 34.5,
    sku: "0004/CREMA",
    notas: null,
  };
  assert.equal(
    COLUMNAS_GUIA.map((c) => c.titulo).join(" "),
    "OP OFICINA CUENTA FACTURA NOMBRE DIRECCION EMPRESA CEDULA TELEFONO CORREGIMIENTO PROVINCIA DISTRITO KILOS PIEZAS VOLUMEN SKU NOTAS CAUX2 CAUX3 VALOR DECLARADO ALTO ANCHO FONDO SOBREPORTE SINO RECAUDAR",
  );
  const recaudo = guiaComoTexto([l], "recaudo").split("\n");
  assert.equal(recaudo.length, 2);
  assert.ok(recaudo[1].includes("Ana Pérez"));
  assert.ok(recaudo[1].includes("Calle 1 casa 2"));
  assert.ok(recaudo[1].includes("\t#1234\t"));
  assert.ok(recaudo[1].includes("\t60000000\tDavid\tCHIRIQUI\t"));
  assert.ok(!recaudo[1].includes("—"));
  assert.ok(recaudo[1].endsWith("34.50"));
  assert.ok(guiaComoTexto([l], "pagado").split("\n")[1].endsWith("\t0"));
});

test("historial por día, del más nuevo al más viejo, y conteos", () => {
  const ls = [
    { dia: "2026-12-21", leidoEn: "2026-12-21T15:00:00Z", tipo: "no_salio" as const },
    { dia: "2026-12-22", leidoEn: "2026-12-22T14:00:00Z", tipo: "asignacion_servientrega" as const },
    { dia: "2026-12-22", leidoEn: "2026-12-22T16:00:00Z", tipo: "asignacion_servientrega" as const },
  ];
  const d = porDia(ls);
  assert.deepEqual(d.map((x) => x.dia), ["2026-12-22", "2026-12-21"]);
  assert.equal(d[0].lecturas[0].leidoEn, "2026-12-22T16:00:00Z");
  assert.equal(conteoPorTipo(ls).asignacion_servientrega, 2);
  assert.equal(conteoPorTipo(ls).devolucion_delivery, 0);
});

test("avisa si una devolución se lee en la sección equivocada", () => {
  assert.match(avisoDeSeccion("devolucion_delivery", { servientrega: true, ciudad: false })!, /Devolución Servientrega/);
  assert.match(avisoDeSeccion("devolucion_servientrega", { servientrega: false, ciudad: true })!, /Devolución delivery/);
  assert.equal(avisoDeSeccion("devolucion_servientrega", { servientrega: true, ciudad: true }), null);
  assert.equal(avisoDeSeccion("devolucion_servientrega", { servientrega: false, ciudad: false }), null);
  assert.equal(avisoDeSeccion("no_salio", { servientrega: true, ciudad: false }), null);
});

test("guía: teléfono sin 507 y provincia en mayúsculas, sin adivinar", () => {
  assert.equal(telefonoDeGuia("+507 6912-1041"), "69121041");
  assert.equal(telefonoDeGuia("69121041"), "69121041");
  assert.equal(telefonoDeGuia(""), null);
  assert.equal(provinciaDeGuia("Chiriquí", null), "CHIRIQUI");
  assert.equal(provinciaDeGuia(null, "Penonomé"), "COCLE");
  assert.equal(provinciaDeGuia(null, "Panamá"), null);
  assert.equal(provinciaDeGuia(null, "San Miguel"), null);
});

test("guía: avisa si la provincia guardada no es la del corregimiento", () => {
  assert.deepEqual(provinciaQueNoCoincide("Panamá", "David"), { guardada: "PANAMA", delLugar: "CHIRIQUI" });
  assert.deepEqual(provinciaQueNoCoincide("Panamá", "La Chorrera"), { guardada: "PANAMA", delLugar: "PANAMA OESTE" });
  assert.deepEqual(provinciaQueNoCoincide("Colón", "David, Chiriquí"), { guardada: "COLON", delLugar: "CHIRIQUI" });
  assert.deepEqual(provinciaQueNoCoincide("Chiriquí", "Panamá"), { guardada: "CHIRIQUI", delLugar: "PANAMA" });
  assert.equal(provinciaQueNoCoincide("Provincia de Chiriquí", "David"), null);
  assert.equal(provinciaQueNoCoincide("West Panamá", "Arraiján"), null);
  assert.equal(provinciaQueNoCoincide("Panamá Oeste", "Panamá"), null);
  // Sin provincia es otro aviso; un lugar desconocido o repetido no se juzga.
  assert.equal(provinciaQueNoCoincide(null, "David"), null);
  assert.equal(provinciaQueNoCoincide("Veraguas", "San Miguel"), null);
  // La guía no se corrige sola.
  assert.equal(provinciaDeGuia("Panamá", "David"), "PANAMA");
});

test("guía: los lugares con nombre de provincia que son de otra", () => {
  for (const lugar of ["Barrio Colón", "La Chorrera, Barrio Colón", "Barrio Colón, La Chorrera", "Chorrera, Herrera", "Distrito de La Chorrera", "Chorrera, Puerto Caimito"]) {
    assert.equal(provinciaDeGuia(null, lugar), "PANAMA OESTE", lugar);
    assert.equal(provinciaQueNoCoincide("Panamá Oeste", lugar), null, lugar);
  }
  assert.equal(provinciaDeGuia(null, "Isla Colón"), "BOCAS DEL TORO");
  assert.equal(provinciaQueNoCoincide("Bocas del Toro", "Bocas del Toro, Isla Colón"), null);
  assert.deepEqual(provinciaQueNoCoincide("Colón", "Isla Colón"), { guardada: "COLON", delLugar: "BOCAS DEL TORO" });
  // «Herrera» a secas es la provincia o el corregimiento de La Chorrera: no se adivina ni se juzga.
  for (const lugar of ["Herrera", "Corregimiento de Herrera"]) {
    assert.equal(provinciaDeGuia(null, lugar), null, lugar);
    assert.equal(provinciaQueNoCoincide("Panamá Oeste", lugar), null, lugar);
    assert.equal(provinciaQueNoCoincide("Herrera", lugar), null, lugar);
  }
  // El ejemplo del formulario que el cliente dejó escrito.
  assert.equal(provinciaQueNoCoincide("Chiriquí", "Ejemplo: David, Arraiján, Chorrera"), null);
  // Lo que sí es de la provincia que nombra sigue igual.
  assert.equal(provinciaDeGuia(null, "Colón"), "COLON");
  assert.equal(provinciaDeGuia(null, "Barrio Norte, Colón"), "COLON");
  assert.equal(provinciaDeGuia(null, "Chitré, Herrera"), "HERRERA");
});
