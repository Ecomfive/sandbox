// Presencia en iComfly (2 ene 2027, pedido de Jhokser): quiénes están conectados en iComfly, de `empleados_conectados()` del conector, y cuántos minutos suma cada persona. Lo puro,
// con prueba. Conectado es presencia (iComfly abierto, latido de menos de 5 minutos), no uso activo: por eso se muestra aparte del tiempo que mide la extensión.

/** Cada cuántos minutos pregunta el servidor; cada consulta vale lo mismo en minutos. */
export const INTERVALO_PRESENCIA_MIN = 5;

const CORREO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Una persona conectada según iComfly: su correo (en minúsculas) y, si lo trae, el nombre con que figura allá. Solo sirven para enlazarla con su usuario del sistema y no se guardan. */
export interface PresenteIcomfly {
  correo: string;
  nombre: string | null;
}

/**
 * Las personas conectadas en la respuesta de `empleados_conectados` (`empleados[].email` y `.nombre`), sin repetir correos. No se guarda ni se anota nada de esto: el rol, el id de iComfly y
 * el nombre solo se usan para enlazar. Lo que no parezca un correo se ignora.
 */
export function leerPresentes(datos: unknown): PresenteIcomfly[] {
  const lista = datos && typeof datos === "object" ? (datos as { empleados?: unknown }).empleados : null;
  if (!Array.isArray(lista)) return [];
  const vistos = new Map<string, PresenteIcomfly>();
  for (const e of lista.slice(0, 200)) {
    const o = e && typeof e === "object" ? (e as { email?: unknown; nombre?: unknown }) : null;
    if (!o || typeof o.email !== "string") continue;
    const correo = o.email.trim().toLowerCase();
    if (correo.length > 200 || !CORREO.test(correo) || vistos.has(correo)) continue;
    const nombre = typeof o.nombre === "string" && o.nombre.trim() && o.nombre.length <= 120 ? o.nombre.trim() : null;
    vistos.set(correo, { correo, nombre });
  }
  return [...vistos.values()];
}

/** Los correos de las personas conectadas, en minúsculas y sin repetir. */
export function leerConectados(datos: unknown): string[] {
  return leerPresentes(datos).map((p) => p.correo);
}

/** Un nombre para comparar: sin tildes ni mayúsculas ni signos, con los espacios juntos. «Jesús  Escalona» y «jesus escalona» son el mismo. */
export function normalizarNombre(nombre: string): string {
  return nombre
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A quién del sistema corresponde cada persona conectada en iComfly. Primero por el correo; si el correo no es de ningún usuario, por el nombre, y solo cuando el nombre completo es
 * el mismo (sin tildes ni mayúsculas), tiene al menos dos palabras y lo lleva exactamente un usuario activo: una persona puede usar en iComfly un correo distinto del del sistema, pero
 * «María» o «Carmen» solas no bastan para decidir quién es. `perfiles` son los usuarios activos. Devuelve los ids sin repetir y cuántas se enlazaron por el nombre.
 */
export function enlazarPresentes(presentes: PresenteIcomfly[], perfiles: { id: string; email: string | null; nombre: string | null }[]): { ids: string[]; porNombre: number } {
  const porCorreo = new Map<string, string>();
  const porNombre = new Map<string, string[]>();
  for (const p of perfiles) {
    if (p.email) porCorreo.set(p.email.trim().toLowerCase(), p.id);
    const clave = p.nombre ? normalizarNombre(p.nombre) : "";
    if (clave.split(" ").length >= 2) porNombre.set(clave, [...(porNombre.get(clave) ?? []), p.id]);
  }
  const ids = new Set<string>();
  let nombres = 0;
  for (const pr of presentes) {
    const id = porCorreo.get(pr.correo);
    if (id) {
      ids.add(id);
      continue;
    }
    const clave = pr.nombre ? normalizarNombre(pr.nombre) : "";
    if (clave.split(" ").length < 2) continue;
    const candidatos = porNombre.get(clave);
    if (candidatos?.length === 1 && !ids.has(candidatos[0])) {
      ids.add(candidatos[0]);
      nombres += 1;
    }
  }
  return { ids: [...ids], porNombre: nombres };
}

/** El minuto de una consulta, con los segundos en cero: así dos tiendas consultadas en la misma vuelta caen en el mismo minuto. */
export function minutoDeConsulta(ahora: Date): string {
  const d = new Date(ahora);
  d.setUTCSeconds(0, 0);
  return d.toISOString();
}

/** Los minutos de presencia de una persona: cada minuto de consulta distinto vale un intervalo (una persona en dos tiendas a la vez cuenta una sola vez). */
export function minutosDePresencia(filas: { minuto: string }[]): number {
  return new Set(filas.map((f) => f.minuto)).size * INTERVALO_PRESENCIA_MIN;
}
