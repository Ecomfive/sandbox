// Pedidos de tienda › Jornada de asesores: lo que se mide de un día (entrada, salida, almuerzo, pausas, horas extra) comparando el horario con los ratos de trabajo
// reales de `actividad_minutos`. Es la lógica del prototipo aprobado el 14 dic 2026. Todo está en minutos desde la medianoche de la zona de los horarios (`zona.ts`).
// Sin base ni React, con prueba; la usan el servidor y la pantalla.

import { dur, hm, type Tramo } from "./zona";

export type { Tramo };

export interface Reglas {
  /** Desde cuántos minutos una falta es leve, moderada o grave, y desde cuántos cuenta la hora extra. */
  leve: number;
  moderada: number;
  grave: number;
  extra: number;
}

export const REGLAS_POR_DEFECTO: Reglas = { leve: 5, moderada: 15, grave: 45, extra: 15 };

export type Severidad = 0 | 1 | 2 | 3;
export const NOMBRE_SEVERIDAD = ["Menor", "Leve", "Moderada", "Grave"] as const;

export const severidad = (minutos: number, r: Reglas): Severidad => (minutos >= r.grave ? 3 : minutos >= r.moderada ? 2 : minutos >= r.leve ? 1 : 0);

/** Un hueco de este largo o más, cerca de su hora, es el almuerzo; uno más corto es una pausa. */
export const MIN_ALMUERZO = 15;
/** Cuánto antes o después de la hora de almuerzo puede empezar el hueco para contar como el almuerzo. */
export const VENTANA_ALMUERZO = 90;
/** El almuerzo previsto dura una hora. */
export const DURACION_ALMUERZO = 60;
/** Un hueco de entre estos minutos, aunque esté lejos de su hora, se toma como el almuerzo (casi una hora seguida). */
export const ALMUERZO_MINIMO_LEJOS = 50;
export const ALMUERZO_MAXIMO_LEJOS = 80;
/** Desde cuántos minutos de diferencia con su hora se avisa que el almuerzo fue fuera de horario. */
export const DESFASE_ALMUERZO = 60;

/** Entrada, salida y almuerzo en minutos desde la medianoche. Sin entrada es un día libre. */
export interface Horario {
  entra: number | null;
  sale: number | null;
  almuerzo: number | null;
}

export type Momento = "pasado" | "hoy" | "futuro";

export interface DatosDia {
  fecha: string;
  horario: Horario;
  /** Los ratos de trabajo de ese día. */
  tramos: Tramo[];
  /** Los minutos de hora extra que el asesor avisó (null = sin anotar). */
  reportado: number | null;
  momento: Momento;
  /** Los minutos del día en que estamos (solo si `momento` es «hoy»). */
  ahora: number | null;
}

export type TipoEvento = "tarde" | "temprano" | "almuerzo" | "almuerzo_hora" | "aus" | "sin_conexion";
export type TipoSegmento = "trab" | "fuera" | "aus" | "alm" | "mal";

export interface Evento {
  tipo: TipoEvento;
  minutos: number;
  texto: string;
}

export interface Segmento {
  desde: number;
  hasta: number;
  tipo: TipoSegmento;
  texto: string;
}

export interface DiaLibre {
  libre: true;
  fecha: string;
}

export type Turno = "Mañana" | "Día" | "Tarde";

export interface DiaCalculado {
  libre: false;
  fecha: string;
  momento: Momento;
  ini: number;
  fin: number;
  almuerzoPrevisto: number | null;
  turno: Turno;
  /** Si hubo algún minuto de trabajo ese día. */
  conexion: boolean;
  entro: number | null;
  salio: number | null;
  almuerzo: Tramo | null;
  /** Cuántos minutos después (+) o antes (−) de su hora empezó el almuerzo; 0 si no hubo o fue a su hora. */
  almuerzoDesfase: number;
  /** Minutos de trabajo en el día. */
  activos: number;
  /** Lo que debía trabajar: el turno sin la hora de almuerzo. */
  previsto: number;
  /** Minutos de trabajo fuera del horario (antes de entrar o después de salir). */
  fuera: number;
  /** La hora extra cuenta solo desde `Reglas.extra`. */
  cuenta: boolean;
  /** Lo que de verdad fue trabajo de más. */
  extra: number;
  /** Lo que se quedó de más solo para reponer pausas. */
  repone: number;
  sinActividad: number;
  pausas: Tramo[];
  tarde: number;
  antes: number;
  almuerzoDeMas: number;
  eventos: Evento[];
  segmentos: Segmento[];
  reportado: number | null;
}

