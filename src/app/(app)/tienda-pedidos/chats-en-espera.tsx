"use client";

import { useState } from "react";
import { ChatTienda } from "@/components/tienda/chat-tienda";
import { Badge } from "@/components/ui/badge";
import { FechaHora } from "@/components/ui/fecha-hora";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { Ventana } from "@/components/ui/ventana";
import { textoEspera, urgenciaDeEspera, type ChatPorAtender } from "@/lib/tienda/por-atender";
import { textoDeOrigen } from "@/lib/tienda/origen-marca";
import { marcarChatTienda } from "./chat-actions";
import { leerDelServidor } from "@/lib/lecturas/leer";
import { FichaPedido } from "./ficha-pedido";

// La lista de conversaciones de WhatsApp que esperan a una persona. La usan «Por atender» y el filtro «WhatsApp sin responder» de Pedidos y de Confirmación.

const PUNTO = { urgente: "bg-destructive", atencion: "bg-warning", normal: "bg-muted-foreground" } as const;

const boton = `min-h-9 cursor-pointer rounded-md border border-border-control bg-card px-3 text-sm font-medium text-foreground hover:bg-muted disabled:cursor-default disabled:opacity-50 ${anilloFoco}`;

const llaveDe = (c: ChatPorAtender) => `${c.tiendaId}:${c.conversacion}`;

