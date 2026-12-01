// Métricas de equipo y ritmo de confirmación (1 dic 2026): resume el trabajo de cada asesora
// (confirmados, puestos en espera, programados, cancelados, tasas y cadencia = minutos activos ÷ confirmados)
// y el ritmo de confirmación del día («Hay que gestionar» vs «Se está gestionando»). Sin base ni red, con prueba.

import { efectoEtiquetas, type EventoEtiqueta } from "./asesores";

/** Umbral de presencia «En línea»: 135 s (el mismo de `presencia-actions.ts`). */
export const EN_LINEA_MS = 135_000;
/** Umbral de presencia «Ausente»: hasta 15 minutos desde la última actividad. */
export const AUSENTE_MS = 15 * 60_000;
/** Jornada base de 8 horas (480 min) para estimar el ritmo necesario sobre la cola pendiente. */
export const MINUTOS_JORNADA = 480;

export type EstadoPresencia = "en_linea" | "ausente" | "desconectada";

export function estadoPresencia(ultimaActividadEn: string | null | undefined, ahora: number): EstadoPresencia {
  if (!ultimaActividadEn) return "desconectada";
  const ms = Date.parse(ultimaActividadEn);
  if (!Number.isFinite(ms)) return "desconectada";
  const diff = ahora - ms;
  if (diff <= EN_LINEA_MS) return "en_linea";
  if (diff <= AUSENTE_MS) return "ausente";
  return "desconectada";
}

export interface PerfilEquipoConfirmacion {
  id: string;
  nombre: string;
  email: string;
  avatarUrl: string | null;
  ultimaActividadEn: string | null;
}

export interface FilaEquipoConfirmacion {
  clave: string;
  usuarioId: string | null;
  nombre: string;
  email: string;
  avatarUrl: string | null;
  presencia: EstadoPresencia;
  confirmados: number;
  puestosEnEspera: number;
  programados: number;
  cancelados: number;
  /** confirmados ÷ (confirmados + cancelados), redondeado a entero. Null si no hay resueltos. */
  pctConfirmacion: number | null;
  /** cancelados ÷ (confirmados + cancelados), redondeado a entero. Null si no hay resueltos. */
  pctCancelacion: number | null;
  /** Minutos activos en el sistema (`actividad_minutos`) dentro del rango elegido. */
  minutosActivos: number;
  /** Minutos activos ÷ pedidos confirmados; null si no confirmó ninguno o no tiene minutos activos. */
  cadenciaMin: number | null;
}

const ORDEN_PRESENCIA: Record<EstadoPresencia, number> = { en_linea: 0, ausente: 1, desconectada: 2 };

/**
 * Resume la actividad de cada asesora en un rango de fechas para las tiendas miradas.
 * Incluye tanto a quienes cambiaron etiquetas en el rango como a las asesoras conocidas del equipo
 * (por ejemplo, conectadas hoy aunque todavía lleven 0 confirmados).
 */