export type DiaJornada = DiaLibre | DiaCalculado;

export const turnoDe = (entra: number): Turno => (entra < 450 ? "Mañana" : entra >= 720 ? "Tarde" : "Día");

/** Calcula un día. Un día que todavía no llega no tiene eventos. */
export function calcularDia(d: DatosDia, r: Reglas): DiaJornada {
  const { entra: ini, sale: fin, almuerzo: almPrevisto } = d.horario;
  if (ini === null || fin === null) return { libre: true, fecha: d.fecha };
  const tr = d.tramos
    .map(([a, b]) => [Math.max(0, a), Math.min(1440, b)] as Tramo)
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0]);
  const finalizado = d.momento === "pasado" || (d.momento === "hoy" && d.ahora !== null && d.ahora >= fin);
  const previsto = fin - ini - (almPrevisto !== null ? DURACION_ALMUERZO : 0);
  const base = {
    libre: false as const,
    fecha: d.fecha,
    momento: d.momento,
    ini,
    fin,
    almuerzoPrevisto: almPrevisto,
    turno: turnoDe(ini),
    previsto,
    reportado: d.reportado,
  };
  if (d.momento === "futuro")
    return { ...base, conexion: false, entro: null, salio: null, almuerzo: null, almuerzoDesfase: 0, activos: 0, fuera: 0, cuenta: false, extra: 0, repone: 0, sinActividad: 0, pausas: [], tarde: 0, antes: 0, almuerzoDeMas: 0, eventos: [], segmentos: [] };

  const activos = tr.reduce((t, [a, b]) => t + (b - a), 0);
  const entro = tr.length ? tr[0][0] : null;
  const salio = tr.length ? tr[tr.length - 1][1] : null;
  const huecos: Tramo[] = [];
  for (let i = 0; i + 1 < tr.length; i++) huecos.push([tr[i][1], tr[i + 1][0]]);

  // El almuerzo: el hueco más largo (de al menos 15 min) que empieza cerca de su hora.
  let almuerzo: Tramo | null = null;
  if (almPrevisto !== null)
    for (const h of huecos) {
      const largo = h[1] - h[0];
      if (largo >= MIN_ALMUERZO && Math.abs(h[0] - almPrevisto) <= VENTANA_ALMUERZO && (!almuerzo || largo > almuerzo[1] - almuerzo[0])) almuerzo = h;
    }
  // Si no hay hueco cerca de su hora, un hueco de casi una hora seguida en el turno es el almuerzo tomado en otro momento: el más cercano a su hora.
  if (almPrevisto !== null && !almuerzo)
    for (const h of huecos) {
      const largo = h[1] - h[0];
      if (largo >= ALMUERZO_MINIMO_LEJOS && largo <= ALMUERZO_MAXIMO_LEJOS && h[0] >= ini && h[1] <= fin && (!almuerzo || Math.abs(h[0] - almPrevisto) < Math.abs(almuerzo[0] - almPrevisto))) almuerzo = h;
    }
  const almuerzoDeMas = almuerzo ? Math.max(0, almuerzo[1] - almuerzo[0] - DURACION_ALMUERZO) : 0;
  const almuerzoDesfase = almuerzo && almPrevisto !== null ? almuerzo[0] - almPrevisto : 0;
  // Las demás pausas, solo lo que cae dentro del turno.
  const pausas: Tramo[] = [];
  for (const h of huecos) {
    if (h === almuerzo) continue;
    const a = Math.max(h[0], ini);
    const b = Math.min(h[1], fin);
    if (b > a) pausas.push([a, b]);
  }
  const sinActividad = pausas.reduce((t, [a, b]) => t + (b - a), 0);
  let fuera = 0;
  for (const [a, b] of tr) fuera += Math.max(0, Math.min(b, ini) - a) + Math.max(0, b - Math.max(a, fin));
  const cuenta = fuera >= r.extra;
  const extra = cuenta ? Math.min(fuera, Math.max(0, activos - previsto)) : 0;
  const repone = cuenta ? Math.max(0, fuera - extra) : 0;

  const sinConexion = tr.length === 0 && finalizado;
  const tarde = entro !== null && entro > ini ? entro - ini : tr.length === 0 && d.momento === "hoy" && d.ahora !== null && d.ahora > ini && !finalizado ? d.ahora - ini : 0;
  const antes = finalizado && salio !== null && salio < fin ? fin - salio : 0;

  const eventos: Evento[] = [];
  if (sinConexion) eventos.push({ tipo: "sin_conexion", minutos: previsto, texto: "No se conectó en todo el turno" });
  else {
    if (tarde > 0) eventos.push({ tipo: "tarde", minutos: tarde, texto: tr.length ? `Entró ${dur(tarde)} tarde` : `Aún no se conecta: lleva ${dur(tarde)} de retraso` });
    if (antes > 0) eventos.push({ tipo: "temprano", minutos: antes, texto: `Salió ${dur(antes)} antes` });
    if (almuerzoDeMas > 0) eventos.push({ tipo: "almuerzo", minutos: almuerzoDeMas, texto: `Almuerzo ${dur(almuerzoDeMas)} más largo` });
    if (almuerzo && Math.abs(almuerzoDesfase) >= DESFASE_ALMUERZO)
      eventos.push({ tipo: "almuerzo_hora", minutos: Math.abs(almuerzoDesfase), texto: `Almuerzo a las ${hm(almuerzo[0])}, ${dur(Math.abs(almuerzoDesfase))} ${almuerzoDesfase > 0 ? "después" : "antes"} de su hora (${hm(almPrevisto!)})` });
    if (sinActividad > 0) eventos.push({ tipo: "aus", minutos: sinActividad, texto: `Sin actividad ${dur(sinActividad)} dentro de la jornada` });
  }

  const segmentos: Segmento[] = [];
  if (sinConexion) segmentos.push({ desde: ini, hasta: fin, tipo: "mal", texto: "Sin conexión" });
  else {
    if (tr.length && tarde > 0) segmentos.push({ desde: ini, hasta: entro!, tipo: "mal", texto: "Sin conexión: llegó tarde" });
    if (!tr.length && tarde > 0) segmentos.push({ desde: ini, hasta: Math.min(fin, d.ahora ?? fin), tipo: "mal", texto: "Sin conexión: aún no llega" });
    for (const [a, b] of tr) {
      if (a < ini) segmentos.push({ desde: a, hasta: Math.min(b, ini), tipo: "fuera", texto: "Activo fuera del horario" });
      const a1 = Math.max(a, ini);
      const b1 = Math.min(b, fin);
      if (b1 > a1) segmentos.push({ desde: a1, hasta: b1, tipo: "trab", texto: "Trabajando en el sistema" });
      if (b > fin) segmentos.push({ desde: Math.max(a, fin), hasta: b, tipo: "fuera", texto: "Activo fuera del horario" });
    }
    for (const [a, b] of pausas) segmentos.push({ desde: a, hasta: b, tipo: "aus", texto: "Sin actividad" });
    if (almuerzo) segmentos.push({ desde: almuerzo[0], hasta: almuerzo[1], tipo: "alm", texto: "Almuerzo" });
    if (antes > 0) segmentos.push({ desde: salio!, hasta: fin, tipo: "mal", texto: "Sin conexión: salió antes" });
  }
  segmentos.sort((a, b) => a.desde - b.desde || a.hasta - b.hasta);
  return { ...base, conexion: tr.length > 0, entro, salio, almuerzo, almuerzoDesfase, activos, fuera, cuenta, extra, repone, sinActividad, pausas, tarde, antes, almuerzoDeMas, eventos, segmentos };
}

