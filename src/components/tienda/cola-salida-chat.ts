"use client";

import { useSyncExternalStore } from "react";
import {
  enviarAdjuntoChat,
  enviarPlantillaChat,
  enviarTextoChat,
  prepararAdjuntoChat,
  type DestinoChat,
} from "@/app/(app)/tienda-pedidos/chat-actions";
import { leerDelServidor } from "@/lib/lecturas/leer";
import { supabase } from "@/lib/supabase/client";
import { aprenderReglasDeLimite, esperaPrevista, REGLAS_DE_LIMITE, yaSalioElMensaje, type MensajeChat, type ReglasDeLimite } from "@/lib/tienda/chat-tienda";
import { tipoParaGuardar } from "@/lib/tienda/adjunto-chat";
import { avisarFalloSalida } from "@/lib/tienda/eventos-salida";
import { leerSalidasPendientes } from "./salidas-pendientes";
import { decidirTrasError, motivoCortoDeFallo, razonDeEspera, type MotivoDeEspera } from "@/lib/tienda/salida-chat";

/**
 * La cola de salida del chat (23 dic 2026, pedido de Jhokser: «los mensajes deberían salir de forma inmediata… que salgan en el chat y queden pendientes por enviar, y apenas se pueda se envíen»).
 * Lo que la asesora manda (texto, archivo o plantilla) aparece al instante como una burbuja «enviando» y se manda por detrás, uno tras otro por chat, en orden. Una falla pasajera
 * (iComfly lento, el límite de seguridad, la red) se reintenta sola; lo demás queda como «no se envió» con su motivo, y se puede reintentar, quitar o, si es texto, recuperar.
 * Vive en la página: sigue aunque se cambie de chat. Un texto o plantilla sin enviar también se guarda en el navegador y se retoma al volver a abrir (los archivos no).
 * Además (31 dic 2026, pedido de Jhokser) un texto que falla queda guardado en el servidor, que lo sigue reintentando solo hasta por 24 horas aunque se cierre la página, y mientras
 * no salga se ve marcado para todos (ver `salidas-pendientes.tsx`). Al cerrar la página con un texto sin enviar, el navegador se lo pasa al servidor para que lo termine.
 */

export type EstadoSalida = "enviando" | "esperando" | "fallido" | "enviado";

export interface Salida {
  id: number;
  /** Para reconocer el envío en el servidor (un texto que falla queda guardado ahí con esta clave). */
  uid: string;
  clave: string;
  destino: DestinoChat;
  tipo: "texto" | "archivo" | "plantilla";
  /** Lo que se ve en la burbuja: el texto, el pie del archivo o la plantilla ya rellenada. */
  texto: string;
  archivo?: File;
  nombreArchivo?: string;
  plantilla?: { nombre: string; idioma: string; valores: string[] };
  /** El nombre del cliente, para decir a quién no le llegó. */
  cliente?: string | null;
  estado: EstadoSalida;
  /** Reintentos pasajeros que lleva. */
  intentos: number;
  /** Ya falló alguna vez: el servidor lo tiene guardado para reintentarlo (se vuelve a leer la lista cuando sale o se quita). */
  huboFallo?: boolean;
  esperasDeLimite: number;
  error?: string;
  detalle?: string;
  necesitaPlantilla?: boolean;
  /** Mientras espera (`esperando`): cuándo se vuelve a intentar (ms), por qué y la razón dicha a la asesora (23 dic 2026). */
  esperaHasta?: number;
  motivoEspera?: MotivoDeEspera;
  razon?: string;
  /** Ya se calculó cuánto había que esperar antes del primer intento (no se vuelve a calcular). */
  previsto?: boolean;
  creado: number;
  /** Cuándo salió, para quitar la burbuja cuando el mensaje real ya se ve en el chat. */
  enviadoEn?: number;
}

