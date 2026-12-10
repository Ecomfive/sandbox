// Cambios y reembolsos › hacia Monday (10 dic 2026, pedido de Jhokser): lo que se crea o cambia en el sistema sale en el tablero «CAMBIOS Y
// REEMBOLSOS PANAMA» (`mon_tableros_extra` con clase «postventa»). Una solicitud del sistema crea su ítem (nombre, grupo, columnas y la solicitud como
// primera actualización, igual que se escribía a mano) y guarda su número en `mon_postventa.monday_id` (migración 1013); desde ahí, cada cambio va a
// ese ítem. Una venida de Monday se actualiza en el suyo. Nada de esto frena ni deshace lo guardado en el sistema: si Monday falla, queda anotado en
// `monday_error` y la tarea `monday` lo reintenta.

import type { SupabaseClient } from "@supabase/supabase-js";
import { after } from "next/server";
import { normalizar } from "../finanzas/clasificacion";
import { grupoDe } from "../postventa/reglas";
import { columnasPostventa, type ColumnasPostventa } from "./postventa";
import { consultarMonday, mondayConfigurado } from "./sincronizar";

/** Los campos de `mon_postventa` que tienen su columna (o su lugar) en el tablero. */
export const CAMPOS_REFLEJADOS = ["nombre", "grupo", "estado", "reembolso", "valor_envio", "fecha", "seguimiento", "notificar", "fecha_notificacion", "cuenta"] as const;
export type CampoReflejado = (typeof CAMPOS_REFLEJADOS)[number];
export const camposReflejados = (set: Record<string, unknown>): CampoReflejado[] => CAMPOS_REFLEJADOS.filter((c) => c in set);

const COLUMNA_DE: Partial<Record<CampoReflejado, keyof ColumnasPostventa>> = {
  estado: "estado",
  reembolso: "reembolso",
  valor_envio: "envio",
  fecha: "fecha",
  seguimiento: "seguimiento",
  notificar: "notificar",
  fecha_notificacion: "fechaNotificacion",
  cuenta: "cuenta",
};

export interface MetaTablero {
  tableroId: string;
  columnas: ColumnasPostventa;
  /** Por id de columna: su tipo en Monday y, si es de estado, sus etiquetas. */
  tipos: Record<string, { tipo: string; etiquetas: string[] }>;
  grupos: { id: string; titulo: string }[];
}

const comparable = (t: string) => normalizar(t).replace("APROVADO", "APROBADO");

/** Las etiquetas de una columna de estado, de su `settings_str` (pura). */
export function etiquetasDe(settings: string | null | undefined): string[] {
  try {
    const l = (JSON.parse(settings ?? "") as { labels?: unknown }).labels;
    return l && typeof l === "object" ? Object.values(l as Record<string, unknown>).filter((v): v is string => typeof v === "string" && !!v.trim()) : [];
  } catch {
    return [];
  }
}

/**
 * El valor de una columna como lo pide Monday según su tipo (pura). `undefined` = no se toca (un estado que el tablero no tiene: no se crean
 * etiquetas, o un tipo de columna que no se escribe).
 */
export function valorColumna(col: { tipo: string; etiquetas: string[] }, valor: unknown): unknown {
  const vacio = valor === null || valor === undefined || valor === "";
  const t = vacio ? "" : String(valor);
  if (col.tipo === "status" || col.tipo === "color") {
    if (vacio) return {};
    const etiqueta = col.etiquetas.find((e) => comparable(e) === comparable(t));
    return etiqueta ? { label: etiqueta } : undefined;
  }
  if (col.tipo === "date") return vacio ? {} : { date: t.slice(0, 10) };
  if (col.tipo === "long_text" || col.tipo === "long-text") return { text: t };
  if (col.tipo === "text" || col.tipo === "numbers" || col.tipo === "numeric") return t;
  return undefined;
}

