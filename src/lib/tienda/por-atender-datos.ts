// Confirmación › «Por atender»: lo que se pide a iComfly y a la base. Solo servidor y solo lectura; quien llama ya comprobó el permiso y pasa únicamente las tiendas de la persona.

import type { SupabaseClient } from "@supabase/supabase-js";
import { after } from "next/server";
import { conTtl } from "@/lib/cache-ttl";
import { conexionesIcomfly, herramientaIcomfly } from "./icomfly";
import { colaTelefono, mensajesDeIcomfly } from "./chat-tienda";
import { paginaDe, type PaginaChats, colaDeConversacion, conNoLeidos, deOtroCanal, ordenarPorEspera, pedidoCitado, telefonoCompleto, recientesDe, esCortesia, sinContestar, sinOtrosCanales, sinResponderDe, soloCortesiaDesde, ultimoDeConversacion, unirEnEspera, yaAtendido, type ChatPorAtender, type ChatReciente, type MarcaNoLeido } from "./por-atender";

/** De cuántos chats con el bot apagado (por tienda) se pregunta a iComfly si esperan respuesta, y cuántos a la vez. */
const MAX_A_COMPROBAR = 25;
const A_LA_VEZ = 8;
/** Cuánto se espera a las lecturas chat por chat antes de contestar; lo que falte se lee después (7 dic 2026: la primera vez tardaba 8 s). */
const ESPERA_DETALLES_MS = 1_500;

/** Corre las tareas de a `A_LA_VEZ` mientras haya tiempo y devuelve las que quedaron sin hacer. */
async function enTandas<T>(cosas: T[], hasta: number, hacer: (cosa: T) => Promise<unknown>): Promise<T[]> {
  let i = 0;
  for (; i < cosas.length && Date.now() < hasta; i += A_LA_VEZ) await Promise.all(cosas.slice(i, i + A_LA_VEZ).map(hacer));
  return cosas.slice(i);
}
/** Se pide mucho más de lo que iComfly suele entregar, para no dejar chats por fuera; si no acepta el número, se pide el de siempre. */
const LIMITE = 500;
const LIMITE_SEGURO = 50;
/** Cuántos días se puede volver a ver un chat marcado como leído. */
const DIAS_LEIDOS = 7;
/** Cuántos chats se leen por vez para contar sus mensajes sin responder o saber su teléfono. */
const MAX_A_LEER = 30;
/** Y cuántos de los que no esperan respuesta, solo para ver si nombran un pedido desde otro número. */
const MAX_DEMAS = 10;

async function pedir(supabase: SupabaseClient, tiendaId: string, herramienta: string) {
  const r = await herramientaIcomfly(supabase, tiendaId, herramienta, { limite: LIMITE });
  return "error" in r ? herramientaIcomfly(supabase, tiendaId, herramienta, { limite: LIMITE_SEGURO }) : r;
}

/** Lo que dice iComfly de una tienda, guardado unos segundos: varias asesoras y las dos listas piden lo mismo a la vez (los permisos se miran antes). */
const delConector = conTtl(
  45_000,
  (tiendaId: string) => tiendaId,
  async (tiendaId: string, supabase: SupabaseClient) => {
    const [sinResponder, recientes] = await Promise.all([pedir(supabase, tiendaId, "mensajes_sin_responder"), pedir(supabase, tiendaId, "listar_conversaciones_recientes")]);
    return { sinResponder, recientes };
  },
  { esValido: (r) => !("error" in r.sinResponder) && !("error" in r.recientes) },
);

/** El último mensaje de un chat con el bot apagado, guardado un par de minutos (son muchas lecturas y varias personas mirando). */
const ultimoDelChat = conTtl(
  120_000,
  (llave: string) => llave,
  (_llave: string, supabase: SupabaseClient, tiendaId: string, conversacion: number) => herramientaIcomfly(supabase, tiendaId, "ver_conversacion_whatsapp", { conversation_id: conversacion, limite: 1 }),
  { esValido: (r) => !("error" in r) },
);

/**
 * Si lo que escribió el cliente después de la marca de leído es solo cortesía (11 dic 2026): se lee el chat una vez por marca y último mensaje, y se recuerda. Lo que no se alcanza a leer a
 * tiempo se lee después y, mientras tanto, el chat se muestra (más vale uno de más que perder una pregunta).
 */
