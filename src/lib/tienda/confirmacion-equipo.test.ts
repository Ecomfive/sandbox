import assert from "node:assert/strict";
import test from "node:test";
import { calcularRitmoConfirmacion, estadoPresencia, resumirEquipoConfirmacion, type PerfilEquipoConfirmacion } from "./confirmacion-equipo";
import type { EventoEtiqueta } from "./asesores";

test("estadoPresencia distingue en línea, ausente y desconectada", () => {
  const ahora = Date.parse("2026-12-01T15:00:00Z");
  assert.equal(estadoPresencia("2026-12-01T14:58:30Z", ahora), "en_linea");
  assert.equal(estadoPresencia("2026-12-01T14:50:00Z", ahora), "ausente");
  assert.equal(estadoPresencia("2026-12-01T14:30:00Z", ahora), "desconectada");
  assert.equal(estadoPresencia(null, ahora), "desconectada");
});

test("resumirEquipoConfirmacion calcula confirmados, espera, programados, cancelados y cadencia", () => {
  const ahora = Date.parse("2026-12-01T15:00:00Z");
  const perfiles = new Map<string, PerfilEquipoConfirmacion>([
    ["u1", { id: "u1", nombre: "Karelys Galavis", email: "k@e.com", avatarUrl: null, ultimaActividadEn: "2026-12-01T14:59:00Z" }],
    ["u2", { id: "u2", nombre: "Emperatriz Torres", email: "e@e.com", avatarUrl: null, ultimaActividadEn: null }],
  ]);
  const eventos: EventoEtiqueta[] = [
    { ordenId: "o1", usuarioId: "u1", usuario: "Karelys", creadoEn: "2026-12-01T14:00:00Z", agregadas: ["Confirmada"], quitadas: [] },
    { ordenId: "o2", usuarioId: "u1", usuario: "Karelys", creadoEn: "2026-12-01T14:05:00Z", agregadas: ["Pendiente"], quitadas: [] },
    { ordenId: "o3", usuarioId: "u1", usuario: "Karelys", creadoEn: "2026-12-01T14:10:00Z", agregadas: ["ANULADO"], quitadas: [] },
    // Pedido de otra tienda que no debe contar
    { ordenId: "otra", usuarioId: "u1", usuario: "Karelys", creadoEn: "2026-12-01T14:12:00Z", agregadas: ["Confirmada"], quitadas: [] },
  ];

  const filas = resumirEquipoConfirmacion({
    eventos,
    ordenesMiradas: new Set(["o1", "o2", "o3"]),
    programadosIds: new Set(["o1"]),
    perfiles,
    minutosPorUsuario: new Map([["u1", 18], ["u2", 5]]),
    ahora,
  });

  assert.equal(filas.length, 2);
  assert.equal(filas[0].nombre, "Karelys Galavis");
  assert.equal(filas[0].presencia, "en_linea");
  assert.equal(filas[0].confirmados, 1);
  assert.equal(filas[0].puestosEnEspera, 1);
  assert.equal(filas[0].programados, 1);
  assert.equal(filas[0].cancelados, 1);
  assert.equal(filas[0].pctConfirmacion, 50);
  assert.equal(filas[0].pctCancelacion, 50);
  assert.equal(filas[0].cadenciaMin, 18);

  assert.equal(filas[1].nombre, "Emperatriz Torres");
  assert.equal(filas[1].presencia, "desconectada");
  assert.equal(filas[1].confirmados, 0);
  assert.equal(filas[1].cadenciaMin, null);
});

test("calcularRitmoConfirmacion evalúa normal, lento, atrasado y al_dia", () => {
  assert.equal(calcularRitmoConfirmacion({ pendientes: 0, confirmadosHoy: 10, minutosActivosHoy: 50 }).estado, "al_dia");
  const normal = calcularRitmoConfirmacion({ pendientes: 80, confirmadosHoy: 20, minutosActivosHoy: 100 });
  assert.equal(normal.hayQueGestionarMin, 6);
  assert.equal(normal.seEstaGestionandoMin, 5);
  assert.equal(normal.estado, "normal");

  const atrasado = calcularRitmoConfirmacion({ pendientes: 80, confirmadosHoy: 0, minutosActivosHoy: 40 });
  assert.equal(atrasado.estado, "atrasado");
  assert.equal(atrasado.seEstaGestionandoMin, null);
});
