// Qué le falta a una sesión del equipo antes de abrir algo del sistema (auditoría de seguridad, 7 dic 2026). Pura, para probarla;
// la usa `getUsuarioActual` (src/lib/auth.ts), que es la puerta de toda página, acción del servidor y ruta de API.
//
// Antes la contraseña temporal solo se exigía con el redirect del layout de `(app)`: una ruta de API o una acción del servidor
// llamada directo con la sesión de la contraseña temporal tenía todos los módulos del rol. Ahora la regla está en la puerta, igual
// que la verificación en dos pasos.

import { bloqueaPorDosPasos, type EstadoDosPasos } from "./dos-pasos";

/**
 * - `"dos-pasos"`: le falta escribir el código (o activar la verificación), o no se pudo leer su estado → `/dos-pasos`.
 * - `"clave-temporal"`: entró con la contraseña temporal que le dio un administrador → `/elegir-contrasena`.
 * - `null`: nada; abre lo que sus permisos le dan.
 */
export type BloqueoSesion = "dos-pasos" | "clave-temporal" | null;

/** La ruta donde se elige la contraseña propia (fuera de `(app)`, sin módulos). */
export const RUTA_ELEGIR_CONTRASENA = "/elegir-contrasena";

/**
 * El orden es el de siempre: primero la verificación en dos pasos y después la contraseña. Así `/elegir-contrasena` y
 * `cambiarMiContrasena` solo se abren con la sesión ya verificada (si a la persona le toca), y nunca se manda a una pantalla que
 * a su vez manda a la otra (sin vueltas en redondo).
 */
export function bloqueoDeSesion(p: { dosPasos: EstadoDosPasos | null | undefined; claveTemporal: boolean }): BloqueoSesion {
  // Sin poder leer el estado de los dos pasos no se abre (igual que antes: null, como sin sesión).
  if (!p.dosPasos || bloqueaPorDosPasos(p.dosPasos)) return "dos-pasos";
  if (p.claveTemporal) return "clave-temporal";
  return null;
}
