// Tareas del CRM (29 oct 2026, pedido de Hernán): las que salen de un chat de WhatsApp («avísale cuando llegue el producto que pidió»,
// «llamarlo el 23 de diciembre») y los seguimientos comerciales, en la misma tabla (`tareas_dropshipper`, migración 0188). Aquí, sin
// base ni React: en qué grupo va cada una, cuándo llegó lo que se esperaba y los textos. Prueba: tareas.test.ts.

export type EstadoTarea = "pendiente" | "hecha" | "esperando";

/** Cómo se agrupan en el panel de tareas: lo atrasado y lo de hoy arriba, lo que espera una llegada aparte. */
export type GrupoTarea = "atrasada" | "hoy" | "proxima" | "sin_fecha" | "esperando" | "hecha";

export const GRUPOS_TAREA: { grupo: GrupoTarea; titulo: string }[] = [
  { grupo: "atrasada", titulo: "Atrasadas" },
  { grupo: "hoy", titulo: "Para hoy" },
  { grupo: "proxima", titulo: "Próximas" },
  { grupo: "sin_fecha", titulo: "Sin fecha" },
  { grupo: "esperando", titulo: "Esperando que llegue el producto" },
  { grupo: "hecha", titulo: "Hechas" },
];

/** El grupo de una tarea según su estado y su fecha (`hoy` y `vence` como «AAAA-MM-DD»). */
export function grupoDeTarea(t: { estado: EstadoTarea; vence: string | null }, hoy: string): GrupoTarea {
  if (t.estado === "hecha") return "hecha";
  if (t.estado === "esperando") return "esperando";
  if (!t.vence) return "sin_fecha";
  const dia = t.vence.slice(0, 10);
  return dia < hoy ? "atrasada" : dia === hoy ? "hoy" : "proxima";
}

/** Una compra de las que se esperaban, tal como sale de la base. */
export interface CompraEsperada {
  id: string;
  fechaLlegada: string | null;
  etapa: string;
}

/**
 * Si ya llegó lo que esperaba la tarea: alguna de las compras que venían en camino al crearla tiene fecha de llegada o se completó.
 * Una compra descartada o anulada no cuenta como llegada (la tarea sigue esperando las demás).
 */
export function llegoLoEsperado(esperadas: string[] | null, compras: CompraEsperada[]): boolean {
  if (!esperadas?.length) return false;
  const ids = new Set(esperadas);
  return compras.some((c) => ids.has(c.id) && (!!c.fechaLlegada || c.etapa === "completado"));
}

/** El título de la tarea de avisar una llegada. */
export const tituloAvisoLlegada = (producto: string) => `Avisarle que llegó ${producto}`.slice(0, 200);

/** El aviso de la campana cuando la tarea se activa o vence: qué hacer y con quién. */
export function textoAvisoTarea(t: { titulo: string; cliente: string | null }, motivo: "llego" | "hoy" | "asignada"): { titulo: string; texto: string } {
  const con = t.cliente ? ` · ${t.cliente}` : "";
  if (motivo === "llego") return { titulo: `Llegó lo que esperaba${con}`.slice(0, 200), texto: t.titulo };
  if (motivo === "hoy") return { titulo: `Tarea para hoy${con}`.slice(0, 200), texto: t.titulo };
  return { titulo: `Te asignaron una tarea${con}`.slice(0, 200), texto: t.titulo };
}

/** Una fecha «AAAA-MM-DD» válida (la que se escribe al crear una tarea). */
export const esFechaTarea = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

/** Una tarea abierta, con lo justo para saber en qué chat se ve. */
export interface TareaAbierta {
  conversacion_id: string | null;
  dropshipper_id: string | null;
  titulo: string;
  vence: string | null;
  estado: EstadoTarea;
  responsable_id: string | null;
}

/** Lo pendiente de un chat, para el aviso en la lista, el tablero y el cierre. */
export interface TareasDeUnChat {
  cuantas: number;
  /** Las que más urgen primero: atrasadas, de hoy, próximas, sin fecha y al final las que esperan una llegada. */
  titulos: string[];
  /** Alguna está atrasada o es para hoy. */
  urgente: boolean;
}

const ORDEN_GRUPO: Record<GrupoTarea, number> = { atrasada: 0, hoy: 1, proxima: 2, sin_fecha: 3, esperando: 4, hecha: 5 };

/**
 * Las tareas abiertas de cada chat (2 dic 2026, pedido de Atención: «se cierra la conversación y se olvida la solicitud»): las del propio chat y, de las que
 * solo tienen dropshipper (seguimientos comerciales), las suyas para quien ve lo comercial o las tiene a cargo.
 */
export function tareasPorChat(
  tareas: readonly TareaAbierta[],
  chats: readonly { id: string; dropshipperId: string | null }[],
  yo: { id?: string | null; comercial: boolean },
  hoy: string,
): Map<string, TareasDeUnChat> {
  const abiertas = tareas.filter((t) => t.estado !== "hecha");
  const porChat = new Map<string, TareaAbierta[]>();
  const sueltas = new Map<string, TareaAbierta[]>();
  for (const t of abiertas) {
    if (t.conversacion_id) porChat.set(t.conversacion_id, [...(porChat.get(t.conversacion_id) ?? []), t]);
    else if (t.dropshipper_id && (yo.comercial || (!!yo.id && t.responsable_id === yo.id))) sueltas.set(t.dropshipper_id, [...(sueltas.get(t.dropshipper_id) ?? []), t]);
  }
  const salida = new Map<string, TareasDeUnChat>();
  for (const c of chats) {
    const suyas = [...(porChat.get(c.id) ?? []), ...(c.dropshipperId ? (sueltas.get(c.dropshipperId) ?? []) : [])];
    if (!suyas.length) continue;
    const ordenadas = suyas.map((t) => ({ t, g: grupoDeTarea(t, hoy) })).sort((a, b) => ORDEN_GRUPO[a.g] - ORDEN_GRUPO[b.g] || (a.t.vence ?? "").localeCompare(b.t.vence ?? ""));
    salida.set(c.id, { cuantas: ordenadas.length, titulos: ordenadas.map((x) => x.t.titulo), urgente: ordenadas.some((x) => x.g === "atrasada" || x.g === "hoy") });
  }
  return salida;
}

/**
 * Qué chats hay que traer además de los más recientes para que ninguno con una tarea abierta quede fuera de la bandeja: los de las tareas con chat que no estén ya
 * y los dropshippers de las tareas sin chat (sus chats pueden ser viejos). `yaEstan`: los chats que la bandeja ya cargó.
 */
export function chatsQueTraer(tareas: readonly { conversacion_id?: unknown; dropshipper_id?: unknown }[], yaEstan: ReadonlySet<string>): { porChat: string[]; porDropshipper: string[] } {
  const porChat = new Set<string>();
  const porDropshipper = new Set<string>();
  for (const t of tareas) {
    const chat = typeof t.conversacion_id === "string" ? t.conversacion_id : null;
    if (chat) {
      if (!yaEstan.has(chat)) porChat.add(chat);
    } else if (typeof t.dropshipper_id === "string") porDropshipper.add(t.dropshipper_id);
  }
  return { porChat: [...porChat], porDropshipper: [...porDropshipper] };
}
