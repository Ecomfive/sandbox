"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { ChatTienda } from "@/components/tienda/chat-tienda";
import { Badge } from "@/components/ui/badge";
import { FechaHora } from "@/components/ui/fecha-hora";
import { anilloFoco } from "@/components/ui/field";
import { Ventana } from "@/components/ui/ventana";
import { FichaPedido } from "../../ficha-pedido";
import { pedidosDeChat } from "./actions";
import { textoEspera, urgenciaDeEspera, type ChatPorAtender } from "@/lib/tienda/por-atender";
import type { PorAtender } from "@/lib/tienda/por-atender-datos";

type Vista = "sinResponder" | "botApagado";

/** Cada cuánto se vuelve a leer solo, con la pestaña a la vista. */
const CADA_MS = 2 * 60_000;

const PUNTO = { urgente: "bg-destructive", atencion: "bg-warning", normal: "bg-muted-foreground" } as const;

const boton = `min-h-9 cursor-pointer rounded-md border border-border-control bg-card px-3 text-sm font-medium text-foreground hover:bg-muted disabled:cursor-default disabled:opacity-50 ${anilloFoco}`;

function Fila({ c, conTienda, abrir, buscando }: { c: ChatPorAtender; conTienda: boolean; abrir: () => void; buscando: boolean }) {
  const urgencia = urgenciaDeEspera(c.minutos);
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3 sm:flex-nowrap">
      <div className="flex w-28 shrink-0 items-center gap-2 pt-0.5">
        <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${PUNTO[urgencia]}`} />
        {c.minutos !== null ? (
          <span className="text-sm font-semibold tabular-nums">
            {textoEspera(c.minutos)}
            <span className="sr-only"> esperando respuesta{urgencia === "urgente" ? " (más de un día)" : ""}</span>
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">{c.comprobado ? "Respondido" : "Sin comprobar"}</span>
        )}
      </div>
      <div className="min-w-0 flex-1 basis-52">
        <p className="m-0 flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">{c.nombre || "Sin nombre"}</span>
          {conTienda && <Badge tone="neutral">{c.tienda}</Badge>}
          {c.botApagado && <Badge tone="warning">Bot desactivado</Badge>}
          {c.noLlego && <Badge tone="destructive">La respuesta no llegó</Badge>}
        </p>
        {c.ultimo && <p className="m-0 mt-0.5 line-clamp-2 break-words text-sm text-muted-foreground">{c.ultimo}</p>}
        <p className="m-0 mt-0.5 text-xs text-muted-foreground">
          {c.desde && (
            <>
              Último mensaje: <FechaHora iso={c.desde} />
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
      <button type="button" onClick={abrir} disabled={buscando} aria-busy={buscando} className={`${boton} shrink-0`}>
        {buscando ? "Abriendo…" : "Abrir chat"}
        <span className="sr-only"> de {c.nombre || "este cliente"}</span>
      </button>
    </li>
  );
}

export function PorAtenderLista({ datos, variasTiendas, puedeEscribir }: { datos: PorAtender; variasTiendas: boolean; puedeEscribir: boolean }) {
  const router = useRouter();
  const [vista, setVista] = useState<Vista>("sinResponder");
  // Chat suelto (sin pedido) o ficha del pedido del cliente con su chat a un lado (2 dic 2026, pedido de Jhokser).
  const [abierto, setAbierto] = useState<ChatPorAtender | null>(null);
  const [buscando, setBuscando] = useState<string | null>(null);
  const [ficha, setFicha] = useState<{ id: string; ids: string[] } | null>(null);
  const llaveDe = (c: ChatPorAtender) => `${c.tiendaId}:${c.conversacion}`;
  async function abrirChat(c: ChatPorAtender) {
    if (buscando) return;
    setBuscando(llaveDe(c));
    const pedidos = await pedidosDeChat(c.tiendaId, c.conversacion, c.nombre).catch(() => []);
    setBuscando(null);
    if (pedidos.length) setFicha({ id: pedidos[0].id, ids: pedidos.map((p) => p.id) });
    else setAbierto(c);
  }
  const [actualizando, empezar] = useTransition();
  const actualizar = () => empezar(() => router.refresh());
  // Se vuelve a leer solo mientras no haya un chat abierto.
  useEffect(() => {
    if (abierto || ficha || buscando) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, CADA_MS);
    return () => clearInterval(t);
  }, [abierto, ficha, buscando, router]);
  const chats = datos[vista];
  const vistas: { id: Vista; texto: string; n: number }[] = [
    { id: "sinResponder", texto: "Sin responder", n: datos.sinResponder.length },
    { id: "botApagado", texto: "Bot desactivado", n: datos.botApagado.length },
  ];
  return (
    <section aria-label="Chats por atender" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Lista" className="flex flex-wrap gap-2">
          {vistas.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={vista === v.id}
              onClick={() => setVista(v.id)}
              className={`inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm font-medium ${anilloFoco} ${vista === v.id ? "border-foreground bg-foreground text-background" : "border-border-control bg-card hover:bg-muted"}`}
            >
              {v.texto}
              <span className="tabular-nums">{v.n}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>
            Leído: <FechaHora iso={datos.leidoEn} />
          </span>
          <button type="button" onClick={actualizar} disabled={actualizando} className={boton}>
            {actualizando ? "Actualizando…" : "Actualizar"}
          </button>
        </div>
      </div>

      {datos.avisos.map((a) => (
        <p key={a} role="status" className="m-0 flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm">
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-warning" />
          {a}
        </p>
      ))}
      {vista === "sinResponder" && datos.totalSinResponder > datos.sinResponder.length && (
        <p className="m-0 text-xs text-muted-foreground">
          iComfly dice que hay {datos.totalSinResponder} sin responder y entrega {datos.sinResponder.length}.
        </p>
      )}
      {vista === "botApagado" && <p className="m-0 text-xs text-muted-foreground">Salen los que se desactivaron desde este sistema: iComfly no informa los que se apagan en su panel.</p>}

      {chats.length === 0 ? (
        <p className="m-0 rounded-[10px] border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          {vista === "sinResponder" ? "No hay chats esperando respuesta." : "No hay chats con el bot desactivado desde el sistema."}
        </p>
      ) : (
        <ul role="list" aria-label={vista === "sinResponder" ? "Chats sin responder" : "Chats con el bot desactivado"} className="m-0 flex list-none flex-col divide-y divide-border rounded-[10px] border border-border bg-card p-0">
          {chats.map((c) => (
            <Fila key={llaveDe(c)} c={c} conTienda={variasTiendas} abrir={() => void abrirChat(c)} buscando={buscando === llaveDe(c)} />
          ))}
        </ul>
      )}

      <FichaPedido
        id={ficha?.id ?? null}
        orden={ficha?.ids ?? []}
        alCerrar={() => {
          setFicha(null);
          actualizar();
        }}
        alIr={(id) => setFicha((f) => (f ? { ...f, id } : f))}
      />

      <Ventana
        abierto={!!abierto}
        alCerrar={() => {
          setAbierto(null);
          actualizar();
        }}
        titulo={abierto ? `${abierto.nombre || "Chat"} · ${abierto.tienda}` : "Chat"}
        lado="derecha"
        ancho="md"
      >
        {abierto && <p className="m-0 border-b border-border px-4 py-2 text-xs text-muted-foreground">No se encontró un pedido de este cliente: solo se ve el chat.</p>}
        {abierto && (
          <div className="h-[75vh] min-h-96">
            <ChatTienda key={`${abierto.tiendaId}:${abierto.conversacion}`} destino={{ tienda: abierto.tiendaId, conversacion: abierto.conversacion }} nombreCliente={abierto.nombre || null} puedeEscribir={puedeEscribir} />
          </div>
        )}
      </Ventana>
    </section>
  );
}
