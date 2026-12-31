"use client";

import { useCallback, useEffect, useState } from "react";
import { ChatTienda } from "@/components/tienda/chat-tienda";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { Ventana } from "@/components/ui/ventana";
import { leerDelServidor } from "@/lib/lecturas/leer";
import { useSalidasPendientes } from "@/components/tienda/salidas-pendientes";
import { textoDeSalidaPendiente, type SalidaPendienteVista } from "@/lib/tienda/salida-servidor";
import { WhatsAppLogo } from "@/lib/nav-icons";
import type { PedidoFila } from "@/lib/tienda/datos";
import type { ChatPorAtender } from "@/lib/tienda/por-atender";
import { marcarChatTienda, type DestinoChat } from "./chat-actions";
import { ChatsEnEspera } from "./chats-en-espera";
import type { FilasSinResponder } from "./sin-responder-actions";

// El numerito de WhatsApp y el filtro «WhatsApp sin responder» de Pedidos y de Confirmación (3 dic 2026, pedido de Jhokser): las mismas conversaciones en las
// dos pantallas, estén o no en la lista de pedidos que se está mirando.

const CADA_MS = 60_000;

export interface Pendientes {
  chats: ChatPorAtender[];
  /** Los marcados como leídos de los últimos días. */
  leidos: ChatPorAtender[];
  avisos: string[];
  puedeEscribir: boolean;
  /** Ya se leyó al menos una vez. */
  leido: boolean;
  /** Cuántos había la última vez, para mostrarlo mientras llega la lectura nueva. */
  antes?: number | null;
}

const NADA: Pendientes = { chats: [], leidos: [], avisos: [], puedeEscribir: false, leido: false };

/** «Ver también los leídos»: junta en «sin responder» los que alguien ya marcó, por si se marcó uno sin querer. */
export function CasillaLeidos({ marcada, n, alCambiar }: { marcada: boolean; n: number; alCambiar: (v: boolean) => void }) {
  return (
    <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 self-start text-sm">
      <input type="checkbox" checked={marcada} onChange={(e) => alCambiar(e.target.checked)} className="h-4 w-4 accent-[var(--primario)]" />
      Ver también los leídos <span className="tabular-nums text-muted-foreground">({n})</span>
    </label>
  );
}

/** Lo último que se leyó en esta pestaña (en memoria), para no empezar de cero al pasar de una pantalla a otra. */
const vistos = new Map<string, Pendientes>();
/** Para después de recargar la página se guarda en el equipo solo el número: nada de los chats ni de los clientes. */
const LLAVE_NUMERO = "whatsapp-sin-responder:";
const numeroGuardado = (clave: string): number | null => {
  try {
    const v = window.localStorage.getItem(LLAVE_NUMERO + clave);
    return v !== null && /^\d{1,5}$/.test(v) ? Number(v) : null;
  } catch {
    return null;
  }
};
const guardarNumero = (clave: string, n: number) => {
  try {
    window.localStorage.setItem(LLAVE_NUMERO + clave, String(n));
  } catch {
    // Sin almacenamiento: solo se pierde el número de antes.
  }
};