const CORTESIAS = new Map<string, boolean>();
async function soloCortesia(
  supabase: SupabaseClient,
  candidatos: ChatPorAtender[],
  marcas: ReadonlyMap<string, { en: string | null; mensaje: number | null }>,
  hasta: number,
): Promise<{ ocultar: Set<string>; faltan: boolean }> {
  const ocultar = new Set<string>();
  const porLeer: { c: ChatPorAtender; llave: string; clave: string; marca: { en: string | null; mensaje: number | null } }[] = [];
  for (const c of candidatos) {
    const llave = `${c.tiendaId}:${c.conversacion}`;
    const marca = marcas.get(llave);
    if (!marca) continue;
    const clave = `${llave}:${c.desde ?? c.ultimo}:${marca.en}`;
    const antes = CORTESIAS.get(clave);
    if (antes === true) ocultar.add(llave);
    else if (antes === undefined) porLeer.push({ c, llave, clave, marca });
  }
  const leerUno = async ({ c, llave, clave, marca }: (typeof porLeer)[number]) => {
    const v = await herramientaIcomfly(supabase, c.tiendaId, "ver_conversacion_whatsapp", { conversation_id: c.conversacion, limite: 40 });
    if ("error" in v) return;
    const ok = soloCortesiaDesde(mensajesDeIcomfly(v.datos), marca);
    if (CORTESIAS.size > 5000) CORTESIAS.clear();
    CORTESIAS.set(clave, ok);
    if (ok) ocultar.add(llave);
  };
  const lote = porLeer.slice(0, MAX_A_LEER);
  const resto = await enTandas(lote, hasta, leerUno);
  if (resto.length) despues(() => enTandas(resto, Infinity, leerUno));
  return { ocultar, faltan: resto.length > 0 || porLeer.length > lote.length };
}

/** La cuenta de un chat no cambia mientras no llegue otro mensaje (la llave lleva la hora del último), y su teléfono no cambia. */
const CONTADOS = new Map<string, number>();
const COLAS = new Map<string, string>();
/** Los chats que ya se abrieron para saber su teléfono (algunos no lo dan: no se insiste). */
const LEIDOS = new Set<string>();
/** Los chats que se abrieron y no traen ningún número. */
const SIN_NUMERO = new Set<string>();
/** El pedido citado en cada chat, por hasta qué mensaje se miró. */
const CITAS = new Map<string, string | null>();

/**
 * Completa lo que la lista de iComfly no trae: cuántos mensajes quedaron sin responder (si ya lo abrieron) y el teléfono, que solo viene completo al abrir el
 * chat (para cruzarlo con su pedido). Se lee cada chat una sola vez, de a pocos; el teléfono se guarda en la base y no sale al navegador.
 * `demas` son los que no esperan respuesta: se miran por si el cliente nombra su pedido escribiendo desde otro número.
 */