export type TipoMarca = TipoEvento | "repone" | "reporte";

export interface Marca {
  severidad: Severidad;
  tipo: TipoMarca;
  texto: string;
}

/** Todo lo que se marcó de un día, de todos los niveles. Lo grave y las tendencias van a «Para atender»; lo demás, a la ficha del asesor. */
export function marcasDelDia(dia: DiaJornada, r: Reglas): Marca[] {
  if (dia.libre || dia.momento === "futuro") return [];
  const out: Marca[] = [];
  // «Almuerzo fuera de su hora» es solo un aviso: nunca pasa de moderado, así que no llega a «Para atender».
  for (const e of dia.eventos) if (e.tipo === "sin_conexion" || e.minutos >= 2) out.push({ severidad: e.tipo === "sin_conexion" ? 3 : e.tipo === "almuerzo_hora" ? (Math.min(2, severidad(e.minutos, r)) as Severidad) : severidad(e.minutos, r), tipo: e.tipo, texto: e.texto });
  if (dia.repone >= 30) out.push({ severidad: dia.repone >= 90 ? 3 : 2, tipo: "repone", texto: `Se quedó ${dur(dia.fuera)} fuera del horario, pero ${dur(dia.repone)} solo repusieron ausencias` });
  if (dia.reportado !== null && dia.reportado > dia.extra + 30)
    out.push({ severidad: dia.reportado - dia.extra >= 90 ? 3 : 2, tipo: "reporte", texto: `Reportó ${dur(dia.reportado)} extra y el sistema comprueba ${dia.extra ? dur(dia.extra) : "0 min"}` });
  return out;
}