/** El `column_values` de los campos pedidos con los datos de la solicitud (pura). Sin `campos`, todos los que tienen dato. */
export function columnasParaMonday(meta: MetaTablero, caso: Record<string, unknown>, campos?: readonly CampoReflejado[]): Record<string, unknown> {
  const salida: Record<string, unknown> = {};
  for (const campo of campos ?? CAMPOS_REFLEJADOS) {
    const valor = caso[campo];
    if (!campos && (valor === null || valor === undefined || valor === "")) continue;
    if (campo === "nombre") {
      if (typeof valor === "string" && valor) salida.name = valor;
      continue;
    }
    const clave = COLUMNA_DE[campo];
    const id = clave ? meta.columnas[clave] : undefined;
    if (!id || !meta.tipos[id]) continue;
    const v = valorColumna(meta.tipos[id], valor);
    if (v !== undefined) salida[id] = v;
  }
  return salida;
}

/** El grupo del tablero que corresponde al de la solicitud (pura). */
export const grupoMonday = (grupos: { id: string; titulo: string }[], grupo: string | null | undefined) => grupos.find((g) => grupoDe(g.titulo) === grupoDe(grupo))?.id;

/** El cuerpo de una actualización de Monday es HTML: lo escrito por una persona se escapa. */
export const htmlActualizacion = (texto: string) =>
  texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/\r?\n/g, "<br>");

export interface CasoParaDuplicado {
  item_id?: string;
  orden_id: string | null;
  numero_pedido: string | null;
  tienda_texto: string | null;
  tipos: string[] | null;
  creado_monday: string | null;
}

/**
 * La solicitud que alguien ya escribió a mano en Monday para lo mismo (mismo pedido, algún tipo en común y creada desde dos días antes), para no
 * dejarla dos veces en el tablero (pura). Devuelve su id o null.
 */
