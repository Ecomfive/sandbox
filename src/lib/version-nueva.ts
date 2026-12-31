// Las pestañas abiertas se ponen al día solas cuando se publica una versión nueva (31 dic 2026, pedido de Hernán: «debo darle actualizar a la app siempre que hay un cambio»).
// Puro, con prueba: aquí se decide cuándo recargar; lo que pasa en el navegador lo mira `src/components/version-nueva.tsx`.

/** Cada cuánto pregunta una pestaña a la vista. */
export const CADA_VERSION_MS = 3 * 60_000;
/** Al volver a la pestaña, se recarga sola si estuvo escondida al menos este rato. */
export const AUSENCIA_MS = 10 * 60_000;
/** Lo que tiene que pasar sin que nada se esté guardando: quien guarda varias cosas seguidas deja huecos cortos entre una y otra. */
export const QUIETO_MS = 700;

/** La versión que atiende este servidor; null fuera de Vercel (en desarrollo no hay nada que comparar). */
export const versionDelServidor = (env: Record<string, string | undefined> = process.env): string | null => env.VERCEL_DEPLOYMENT_ID || null;

export interface Situacion {
  /** La versión con la que se cargó la pestaña y la publicada (null = no se sabe). */
  cargada: string | null;
  publicada: string | null;
  /** La última por la que esta pestaña ya se recargó sola: nunca dos veces por la misma. */
  yaRecargada: string | null;
  momento: "cambio-de-pantalla" | "volver";
  /** Cuánto estuvo escondida la pestaña. */
  ausenciaMs: number;
  /** Se está guardando o subiendo algo, y cuánto hace que terminó lo último. */
  guardando: boolean;
  desdeUltimoGuardadoMs: number;
  /** Escribió, eligió o firmó algo en esta pantalla. */
  toco: boolean;
  /** Algo escrito sigue a la vista, aunque haya cambiado de pantalla (una nota flotante). */
  quedaEscrito: boolean;
  ventanaAbierta: boolean;
  /** La pantalla pide confirmar antes de irse (mensajes por salir, una lectura en marcha). */
  pideConfirmar: boolean;
}

export const hayVersionNueva = (cargada: string | null, publicada: string | null): boolean => !!cargada && !!publicada && cargada !== publicada;

/** Se perdería algo al recargar ahora. */
export const sePierdeAlgo = (s: Pick<Situacion, "guardando" | "toco" | "quedaEscrito" | "pideConfirmar">): boolean => s.guardando || s.toco || s.quedaEscrito || s.pideConfirmar;

export function recargarSola(s: Situacion): boolean {
  if (!hayVersionNueva(s.cargada, s.publicada) || s.yaRecargada === s.publicada) return false;
  if (s.ventanaAbierta || s.desdeUltimoGuardadoMs < QUIETO_MS || sePierdeAlgo(s)) return false;
  return s.momento === "cambio-de-pantalla" || s.ausenciaMs >= AUSENCIA_MS;
}
