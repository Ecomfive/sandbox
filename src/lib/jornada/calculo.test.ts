import assert from "node:assert/strict";
import { test } from "node:test";
import { calcularDia, estadoDia, horasDelDia, marcasDelDia, REGLAS_POR_DEFECTO as R, sumarDiasJornada, tendenciasDe, type DatosDia, type DiaCalculado, type DiaJornada } from "./calculo";

const h = (t: string) => {
  const [a, b] = t.split(":").map(Number);
  return a * 60 + b;
};
const tr = (a: string, b: string): [number, number] => [h(a), h(b)];
// Turno de día: 8:00 a 18:00 con almuerzo a las 12:30.
const dia = (tramos: [number, number][], extra: Partial<DatosDia> = {}): DiaJornada =>
  calcularDia({ fecha: "2026-12-14", horario: { entra: h("8:00"), sale: h("18:00"), almuerzo: h("12:30") }, tramos, reportado: null, momento: "pasado", ahora: null, ...extra }, R);
const calc = (d: DiaJornada) => d as DiaCalculado;

test("un día libre no se calcula", () => {
  const d = calcularDia({ fecha: "2026-12-14", horario: { entra: null, sale: null, almuerzo: null }, tramos: [], reportado: null, momento: "pasado", ahora: null }, R);
  assert.equal(d.libre, true);
  assert.equal(estadoDia(d, R).tipo, "libre");
});

test("un día en orden queda «A tiempo»", () => {
  const d = calc(dia([tr("7:58", "12:30"), tr("13:30", "18:03")]));
  assert.equal((d.almuerzo?.[1] ?? 0) - (d.almuerzo?.[0] ?? 0), 60);
  assert.equal(d.tarde, 0);
  assert.equal(d.antes, 0);
  assert.equal(d.sinActividad, 0);
  assert.equal(d.extra, 0);
  assert.equal(estadoDia(d, R).tipo, "ok");
  assert.deepEqual(marcasDelDia(d, R), []);
});

test("entrar tarde y un almuerzo más largo se marcan", () => {
  const d = calc(dia([tr("8:22", "12:30"), tr("13:54", "18:00")]));
  assert.equal(d.tarde, 22);
  assert.equal(d.almuerzoDeMas, 24);
  const e = estadoDia(d, R);
  assert.equal(e.severidad, 2);
  assert.equal(e.etiqueta, "Almuerzo largo"); // el que más pesó: 24 min contra 22
  assert.ok(marcasDelDia(d, R).some((m) => m.tipo === "almuerzo" && m.severidad === 2));
});

test("salir antes de hora solo cuenta cuando el día terminó", () => {
  const pasado = calc(dia([tr("8:00", "12:30"), tr("13:30", "16:48")]));
  assert.equal(pasado.antes, 72);
  assert.equal(estadoDia(pasado, R).severidad, 3);
  const hoy = calc(dia([tr("8:00", "12:30"), tr("13:30", "16:48")], { momento: "hoy", ahora: h("16:50") }));
  assert.equal(hoy.antes, 0);
});

test("una pausa dentro de la jornada es sin actividad y la hora extra solo repone", () => {
  // Se ausentó 58 min a media tarde y se quedó 62 min de más: solo 4 min son trabajo de más.
  const d = calc(dia([tr("7:55", "12:30"), tr("13:30", "15:00"), tr("15:58", "19:02")]));
  assert.equal(d.sinActividad, 58);
  assert.equal(d.fuera, 62 + 5);
  assert.equal(d.cuenta, true);
  assert.equal(d.extra, 9);
  assert.equal(d.repone, 58);
  assert.ok(marcasDelDia(d, R).some((m) => m.tipo === "repone" && m.severidad === 2));
  assert.ok(marcasDelDia(d, R).some((m) => m.tipo === "aus" && m.severidad === 3));
});

test("lo reportado se compara con lo comprobado", () => {
  const trabajo = [tr("8:00", "12:30"), tr("13:30", "19:30")];
  const sin = calc(dia(trabajo));
  assert.equal(sin.extra, 90);
  assert.equal(marcasDelDia(sin, R).some((m) => m.tipo === "reporte"), false);
  assert.equal(marcasDelDia(calc(dia(trabajo, { reportado: 90 })), R).some((m) => m.tipo === "reporte"), false);
  const m = marcasDelDia(calc(dia(trabajo, { reportado: 240 })), R).find((x) => x.tipo === "reporte");
  assert.equal(m?.severidad, 3);
});