async function completar(supabase: SupabaseClient, chats: ChatPorAtender[], codigoPais: string, demas: ChatPorAtender[] = [], hasta = Infinity): Promise<boolean> {
  const todos = [...chats, ...demas];
  if (!todos.length) return false;
  const tiendas = [...new Set(todos.map((c) => c.tiendaId))];
  const conversaciones = [...new Set(todos.map((c) => c.conversacion))].slice(0, 800);
  // Sin la migración 0386 no hay columna `cola`: se recuerda solo en memoria. El pedido citado va aparte: sin la 0387, también solo en memoria.
  const [guardadas, citas] = await Promise.all([
    supabase.from("tienda_chat_conversaciones").select("tienda_id, conversacion_id, cola, telefono").in("tienda_id", tiendas).in("conversacion_id", conversaciones).limit(2000),
    supabase.from("tienda_chat_conversaciones").select("tienda_id, conversacion_id, pedido_citado, citado_hasta, cola, telefono").in("tienda_id", tiendas).in("conversacion_id", conversaciones).not("citado_hasta", "is", null).limit(2000),
  ]);
  const conTelefono = new Set<string>();
  for (const g of (guardadas.data ?? []) as { tienda_id: string; conversacion_id: number; cola: string | null; telefono: string | null }[]) {
    const llave = `${g.tienda_id}:${Number(g.conversacion_id)}`;
    if (g.cola) COLAS.set(llave, g.cola);
    if (g.telefono) conTelefono.add(llave);
  }
  for (const g of (citas.data ?? []) as { tienda_id: string; conversacion_id: number; pedido_citado: string | null; citado_hasta: string; cola: string | null; telefono: string | null }[]) {
    const llave = `${g.tienda_id}:${Number(g.conversacion_id)}`;
    // Ya se abrió y no dejó número (así se recuerda aunque se reinicie el servidor).
    if (!g.cola && !g.telefono) SIN_NUMERO.add(llave);
    else SIN_NUMERO.delete(llave);
    CITAS.set(`${llave}:${g.citado_hasta}`, g.pedido_citado);
    if (g.pedido_citado) CITAS.set(llave, g.pedido_citado);
  }
  const nuevasCitas: { tienda_id: string; conversacion_id: number; pedido_citado: string | null; citado_hasta: string }[] = [];
  const nuevas: { tienda_id: string; conversacion_id: number; cola: string; telefono?: string }[] = [];
  const porLeer: { c: ChatPorAtender; llave: string; mensajes: string }[] = [];
  let extras = 0;
  for (const c of demas) {
    const llave = `${c.tiendaId}:${c.conversacion}`;
    const mensajes = `${llave}:${c.desde ?? c.ultimo}`;
    c.cola ??= COLAS.get(llave) ?? null;
    if (!CITAS.has(mensajes) && extras < MAX_DEMAS) {
      porLeer.push({ c, llave, mensajes });
      extras++;
    }
  }
  for (const c of chats) {
    const llave = `${c.tiendaId}:${c.conversacion}`;
    const mensajes = `${llave}:${c.desde ?? c.ultimo}`;
    c.cola ??= COLAS.get(llave) ?? null;
    if (c.cuenta === 0) c.cuenta = CONTADOS.get(mensajes) ?? 0;
    c.citado = CITAS.get(mensajes) ?? CITAS.get(llave) ?? null;
    if ((c.cuenta === 0 || (!conTelefono.has(llave) && !LEIDOS.has(llave)) || !CITAS.has(mensajes)) && porLeer.length < MAX_A_LEER + extras) porLeer.push({ c, llave, mensajes });
  }
  const leerUno = async ({ c, llave, mensajes }: (typeof porLeer)[number]) => {
    const v = await herramientaIcomfly(supabase, c.tiendaId, "ver_conversacion_whatsapp", { conversation_id: c.conversacion, limite: 60 });
    if ("error" in v) return;
    const citado = pedidoCitado(mensajesDeIcomfly(v.datos));
    if (CITAS.size > 5000) CITAS.clear();
    CITAS.set(mensajes, citado);
    if (citado) CITAS.set(llave, citado);
    c.citado = citado ?? c.citado;
    nuevasCitas.push({ tienda_id: c.tiendaId, conversacion_id: c.conversacion, pedido_citado: c.citado ?? null, citado_hasta: c.desde ?? c.ultimo });
    if (LEIDOS.size > 5000) LEIDOS.clear();
    LEIDOS.add(llave);
    const n = Math.max(1, sinContestar(v.datos));
    if (CONTADOS.size > 2000) CONTADOS.clear();
    CONTADOS.set(mensajes, n);
    if (c.cuenta === 0) c.cuenta = n;
    const cola = colaDeConversacion(v.datos) ?? c.cola;
    if (!cola) {
      // Solo cuenta si iComfly sí entregó el contacto y venía sin número.
      if (!(v.datos as { contacto?: unknown } | null)?.contacto) return;
      if (SIN_NUMERO.size > 5000) SIN_NUMERO.clear();
      SIN_NUMERO.add(llave);
      return;
    }
    SIN_NUMERO.delete(llave);
    c.cola ??= cola;
    COLAS.set(llave, cola);
    const telefono = telefonoCompleto((v.datos as { contacto?: { phone_number?: string } } | null)?.contacto?.phone_number, codigoPais);
    if (!conTelefono.has(llave)) nuevas.push({ tienda_id: c.tiendaId, conversacion_id: c.conversacion, cola, ...(telefono ? { telefono } : {}) });
  };
  const guardar = async () => {
    const filas = nuevas.splice(0);
    const citados = nuevasCitas.splice(0);
    // En dos tandas: todas las filas de una escritura llevan las mismas columnas.
    for (const tanda of [filas.filter((x) => x.telefono), filas.filter((x) => !x.telefono)])
      if (tanda.length) await supabase.from("tienda_chat_conversaciones").upsert(tanda, { onConflict: "tienda_id,conversacion_id" });
    if (citados.length) await supabase.from("tienda_chat_conversaciones").upsert(citados, { onConflict: "tienda_id,conversacion_id" });
  };
  const resto = await enTandas(porLeer, hasta, leerUno);
  // Lo leído se guarda después de contestar (21 dic 2026, velocidad): ya quedó en memoria y no hace falta esperar a la base.
  despues(async () => {
    await guardar();
    if (!resto.length) return;
    await enTandas(resto, Infinity, leerUno);
    await guardar();
  });
  for (const c of chats) c.cuenta = Math.max(1, c.cuenta);
  return resto.length > 0;
}

