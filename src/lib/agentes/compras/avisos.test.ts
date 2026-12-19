import assert from "node:assert/strict";
import test from "node:test";
import { calcularAvisos, leerParametros, resumenSinIA } from "./avisos";
import type { GrupoSku } from "./datos";

const P = { paises: ["PA"], margenDias: 7, coberturaDias: 30, plazoDefectoDias: 45, avisar: false };

const grupo = (nombre: string, porDia: number, stock: number, extra: Partial<GrupoSku> = {}): GrupoSku => ({
  sku: { id: `id-${nombre}`, codigo: nombre.toUpperCase(), nombre },
  dropiIds: [1],
  serie: Array(30).fill(porDia),
  stock,
  activo: true,
  comprometidas: [],
  cotizaciones: [],
  plazos: [],
  ...extra,
});

test("avisa solo lo que no alcanza y ordena lo más urgente primero", () => {
  const { avisos, evaluados } = calcularAvisos([grupo("Holgado", 10, 5000), grupo("Cerca", 10, 560), grupo("Agotandose", 10, 100)], [], P);
  assert.equal(evaluados, 3);
  assert.deepEqual(avisos.map((a) => [a.nombre, a.nivel]), [["Agotandose", "urgente"], ["Cerca", "vigilar"]]);
  assert.equal(avisos[0].plazoOrigen, "defecto");
  assert.equal(avisos[0].plazoDias, 45);
});

test("no evalúa productos archivados ni sin ventas", () => {
  const { avisos, evaluados } = calcularAvisos([grupo("Archivado", 10, 0, { activo: false }), grupo("SinVentas", 0, 0)], [], P);
  assert.equal(evaluados, 0);
  assert.equal(avisos.length, 0);
});

test("una compra ya comprometida evita el aviso; una cotización no", () => {
  const llega = { numero: "OC-0001", etapa: "tracking", unidades: 2000, etaDias: 5 };
  const cotiza = { numero: "OC-0002", etapa: "cotizado", unidades: 2000 };
  const conCompra = calcularAvisos([grupo("A", 10, 100, { comprometidas: [llega] })], [], P);
  assert.equal(conCompra.avisos.length, 0);
  const conCotizacion = calcularAvisos([grupo("B", 10, 100, { cotizaciones: [cotiza] })], [], P);
  assert.equal(conCotizacion.avisos[0].nivel, "urgente");
  assert.equal(conCotizacion.avisos[0].cotizaciones.length, 1);
});

test("el plazo sale de las compras del producto cuando las hay", () => {
  const { avisos } = calcularAvisos([grupo("Rapido", 10, 600, { plazos: [20, 24, 22] })], [60, 60, 60], P);
  // Plazo 22 + 7 de margen = 29 días; 600 / 10 = 60 días: sobra de largo y no hay aviso.
  assert.equal(avisos.length, 0);
  const lento = calcularAvisos([grupo("Lento", 10, 400)], [60, 60, 60], P);
  // Sin compras propias usa la mediana del país (60 + 7 = 67 días): 400 / 10 = 40, no alcanza.
  assert.equal(lento.avisos[0].plazoOrigen, "pais");
  assert.equal(lento.avisos[0].nivel, "urgente");
});

test("con pocas ventas no avisa «vigilar» (es ruido)", () => {
  const serie = Array(30).fill(0);
  serie[29] = 4;
  // 4 en 30 días = 0,13 por día; con 8 unidades alcanzan 60 días: sería «vigilar», pero con tan pocas ventas la confianza es baja y no se avisa.
  const { avisos } = calcularAvisos([grupo("Raro", 0, 8, { serie })], [], P);
  assert.equal(avisos.length, 0);
});

test("leerParametros acota lo raro y usa los valores por defecto", () => {
  assert.deepEqual(leerParametros(null), P);
  assert.deepEqual(leerParametros({ paises: ["pa", "CR", 7], margen_dias: 999, cobertura_dias: "x", plazo_defecto_dias: 1 }), { paises: ["CR"], margenDias: 60, coberturaDias: 30, plazoDefectoDias: 5, avisar: false });
});

test("los avisos al equipo solo se encienden con avisar: true", () => {
  assert.equal(leerParametros({ avisar: true }).avisar, true);
  assert.equal(leerParametros({ avisar: "si" }).avisar, false);
});

test("el resumen de respaldo dice lo esencial", () => {
  const { avisos, evaluados } = calcularAvisos([grupo("Agotandose", 10, 100)], [], P);
  const t = resumenSinIA("Panamá", avisos, evaluados);
  assert.match(t, /1 urgentes/);
  assert.match(t, /Agotandose/);
  assert.match(resumenSinIA("Panamá", [], 12), /todos alcanzan/);
});

test("con poca venta, aunque se agote, queda como «vigilar» y nunca avisa", () => {
  const serie = Array(30).fill(0);
  serie[10] = 1;
  serie[20] = 1;
  // 2 en 30 días y agotado: antes sería «urgente»; con tan poca venta es solo «vigilar» marcado como poco confiable.
  const { avisos } = calcularAvisos([grupo("Poco", 0, 0, { serie })], [], P);
  assert.equal(avisos.length, 1);
  assert.equal(avisos[0].nivel, "vigilar");
  assert.match(avisos[0].motivo, /poco confiable/);
});