/** Las conversaciones sin responder de esas tiendas, cada minuto con la página a la vista. Vuelve a leer cuando cambia `senal` (al abrir o cerrar una ficha). */
export function usePendientesWhatsapp(tiendaIds: string[], senal: unknown): Pendientes & { recargar: () => void } {
  const clave = tiendaIds.join(",");
  const [datos, setDatos] = useState<Pendientes & { clave: string }>({ ...NADA, clave });
  const [vez, setVez] = useState(0);
  const recargar = useCallback(() => setVez((v) => v + 1), []);
  useEffect(() => {
    if (!clave) return;
    let vivo = true;
    let enseguida: ReturnType<typeof setTimeout> | undefined;
    let seguidas = 0;
    // `fresco`: después de que la persona hizo algo (marcar un chat, contestar) se lee sin usar lo compartido; las lecturas de cada minuto usan lo que el servidor ya calculó para otros.
    const leer = (fresco = false) =>
      void leerDelServidor("pendientesWhatsapp", clave.split(","), fresco)
        .then((r) => {
          const nuevo = { ...r, leido: true };
          vistos.set(clave, nuevo);
          guardarNumero(clave, r.chats.length);
          if (!vivo) return;
          setDatos({ ...nuevo, clave });
          // Quedaron chats por mirar: se vuelve a pedir en unos segundos, sin esperar el minuto.
          clearTimeout(enseguida);
          seguidas = r.faltan ? seguidas + 1 : 0;
          if (r.faltan && seguidas <= 3) enseguida = setTimeout(() => leer(), 8_000);
        })
        .catch(() => undefined);
    const primera = setTimeout(() => {
      // Mientras llega lo nuevo, lo último que se vio (o al menos el número).
      const visto = vistos.get(clave);
      setDatos((d) => (d.clave === clave && d.leido ? d : visto ? { ...visto, clave } : { ...NADA, antes: numeroGuardado(clave), clave }));
      leer(vez > 0);
    }, 0);
    const t = setInterval(() => document.visibilityState === "visible" && leer(), CADA_MS);
    return () => {
      vivo = false;
      clearTimeout(primera);
      clearTimeout(enseguida);
      clearInterval(t);
    };
  }, [clave, senal, vez]);
  // Al cambiar de tienda no se muestran las de la anterior.
  return { ...(datos.clave === clave ? datos : NADA), recargar };
}