export interface PorAtender {
  sinResponder: ChatPorAtender[];
  botApagado: ChatPorAtender[];
  /** Los que alguien marcó como leídos en los últimos días: ya no están pendientes, pero se pueden volver a ver. */
  leidos: ChatPorAtender[];
  /** Todos los chats recientes de WhatsApp que entrega iComfly, atiendan o no a una persona (la IA, el equipo o nadie), del último mensaje más nuevo al más viejo. */
  todos: ChatPorAtender[];
  /** Por tienda: cuántas conversaciones tiene iComfly y desde dónde pedir las más antiguas (la lista de recientes llega por páginas de 100). */
  paginas: Record<string, PaginaChats>;
  /** Cuántos dice iComfly que hay sin responder (puede entregar menos). */
  totalSinResponder: number;
  /** Lo que no se pudo leer, en palabras. */
  avisos: string[];
  leidoEn: string;
  /** Quedaron chats por mirar: se están leyendo y conviene volver a pedir la lista enseguida. */
  faltan: boolean;
}

/** Deja algo para después de contestar; fuera de una petición (un guion) se hace sin esperarlo. */
function despues(tarea: () => Promise<unknown>) {
  const sinFallar = () => tarea().catch((e) => console.error("Por atender: no se pudo completar después", (e as Error).message));
  try {
    after(sinFallar);
  } catch {
    void sinFallar();
  }
}

type Apagado = { tienda_id: string; conversacion_id: number; pausado_por: string | null; pausado_en: string | null };