test("un día de trabajo sin ningún minuto es «No se conectó»; uno que no ha llegado no se marca", () => {
  const sin = calc(dia([]));
  assert.equal(estadoDia(sin, R).etiqueta, "No se conectó");
  assert.equal(estadoDia(sin, R).severidad, 3);
  const futuro = calc(dia([], { momento: "futuro" }));
  assert.equal(estadoDia(futuro, R).tipo, "futuro");
  assert.deepEqual(marcasDelDia(futuro, R), []);
  const hoyTemprano = calc(dia([], { momento: "hoy", ahora: h("7:00") }));
  assert.equal(hoyTemprano.eventos.length, 0);
});

test("sin almuerzo marcado, un hueco largo es una pausa", () => {
  const d = calc(dia([tr("8:00", "10:00"), tr("11:30", "18:00")]));
  assert.equal(d.almuerzo, null);
  assert.equal(d.sinActividad, 90);
});

test("las horas del día reparten los minutos por tipo", () => {
  const d = calc(dia([tr("8:22", "12:30"), tr("13:30", "18:00")]));
  const horas = horasDelDia(d);
  assert.equal(horas[0].hora, 8);
  assert.equal(horas[0].activo, 38);
  assert.equal(horas[0].sinConexion, 22);
  const doce = horas.find((x) => x.hora === 12)!;
  assert.equal(doce.activo + doce.almuerzo, 60);
});

test("las sumas y las tendencias", () => {
  const tarde = (f: string) => dia([tr("8:20", "12:30"), tr("13:30", "18:00")], { fecha: f });
  const bien = (f: string) => dia([tr("8:00", "12:30"), tr("13:30", "18:00")], { fecha: f });
  const semana = [tarde("a"), tarde("b"), bien("c"), tarde("d")];
  const s = sumarDiasJornada(semana, R);
  assert.equal(s.tarde, 3);
  assert.equal(s.trabajados, 4);
  assert.equal(tendenciasDe(semana, [], R).some((t) => t.tipo === "tarde"), true);
  assert.equal(tendenciasDe([tarde("a"), bien("b")], [bien("c")], R).length, 0);
  assert.equal(tendenciasDe([tarde("a"), tarde("b")], [tarde("c"), tarde("d")], R).length, 1);
});

test("una hora seguida lejos de su hora es el almuerzo, tomado fuera de horario", () => {
  // Turno de 7 a 15 con almuerzo a las 11:00; se fue a almorzar a las 13:32 y volvió a las 14:33.
  const d = calc(calcularDia({ fecha: "2026-12-14", horario: { entra: h("7:00"), sale: h("15:00"), almuerzo: h("11:00") }, tramos: [tr("7:00", "13:32"), tr("14:33", "15:00")], reportado: null, momento: "pasado", ahora: null }, R));
  assert.deepEqual(d.almuerzo, [h("13:32"), h("14:33")]);
  assert.equal(d.sinActividad, 0);
  assert.equal(d.almuerzoDeMas, 1); // 61 min: un minuto de más no se marca
  assert.equal(d.almuerzoDesfase, 152);
  const marcas = marcasDelDia(d, R);
  assert.equal(marcas.length, 1);
  assert.equal(marcas[0].tipo, "almuerzo_hora");
  assert.ok(marcas[0].severidad <= 2, "es un aviso, no llega a grave");
  const e = estadoDia(d, R);
  assert.equal(e.etiqueta, "Almuerzo fuera de hora");
  assert.ok(e.severidad <= 2);
});

test("un hueco de otro largo lejos de su hora sigue siendo una pausa", () => {
  const d = calc(calcularDia({ fecha: "2026-12-14", horario: { entra: h("7:00"), sale: h("15:00"), almuerzo: h("11:00") }, tramos: [tr("7:00", "13:32"), tr("14:12", "15:00")], reportado: null, momento: "pasado", ahora: null }, R));
  assert.equal(d.almuerzo, null);
  assert.equal(d.sinActividad, 40);
});
