// Equipo › Rendimiento: la jornada de una persona a partir de sus minutos en el sistema (`actividad_minutos`, migración 0166) y de lo
// que guardó (`historial_auditoria`). Sin base ni React, con prueba.

import { plataformaDeRutaExterna, PLATAFORMAS_EXTERNAS, RUTA_ICOMFLY, RUTA_SISCORE } from "./uso-externo";
import { inicioDelDia, type ZonaHorarios } from "@/lib/jornada/zona";
import { usoDentroDelMinuto } from "./latido";
import { FRENTES_USO, frenteDeRuta } from "./uso-personas";

/** Hora de Panamá (UTC−5, sin horario de verano): la de siempre. Rendimiento puede mostrarse también en hora de Venezuela (`zona`, 17 dic 2026). */
export const ZONA: ZonaHorarios = "America/Panama";
/** Un hueco de más de esto entre dos minutos trabajados es una pausa. */
export const MINUTOS_PAUSA = 5;

/** Desde dónde se conectó (migración 0242). Lo que se anotó antes no lo dice: `null`, «sin dato». */
export type Dispositivo = "computadora" | "telefono" | "tablet";

export const NOMBRE_DISPOSITIVO: Record<Dispositivo, string> = { computadora: "Computadora", telefono: "Teléfono", tablet: "Tablet" };

export interface MinutoTrabajado {
  /** ISO, redondeado al minuto. */
  minuto: string;
  ruta: string;
  dispositivo?: Dispositivo | null;
  /** Segundos que hacía del último mouse o teclado cuando llegó el aviso (migración 1059); null en los minutos de antes. */
  usoHaceSeg?: number | null;
}

export interface AccionHecha {
  creadoEn: string;
  texto: string;
}

/** Un WhatsApp que la persona mandó desde el CRM. */
export interface MensajeEnviado {
  momento: string;
  chat: string;
}

export interface Tramo {
  desde: string;
  hasta: string;
  minutos: number;
}

export interface HoraJornada {
  /** 0 a 23, hora de Panamá. */
  hora: number;
  minutos: number;
  /** Las páginas de esa hora, de la que más tiempo tuvo a la que menos. */
  paginas: { pagina: string; minutos: number }[];
  acciones: AccionHecha[];
  /** Los WhatsApp de esa hora, juntos por chat. */
  mensajes: { chat: string; n: number; primero: string }[];
}

/**
 * Un rato seguido en la misma página y desde el mismo dispositivo, con lo que hizo mientras tanto: un renglón de la cronología de la ficha.
 * Lo que se guardó sin minutos alrededor (un script, otra pestaña) sale en su propio bloque, sin página y con 0 minutos.
 */
export interface Bloque {
  desde: string;
  hasta: string;
  minutos: number;
  area: string | null;
  pagina: string | null;
  dispositivo: Dispositivo | null;
  acciones: AccionHecha[];
  /** Los WhatsApp, juntos por chat: uno por mensaje llenaría la ficha. */
  mensajes: { chat: string; n: number; primero: string }[];
}

/** Un rato de trabajo entre dos pausas, con sus bloques: un renglón de «Qué hizo», para que un día no sean 60 renglones. */
export interface TramoDia {
  desde: string;
  hasta: string;
  minutos: number;
  bloques: Bloque[];
  /** Cuánto tiempo en cada área en este rato, de la que más a la que menos. */
  areas: { area: string; minutos: number }[];
  dispositivos: (Dispositivo | null)[];
  acciones: number;
  mensajes: number;
  /** Los minutos hasta el rato siguiente; 0 en el último del día. */
  pausaDespues: number;
}