export async function cargarPorAtender(supabase: SupabaseClient, tiendas: { id: string; nombre: string }[], ahora: number, codigoPais = "PA"): Promise<PorAtender> {
  const salida: PorAtender = { sinResponder: [], botApagado: [], leidos: [], todos: [], paginas: {}, totalSinResponder: 0, avisos: [], leidoEn: new Date(ahora).toISOString(), faltan: false };
  if (!tiendas.length) return salida;
  const ids = tiendas.map((t) => t.id);
  const [conexiones, guardados, atendidos, marcados, origenes] = await Promise.all([
    conexionesIcomfly(supabase, ids),
    supabase.from("tienda_chat_conversaciones").select("tienda_id, conversacion_id, pausado_por, pausado_en").in("tienda_id", ids).eq("bot_pausado", true).order("pausado_en", { ascending: false }).limit(300),
    // Los que alguien marcó como leídos (sin la migración 0385, ninguno).
    // Con el nombre y el teléfono guardados (21 dic 2026, velocidad: antes se volvían a pedir al final, en otra consulta).
    supabase.from("tienda_chat_conversaciones").select("tienda_id, conversacion_id, atendido_en, atendido_por, atendido_mensaje, no_leido_nombre, telefono").in("tienda_id", ids).not("atendido_en", "is", null).order("atendido_en", { ascending: false }).limit(1000),
    // Los marcados como no leídos (sin la migración 0386, ninguno).
    supabase.from("tienda_chat_conversaciones").select("tienda_id, conversacion_id, no_leido_por, no_leido_nombre, telefono").in("tienda_id", ids).not("no_leido_en", "is", null).limit(500),
    // Desde dónde se marcó cada uno (migración 1269; sin ella, ninguno): aparte para que una columna que falta no tire lo demás.
    supabase.from("tienda_chat_conversaciones").select("tienda_id, conversacion_id, atendido_desde, no_leido_desde").in("tienda_id", ids).or("atendido_desde.not.is.null,no_leido_desde.not.is.null").limit(1500),
  ]);
  const desdeDe = new Map(((origenes.data ?? []) as { tienda_id: string; conversacion_id: number; atendido_desde: string | null; no_leido_desde: string | null }[]).map((o) => [`${o.tienda_id}:${Number(o.conversacion_id)}`, o]));
  const marcas: MarcaNoLeido[] = ((marcados.data ?? []) as { tienda_id: string; conversacion_id: number; no_leido_por: string | null; no_leido_nombre: string | null; telefono: string | null }[]).map((m) => ({
    tiendaId: m.tienda_id,
    tienda: tiendas.find((t) => t.id === m.tienda_id)?.nombre ?? "",
    conversacion: Number(m.conversacion_id),
    por: m.no_leido_por ?? "Alguien",
    desde: desdeDe.get(`${m.tienda_id}:${Number(m.conversacion_id)}`)?.no_leido_desde ?? null,
    nombre: m.no_leido_nombre,
    telefono: m.telefono,
  }));
  const deTodas = new Map<string, ChatReciente>();
  const deOtros = new Set<string>();
  const filasAtendidas = (atendidos.data ?? []) as { tienda_id: string; conversacion_id: number; atendido_en: string; atendido_por: string | null; atendido_mensaje?: number | null; no_leido_nombre?: string | null; telefono?: string | null }[];
  const atendido = new Map(filasAtendidas.map((a) => [`${a.tienda_id}:${Number(a.conversacion_id)}`, a.atendido_en]));
  if (guardados.error) salida.avisos.push("No se pudo leer cuáles chats tienen el bot desactivado.");
  const apagados = (guardados.data ?? []) as Apagado[];
  const sinConectar = tiendas.filter((t) => !conexiones?.get(t.id)?.conectado);
  if (sinConectar.length) salida.avisos.push(`Sin conectar a iComfly: ${sinConectar.map((t) => t.nombre).join(", ")}.`);

  await Promise.all(
    tiendas
      .filter((t) => conexiones?.get(t.id)?.conectado)
      .map(async (t) => {
        // El último mensaje de los chats con el bot apagado se empieza a leer junto con la lista (21 dic 2026, velocidad: antes esperaba a la lista, ~0,8 s más).
        // Puede leer alguno que después resulta estar en espera u ser de otro canal: es solo lectura y queda guardado.
        const hastaDetalles = Date.now() + ESPERA_DETALLES_MS;
        const mirados = new Map<number, ReturnType<typeof ultimoDeConversacion>>();
        const mirar = async (a: Apagado) => {
          const v = await ultimoDelChat(`${t.id}:${Number(a.conversacion_id)}`, supabase, t.id, Number(a.conversacion_id));
          if (!("error" in v)) mirados.set(Number(a.conversacion_id), ultimoDeConversacion(v.datos, ahora));
        };
        const adelantados = apagados.filter((a) => a.tienda_id === t.id).slice(0, MAX_A_COMPROBAR);
        const leyendoAdelantados = enTandas(adelantados, hastaDetalles, mirar);
        const [{ sinResponder: r, recientes: rec }] = await Promise.all([delConector(t.id, supabase), leyendoAdelantados]);
        // Instagram y los demás canales no cuentan, ni como pendientes ni como bot apagado ni como leídos.
        const otros = "error" in rec ? new Set<number>() : deOtroCanal(rec.datos);
        for (const id of otros) deOtros.add(`${t.id}:${id}`);
        const pendientes = "error" in r ? null : sinResponderDe(r.datos, otros);
        const recientes = "error" in rec ? new Map<number, ChatReciente>() : recientesDe(rec.datos, ahora);
        if (!("error" in rec)) salida.paginas[t.id] = paginaDe(rec.datos);
        for (const c of recientes.values()) deTodas.set(`${t.id}:${c.conversacion}`, c);
        if (!pendientes) salida.avisos.push(`${t.nombre}: iComfly no entregó los chats sin responder.`);
        else if (pendientes.total > pendientes.entregados) salida.avisos.push(`${t.nombre}: iComfly dice que hay ${pendientes.total} sin responder y solo entrega ${pendientes.entregados}.`);
        if ("error" in rec) salida.avisos.push(`${t.nombre}: iComfly no entregó los chats recientes.`);
        const suyos = apagados.filter((a) => a.tienda_id === t.id && !otros.has(Number(a.conversacion_id)));
        const apagado = new Map(suyos.map((a) => [Number(a.conversacion_id), a]));
        const base = { tiendaId: t.id, tienda: t.nombre, comprobado: true };
        // Todo el que espera: lo que iComfly da como sin responder y, además, los chats recientes en espera que no vengan ahí.
        const todos = new Map((pendientes?.chats ?? []).map((c) => [c.conversacion, c]));
        for (const c of recientes.values()) if (c.espera && !todos.has(c.conversacion)) todos.set(c.conversacion, c);
        for (const c of todos.values()) {
          const a = apagado.get(c.conversacion);
          const reciente = recientes.get(c.conversacion);
          const desde = c.desde ?? reciente?.desde ?? null;
          salida.sinResponder.push({
            ...base,
            conversacion: c.conversacion,
            nombre: c.nombre || reciente?.nombre || "",
            ultimo: c.ultimo || reciente?.ultimo || "",
            minutos: c.minutos ?? reciente?.minutos ?? null,
            desde,
            noLlego: c.noLlego,
            cola: reciente?.cola ?? null,
            cuenta: reciente?.sinLeer ?? 0,
            delCliente: reciente?.delCliente,
            botApagado: !!a,
            apagadoPor: a?.pausado_por ?? null,
            apagadoEn: a?.pausado_en ?? null,
          });
        }
        salida.totalSinResponder += pendientes?.total ?? 0;

        // Los del bot apagado: si ya salen entre los pendientes se usa eso; si no, se mira su último mensaje.
        const enEspera = todos;
        const porMirar = suyos.filter((a) => !enEspera.has(Number(a.conversacion_id))).slice(0, MAX_A_COMPROBAR);
        const sinMirar = await enTandas(
          porMirar.filter((a) => !mirados.has(Number(a.conversacion_id))),
          hastaDetalles,
          mirar,
        );
        if (sinMirar.length) {
          salida.faltan = true;
          despues(() => enTandas(sinMirar, Infinity, mirar));
        }
        for (const a of suyos) {
          const conversacion = Number(a.conversacion_id);
          const p = enEspera.get(conversacion);
          const m = p ?? mirados.get(conversacion);
          const reciente = recientes.get(conversacion);
          salida.botApagado.push({
            ...base,
            conversacion,
            cola: reciente?.cola ?? null,
            cuenta: reciente?.sinLeer ?? 0,
            nombre: m?.nombre ?? "",
            ultimo: m?.ultimo ?? "",
            minutos: m?.minutos ?? null,
            desde: m?.desde ?? null,
            noLlego: p?.noLlego ?? null,
            botApagado: true,
            apagadoPor: a.pausado_por,
            apagadoEn: a.pausado_en,
            comprobado: !!m,
          });
        }
      }),
  );
  salida.botApagado = ordenarPorEspera(salida.botApagado);
  const todosEnEspera = unirEnEspera(salida.sinResponder, salida.botApagado);
  const marcado = (c: ChatPorAtender) => yaAtendido(c, c.cuenta, atendido.get(`${c.tiendaId}:${c.conversacion}`), ahora);
  // Ya marcados como leídos que el cliente volvió a escribir, pero con un último mensaje de cortesía: se leen todos sus mensajes nuevos; solo si todos son cortesía salen.
  const marcasDeLeido = new Map(filasAtendidas.map((a) => [`${a.tienda_id}:${Number(a.conversacion_id)}`, { en: a.atendido_en, mensaje: a.atendido_mensaje == null ? null : Number(a.atendido_mensaje) }]));
  // Y, desde el 16 dic 2026 (pedido de Jhokser), también los que **nunca** se marcaron: si lo único que el cliente escribió sin respuesta es cortesía («ok gracias»), no es un chat por responder.
  // Con un solo mensaje sin leer y de cortesía no hace falta abrir el chat; con varios, se leen los del final (todos tienen que ser cortesía).
  const sinMarca = (c: ChatPorAtender) => !marcasDeLeido.has(`${c.tiendaId}:${c.conversacion}`);
  const candidatosCortesia = todosEnEspera.filter((c) => !marcado(c) && c.delCliente !== false && esCortesia(c.ultimo));
  const marcasParaCortesia = new Map<string, { en: string | null; mensaje: number | null }>(marcasDeLeido);
  const cortesiaDirecta = new Set<string>();
  const porLeerCortesia: ChatPorAtender[] = [];
  for (const c of candidatosCortesia) {
    const llave = `${c.tiendaId}:${c.conversacion}`;
    if (sinMarca(c)) {
      if (c.cuenta === 1) cortesiaDirecta.add(llave);
      else {
        marcasParaCortesia.set(llave, { en: null, mensaje: null });
        porLeerCortesia.push(c);
      }
    } else porLeerCortesia.push(c);
  }
  const cortesia = await soloCortesia(supabase, porLeerCortesia, marcasParaCortesia, Date.now() + ESPERA_DETALLES_MS);
  for (const llave of cortesiaDirecta) cortesia.ocultar.add(llave);
  if (cortesia.faltan) salida.faltan = true;
  salida.sinResponder = ordenarPorEspera(conNoLeidos(todosEnEspera.filter((c) => !marcado(c) && !cortesia.ocultar.has(`${c.tiendaId}:${c.conversacion}`)), marcas.filter((m) => !deOtros.has(`${m.tiendaId}:${m.conversacion}`)), deTodas));
  // Los marcados como leídos de la última semana: los que siguen esperando y, si iComfly ya no los lista, lo guardado de ellos.
  const quien = new Map(filasAtendidas.map((a) => [`${a.tienda_id}:${Number(a.conversacion_id)}`, a.atendido_por ?? "Alguien"]));
  const guardado = new Map(filasAtendidas.map((g) => [`${g.tienda_id}:${Number(g.conversacion_id)}`, g]));
  const pendiente = new Set(salida.sinResponder.map((c) => `${c.tiendaId}:${c.conversacion}`));
  const enLista = new Map(todosEnEspera.map((c) => [`${c.tiendaId}:${c.conversacion}`, c]));
  for (const a of filasAtendidas) {
    const llave = `${a.tienda_id}:${Number(a.conversacion_id)}`;
    if (pendiente.has(llave) || deOtros.has(llave) || ahora - Date.parse(a.atendido_en) > DIAS_LEIDOS * 86_400_000) continue;
    const c = enLista.get(llave);
    const r = deTodas.get(llave);
    const g = guardado.get(llave);
    salida.leidos.push({
      ...(c ?? {
        tiendaId: a.tienda_id,
        tienda: tiendas.find((t) => t.id === a.tienda_id)?.nombre ?? "",
        conversacion: Number(a.conversacion_id),
        nombre: r?.nombre || g?.no_leido_nombre || "",
        ultimo: r?.ultimo ?? "",
        minutos: null,
        desde: r?.desde ?? a.atendido_en,
        noLlego: null,
        cola: r?.cola ?? colaTelefono(g?.telefono),
        botApagado: false,
        apagadoPor: null,
        apagadoEn: null,
        comprobado: true,
      }),
      cuenta: 0,
      leidoPor: quien.get(llave) ?? "Alguien",
      leidoDesde: desdeDe.get(llave)?.atendido_desde ?? null,
    });
  }
  // Cuántos mensajes tiene cada uno sin responder, de quién es y qué pedido nombra.
  const yaEstan = new Set([...salida.sinResponder, ...salida.leidos].map((c) => `${c.tiendaId}:${c.conversacion}`));
  const demas: ChatPorAtender[] = [...deTodas]
    .filter(([llave]) => !yaEstan.has(llave))
    .map(([llave, r]) => ({ ...r, tiendaId: llave.slice(0, llave.lastIndexOf(":")), tienda: "", botApagado: false, apagadoPor: null, apagadoEn: null, comprobado: true, cuenta: 0 }));
  // Los sin responder se completan antes de contestar; los ya leídos (otra pestaña) toman lo guardado y se leen en iComfly por detrás (21 dic 2026, velocidad:
  // eran cientos y se comían el tiempo de espera).
  const [faltanPendientes] = await Promise.all([
    completar(supabase, salida.sinResponder, codigoPais, [], Date.now() + ESPERA_DETALLES_MS),
    completar(supabase, salida.leidos, codigoPais, [], 0),
  ]);
  if (faltanPendientes) salida.faltan = true;
  // Los que no esperan respuesta no salen en esta lista (solo se miran por si nombran un pedido): se leen después de contestar (7 dic 2026, velocidad).
  despues(() => completar(supabase, [], codigoPais, demas));
  for (const c of salida.leidos) c.cuenta = 0;
  // Todos los chats recientes (28 dic 2026, pedido de Jhokser: ver todo lo que llega a iComfly, también lo que atiende la IA): lo mismo que ya se leyó, sin pedir nada más. Un chat que ya salía en
  // otra lista conserva sus datos (bot apagado, no leído…); el resto se arma con lo que dice la lista de recientes.
  const nombreDeTienda = new Map(tiendas.map((t) => [t.id, t.nombre]));
  const yaConocidos = new Map<string, ChatPorAtender>();
  for (const c of [...salida.sinResponder, ...salida.botApagado, ...salida.leidos]) yaConocidos.set(`${c.tiendaId}:${c.conversacion}`, c);
  salida.todos = [...deTodas]
    .map(([llave, r]): ChatPorAtender => {
      const tiendaId = llave.slice(0, llave.lastIndexOf(":"));
      const conocido = yaConocidos.get(llave);
      return {
        ...(conocido ?? { tiendaId, tienda: nombreDeTienda.get(tiendaId) ?? "", conversacion: r.conversacion, nombre: r.nombre, ultimo: r.ultimo, minutos: r.minutos, desde: r.desde, noLlego: null, botApagado: false, apagadoPor: null, apagadoEn: null, comprobado: true, cola: r.cola, cuenta: r.sinLeer }),
        cola: conocido?.cola ?? r.cola,
        delCliente: r.delCliente,
        ultimoDe: r.ultimoDe,
        iaApagada: r.iaApagada,
        pideHumano: r.pideHumano,
      };
    })
    .sort((a, b) => (Date.parse(b.desde ?? "") || 0) - (Date.parse(a.desde ?? "") || 0) || b.conversacion - a.conversacion)
    .slice(0, 600);
  salida.sinResponder = sinOtrosCanales(salida.sinResponder, SIN_NUMERO, deTodas);
  salida.leidos = sinOtrosCanales(salida.leidos, SIN_NUMERO, deTodas);
  salida.botApagado = sinOtrosCanales(salida.botApagado, SIN_NUMERO, deTodas);
  return salida;
}