export interface EstadoDia {
  tipo: "libre" | "futuro" | "ok" | "falta";
  severidad: Severidad;
  /** «Llegó tarde», «A tiempo». */
  etiqueta: string;
  /** «22 min». */
  detalle: string;
  /** «Tarde 22′»: una sola línea. */
  resumen: string;
}

const ETIQUETA_EVENTO: Record<TipoEvento, string> = { tarde: "Llegó tarde", temprano: "Salió antes", almuerzo: "Almuerzo largo", almuerzo_hora: "Almuerzo fuera de hora", aus: "Sin actividad", sin_conexion: "No se conectó" };
const RESUMEN_EVENTO: Record<TipoEvento, string> = { tarde: "Tarde ", temprano: "Salió antes ", almuerzo: "Almuerzo +", almuerzo_hora: "Almuerzo fuera de hora ", aus: "Ausente ", sin_conexion: "No se conectó" };

/** Lo que más pesó de un día, en una frase corta: es lo que dice cada cuadro de «Cómo le fue a cada uno cada día». */
export function estadoDia(dia: DiaJornada, r: Reglas): EstadoDia {
  if (dia.libre) return { tipo: "libre", severidad: 0, etiqueta: "Libre", detalle: "", resumen: "Libre" };
  if (dia.momento === "futuro") return { tipo: "futuro", severidad: 0, etiqueta: "Por venir", detalle: "", resumen: "Por venir" };
  let peor: Evento | null = null;
  for (const e of dia.eventos) if (e.tipo === "sin_conexion" || (e.tipo !== "almuerzo_hora" && e.minutos >= r.leve && (!peor || e.minutos > peor.minutos))) peor = peor && peor.tipo === "sin_conexion" ? peor : e;
  const especial = marcasDelDia(dia, r)
    .filter((m) => m.tipo === "reporte" || m.tipo === "repone")
    .sort((a, b) => b.severidad - a.severidad)[0];
  if (!peor && !especial) {
    const fueraDeHora = dia.eventos.find((e) => e.tipo === "almuerzo_hora");
    if (fueraDeHora) return { tipo: "falta", severidad: Math.min(2, severidad(fueraDeHora.minutos, r)) as Severidad, etiqueta: ETIQUETA_EVENTO.almuerzo_hora, detalle: dur(fueraDeHora.minutos), resumen: "Almuerzo fuera de hora" };
    return { tipo: "ok", severidad: 0, etiqueta: "A tiempo", detalle: "", resumen: "A tiempo" };
  }
  const s = Math.max(peor ? (peor.tipo === "sin_conexion" ? 3 : severidad(peor.minutos, r)) : 0, especial ? especial.severidad : 0) as Severidad;
  if (peor)
    return {
      tipo: "falta",
      severidad: s,
      etiqueta: ETIQUETA_EVENTO[peor.tipo],
      detalle: peor.tipo === "sin_conexion" ? "" : `${peor.tipo === "almuerzo" ? "+" : ""}${Math.round(peor.minutos)} min`,
      resumen: peor.tipo === "sin_conexion" ? RESUMEN_EVENTO.sin_conexion : `${RESUMEN_EVENTO[peor.tipo]}${Math.round(peor.minutos)}′`,
    };
  const repone = especial!.tipo === "repone";
  return { tipo: "falta", severidad: s, etiqueta: repone ? "Repone ausencias" : "Extra no coincide", detalle: repone ? dur(dia.repone) : "", resumen: repone ? "Repone ausencias" : "Extra no coincide" };
}

export interface SumasJornada {
  activos: number;
  previsto: number;
  fuera: number;
  extra: number;
  repone: number;
  sinActividad: number;
  tarde: number;
  antes: number;
  almuerzos: number;
  /** Lo que se anotó como reportado y en cuántos días. */
  reportado: number;
  anotados: number;
  /** Días de trabajo que ya pasaron o son hoy. */
  trabajados: number;
}