export interface Jornada {
  /** La hora en que están contadas las horas de esta jornada (la de Panamá o la de Venezuela). */
  zona: ZonaHorarios;
  entrada: string | null;
  salida: string | null;
  minutosActivos: number;
  tramos: Tramo[];
  pausas: Tramo[];
  horas: HoraJornada[];
  acciones: number;
  /** La página donde pasó más tiempo en el día. */
  principal: string | null;
  /** La cronología del día, de la mañana a la noche. */
  bloques: Bloque[];
  /** Cuánto tiempo en cada área del sistema y en qué páginas, de la que más a la que menos. */
  areas: { area: string; minutos: number; paginas: { pagina: string; minutos: number }[] }[];
  /** Cuánto tiempo desde cada dispositivo. `null`: minutos anotados antes de guardarlo. */
  dispositivos: { dispositivo: Dispositivo | null; minutos: number }[];
  /** Los WhatsApp que mandó desde el CRM. */
  mensajes: number;
  /**
   * El uso «estricto» (21 dic 2026): de los minutos que ya guardan los segundos desde el último uso (`conDato`), cuántos tuvieron uso dentro del propio minuto (`conUso`),
   * sin la tolerancia de 5 minutos con que se cuenta un minuto trabajado. Sin minutos con dato (días anteriores a la migración 1059), `conDato` es 0.
   */
  usoEstricto: { conDato: number; conUso: number };
  /** Los minutos en que estuvo conectado en iComfly (presencia, de `empleados_conectados`; cada consulta vale 5 minutos). No es tiempo activo: aparte de los minutos del día. */
  conectadoIcomfly?: number;
}

/** De qué dispositivo viene un aviso, por el «user-agent» del navegador. Un iPad que se presenta como Mac cuenta como computadora. */
export function dispositivoDeAgente(agente: string | null | undefined): Dispositivo | null {
  if (!agente) return null;
  if (/iPad|Tablet|Kindle|Silk/i.test(agente) || (/Android/i.test(agente) && !/Mobile/i.test(agente))) return "tablet";
  return /Mobi|iPhone|iPod|Android/i.test(agente) ? "telefono" : "computadora";
}