/**
 * La página siguiente de los chats recientes de una tienda (los más antiguos que la primera): iComfly los entrega de a 100 con un `siguiente`. Para el botón «Cargar chats más antiguos» de «Todos
 * los chats». Solo WhatsApp, sin datos de bot ni de lectura: lo que dice la lista de iComfly.
 */
export async function chatsRecientesDesde(supabase: SupabaseClient, tienda: { id: string; nombre: string }, siguiente: string | null, ahora: number): Promise<{ chats: ChatPorAtender[]; pagina: PaginaChats } | { error: string }> {
  // Sin cursor es la primera página (el respaldo de los chats empieza por ahí).
  let r = await herramientaIcomfly(supabase, tienda.id, "listar_conversaciones_recientes", siguiente ? { limite: 100, siguiente } : { limite: 100 });
  if ("error" in r) r = await herramientaIcomfly(supabase, tienda.id, "listar_conversaciones_recientes", siguiente ? { limite: LIMITE_SEGURO, siguiente } : { limite: LIMITE_SEGURO });
  if ("error" in r) return { error: "iComfly no entregó más chats." };
  const chats = [...recientesDe(r.datos, ahora).values()]
    .map(
      (c): ChatPorAtender => ({
        tiendaId: tienda.id,
        tienda: tienda.nombre,
        conversacion: c.conversacion,
        nombre: c.nombre,
        ultimo: c.ultimo,
        minutos: c.minutos,
        desde: c.desde,
        noLlego: null,
        botApagado: false,
        apagadoPor: null,
        apagadoEn: null,
        comprobado: true,
        cola: c.cola,
        cuenta: c.sinLeer,
        delCliente: c.delCliente,
        ultimoDe: c.ultimoDe,
        iaApagada: c.iaApagada,
        pideHumano: c.pideHumano,
      }),
    )
    .sort((a, b) => (Date.parse(b.desde ?? "") || 0) - (Date.parse(a.desde ?? "") || 0) || b.conversacion - a.conversacion);
  return { chats, pagina: paginaDe(r.datos) };
}