const VACIA: Salida[] = [];
const nuevoUid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `u${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);

/** Le avisa al servidor algo de un texto sin enviar. Va por la ruta, que sale aunque se esté cerrando la página (`keepalive`). Nunca falla. */
function avisarAlServidor(cuerpo: { op: "guardar"; destino: DestinoChat; texto: string; clave: string; plantilla?: Salida["plantilla"] } | { op: "descartar"; clave: string }): void {
  try {
    void fetch("/api/salida-chat", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) }).catch(() => undefined);
  } catch {
    // Sin red o sin fetch: se queda lo guardado en el navegador.
  }
}
const cola = new Map<string, Salida[]>();
const oyentes = new Set<() => void>();
const alSalir = new Map<string, Set<() => void>>();
const corriendo = new Set<string>();
const reintentos = new Map<string, ReturnType<typeof setTimeout>>();
let siguiente = -1;

// Para no chocar con el límite de iComfly (23 dic 2026, pedido de Jhokser): la conversación como se vio por última vez, lo que esta página mandó después y las reglas que iComfly ha ido diciendo.
const conversaciones = new Map<string, { mensajes: MensajeChat[]; leidoEn: number }>();
const enviadosAqui = new Map<string, number[]>();
let reglas: ReglasDeLimite = REGLAS_DE_LIMITE;

/** El chat avisa cada vez que lee la conversación: así se sabe cuántos mensajes seguidos sin respuesta lleva el cliente y cuándo salió el último. */
export function conocerChat(clave: string, mensajes: MensajeChat[]): void {
  const leidoEn = Date.now();
  conversaciones.set(clave, { mensajes, leidoEn });
  // Lo que se mandó antes de esta lectura ya está en la conversación.
  enviadosAqui.set(clave, (enviadosAqui.get(clave) ?? []).filter((t) => t > leidoEn - 2_000));
}
const programar = (clave: string, id: number, segundos: number) => {
  clearTimeout(reintentos.get(clave));
  reintentos.set(
    clave,
    setTimeout(() => {
      cambiar(clave, id, { estado: "enviando", esperaHasta: undefined, previsto: true });
      void procesar(clave);
    }, segundos * 1000),
  );
};

/** Lo ya enviado se quita solo pasado esto si el mensaje real no se reconoció en el chat (archivos y plantillas no se pueden cotejar por texto). */
const QUITAR_ENVIADO_MS = 12_000;

const LLAVE_GUARDADAS = "salida-chat-v1";
/** Los textos y plantillas que siguen sin salir se guardan en el navegador, para retomarlos si se recarga la página (un archivo no se puede guardar). */
function guardar() {
  try {
    const pendientes = [...cola.values()].flat().filter((s) => s.estado !== "enviado" && s.tipo !== "archivo");
    if (pendientes.length)
      window.localStorage.setItem(
        LLAVE_GUARDADAS,
        JSON.stringify(pendientes.map((s) => ({ uid: s.uid, clave: s.clave, destino: s.destino, tipo: s.tipo, texto: s.texto, plantilla: s.plantilla, cliente: s.cliente ?? null, creado: s.creado, estado: s.estado }))),
      );
    else window.localStorage.removeItem(LLAVE_GUARDADAS);
  } catch {
    // Sin almacenamiento del navegador no se guarda; la cola sigue funcionando.
  }
}
const avisar = () => oyentes.forEach((f) => f());
function poner(clave: string, lista: Salida[]) {
  if (lista.length) cola.set(clave, lista);
  else cola.delete(clave);
  guardar();
  avisar();
}

/**
 * Retoma lo que quedó sin enviar al recargar la página. Un texto se vuelve a mandar solo (antes se mira si ya había salido: la recarga pudo cortar la respuesta); una plantilla queda como
 * «no se envió» para que una persona confirme, porque no se puede comprobar si salió. Quien retoma se queda con ello (se borra lo guardado) para que otra pestaña no lo mande dos veces.
 */
export function retomarSalidasGuardadas(): void {
  let guardadas: { uid?: string; clave: string; destino: DestinoChat; tipo: "texto" | "plantilla"; texto: string; plantilla?: Salida["plantilla"]; cliente: string | null; creado: number }[] = [];
  try {
    guardadas = JSON.parse(window.localStorage.getItem(LLAVE_GUARDADAS) ?? "[]");
    window.localStorage.removeItem(LLAVE_GUARDADAS);
  } catch {
    return;
  }
  vigilarCierre();
  const claves = new Set<string>();
  for (const g of guardadas) {
    if (!g || typeof g.clave !== "string" || (g.tipo !== "texto" && g.tipo !== "plantilla") || typeof g.texto !== "string") continue;
    const base = { id: siguiente--, uid: typeof g.uid === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(g.uid) ? g.uid : nuevoUid(), clave: g.clave, destino: g.destino, texto: g.texto, cliente: g.cliente, creado: Number(g.creado) || Date.now(), esperasDeLimite: 0 };
    const s: Salida =
      g.tipo === "texto"
        ? { ...base, tipo: "texto", estado: "enviando", intentos: 1 }
        : { ...base, tipo: "plantilla", plantilla: g.plantilla, estado: "fallido", intentos: 0, error: "Se recargó la página antes de saber si salió. Mira el chat y, si no está, reintenta." };
    poner(g.clave, [...(cola.get(g.clave) ?? VACIA), s]);
    claves.add(g.clave);
    if (s.estado === "fallido") avisarFalloSalida({ tipo: s.tipo, cliente: s.cliente ?? null, motivo: s.error ?? "No se sabe si salió." });
  }
  for (const c of claves) void procesar(c);
}
function cambiar(clave: string, id: number, parche: Partial<Salida>) {
  poner(clave, (cola.get(clave) ?? VACIA).map((s) => (s.id === id ? { ...s, ...parche } : s)));
}
function sacar(clave: string, id: number) {
  poner(clave, (cola.get(clave) ?? VACIA).filter((s) => s.id !== id));
}

/** Las salidas de un chat, para dibujarlas. */
export function useSalidaChat(clave: string): Salida[] {
  return useSyncExternalStore(
    (f) => {
      oyentes.add(f);
      return () => void oyentes.delete(f);
    },
    () => cola.get(clave) ?? VACIA,
    () => VACIA,
  );
}

/** Avisa cuando algo del chat se mandó, para volver a leer la conversación. Devuelve cómo dejar de escuchar. */
export function alSalirAlgo(clave: string, f: () => void): () => void {
  const s = alSalir.get(clave) ?? new Set();
  s.add(f);
  alSalir.set(clave, s);
  return () => void s.delete(f);
}

let avisoDeCierre = false;
function vigilarCierre() {
  if (avisoDeCierre || typeof window === "undefined") return;
  avisoDeCierre = true;
  window.addEventListener("beforeunload", (e) => {
    const sinEnviar = [...cola.values()].some((l) => l.some((s) => s.estado !== "enviado"));
    if (sinEnviar) e.preventDefault();
  });
  // Al cerrar o recargar la página con un texto sin enviar, se lo pasa al servidor para que lo termine de mandar (antes de reintentar mira que no haya salido ya).
  window.addEventListener("pagehide", () => {
    for (const l of cola.values()) for (const s of l) if ((s.tipo === "texto" || (s.tipo === "plantilla" && s.plantilla)) && s.estado !== "enviado") avisarAlServidor({ op: "guardar", destino: s.destino, texto: s.texto, clave: s.uid, plantilla: s.tipo === "plantilla" ? s.plantilla : undefined });
  });
}

export type Entrada =
  | { tipo: "texto"; texto: string }
  | { tipo: "archivo"; archivo: File; pie: string }
  | { tipo: "plantilla"; nombre: string; idioma: string; valores: string[]; vista: string };

/** Pone un mensaje en la cola del chat (aparece al instante) y empieza a mandarlo. */
export function encolarSalida(clave: string, destino: DestinoChat, e: Entrada, cliente: string | null = null): void {
  vigilarCierre();
  const base = { id: siguiente--, uid: nuevoUid(), clave, destino, cliente, estado: "enviando" as const, intentos: 0, esperasDeLimite: 0, creado: Date.now() };
  const s: Salida =
    e.tipo === "texto"
      ? { ...base, tipo: "texto", texto: e.texto }
      : e.tipo === "archivo"
        ? { ...base, tipo: "archivo", texto: e.pie, archivo: e.archivo, nombreArchivo: e.archivo.name || (e.archivo.type.startsWith("image/") ? "captura.png" : "archivo") }
        : { ...base, tipo: "plantilla", texto: e.vista, plantilla: { nombre: e.nombre, idioma: e.idioma, valores: e.valores } };
  poner(clave, [...(cola.get(clave) ?? VACIA), s]);
  void procesar(clave);
}

async function mandar(s: Salida): Promise<{ error?: string; necesitaPlantilla?: boolean; detalle?: string }> {
  const caida = () => ({ error: "No se pudo comunicar con el servidor." });
  if (s.tipo === "texto") {
    // El tiempo de punta a punta y el que dice el servidor, en la consola del navegador (23 dic 2026): la diferencia es la red.
    const inicio = performance.now();
    const r = await enviarTextoChat(s.destino, s.texto, s.uid).catch(caida);
    console.info("[envio] texto", { totalMs: Math.round(performance.now() - inicio), servidor: "tiempos" in r ? r.tiempos : undefined });
    return r;
  }
  if (s.tipo === "plantilla" && s.plantilla) return enviarPlantillaChat(s.destino, s.plantilla, s.uid).catch(caida);
  const archivo = s.archivo;
  if (!archivo) return { error: "El archivo ya no está disponible: vuelve a elegirlo." };
  const nombre = s.nombreArchivo ?? "archivo";
  const permiso = await prepararAdjuntoChat(s.destino, nombre, archivo.size).catch(() => ({ error: "No se pudo comunicar con el servidor." }));
  if ("error" in permiso) return { error: permiso.error };
  const { error: errorSubida } = await supabase.storage.from("whatsapp-importados").uploadToSignedUrl(permiso.ruta, permiso.token, archivo, { contentType: tipoParaGuardar(archivo) });
  if (errorSubida) return { error: "No se pudo comunicar con el servidor: el archivo no subió." };
  return enviarAdjuntoChat(s.destino, permiso.ruta, nombre, s.texto, s.uid).catch(caida);
}

async function yaSalio(s: Salida): Promise<boolean> {
  const chat = await leerDelServidor("chat", s.destino).catch(() => null);
  return !!chat && chat.estado === "ok" && yaSalioElMensaje(chat.mensajes, s.texto, s.creado - 5_000);
}

/** Manda lo que hay en la cola del chat, uno por uno y en orden; se detiene en lo que falló o espera su reintento. */
async function procesar(clave: string): Promise<void> {
  if (corriendo.has(clave)) return;
  corriendo.add(clave);
  try {
    for (;;) {
      const s = (cola.get(clave) ?? VACIA).find((x) => x.estado !== "enviado");
      if (!s || s.estado === "fallido" || s.estado === "esperando") return;
      // Antes del primer intento se mira si este mensaje va a chocar con el límite de iComfly (el cliente no ha respondido los últimos mensajes): en vez de fallar, espera su turno y sale solo.
      if (!s.previsto && s.intentos === 0) {
        const falta = esperaPrevista(conversaciones.get(clave)?.mensajes ?? [], Date.now(), reglas, enviadosAqui.get(clave) ?? []);
        if (falta > 0) {
          cambiar(clave, s.id, { estado: "esperando", previsto: true, esperaHasta: Date.now() + falta * 1000, motivoEspera: "racha", razon: razonDeEspera("racha", reglas), error: undefined, detalle: undefined });
          programar(clave, s.id, falta);
          return;
        }
        cambiar(clave, s.id, { previsto: true });
      }
      // Antes de reintentar un texto se mira si ya había salido (la respuesta pudo perderse en el camino): mandarlo dos veces es peor que esperar.
      const r = s.tipo === "texto" && s.intentos > 0 && (await yaSalio(s)) ? {} : await mandar(s);
      if (!r.error) {
        cambiar(clave, s.id, { estado: "enviado", enviadoEn: Date.now(), error: undefined, detalle: undefined, esperaHasta: undefined, razon: undefined });
        enviadosAqui.set(clave, [...(enviadosAqui.get(clave) ?? []), Date.now()].slice(-20));
        alSalir.get(clave)?.forEach((f) => f());
        // Si antes había fallado, el servidor ya lo tenía guardado: se vuelve a leer para que deje de verse como pendiente.
        if (s.huboFallo) setTimeout(leerSalidasPendientes, 3_000);
        setTimeout(() => sacar(clave, s.id), QUITAR_ENVIADO_MS);
        continue;
      }
      // Lo que iComfly dice del límite se aprende: la próxima vez se espera de antemano.
      reglas = aprenderReglasDeLimite(reglas, r.error);
      const d = decidirTrasError(r.error, !!r.necesitaPlantilla, s.intentos, s.esperasDeLimite);
      if (d.accion === "fallar") {
        cambiar(clave, s.id, { estado: "fallido", huboFallo: true, error: r.error, detalle: r.detalle, necesitaPlantilla: r.necesitaPlantilla, esperaHasta: undefined, razon: undefined });
        // Avisa en pantalla, esté donde esté la asesora (23 dic 2026).
        avisarFalloSalida({ tipo: s.tipo, cliente: s.cliente ?? null, motivo: motivoCortoDeFallo(r.error) });
        // El servidor lo guardó al fallar y lo sigue reintentando: se lee la lista para que el resto del equipo lo vea marcado.
        setTimeout(leerSalidasPendientes, 3_000);
        return;
      }
      const motivoEspera: MotivoDeEspera = d.porLimite ? "limite" : "falla";
      cambiar(clave, s.id, {
        estado: "esperando",
        huboFallo: true,
        error: r.error,
        detalle: r.detalle,
        intentos: d.porLimite ? s.intentos : s.intentos + 1,
        esperasDeLimite: d.porLimite ? s.esperasDeLimite + 1 : s.esperasDeLimite,
        esperaHasta: Date.now() + d.segundos * 1000,
        motivoEspera,
        razon: razonDeEspera(motivoEspera, reglas, r.error),
      });
      programar(clave, s.id, d.segundos);
      return;
    }
  } finally {
    corriendo.delete(clave);
  }
}

/** Reintenta ahora un envío que falló o que esperaba su turno. */
export function reintentarSalida(clave: string, id: number): void {
  clearTimeout(reintentos.get(clave));
  cambiar(clave, id, { estado: "enviando", intentos: 0, esperasDeLimite: 0, previsto: true, esperaHasta: undefined, razon: undefined, error: undefined, detalle: undefined, necesitaPlantilla: undefined });
  void procesar(clave);
}

/** Quita un envío de la cola (el que falló o el que esperaba) y sigue con lo que venga detrás. */
export function quitarSalida(clave: string, id: number): void {
  clearTimeout(reintentos.get(clave));
  // Si la persona lo quita (o lo edita para mandarlo distinto), el servidor deja de reintentar el de antes.
  const quitada = (cola.get(clave) ?? VACIA).find((x) => x.id === id);
  if (quitada && quitada.estado !== "enviado" && (quitada.tipo === "texto" || quitada.huboFallo || quitada.intentos > 0)) {
    avisarAlServidor({ op: "descartar", clave: quitada.uid });
    setTimeout(leerSalidasPendientes, 2_500);
  }
  sacar(clave, id);
  void procesar(clave);
}

/** Quita de la vista lo ya enviado cuando el mensaje real ya aparece en la conversación. */
export function limpiarEnviadas(clave: string, mensajes: MensajeChat[]): void {
  const lista = cola.get(clave) ?? VACIA;
  const quitar = lista.filter((s) => s.estado === "enviado" && s.tipo === "texto" && yaSalioElMensaje(mensajes, s.texto, (s.creado ?? 0) - 5_000));
  if (quitar.length) poner(clave, lista.filter((s) => !quitar.includes(s)));
}