function Fila({
  c,
  conTienda,
  abrir,
  buscando,
  leido,
  marcando,
  marcar,
}: {
  c: ChatPorAtender;
  conTienda: boolean;
  abrir: () => void;
  buscando: boolean;
  /** Se acaba de marcar como leído: queda a la vista para poder deshacerlo. */
  leido: boolean;
  marcando: boolean;
  /** null = esta persona no puede marcar. */
  marcar: ((leido: boolean) => void) | null;
}) {
  const urgencia = urgenciaDeEspera(c.minutos);
  return (
    <li className={`flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3 sm:flex-nowrap ${leido ? "bg-muted/40" : ""}`}>
      <div className="flex w-28 shrink-0 items-center gap-2 pt-0.5">
        <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${PUNTO[urgencia]}`} />
        {c.leidoPor && !leido ? (
          <span className="text-xs text-muted-foreground">Sin responder</span>
        ) : leido && c.leidoPor ? (
          <span className="text-xs text-muted-foreground">Leído</span>
        ) : c.minutos !== null ? (
          <span className="text-sm font-semibold tabular-nums">
            {textoEspera(c.minutos)}
            <span className="sr-only"> esperando respuesta{urgencia === "urgente" ? " (más de un día)" : ""}</span>
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">{c.cuenta > 0 || c.ultimoDe === "cliente" ? "Sin responder" : c.ultimoDe === "ia" ? "Respondió la IA" : c.comprobado ? "Respondido" : "Sin comprobar"}</span>
        )}
      </div>
      <div className="min-w-0 flex-1 basis-52">
        <p className="m-0 flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">{c.nombre || "Sin nombre"}</span>
          {leido ? (
            <Badge tone="neutral">{c.leidoPor ? `Leído · ${c.leidoPor}${c.leidoDesde ? ` · ${textoDeOrigen(c.leidoDesde)}` : ""}` : "Marcado como leído"}</Badge>
          ) : c.cuenta > 0 && (
            <span className="min-w-5 rounded-full bg-destructive px-1.5 text-center text-xs leading-5 font-bold text-white tabular-nums">
              {c.cuenta > 99 ? "99+" : c.cuenta}
              <span className="sr-only"> {c.cuenta === 1 ? "mensaje sin responder" : "mensajes sin responder"}</span>
            </span>
          )}
          {conTienda && <Badge tone="neutral">{c.tienda}</Badge>}
          {c.sinPedido && <Badge tone="warning">Sin pedido</Badge>}
          {c.pideHumano && <Badge tone="destructive">Pide una persona</Badge>}
          {c.iaApagada && <Badge tone="warning">IA apagada</Badge>}
          {c.botApagado && <Badge tone="warning">Bot desactivado</Badge>}
          {c.noLeidoPor && !leido && <Badge tone="warning">No leído · {c.noLeidoPor}{c.noLeidoDesde ? ` · ${textoDeOrigen(c.noLeidoDesde)}` : ""}</Badge>}
          {c.noLlego && <Badge tone="destructive">La respuesta no llegó</Badge>}
        </p>
        {c.ultimo && <p className="m-0 mt-0.5 line-clamp-2 break-words text-sm text-muted-foreground">{c.ultimo}</p>}
        <p className="m-0 mt-0.5 text-xs text-muted-foreground">
          {c.desde && (
            <>
              Último mensaje: <FechaHora iso={c.desde} />
            </>
          )}
          {c.ultimoDe && (
            <>
              {c.desde && " · "}
              {c.ultimoDe === "cliente" ? "Escribió el cliente" : c.ultimoDe === "ia" ? "Respondió la IA" : "Respondió el equipo"}
            </>
          )}
          {c.botApagado && c.apagadoPor && (
            <>
              {c.desde && " · "}
              Lo desactivó {c.apagadoPor}
              {c.apagadoEn && (
                <>
                  {" "}
                  el <FechaHora iso={c.apagadoEn} />
                </>
              )}
            </>
          )}
        </p>
        {c.noLlego && <p className="m-0 mt-0.5 break-words text-xs text-destructive">{c.noLlego}</p>}
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {marcar && (
          <button type="button" onClick={() => marcar(!leido)} disabled={marcando} aria-busy={marcando} className={boton}>
            {marcando ? "Guardando…" : leido ? "Marcar como no leído" : "Marcar como leído"}
            <span className="sr-only"> el chat de {c.nombre || "este cliente"}</span>
          </button>
        )}
        <button type="button" onClick={abrir} disabled={buscando} aria-busy={buscando} className={boton}>
          {buscando ? "Abriendo…" : "Abrir chat"}
          <span className="sr-only"> de {c.nombre || "este cliente"}</span>
        </button>
      </div>
    </li>
  );
}

/**
 * La lista y lo que se abre desde ella: la ficha del pedido del cliente con su chat a un lado o, sin pedido, el chat suelto. Al cerrar (o al abrir otra
 * cosa) se avisa para volver a leer. `alAbierto` dice si hay algo abierto, para no recargar mientras tanto.
 */
export function ChatsEnEspera({
  chats,
  etiqueta,
  vacio,
  variasTiendas,
  puedeEscribir,
  alCerrar,
  alAbierto,
}: {
  chats: ChatPorAtender[];
  etiqueta: string;
  vacio: string;
  variasTiendas: boolean;
  puedeEscribir: boolean;
  alCerrar: () => void;
  alAbierto?: (abierto: boolean) => void;
}) {
  // Chat suelto (sin pedido) o ficha del pedido del cliente con su chat a un lado (2 dic 2026, pedido de Jhokser).
  const [abierto, setAbierto] = useState<ChatPorAtender | null>(null);
  const [buscando, setBuscando] = useState<string | null>(null);
  const [ficha, setFicha] = useState<{ id: string; ids: string[]; conversacion: number } | null>(null);
  const { mostrarToast } = useToast();
  // Lo que se marcó aquí manda sobre lo que se leyó: la fila sigue a la vista, con el botón contrario, hasta la próxima lectura.
  const [marcados, setMarcados] = useState<Map<string, boolean>>(new Map());
  const estaLeido = (c: ChatPorAtender) => marcados.get(llaveDe(c)) ?? !!c.leidoPor;
  const [marcando, setMarcando] = useState<string | null>(null);
  async function marcar(c: ChatPorAtender, leido: boolean) {
    const llave = llaveDe(c);
    setMarcando(llave);
    const r = await marcarChatTienda({ tienda: c.tiendaId, conversacion: c.conversacion }, leido, c.nombre, null, "lista").catch(() => ({ error: "No se pudo comunicar con el servidor." }));
    setMarcando(null);
    if (r.error) return mostrarToast(r.error, "destructive");
    setMarcados((x) => new Map(x).set(llave, leido));
  }
  async function abrirChat(c: ChatPorAtender) {
    if (buscando) return;
    setBuscando(llaveDe(c));
    alAbierto?.(true);
    const pedidos = await leerDelServidor("pedidosDeChat", c.tiendaId, c.conversacion, c.nombre).catch(() => []);
    setBuscando(null);
    if (pedidos.length) setFicha({ id: pedidos[0].id, ids: pedidos.map((p) => p.id), conversacion: c.conversacion });
    else setAbierto(c);
  }
  const cerrar = () => {
    setAbierto(null);
    setFicha(null);
    alAbierto?.(false);
    alCerrar();
  };
  return (
    <>
      {chats.length === 0 ? (
        <p className="m-0 rounded-[10px] border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">{vacio}</p>
      ) : (
        <ul role="list" aria-label={etiqueta} className="m-0 flex list-none flex-col divide-y divide-border rounded-[10px] border border-border bg-card p-0">
          {chats.map((c) => (
            <Fila
              key={llaveDe(c)}
              c={c}
              conTienda={variasTiendas}
              abrir={() => void abrirChat(c)}
              buscando={buscando === llaveDe(c)}
              leido={estaLeido(c)}
              marcando={marcando === llaveDe(c)}
              marcar={puedeEscribir ? (leido) => void marcar(c, leido) : null}
            />
          ))}
        </ul>
      )}

      <FichaPedido id={ficha?.id ?? null} orden={ficha?.ids ?? []} alCerrar={cerrar} alIr={(id) => setFicha((f) => (f ? { ...f, id } : f))} chatInicial={ficha?.conversacion ?? null} />

      <Ventana abierto={!!abierto} alCerrar={cerrar} titulo={abierto ? `${abierto.nombre || "Chat"} · ${abierto.tienda}` : "Chat"} lado="derecha" ancho="md">
        {abierto && <p className="m-0 border-b border-border px-4 py-2 text-xs text-muted-foreground">No se encontró un pedido de este cliente: solo se ve el chat.</p>}
        {abierto && (
          <div className="h-[75vh] min-h-96">
            <ChatTienda key={llaveDe(abierto)} destino={{ tienda: abierto.tiendaId, conversacion: abierto.conversacion }} nombreCliente={abierto.nombre || null} puedeEscribir={puedeEscribir} />
          </div>
        )}
      </Ventana>
    </>
  );
}