export function duplicadoEnMonday(caso: CasoParaDuplicado, deMonday: CasoParaDuplicado[]): string | null {
  const numero = (c: CasoParaDuplicado) => (c.numero_pedido ?? "").replace(/[#\s]/g, "").toUpperCase();
  const tienda = (c: CasoParaDuplicado) => normalizar((c.tienda_texto ?? "").replace(/\s+O$/, ""));
  const desde = Date.parse(caso.creado_monday ?? "") - 2 * 86_400_000;
  const igual = deMonday.find(
    (m) =>
      (m.tipos ?? []).some((t) => (caso.tipos ?? []).includes(t)) &&
      ((!!caso.orden_id && m.orden_id === caso.orden_id) || (!!numero(caso) && numero(m) === numero(caso) && !!tienda(caso) && tienda(m) === tienda(caso))) &&
      Date.parse(m.creado_monday ?? "") >= desde,
  );
  return igual?.item_id ?? null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Escritura
// ---------------------------------------------------------------------------------------------------------------------
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const motivoDe = (e: unknown) => (e instanceof Error ? e.message : "No se pudo escribir en Monday.").slice(0, 300);

const CONSULTA_TABLERO = "query ($ids: [ID!]) { boards(ids: $ids) { columns { id title type settings_str } groups { id title } } }";
const CREAR_ITEM = "mutation ($boardId: ID!, $groupId: String, $name: String!) { create_item(board_id: $boardId, group_id: $groupId, item_name: $name) { id } }";
const CAMBIAR_COLUMNAS = "mutation ($boardId: ID!, $itemId: ID!, $valores: JSON!) { change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $valores) { id } }";
const MOVER_ITEM = "mutation ($itemId: ID!, $groupId: String!) { move_item_to_group(item_id: $itemId, group_id: $groupId) { id } }";
const CREAR_ACTUALIZACION = "mutation ($itemId: ID!, $body: String!) { create_update(item_id: $itemId, body: $body) { id } }";

/** El tablero de cambios y reembolsos con sus columnas y grupos, o null si no está configurado. */
async function metaDelTablero(supabase: SupabaseClient): Promise<MetaTablero | null> {
  const { data } = await supabase.from("mon_tableros_extra").select("tablero_id").eq("activo", true).eq("clase", "postventa").limit(1).maybeSingle();
  const tableroId = data?.tablero_id ? String(data.tablero_id) : null;
  if (!tableroId) return null;
  const tablero = obj(arr(obj(obj(await consultarMonday(CONSULTA_TABLERO, { ids: [tableroId] })).data).boards)[0]);
  const columnas = arr(tablero.columns).map(obj).map((c) => ({ id: String(c.id ?? ""), titulo: String(c.title ?? ""), tipo: String(c.type ?? ""), settings: typeof c.settings_str === "string" ? c.settings_str : null }));
  return {
    tableroId,
    columnas: columnasPostventa(columnas),
    tipos: Object.fromEntries(columnas.map((c) => [c.id, { tipo: c.tipo, etiquetas: etiquetasDe(c.settings) }])),
    grupos: arr(tablero.groups).map(obj).map((g) => ({ id: String(g.id ?? ""), titulo: String(g.title ?? "") })),
  };
}

/** Escribe las columnas; si Monday rechaza el conjunto, una por una, para que una columna mala no deje sin las demás. Devuelve el error o null. */
async function escribirColumnas(tableroId: string, itemId: string, valores: Record<string, unknown>): Promise<string | null> {
  const claves = Object.keys(valores);
  if (!claves.length) return null;
  const escribir = (v: Record<string, unknown>) => consultarMonday(CAMBIAR_COLUMNAS, { boardId: tableroId, itemId, valores: JSON.stringify(v) });
  try {
    await escribir(valores);
    return null;
  } catch (e) {
    if (claves.length === 1) return motivoDe(e);
    let error: string | null = null;
    for (const k of claves) {
      try {
        await escribir({ [k]: valores[k] });
      } catch (e2) {
        error = motivoDe(e2);
      }
    }
    return error;
  }
}

const actualizacion = (itemId: string, texto: string) => consultarMonday(CREAR_ACTUALIZACION, { itemId, body: htmlActualizacion(texto) });

/** La fila con los datos para el reembolso (la columna «Cuenta Reembolso»), si los hay. */
async function conCuenta(supabase: SupabaseClient, fila: Obj): Promise<Obj> {
  const { data } = await supabase.from("postventa_cuentas").select("datos").eq("item_id", String(fila.item_id)).maybeSingle();
  return { ...fila, cuenta: (data?.datos as string | undefined) ?? null };
}

export type ResultadoMonday = { ok: true } | { error: string } | { omitido: true };

/**
 * Pone en Monday una solicitud creada en el sistema. Primero la aparta (`monday_intento_en`, 5 minutos) para que dos procesos no la creen dos veces. Si
 * alguien ya la había escrito a mano allá, se une a ese ítem en vez de crear otro (y toma su Estado si aquí nadie lo había movido).
 */
export async function crearCasoEnMonday(supabase: SupabaseClient, itemId: string): Promise<ResultadoMonday> {
  if (!mondayConfigurado()) return { omitido: true };
  const ahora = new Date().toISOString();
  const hace5 = new Date(Date.now() - 5 * 60_000).toISOString();
  const { data: apartada, error } = await supabase
    .from("mon_postventa")
    .update({ monday_intento_en: ahora })
    .eq("item_id", itemId)
    .eq("origen", "sistema")
    .is("monday_id", null)
    .is("archivado_en", null)
    .or(`monday_intento_en.is.null,monday_intento_en.lt.${hace5}`)
    .select("*")
    .maybeSingle();
  if (error || !apartada) return { omitido: true };
  const fila = apartada as Obj;
  const fallar = async (motivo: string): Promise<ResultadoMonday> => {
    await supabase.from("mon_postventa").update({ monday_error: motivo }).eq("item_id", itemId);
    return { error: motivo };
  };
  try {
    const meta = await metaDelTablero(supabase);
    if (!meta) return fallar("No hay un tablero de Monday de cambios y reembolsos configurado.");

    // ¿Ya la escribieron a mano en Monday? (La lectura la trajo como otra solicitud.)
    const { data: deMonday } = await supabase
      .from("mon_postventa")
      .select("item_id, orden_id, numero_pedido, tienda_texto, tipos, creado_monday, estado, grupo, notificar, fecha_notificacion")
      .eq("origen", "monday")
      .eq("tablero_id", meta.tableroId)
      .is("editado_en", null)
      .is("archivado_en", null)
      .eq("numero_pedido", String(fila.numero_pedido ?? ""));
    const repetida = duplicadoEnMonday(fila as unknown as CasoParaDuplicado, (deMonday ?? []) as unknown as CasoParaDuplicado[]);
    if (repetida) {
      const m = (deMonday ?? []).find((x) => x.item_id === repetida) as Obj;
      const sinMover = (fila.estado ?? "En Proceso") === "En Proceso";
      const { error: e } = await supabase
        .from("mon_postventa")
        .update({ monday_id: repetida, monday_error: null, ...(sinMover ? { estado: m.estado, grupo: m.grupo, notificar: m.notificar, fecha_notificacion: m.fecha_notificacion } : {}) })
        .eq("item_id", itemId);
      if (e) return fallar("No se pudo unir con la solicitud que ya estaba en Monday.");
      await supabase.from("mon_postventa").update({ archivado_en: ahora }).eq("item_id", repetida);
      await supabase.from("postventa_actividad").insert({ item_id: itemId, texto: "Unida con la solicitud que ya estaba escrita a mano en Monday", autor_nombre: "Monday" });
      if (fila.solicitud) await actualizacion(repetida, `Unida con la solicitud del sistema:\n\n${String(fila.solicitud)}`);
      return { ok: true };
    }

    const creado = await consultarMonday(CREAR_ITEM, { boardId: meta.tableroId, groupId: grupoMonday(meta.grupos, fila.grupo as string | null), name: String(fila.nombre) });
    const mondayId = String(obj(obj(obj(creado).data).create_item).id ?? "");
    if (!/^[0-9]{1,20}$/.test(mondayId)) return fallar("Monday no devolvió el ítem creado.");
    const { error: e1 } = await supabase.from("mon_postventa").update({ monday_id: mondayId, monday_error: null }).eq("item_id", itemId);
    if (e1) return fallar("Se creó en Monday, pero no se pudo guardar el vínculo.");
    // Si la lectura alcanzó a traerlo como otra solicitud mientras se creaba, esa copia sobra.
    await supabase.from("mon_postventa").delete().eq("item_id", mondayId).eq("origen", "monday").is("editado_en", null);

    // Se relee: lo que se haya cambiado mientras se creaba también va.
    const { data: nueva } = await supabase.from("mon_postventa").select("*").eq("item_id", itemId).maybeSingle();
    const actual = await conCuenta(supabase, (nueva as Obj | null) ?? fila);
    const errorColumnas = await escribirColumnas(meta.tableroId, mondayId, columnasParaMonday(meta, { ...actual, nombre: null }));
    const autor = fila.creado_por ? (await supabase.from("perfiles").select("nombre, email").eq("id", fila.creado_por as string).maybeSingle()).data : null;
    const quien = (autor?.nombre as string | null) ?? (autor?.email as string | undefined) ?? null;
    await actualizacion(mondayId, [String(actual.solicitud ?? actual.nombre), "", `Creada en el sistema${quien ? ` por ${quien}` : ""}.`].join("\n"));
    const { data: notas } = await supabase.from("postventa_notas").select("texto, autor_nombre").eq("item_id", itemId).is("monday_id", null).order("creado_en").limit(20);
    for (const n of notas ?? []) await actualizacion(mondayId, `${n.autor_nombre ?? "Alguien del equipo"}: ${n.texto}`);
    if (errorColumnas) return fallar(errorColumnas);
    return { ok: true };
  } catch (e) {
    return fallar(motivoDe(e));
  }
}

/** El ítem de Monday de una solicitud: el vinculado o, si vino de Monday, ella misma. */
const itemDeMonday = (fila: Obj): string | null => {
  const id = typeof fila.monday_id === "string" && fila.monday_id ? fila.monday_id : String(fila.item_id);
  return /^[0-9]{1,20}$/.test(id) ? id : null;
};

/** Lleva a Monday lo que cambió de una solicitud. Una del sistema que todavía no está allá, se crea con todo. */
export async function reflejarCasoEnMonday(supabase: SupabaseClient, itemId: string, campos: CampoReflejado[]): Promise<ResultadoMonday> {
  if (!mondayConfigurado() || !campos.length) return { omitido: true };
  const { data } = await supabase.from("mon_postventa").select("*").eq("item_id", itemId).maybeSingle();
  if (!data) return { omitido: true };
  let fila = data as Obj;
  const mondayId = itemDeMonday(fila);
  if (!mondayId) return crearCasoEnMonday(supabase, itemId);
  try {
    const meta = await metaDelTablero(supabase);
    if (!meta) return { omitido: true };
    if (campos.includes("cuenta")) fila = await conCuenta(supabase, fila);
    let error = await escribirColumnas(meta.tableroId, mondayId, columnasParaMonday(meta, fila, campos.filter((c) => c !== "grupo")));
    const grupo = campos.includes("grupo") ? grupoMonday(meta.grupos, fila.grupo as string | null) : undefined;
    if (grupo) await consultarMonday(MOVER_ITEM, { itemId: mondayId, groupId: grupo });
    if ("monday_error" in fila) await supabase.from("mon_postventa").update({ monday_error: error }).eq("item_id", itemId);
    return error ? { error } : { ok: true };
  } catch (e) {
    const motivo = motivoDe(e);
    if ("monday_error" in fila) await supabase.from("mon_postventa").update({ monday_error: motivo }).eq("item_id", itemId);
    return { error: motivo };
  }
}

/** Una actualización escrita en el sistema, como actualización del ítem en Monday. */
export async function comentarEnMonday(supabase: SupabaseClient, itemId: string, texto: string): Promise<ResultadoMonday> {
  if (!mondayConfigurado()) return { omitido: true };
  const { data } = await supabase.from("mon_postventa").select("*").eq("item_id", itemId).maybeSingle();
  if (!data) return { omitido: true };
  const mondayId = itemDeMonday(data as Obj);
  // Sin ítem todavía: al crearlo se mandan las actualizaciones guardadas.
  if (!mondayId) return crearCasoEnMonday(supabase, itemId);
  try {
    await actualizacion(mondayId, texto);
    return { ok: true };
  } catch (e) {
    return { error: motivoDe(e) };
  }
}

/** Las solicitudes del sistema que todavía no están en Monday (las de antes y las que fallaron). Devuelve qué hizo, o "". Sin la 1013, nada. */
export async function enviarPendientesAMonday(supabase: SupabaseClient, limite: number): Promise<string> {
  if (!mondayConfigurado()) return "";
  const { data, error } = await supabase.from("mon_postventa").select("item_id").eq("origen", "sistema").is("monday_id", null).is("archivado_en", null).order("creado_monday").limit(200);
  if (error || !data?.length) return "";
  let enviadas = 0;
  let falla: string | null = null;
  for (const { item_id } of data) {
    if (Date.now() > limite) break;
    const r = await crearCasoEnMonday(supabase, item_id as string);
    if ("ok" in r) enviadas++;
    else if ("error" in r) falla = r.error;
  }
  const partes = [enviadas ? `${enviadas} solicitudes enviadas a Monday` : null, falla ? `no se pudo enviar alguna: ${falla}` : null].filter(Boolean);
  return partes.length ? `${partes.join("; ")}.` : "";
}

/** Escribe en Monday después de responder, sin frenar la pantalla. Fuera de una petición, lo lanza sin esperar. */
export function despues(tarea: () => Promise<unknown>) {
  try {
    after(tarea);
  } catch {
    void tarea();
  }
}