/** La ruta que manda el navegador, limpia: solo el camino (sin `?` ni `#`), que empiece por «/» y de hasta 200 caracteres. */
export function rutaDeLatido(ruta: unknown): string | null {
  if (typeof ruta !== "string") return null;
  const r = ruta.split(/[?#]/)[0].trim();
  if (!r.startsWith("/") || r.length > 200 || /[\s<>"']/.test(r)) return null;
  return r.length > 1 ? r.replace(/\/+$/, "") : r;
}

const MINUTO = 60_000;

/** El área de un minuto que vino de otra plataforma (iComfly, Servientrega): su nombre, aparte de las partes del sistema. */
function areaExterna(ruta: string): string | null {
  const p = plataformaDeRutaExterna(ruta);
  return p ? (PLATAFORMAS_EXTERNAS.find((x) => x.id === p)?.etiqueta ?? null) : null;
}

const areaDeRuta = (ruta: string) => areaExterna(ruta) ?? FRENTES_USO.find((f) => f.id === frenteDeRuta(ruta))?.etiqueta ?? "General";

/** Lo agrupa en bloques: un cambio de página o de dispositivo, o una pausa, empieza otro. */
function armarBloques(minutos: { t: number; pagina: string; area: string; dispositivo: Dispositivo | null }[]): Bloque[] {
  const bloques: Bloque[] = [];
  for (const m of minutos) {
    const ultimo = bloques.at(-1);
    if (ultimo && ultimo.pagina === m.pagina && ultimo.dispositivo === m.dispositivo && m.t + MINUTO - new Date(ultimo.hasta).getTime() <= MINUTOS_PAUSA * MINUTO) {
      ultimo.hasta = new Date(m.t + MINUTO).toISOString();
      ultimo.minutos++;
    } else {
      bloques.push({ desde: new Date(m.t).toISOString(), hasta: new Date(m.t + MINUTO).toISOString(), minutos: 1, area: m.area, pagina: m.pagina, dispositivo: m.dispositivo, acciones: [], mensajes: [] });
    }
  }
  return bloques;
}

/** El bloque donde cae un momento: el que estaba abierto o el que acaba de terminar. Si no hay, abre uno sin página (la lista queda en orden). */
function bloqueDe(bloques: Bloque[], iso: string): Bloque {
  const t = new Date(iso).getTime();
  const b = bloques.findLast((x) => new Date(x.desde).getTime() <= t && t <= new Date(x.hasta).getTime() + MINUTOS_PAUSA * MINUTO);
  if (b) {
    if (!b.minutos && t > new Date(b.hasta).getTime()) b.hasta = iso;
    return b;
  }
  const nuevo: Bloque = { desde: iso, hasta: iso, minutos: 0, area: null, pagina: null, dispositivo: null, acciones: [], mensajes: [] };
  bloques.push(nuevo);
  bloques.sort((x, y) => x.desde.localeCompare(y.desde));
  return nuevo;
}

/** La hora (0–23) de un instante en la zona (la de Panamá si no se dice otra). */
export function horaPanama(iso: string, zona: ZonaHorarios = ZONA): number {
  return Number(new Date(iso).toLocaleString("en-US", { timeZone: zona, hour: "numeric", hourCycle: "h23" }));
}

/** El día (AAAA-MM-DD) de un instante en la zona (la de Panamá si no se dice otra). */
export function diaPanama(iso: string | Date = new Date(), zona: ZonaHorarios = ZONA): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: zona });
}

/** El rango en UTC de un día de la zona (la de Panamá si no se dice otra), para pedirlo a la base. */
export function rangoDelDia(dia: string, zona: ZonaHorarios = ZONA): { desde: string; hasta: string } {
  const desde = inicioDelDia(dia, zona);
  return { desde: new Date(desde).toISOString(), hasta: new Date(desde + 24 * 60 * MINUTO).toISOString() };
}

/**
 * Arma la jornada: entrada (el primer minuto trabajado) y salida (el último, más ese minuto), tiempo activo (los minutos
 * trabajados), los tramos seguidos y las pausas de más de `MINUTOS_PAUSA` entre ellos, y por cada hora cuántos minutos, en qué
 * páginas (`paginaDe` da el nombre de una ruta) y qué guardó. Una acción sin minutos alrededor (un script, otra pestaña) igual cuenta.
 */
export function armarJornada(minutosEnBruto: MinutoTrabajado[], acciones: AccionHecha[], paginaDe: (ruta: string) => string, mensajes: MensajeEnviado[] = [], zona: ZonaHorarios = ZONA): Jornada {
  const vistos = new Set<number>();
  const minutos = minutosEnBruto
    .map((m) => ({ t: Math.floor(new Date(m.minuto).getTime() / MINUTO) * MINUTO, pagina: paginaDe(m.ruta), area: areaDeRuta(m.ruta), dispositivo: m.dispositivo ?? null, estricto: usoDentroDelMinuto(m.usoHaceSeg) }))
    .filter((m) => !Number.isNaN(m.t) && !vistos.has(m.t) && vistos.add(m.t))
    .sort((a, b) => a.t - b.t);
  const ordenadas = [...acciones].sort((a, b) => a.creadoEn.localeCompare(b.creadoEn));

  const tramos: Tramo[] = [];
  const pausas: Tramo[] = [];
  let inicio = 0;
  for (let i = 1; i <= minutos.length; i++) {
    const corte = i === minutos.length || minutos[i].t - minutos[i - 1].t > MINUTOS_PAUSA * MINUTO;
    if (!corte) continue;
    const desde = minutos[inicio].t;
    const hasta = minutos[i - 1].t + MINUTO;
    tramos.push({ desde: new Date(desde).toISOString(), hasta: new Date(hasta).toISOString(), minutos: i - inicio });
    if (i < minutos.length) pausas.push({ desde: new Date(hasta).toISOString(), hasta: new Date(minutos[i].t).toISOString(), minutos: Math.round((minutos[i].t - hasta) / MINUTO) });
    inicio = i;
  }

  const porHora = new Map<number, { minutos: number; paginas: Map<string, number>; acciones: AccionHecha[]; mensajes: HoraJornada["mensajes"] }>();
  const de = (h: number) => {
    let x = porHora.get(h);
    if (!x) porHora.set(h, (x = { minutos: 0, paginas: new Map(), acciones: [], mensajes: [] }));
    return x;
  };
  const totalPorPagina = new Map<string, number>();
  for (const m of minutos) {
    const x = de(horaPanama(new Date(m.t).toISOString(), zona));
    x.minutos++;
    x.paginas.set(m.pagina, (x.paginas.get(m.pagina) ?? 0) + 1);
    totalPorPagina.set(m.pagina, (totalPorPagina.get(m.pagina) ?? 0) + 1);
  }
  for (const a of ordenadas) de(horaPanama(a.creadoEn, zona)).acciones.push(a);

  const bloques = armarBloques(minutos);
  for (const a of ordenadas) bloqueDe(bloques, a.creadoEn).acciones.push(a);
  for (const m of [...mensajes].sort((a, b) => a.momento.localeCompare(b.momento))) {
    for (const lista of [bloqueDe(bloques, m.momento).mensajes, de(horaPanama(m.momento, zona)).mensajes]) {
      const grupo = lista.find((x) => x.chat === m.chat);
      if (grupo) grupo.n++;
      else lista.push({ chat: m.chat, n: 1, primero: m.momento });
    }
  }
  const porArea = new Map<string, Map<string, number>>();
  const porDispositivo = new Map<Dispositivo | null, number>();
  for (const m of minutos) {
    const paginas = porArea.get(m.area) ?? porArea.set(m.area, new Map()).get(m.area)!;
    paginas.set(m.pagina, (paginas.get(m.pagina) ?? 0) + 1);
    porDispositivo.set(m.dispositivo, (porDispositivo.get(m.dispositivo) ?? 0) + 1);
  }

  const ordenar = (m: Map<string, number>) => [...m].map(([pagina, minutos]) => ({ pagina, minutos })).sort((a, b) => b.minutos - a.minutos || a.pagina.localeCompare(b.pagina));
  const primero = [minutos[0]?.t, ordenadas[0] ? new Date(ordenadas[0].creadoEn).getTime() : undefined].filter((x): x is number => x !== undefined);
  const ultimo = [minutos.at(-1) ? minutos.at(-1)!.t + MINUTO : undefined, ordenadas.at(-1) ? new Date(ordenadas.at(-1)!.creadoEn).getTime() : undefined].filter(
    (x): x is number => x !== undefined,
  );
  return {
    zona,
    entrada: primero.length ? new Date(Math.min(...primero)).toISOString() : null,
    salida: ultimo.length ? new Date(Math.max(...ultimo)).toISOString() : null,
    minutosActivos: minutos.length,
    tramos,
    pausas,
    horas: [...porHora]
      .sort((a, b) => a[0] - b[0])
      .map(([hora, x]) => ({ hora, minutos: x.minutos, paginas: ordenar(x.paginas), acciones: x.acciones, mensajes: x.mensajes })),
    acciones: ordenadas.length,
    principal: ordenar(totalPorPagina)[0]?.pagina ?? null,
    bloques,
    areas: [...porArea]
      .map(([area, paginas]) => ({ area, minutos: [...paginas.values()].reduce((t, n) => t + n, 0), paginas: ordenar(paginas) }))
      .sort((a, b) => b.minutos - a.minutos || a.area.localeCompare(b.area)),
    dispositivos: [...porDispositivo].map(([dispositivo, minutos]) => ({ dispositivo, minutos })).sort((a, b) => b.minutos - a.minutos),
    mensajes: mensajes.length,
    usoEstricto: { conDato: minutos.filter((m) => m.estricto !== null).length, conUso: minutos.filter((m) => m.estricto === true).length },
  };
}

/** Algo que se hizo, con su hora: lo guardado o un WhatsApp. */
export interface CosaHecha {
  momento: string;
  texto: string;
}

/** Desde cuántas seguidas del mismo tipo se juntan en un renglón. */
export const MIN_REPETIDAS = 3;

/**
 * Junta lo que se repite seguido: 96 «Vinculó la publicación: …» son un renglón que se abre, no 96. `titulo` es null en lo que va suelto. El tipo es lo que va antes de «: »,
 * así que dos cosas distintas nunca se juntan por parecerse.
 */
export function agruparHechas(cosas: CosaHecha[]): { titulo: string | null; cosas: CosaHecha[] }[] {
  const tipo = (c: CosaHecha) => c.texto.split(": ")[0];
  const tandas: CosaHecha[][] = [];
  for (const c of cosas) {
    const tanda = tandas.at(-1);
    if (tanda && tipo(tanda[0]) === tipo(c)) tanda.push(c);
    else tandas.push([c]);
  }
  return tandas.flatMap((t): { titulo: string | null; cosas: CosaHecha[] }[] => (t.length >= MIN_REPETIDAS ? [{ titulo: tipo(t[0]), cosas: t }] : t.map((c) => ({ titulo: null, cosas: [c] }))));
}

/** Las páginas que no están en el menú, para no mostrar una ruta. */
const RUTAS_SIN_MENU: Record<string, string> = { [RUTA_ICOMFLY]: "iComfly", [RUTA_SISCORE]: "Servientrega", "/ayuda": "Centro de ayuda", "/notificaciones": "Notificaciones", "/actualizaciones": "Actualizaciones", "/actualizar-datos": "Actualizar datos" };

/** El nombre de una ruta que no está en el menú: «/ventas-tiendas/pipeline» es «Ventas tiendas › Pipeline». Sin códigos: un número o un ID no dicen nada. */
export function nombreDeRuta(ruta: string): string {
  const conocida = Object.keys(RUTAS_SIN_MENU).find((r) => ruta === r || ruta.startsWith(`${r}/`));
  if (conocida) return RUTAS_SIN_MENU[conocida];
  const partes = ruta.split("/").filter((p) => p && !/^(\d+|[0-9a-f]{8}-[0-9a-f-]+)$/i.test(p));
  return partes.length ? partes.map((p) => p.charAt(0).toUpperCase() + p.slice(1).replaceAll("-", " ")).join(" › ") : ruta;
}

/** Junta los bloques del día en ratos de trabajo: una pausa de más de `MINUTOS_PAUSA` empieza otro. Los bloques vienen en orden. */
export function tramosDelDia(bloques: Bloque[]): TramoDia[] {
  const grupos: Bloque[][] = [];
  for (const b of bloques) {
    const grupo = grupos.at(-1);
    // De un minuto trabajado al siguiente, igual que `armarJornada` cuenta las pausas: `hasta` ya es el final de ese minuto.
    const hueco = grupo ? new Date(b.desde).getTime() - new Date(grupo.at(-1)!.hasta).getTime() + MINUTO : Infinity;
    if (grupo && hueco <= MINUTOS_PAUSA * MINUTO) grupo.push(b);
    else grupos.push([b]);
  }
  return grupos.map((grupo, i) => {
    const porArea = new Map<string, number>();
    for (const b of grupo) if (b.area) porArea.set(b.area, (porArea.get(b.area) ?? 0) + b.minutos);
    const hasta = grupo.at(-1)!.hasta;
    const siguiente = grupos[i + 1]?.[0].desde;
    return {
      desde: grupo[0].desde,
      hasta,
      minutos: grupo.reduce((t, b) => t + b.minutos, 0),
      bloques: grupo,
      areas: [...porArea].map(([area, minutos]) => ({ area, minutos })).sort((x, y) => y.minutos - x.minutos || x.area.localeCompare(y.area)),
      dispositivos: [...new Set(grupo.filter((b) => b.minutos).map((b) => b.dispositivo))],
      acciones: grupo.reduce((t, b) => t + b.acciones.length, 0),
      mensajes: grupo.reduce((t, b) => t + b.mensajes.reduce((n, m) => n + m.n, 0), 0),
      pausaDespues: siguiente ? Math.round((new Date(siguiente).getTime() - new Date(hasta).getTime()) / MINUTO) : 0,
    };
  });
}

/** «7 h 25 min», «45 min», «0 min». */
export function duracion(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
}

/** «3:00 p. m.» (largo) o «3 p» (corto, para el eje). */
export function etiquetaHora(h: number, corta = false): string {
  const doce = h % 12 || 12;
  const sufijo = h < 12 ? "a. m." : "p. m.";
  return corta ? `${doce}${h < 12 ? "a" : "p"}` : `${doce}:00 ${sufijo}`;
}

/** Las horas que muestra la gráfica: de 7 a. m. a 6 p. m. como mínimo, ampliadas a lo que haya trabajado antes o después. */
export function rangoDeHoras(horas: { hora: number }[]): number[] {
  const usadas = horas.map((h) => h.hora);
  const desde = Math.min(7, ...usadas);
  const hasta = Math.max(18, ...usadas);
  return Array.from({ length: hasta - desde + 1 }, (_, i) => desde + i);
}