export function sumarDiasJornada(dias: DiaJornada[], r: Reglas): SumasJornada {
  const s: SumasJornada = { activos: 0, previsto: 0, fuera: 0, extra: 0, repone: 0, sinActividad: 0, tarde: 0, antes: 0, almuerzos: 0, reportado: 0, anotados: 0, trabajados: 0 };
  for (const d of dias) {
    if (d.libre || d.momento === "futuro") continue;
    s.trabajados++;
    s.previsto += d.previsto;
    s.activos += d.activos;
    s.fuera += d.cuenta ? d.fuera : 0;
    s.extra += d.extra;
    s.repone += d.repone;
    s.sinActividad += d.sinActividad;
    if (d.tarde >= r.leve) s.tarde++;
    if (d.antes >= r.leve) s.antes++;
    if (d.almuerzoDeMas >= r.leve) s.almuerzos++;
    if (d.reportado !== null) {
      s.reportado += d.reportado;
      s.anotados++;
    }
  }
  return s;
}

export interface Tendencia {
  tipo: "tarde" | "temprano" | "almuerzo";
  /** «llegó tarde». */
  que: string;
  dias: number;
  otra: number;
}

const TENDENCIAS: [Tendencia["tipo"], string][] = [
  ["tarde", "llegó tarde"],
  ["temprano", "salió antes"],
  ["almuerzo", "pasó la hora de almuerzo"],
];

const contar = (dias: DiaJornada[], tipo: TipoEvento, r: Reglas) => dias.filter((d) => !d.libre && d.momento !== "futuro" && d.eventos.some((e) => e.tipo === tipo && e.minutos >= r.leve)).length;

/** Una misma falta 3 días en una semana, o 2 días en cada una de dos semanas seguidas, es una tendencia. */
export function tendenciasDe(actual: DiaJornada[], anterior: DiaJornada[], r: Reglas): Tendencia[] {
  const out: Tendencia[] = [];
  for (const [tipo, que] of TENDENCIAS) {
    const dias = contar(actual, tipo, r);
    const otra = contar(anterior, tipo, r);
    if (dias >= 3 || (dias >= 2 && otra >= 2)) out.push({ tipo, que, dias, otra });
  }
  return out;
}

export interface HoraDelDia {
  hora: number;
  activo: number;
  sinActividad: number;
  almuerzo: number;
  sinConexion: number;
}

/** Los minutos de cada hora del día por tipo: de la hora en que entró (o debía entrar) a la última en que estuvo (o debía salir). */
export function horasDelDia(dia: DiaCalculado): HoraDelDia[] {
  if (dia.momento === "futuro") return [];
  const desde = Math.floor(Math.min(dia.entro ?? dia.ini, dia.ini) / 60);
  const hasta = Math.ceil(Math.max(dia.salio ?? dia.fin, dia.fin) / 60);
  const horas: HoraDelDia[] = [];
  for (let h = desde; h < hasta; h++) {
    const x: HoraDelDia = { hora: h, activo: 0, sinActividad: 0, almuerzo: 0, sinConexion: 0 };
    for (const s of dia.segmentos) {
      const o = Math.max(0, Math.min(s.hasta, h * 60 + 60) - Math.max(s.desde, h * 60));
      if (s.tipo === "trab" || s.tipo === "fuera") x.activo += o;
      else if (s.tipo === "aus") x.sinActividad += o;
      else if (s.tipo === "alm") x.almuerzo += o;
      else x.sinConexion += o;
    }
    horas.push(x);
  }
  return horas;
}

/** Cuánto se queda fuera cada día: el texto del veredicto de «Qué pasó este día». */
export function veredictoDelDia(d: DiaCalculado, r: Reglas): string {
  if (d.momento === "futuro") return "Este día todavía no llega.";
  if (!d.conexion && d.eventos.some((e) => e.tipo === "sin_conexion")) return "No se conectó al sistema en todo el turno.";
  if (!d.cuenta && d.eventos.every((e) => e.minutos < r.leve)) return "Día dentro de lo normal.";
  const p: string[] = [];
  if (d.fuera >= r.extra) {
    if (d.extra >= d.fuera * 0.8) p.push(`Se quedó ${dur(d.fuera)} fuera del horario y estuvo trabajando en el sistema todo ese tiempo: es hora extra de trabajo.`);
    else if (d.extra > 0) p.push(`Se quedó ${dur(d.fuera)} fuera del horario: ${dur(d.extra)} es trabajo de más y ${dur(d.repone)} repone una pausa de ${dur(d.sinActividad)} dentro de la jornada.`);
    else p.push(`Se quedó ${dur(d.fuera)} fuera del horario, pero antes pasó ${dur(d.sinActividad + d.almuerzoDeMas)} sin actividad dentro de la jornada. No hubo más trabajo, solo se repuso el tiempo.`);
  }
  for (const e of d.eventos) if (e.tipo !== "aus" && e.minutos >= r.leve) p.push(`${e.texto}.`);
  return p.join(" ") || "Día dentro de lo normal.";
}
