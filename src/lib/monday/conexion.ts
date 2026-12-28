// «Conectado como …» y qué tableros ve el usuario de la clave de Monday (28 dic 2026). El sistema lee Monday con la clave personal de UN usuario
// (`MONDAY_API_TOKEN`) y un tablero privado solo se lee si ese usuario es miembro: sin serlo, Monday no devuelve el tablero ni da error (el de
// Jonathan Jimenez estuvo diez días sin leerse y nadie lo vio). Aquí vive lo puro: cómo se lee la respuesta de Monday y cómo se dice el estado
// de cada tablero. Lo que habla con Monday está en `conexion-servidor.ts`.

/** Quién es el dueño de la clave. */
export const CONSULTA_USUARIO = "query { me { name email } }";
/** Los tableros, de los pedidos, que Monday entrega a ese usuario (los que no ve no vienen). */
export const CONSULTA_TABLEROS_VISIBLES = "query ($ids: [ID!], $limit: Int!) { boards(ids: $ids, limit: $limit) { id } }";
/** Lo que se anota cuando Monday no devuelve el tablero que se pidió leer. */
export const MENSAJE_SIN_TABLERO = "Monday no entregó este tablero: el usuario de la clave no es miembro (es privado) o ya no existe.";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** Un texto de la respuesta, recortado, o null si viene vacío o no es texto. */
const leerCadena = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

export interface UsuarioMonday {
  nombre: string;
  correo: string | null;
}

/** El usuario de la clave, de la respuesta de `me`. */
export function leerUsuarioMonday(respuesta: unknown): UsuarioMonday | null {
  const me = obj(obj(obj(respuesta).data).me);
  const nombre = leerCadena(me.name, 120);
  const correo = leerCadena(me.email, 160);
  if (!nombre && !correo) return null;
  return { nombre: nombre ?? (correo as string), correo: nombre ? correo : null };
}

/** Los ids de tablero que Monday devolvió. */
export function idsVisibles(respuesta: unknown): Set<string> {
  const ids = new Set<string>();
  for (const b of arr(obj(obj(respuesta).data).boards)) {
    const id = obj(b).id;
    if (typeof id === "string" || typeof id === "number") ids.add(String(id));
  }
  return ids;
}

/** ¿Monday devolvió el tablero que se pidió? Sin acceso responde bien pero con la lista vacía. */
export const tableroEntregado = (respuesta: unknown): boolean => idsVisibles(respuesta).size > 0;

export type TonoTablero = "ok" | "error" | "aviso" | "neutro";

export interface TableroParaEstado {
  id: string;
  nombre: string;
  /** «Despachos», «Cambios y reembolsos»… (o null si la base no trae `clase`). */
  clase: string | null;
  activo: boolean;
  items: number;
  ultimaLectura: string | null;
  ultimoError: string | null;
}

export interface EstadoTablero {
  tono: TonoTablero;
  etiqueta: string;
  detalle: string | null;
}

const recortar = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

/**
 * Cómo está un tablero. `visible`: si Monday lo entrega al usuario de la clave (null = no se pudo comprobar).
 * El orden es el de lo más grave: sin acceso, con error, apagado, sin leer y, si no, se lee.
 */
export function estadoDeTablero(t: TableroParaEstado, visible: boolean | null): EstadoTablero {
  if (t.activo && visible === false) {
    return { tono: "error", etiqueta: "Sin acceso", detalle: "El usuario de la clave no ve este tablero: hay que agregarlo como miembro en Monday." };
  }
  if (t.activo && t.ultimoError) return { tono: "error", etiqueta: "Con error", detalle: recortar(t.ultimoError, 180) };
  if (!t.activo) return { tono: "neutro", etiqueta: "Apagado", detalle: null };
  if (!t.ultimaLectura) return { tono: "aviso", etiqueta: "Sin leer todavía", detalle: "Se lee en la próxima vuelta (cada 30 minutos) o con «Leer ahora»." };
  return { tono: "ok", etiqueta: "Se lee", detalle: null };
}

export interface FilaConexion extends EstadoTablero {
  id: string;
  nombre: string;
  tipo: string;
  items: number;
  ultimaLectura: string | null;
}

const TIPO_POR_CLASE: Record<string, string> = { despachos: "Repartidor", postventa: "Cambios y reembolsos" };

/** El tablero principal (consolidado) y los demás, con su estado, de lo más grave a lo más tranquilo. */
export function filasDeConexion(
  principal: (Omit<TableroParaEstado, "activo" | "clase" | "id"> & { id: string | null }) | null,
  tableros: TableroParaEstado[],
  visibles: string[] | null
): FilaConexion[] {
  const ve = (id: string) => (visibles ? visibles.includes(id) : null);
  const filas: FilaConexion[] = [];
  if (principal?.id) {
    const t: TableroParaEstado = { ...principal, id: principal.id, clase: null, activo: true };
    filas.push({ ...estadoDeTablero(t, ve(t.id)), id: t.id, nombre: t.nombre || "Consolidado", tipo: "Principal", items: t.items, ultimaLectura: t.ultimaLectura });
  }
  for (const t of tableros) {
    filas.push({ ...estadoDeTablero(t, ve(t.id)), id: t.id, nombre: t.nombre, tipo: (t.clase && TIPO_POR_CLASE[t.clase]) || "Repartidor", items: t.items, ultimaLectura: t.ultimaLectura });
  }
  const peso: Record<TonoTablero, number> = { error: 0, aviso: 1, ok: 2, neutro: 3 };
  return filas.map((f, i) => ({ f, i })).sort((a, b) => peso[a.f.tono] - peso[b.f.tono] || a.i - b.i).map((x) => x.f);
}

/** Los tableros que no se están leyendo bien (para el aviso de arriba). */
export const conProblema = (filas: FilaConexion[]): FilaConexion[] => filas.filter((f) => f.tono === "error");