export function resumirEquipoConfirmacion({
  eventos,
  ordenesMiradas,
  programadosIds,
  perfiles,
  minutosPorUsuario,
  ahora,
}: {
  eventos: EventoEtiqueta[];
  ordenesMiradas: Set<string>;
  programadosIds: Set<string>;
  perfiles: Map<string, PerfilEquipoConfirmacion>;
  minutosPorUsuario: Map<string, number>;
  ahora: number;
}): FilaEquipoConfirmacion[] {
  type Acum = {
    usuarioId: string | null;
    nombre: string;
    porPedido: Map<string, "confirma" | "cancela" | "gestion" | "otro">;
    programados: Set<string>;
  };

  const acum = new Map<string, Acum>();

  // Primero sembramos todas las asesoras conocidas del equipo para que aparezcan aunque tengan 0 hoy.
  for (const [id, p] of perfiles) {
    acum.set(id, {
      usuarioId: id,
      nombre: p.nombre,
      porPedido: new Map(),
      programados: new Set(),
    });
  }

  const ordenados = [...eventos].sort((a, b) => a.creadoEn.localeCompare(b.creadoEn));
  for (const e of ordenados) {
    if (!ordenesMiradas.has(e.ordenId)) continue;
    const clave = e.usuarioId ?? `n:${(e.usuario ?? "").trim().toLowerCase() || "sin nombre"}`;
    const perfil = e.usuarioId ? perfiles.get(e.usuarioId) : undefined;
    const nombreEvento = (e.usuario ?? "").trim();
    const a = acum.get(clave) ?? {
      usuarioId: e.usuarioId,
      nombre: perfil?.nombre ?? (nombreEvento || "Sin nombre"),
      porPedido: new Map(),
      programados: new Set(),
    };
    if (!perfil && nombreEvento) a.nombre = nombreEvento;

    const ef = efectoEtiquetas(e.agregadas);
    const previo = a.porPedido.get(e.ordenId);
    const estado = ef.cancela ? "cancela" : ef.confirma ? "confirma" : ef.gestion ? "gestion" : null;
    if (estado) a.porPedido.set(e.ordenId, estado);
    else if (!previo) a.porPedido.set(e.ordenId, "otro");

    if (programadosIds.has(e.ordenId)) {
      a.programados.add(e.ordenId);
    }
    acum.set(clave, a);
  }

  const filas: FilaEquipoConfirmacion[] = [];
  for (const [clave, a] of acum) {
    const perfil = a.usuarioId ? perfiles.get(a.usuarioId) : undefined;
    const estados = [...a.porPedido.values()];
    const confirmados = estados.filter((x) => x === "confirma").length;
    const puestosEnEspera = estados.filter((x) => x === "gestion").length;
    const cancelados = estados.filter((x) => x === "cancela").length;
    const resueltos = confirmados + cancelados;
    const minutosActivos = a.usuarioId ? (minutosPorUsuario.get(a.usuarioId) ?? 0) : 0;
    const cadenciaMin = confirmados > 0 && minutosActivos > 0 ? Math.round((minutosActivos / confirmados) * 10) / 10 : null;

    filas.push({
      clave,
      usuarioId: a.usuarioId,
      nombre: perfil?.nombre ?? a.nombre,
      email: perfil?.email ?? "",
      avatarUrl: perfil?.avatarUrl ?? null,
      presencia: estadoPresencia(perfil?.ultimaActividadEn, ahora),
      confirmados,
      puestosEnEspera,
      programados: a.programados.size,
      cancelados,
      pctConfirmacion: resueltos ? Math.round((confirmados / resueltos) * 100) : null,
      pctCancelacion: resueltos ? Math.round((cancelados / resueltos) * 100) : null,
      minutosActivos,
      cadenciaMin,
    });
  }

  return filas.sort(
    (x, y) =>
      y.confirmados - x.confirmados ||
      y.puestosEnEspera - x.puestosEnEspera ||
      ORDEN_PRESENCIA[x.presencia] - ORDEN_PRESENCIA[y.presencia] ||
      x.nombre.localeCompare(y.nombre, "es"),
  );
}

export type EstadoRitmo = "al_dia" | "normal" | "lento" | "atrasado";

export interface RitmoConfirmacion {
  estado: EstadoRitmo;
  /** Minutos por pedido necesarios para atender la cola pendiente en una jornada de 8 h. */
  hayQueGestionarMin: number | null;
  /** Minutos activos del equipo hoy por cada pedido confirmado hoy. */
  seEstaGestionandoMin: number | null;
  pendientes: number;
}

const redondearDec = (n: number) => Math.round(n * 10) / 10;

export function calcularRitmoConfirmacion({
  pendientes,
  confirmadosHoy,
  minutosActivosHoy,
}: {
  pendientes: number;
  confirmadosHoy: number;
  minutosActivosHoy: number;
}): RitmoConfirmacion {
  const hayQueGestionarMin = pendientes > 0 ? redondearDec(MINUTOS_JORNADA / pendientes) : null;
  const seEstaGestionandoMin = confirmadosHoy > 0 && minutosActivosHoy > 0 ? redondearDec(minutosActivosHoy / confirmadosHoy) : null;

  let estado: EstadoRitmo;
  if (pendientes === 0) {
    estado = "al_dia";
  } else if (seEstaGestionandoMin === null || hayQueGestionarMin === null) {
    estado = "atrasado";
  } else if (seEstaGestionandoMin <= hayQueGestionarMin * 1.05) {
    estado = "normal";
  } else if (seEstaGestionandoMin <= hayQueGestionarMin * 1.45) {
    estado = "lento";
  } else {
    estado = "atrasado";
  }

  return { estado, hayQueGestionarMin, seEstaGestionandoMin, pendientes };
}
