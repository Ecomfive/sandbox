import assert from "node:assert/strict";
import { test } from "node:test";
import { aniosConFestivos, festivosDe } from "./datos";
import { calendarioIcs, correoDeFestivos, enlaceGoogleCalendar, esFinDeSemana, fechaEnPalabras, plegarLinea, titulo } from "./festivos";

test("cada país tiene sus festivos de 2027, ordenados, sin repetir fecha y con fechas que existen", () => {
  for (const pais of ["PA", "VE", "CL", "CR"] as const) {
    const lista = festivosDe(pais, 2027);
    assert.ok(lista.length >= 12, `${pais} trae ${lista.length}`);
    const fechas = lista.map((h) => h.fecha);
    assert.deepEqual(fechas, [...fechas].sort());
    assert.equal(new Set(fechas).size, fechas.length, `${pais} repite una fecha`);
    for (const h of lista) {
      assert.match(h.fecha, /^2027-\d{2}-\d{2}$/);
      const [a, m, d] = h.fecha.split("-").map(Number);
      assert.equal(new Date(Date.UTC(a, m - 1, d)).getUTCDate(), d, `${h.fecha} no existe`);
      assert.ok(h.nombre.length > 3);
    }
  }
  assert.equal(festivosDe("PA", 2030).length, 0);
  assert.deepEqual(aniosConFestivos(), [2027]);
});

test("los días de la semana de las fechas conocidas (2027)", () => {
  assert.equal(fechaEnPalabras("2027-01-01"), "viernes 1 de enero");
  assert.equal(fechaEnPalabras("2027-03-26"), "viernes 26 de marzo");
  assert.equal(fechaEnPalabras("2027-12-25"), "sábado 25 de diciembre");
  assert.ok(esFinDeSemana("2027-05-01"));
  assert.ok(!esFinDeSemana("2027-02-09"));
});

test("Carnaval de 2027 cae lunes 8 y martes 9 de febrero y Viernes Santo el 26 de marzo", () => {
  assert.equal(fechaEnPalabras("2027-02-08"), "lunes 8 de febrero");
  assert.equal(fechaEnPalabras("2027-02-09"), "martes 9 de febrero");
  for (const pais of ["PA", "VE", "CL"] as const) assert.ok(festivosDe(pais, 2027).some((h) => h.fecha === "2027-03-26"));
});

test("el .ics es un calendario válido: eventos de día completo con fin exclusivo, líneas con CRLF y nada pasa de 75 bytes", () => {
  const ics = calendarioIcs("PA", 2027, new Date("2026-12-17T12:00:00Z"));
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n"));
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, festivosDe("PA", 2027).length);
  assert.equal((ics.match(/END:VEVENT/g) ?? []).length, festivosDe("PA", 2027).length);
  assert.ok(ics.includes("DTSTART;VALUE=DATE:20270101\r\nDTEND;VALUE=DATE:20270102"));
  assert.ok(ics.includes("DTSTART;VALUE=DATE:20271231") === false); // Panamá no tiene el 31 de diciembre
  assert.ok(ics.includes("DTSTAMP:20261217T120000Z"));
  assert.ok(ics.includes("UID:festivo-PA-2027-01-01@ecomfive.io"));
  assert.ok(!/[^\r]\n/.test(ics), "hay saltos de línea sin CR");
  for (const linea of ics.split("\r\n")) assert.ok(new TextEncoder().encode(linea).length <= 75, `línea larga: ${linea}`);
});

test("el último día del año termina el 1 de enero (Venezuela, 31 de diciembre)", () => {
  assert.ok(calendarioIcs("VE", 2027).includes("DTSTART;VALUE=DATE:20271231\r\nDTEND;VALUE=DATE:20280101"));
});

test("un nombre largo se pliega en la línea siguiente con un espacio y no se pierde nada", () => {
  const larga = "SUMMARY:" + "Día de las Iglesias Evangélicas y Protestantes ".repeat(4).trim();
  const plegada = plegarLinea(larga);
  assert.ok(plegada.includes("\r\n "));
  assert.equal(plegada.replaceAll("\r\n ", ""), larga);
});

test("lo bancario y lo por confirmar lo dicen en el título", () => {
  assert.match(titulo({ fecha: "2027-01-11", nombre: "Día de Reyes", tipo: "bancario" }), /feriado bancario/);
  const pa = festivosDe("PA", 2027).find((h) => h.fecha === "2027-02-08")!;
  assert.match(titulo(pa), /por confirmar/);
  assert.equal(titulo(festivosDe("PA", 2027)[0]), "Año Nuevo");
});

test("el enlace de Google Calendar lleva el día completo y el texto bien codificado", () => {
  const h = festivosDe("CL", 2027).find((x) => x.fecha === "2027-09-17")!;
  const url = new URL(enlaceGoogleCalendar(h, "CL"));
  assert.equal(url.origin + url.pathname, "https://calendar.google.com/calendar/render");
  assert.equal(url.searchParams.get("action"), "TEMPLATE");
  assert.equal(url.searchParams.get("dates"), "20270917/20270918");
  assert.match(url.searchParams.get("details") ?? "", /Chile/);
});

test("el correo saluda por el primer nombre, escapa lo escrito por personas y trae el adjunto", () => {
  const c = correoDeFestivos("PA", 2027, "<b>Hernán</b> Betancourt");
  assert.equal(c.asunto, "Días festivos 2027 · Panamá");
  assert.ok(!c.html.includes("<b>Hernán</b>"));
  assert.ok(c.html.includes("Hola &lt;b&gt;Hernán&lt;/b&gt;"));
  assert.equal(c.dias, 15);
  assert.equal(c.adjunto.nombre, "dias-festivos-pa-2027.ics");
  assert.ok(c.adjunto.contenido.startsWith("BEGIN:VCALENDAR"));
  assert.ok(c.html.includes("calendar.google.com/calendar/render"));
  assert.ok(c.html.includes("viernes 1 de enero"));
  assert.ok(!c.html.includes("&amp;amp;"));
  assert.equal(correoDeFestivos("CL", 2030, "Ana").dias, 0);
});

test("Costa Rica tiene sus 12 feriados de 2027 y el correo de confirmación pide confirmar el país", () => {
  assert.equal(festivosDe("CR", 2027).length, 12);
  assert.equal(fechaEnPalabras("2027-09-15"), "miércoles 15 de septiembre");
  const normal = correoDeFestivos("CR", 2027, "Yanixia");
  assert.ok(!normal.html.includes("confírmanos"));
  const pide = correoDeFestivos("CR", 2027, "Yanixia", new Date(), { confirmarPais: true });
  assert.match(pide.asunto, /^Confirma tu país · Días festivos 2027 · Costa Rica$/);
  assert.ok(pide.html.includes("te marcamos en <strong>Costa Rica</strong>"));
});

test("Venezuela trae solo días libres de ley, sin feriados bancarios", () => {
  const ve = festivosDe("VE", 2027);
  assert.ok(ve.length > 0);
  assert.equal(ve.filter((h) => h.tipo === "bancario").length, 0);
});