export function BotonSinResponder({ activo, datos, alPulsar }: { activo: boolean; datos: Pendientes; alPulsar: () => void }) {
  const n = datos.chats.length;
  return (
    <button
      type="button"
      onClick={alPulsar}
      aria-pressed={activo}
      title="Las conversaciones de WhatsApp donde el cliente escribió y nadie le ha respondido"
      className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${anilloFoco} ${activo ? "border-primario bg-primario text-white" : "border-border bg-card text-foreground hover:bg-primario-suave"}`}
    >
      <WhatsAppLogo className="h-3 w-3" />
      WhatsApp sin responder
      <span className={`min-w-5 rounded-full px-1.5 text-center leading-4 font-bold tabular-nums ${n || (!datos.leido && datos.antes) ? "bg-destructive text-white" : "text-muted-foreground"} ${datos.leido ? "" : "animate-pulse motion-reduce:animate-none"}`}>
        {datos.leido ? n : (datos.antes ?? "…")}
      </span>
    </button>
  );
}

export function ListaSinResponder({ datos, variasTiendas, alCerrar }: { datos: Pendientes; variasTiendas: boolean; alCerrar: () => void }) {
  const [conLeidos, setConLeidos] = useState(false);
  const chats = conLeidos ? [...datos.chats, ...datos.leidos] : datos.chats;
  return (
    <section aria-label="Conversaciones sin responder" className="flex flex-col gap-3">
      <CasillaLeidos marcada={conLeidos} n={datos.leidos.length} alCambiar={setConLeidos} />
      {datos.avisos.map((a) => (
        <p key={a} role="status" className="m-0 flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm">
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-warning" />
          {a}
        </p>
      ))}
      {!datos.leido ? (
        <p role="status" className="m-0 rounded-[10px] border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          Leyendo los chats…
        </p>
      ) : (
        <ChatsEnEspera chats={chats} etiqueta="Chats sin responder" vacio="No hay chats esperando respuesta." variasTiendas={variasTiendas} puedeEscribir={datos.puedeEscribir} alCerrar={alCerrar} />
      )}
    </section>
  );
}

/** La celda de la tabla pide las opciones con este evento: la ventana vive fuera de la tabla. */
const EVENTO = "marcar-whatsapp-pedido";
type Elegido = { destino: DestinoChat; numero: string; cliente: string | null };

/** El logo de WhatsApp con cuántos mensajes están sin responder encima (el mismo en Pedidos, Devoluciones y Servientrega). */
export function LogoConCuenta({ n, salida = null }: { n: number; salida?: "pendiente" | "fallido" | null }) {
  return (
    <span aria-hidden="true" className="relative block">
      <WhatsAppLogo className="h-3.5 w-3.5" />
      {/* Un mensaje al cliente que no salió (31 dic 2026): ámbar si el sistema lo sigue reintentando, rojo si hay que verlo. */}
      {salida && <span className={`absolute -right-1.5 -bottom-1.5 h-2.5 w-2.5 rounded-full border border-card ${salida === "fallido" ? "bg-destructive" : "bg-warning"}`} />}
      {n > 0 && (
        <span className="absolute -top-2 -right-2 min-w-[15px] rounded-full bg-destructive px-1 text-center text-[9px] leading-[15px] font-bold text-white tabular-nums">
          {n > 99 ? "99+" : n}
        </span>
      )}
    </span>
  );
}

/**
 * El logo de WhatsApp de un pedido en la lista: dice cuántos mensajes están sin responder y, al pulsarlo, deja marcar ese chat como leído o no leído sin
 * abrir el pedido.
 */
export function LogoWhatsapp({ pedido, n }: { pedido: PedidoFila; n: number }) {
  const sinEnviar = useSalidasDeFila(pedido);
  const base = n ? `${n} ${n === 1 ? "mensaje sin responder" : "mensajes sin responder"} por WhatsApp` : "Tiene WhatsApp";
  const texto = sinEnviar.length ? `${base} · ${textoDeSalidaPendiente(sinEnviar[0], sinEnviar.length)}` : base;
  const logo = <LogoConCuenta n={n} salida={sinEnviar.length ? (sinEnviar.some((s) => s.estado === "fallido") ? "fallido" : "pendiente") : null} />;
  // En «sin responder» la fila trae su conversación (también las que no tienen pedido); si no, se busca por el pedido.
  const destino: DestinoChat | null = pedido.chat ? { tienda: pedido.tiendaId, conversacion: pedido.chat.conversacion } : pedido.productosLista ? { pedido: pedido.id } : null;
  if (!destino)
    return (
      <span role="img" aria-label={texto} title={texto} className="shrink-0">
        {logo}
      </span>
    );
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={`${texto}. Marcar como leído o no leído (${pedido.cliente ?? `pedido ${pedido.numero}`})`}
      title={`${texto} · marcar como leído o no leído`}
      onClick={() => window.dispatchEvent(new CustomEvent<Elegido>(EVENTO, { detail: { destino, numero: pedido.numero, cliente: pedido.chat?.nombre || pedido.cliente || null } }))}
      className={`relative -m-1.5 shrink-0 cursor-pointer rounded p-1.5 hover:bg-muted ${anilloFoco}`}
    >
      {logo}
    </button>
  );
}

/** Los mensajes sin enviar que corresponden a la fila de un pedido (o de una conversación). */
export function useSalidasDeFila(pedido: PedidoFila): SalidaPendienteVista[] {
  const todas = useSalidasPendientes();
  if (!todas.length) return todas;
  return todas.filter((s) => s.pedidoId === pedido.id || (!!pedido.chat && s.tiendaId === pedido.tiendaId && s.conversacion === pedido.chat.conversacion));
}

/** Para la fila que no lleva el logo de WhatsApp: si aun así tiene un mensaje sin enviar, se marca. */
export function MarcaSalidaPendiente({ pedido }: { pedido: PedidoFila }) {
  const sinEnviar = useSalidasDeFila(pedido);
  if (!sinEnviar.length) return null;
  const texto = textoDeSalidaPendiente(sinEnviar[0], sinEnviar.length);
  return (
    <span role="img" aria-label={texto} title={texto} className="shrink-0">
      <LogoConCuenta n={0} salida={sinEnviar.some((s) => s.estado === "fallido") ? "fallido" : "pendiente"} />
    </span>
  );
}

/** Las dos opciones del chat del pedido elegido en la tabla. Una por lista, fuera de la tabla. */
export function MarcarWhatsappLista({ alMarcar }: { alMarcar: () => void }) {
  const { mostrarToast } = useToast();
  const [elegido, setElegido] = useState<Elegido | null>(null);
  const [guardando, setGuardando] = useState(false);
  useEffect(() => {
    const abrir = (e: Event) => setElegido((e as CustomEvent<Elegido>).detail);
    window.addEventListener(EVENTO, abrir);
    return () => window.removeEventListener(EVENTO, abrir);
  }, []);
  if (!elegido) return null;
  async function marcar(leido: boolean) {
    if (!elegido) return;
    setGuardando(true);
    const r = await marcarChatTienda(elegido.destino, leido, elegido.cliente, null, "lista").catch(() => ({ error: "No se pudo comunicar con el servidor." }));
    setGuardando(false);
    if (r.error) return mostrarToast(r.error, "destructive");
    mostrarToast(leido ? "Marcado como leído." : "Marcado como no leído.");
    setElegido(null);
    alMarcar();
  }
  const boton = `min-h-10 cursor-pointer rounded-md border border-border-control bg-card px-3 text-sm font-medium hover:bg-muted disabled:cursor-default disabled:opacity-50 ${anilloFoco}`;
  return (
    <Ventana abierto alCerrar={() => setElegido(null)} titulo={`WhatsApp de ${elegido.cliente || `pedido ${elegido.numero}`}`} ancho="sm">
      <div className="flex flex-col gap-2 p-4" aria-busy={guardando}>
        <button type="button" disabled={guardando} onClick={() => void marcar(true)} className={boton}>
          Marcar como leído
        </button>
        <button type="button" disabled={guardando} onClick={() => void marcar(false)} className={boton}>
          Marcar como no leído
        </button>
      </div>
    </Ventana>
  );
}

/** Las conversaciones sin responder como filas de la lista de pedidos; solo se leen con el filtro encendido. Null mientras se lee la primera vez. */
export function useFilasSinResponder(tiendaIds: string[], activo: boolean, senal: string, conLeidos: boolean): FilasSinResponder | null {
  const clave = tiendaIds.join(",");
  const [datos, setDatos] = useState<{ clave: string; filas: FilasSinResponder } | null>(null);
  useEffect(() => {
    if (!activo || !clave) return;
    let vivo = true;
    const t = setTimeout(
      () =>
        void leerDelServidor("filasSinResponder", clave.split(","), conLeidos)
          .then((filas) => vivo && setDatos({ clave, filas }))
          .catch(() => vivo && setDatos({ clave, filas: { filas: [], mensajes: {}, avisos: ["No se pudo leer los chats. Vuelve a pulsar el botón."] } })),
      0,
    );
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [clave, activo, senal, conLeidos]);
  return datos?.clave === clave ? datos.filas : null;
}

/** El chat de una conversación que no tiene pedido. */
export function ChatSinPedido({ fila, puedeEscribir, alCerrar }: { fila: PedidoFila | null; puedeEscribir: boolean; alCerrar: () => void }) {
  return (
    <Ventana abierto={!!fila} alCerrar={alCerrar} titulo={fila ? (fila.cliente ?? "Chat") : "Chat"} lado="derecha" ancho="md">
      {fila?.chat && (
        <>
          <p className="m-0 border-b border-border px-4 py-2 text-xs text-muted-foreground">No se encontró un pedido de este cliente: solo se ve el chat.</p>
          <div className="h-[75vh] min-h-96">
            <ChatTienda key={fila.id} destino={{ tienda: fila.tiendaId, conversacion: fila.chat.conversacion }} nombreCliente={fila.chat.nombre || null} puedeEscribir={puedeEscribir} />
          </div>
        </>
      )}
    </Ventana>
  );
}
