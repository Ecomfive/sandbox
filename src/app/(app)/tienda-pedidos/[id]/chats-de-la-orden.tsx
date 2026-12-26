"use client";

import { useState, useTransition, type ReactNode } from "react";
import { ChatTienda } from "@/components/tienda/chat-tienda";
import { useRefrescarLista } from "@/components/tienda/refresco-lista";
import { BotonLlamarSiHay } from "@/components/tienda/llamadas-pedido";
import { Button } from "@/components/ui/button";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useCodigoPais } from "@/components/pais-contexto";
import { formatearTelefono, telefonoDeTexto } from "@/lib/tienda/telefono-visible";
import type { OtroChatDelPedido } from "../chat-actions";
import { quitarChatDelPedido, volverAPonerChatDelPedido } from "../chat-actions";
import { cambiarTelefonoPedido, editarTelefonoPedido } from "../gestion-actions";
import { useRecargarFicha } from "./recargar-ficha";

/**
 * El chat del pedido y, cuando el cliente escribió desde otro número nombrando este pedido, ese otro: se cambia entre los dos arriba (3 dic 2026, pedido de
 * Jhokser). `chatInicial`: la conversación desde la que se llegó, si no es la del teléfono del pedido.
 *
 * Arriba del chat se ve el número completo de ese chat (17 dic 2026, pedido de Jhokser) y se puede corregir: en el chat del pedido, «Cambiar» (en Shopify y en el sistema); en el de
 * otro número, «Usar este número en el pedido» (el teléfono de antes sigue en «Cliente y dirección») o «No es de este pedido». Si los dos números son buenos no hay que hacer nada: los dos chats siguen.
 *
 * Un chat que una asesora quitó de arriba vuelve a salir, con el número de mensajes por responder, si el cliente escribe de nuevo o si se abre el pedido desde ese chat; ahí mismo se puede
 * «Volver a ponerlo arriba» (22 dic 2026, pedido de Jhokser). Los chats los carga la ficha (`useChatsDelPedido`): son los mismos de la lista de números de «Cliente y dirección».
 */
export function ChatsDeLaOrden({
  ordenId,
  nombre,
  telefono,
  puedeEscribir,
  respaldo,
  chatInicial = null,
  chats,
  recargarChats,
  abrir = null,
}: {
  ordenId: string;
  nombre: string | null;
  /** El teléfono del pedido, como lo tiene el sistema. */
  telefono: string | null;
  puedeEscribir: boolean;
  respaldo: ReactNode;
  chatInicial?: number | null;
  /** Todos los números del pedido (`useChatsDelPedido`). */
  chats: OtroChatDelPedido[];
  recargarChats: () => Promise<unknown>;
  /** Un número pulsado en «Cliente y dirección»: se abre su chat aunque esté quitado de arriba. */
  abrir?: { conversacion: number; vez: number } | null;
}) {
  const refrescarLista = useRefrescarLista();
  const recargarFicha = useRecargarFicha();
  const { mostrarToast } = useToast();
  const codigoPais = useCodigoPais();
  // Los que salen como botón arriba: los que nadie quitó y los quitados que tienen algo nuevo (o desde los que se abrió el pedido).
  const otros = chats.filter((x) => x.conversacion !== null && (x.arriba || x.conversacion === abrir?.conversacion));
  // null = el chat del teléfono del pedido.
  const [elegido, setElegido] = useState<number | null>(null);
  const [inicialAplicado, setInicialAplicado] = useState(false);
  // El chat desde el que se llegó se muestra en cuanto se sabe cuáles hay.
  if (!inicialAplicado && chatInicial !== null && otros.some((x) => x.conversacion === chatInicial)) {
    setInicialAplicado(true);
    setElegido(chatInicial);
  }
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState("");
  const [confirmando, setConfirmando] = useState<"usar" | "quitar" | null>(null);
  const [aperturaVista, setAperturaVista] = useState(0);
  // Cada vez que se pulsa un número de «Cliente y dirección», su chat pasa a verse aquí.
  if (abrir && abrir.vez !== aperturaVista) {
    setAperturaVista(abrir.vez);
    setElegido(abrir.conversacion);
    setConfirmando(null);
  }
  const [ocupado, empezar] = useTransition();
  // Lo que se acaba de guardar, mientras la ficha vuelve a leer el pedido.
  const [guardado, setGuardado] = useState<string | null>(null);

  const otro = otros.find((x) => x.conversacion === elegido) ?? null;
  const telefonoPedido = guardado ?? telefonoDeTexto(telefono, codigoPais);
  const boton = (activo: boolean) =>
    `min-h-8 cursor-pointer rounded-md border px-2.5 text-xs font-medium ${anilloFoco} ${activo ? "border-foreground bg-foreground text-background" : "border-border-control bg-card hover:bg-muted"}`;

  const alTerminar = (r: { ok: true; texto: string } | { error: string }, nuevo: string | null) => {
    if ("error" in r) {
      mostrarToast(r.error, "destructive");
      return;
    }
    mostrarToast(r.texto);
    if (nuevo) setGuardado(nuevo);
    setEditando(false);
    setConfirmando(null);
    setElegido(null);
    void recargarChats();
    void recargarFicha?.();
    refrescarLista();
  };

  const guardarEdicion = () => {
    const nuevo = telefonoDeTexto(texto, codigoPais);
    if (!nuevo) {
      mostrarToast("El teléfono no es válido: escríbelo completo, por ejemplo 6464-1958 o +507 6464 1958.", "destructive");
      return;
    }
    empezar(async () => alTerminar(await editarTelefonoPedido(ordenId, texto).catch(() => ({ error: "No se pudo cambiar el teléfono." })), nuevo));
  };
  const usarEsteNumero = () => {
    if (!otro || otro.conversacion === null) return;
    const conversacion = otro.conversacion;
    empezar(async () => alTerminar(await cambiarTelefonoPedido(ordenId, conversacion).catch(() => ({ error: "No se pudo cambiar el teléfono." })), otro.telefono));
  };
  const volverAPonerlo = () => {
    if (!otro || otro.conversacion === null) return;
    const conversacion = otro.conversacion;
    empezar(async () => {
      const r = await volverAPonerChatDelPedido(ordenId, conversacion).catch(() => ({ error: "No se pudo volver a poner el chat." }) as const);
      if ("error" in r) {
        mostrarToast(r.error, "destructive");
        return;
      }
      mostrarToast("El chat volvió a salir arriba del pedido.");
      await recargarChats();
      void recargarFicha?.();
      refrescarLista();
    });
  };
  const quitarEsteChat = () => {
    if (!otro || otro.conversacion === null) return;
    const conversacion = otro.conversacion;
    empezar(async () => {
      const r = await quitarChatDelPedido(ordenId, conversacion).catch(() => ({ error: "No se pudo quitar el chat." }) as const);
      alTerminar("error" in r ? r : { ok: true, texto: "Ese chat ya no sale en este pedido." }, null);
    });
  };

  return (
    <>
      {otros.length > 0 && (
        <div role="group" aria-label="Chats de este pedido" className="flex flex-wrap items-center gap-1.5 border-b border-border px-3 py-2">
          <button type="button" aria-pressed={!otro} onClick={() => setElegido(null)} className={boton(!otro)}>
            Número del pedido
          </button>
          {otros.map((x) => (
            <button key={x.conversacion} type="button" aria-pressed={otro?.conversacion === x.conversacion} onClick={() => setElegido(x.conversacion)} className={boton(otro?.conversacion === x.conversacion)}>
              Otro número{x.cola ? ` ····${x.cola}` : ""}
              {x.pendientes > 0 && (
                <span className="ml-1.5 inline-flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] leading-4 font-bold text-background">
                  {x.pendientes}
                  <span className="sr-only"> {x.pendientes === 1 ? "mensaje sin responder" : "mensajes sin responder"}</span>
                </span>
              )}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-col gap-1.5 border-b border-border px-3 py-2 text-xs">
        {otro ? (
          <>
            <p className="m-0 flex flex-wrap items-center gap-x-2">
              <span className="text-muted-foreground">Chat del número</span>
              <span className="font-semibold tabular-nums text-foreground">{otro.telefono ? formatearTelefono(otro.telefono) : `····${otro.cola ?? "—"}`}</span>
              {telefonoPedido && <span className="text-muted-foreground">· el pedido tiene {formatearTelefono(telefonoPedido)}</span>}
            </p>
            {otro.descartado && (
              <p className="m-0 text-foreground">
                Este chat estaba quitado de arriba del pedido{otro.pendientes > 0 ? ", pero el cliente escribió de nuevo." : "."} Si no lo vuelves a poner, solo sale cuando el cliente escriba.
              </p>
            )}
            {puedeEscribir &&
              (confirmando ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-foreground">
                    {confirmando === "usar" ? "Se cambia el teléfono del pedido en Shopify y en el sistema. El número de antes sigue en «Cliente y dirección»." : "Este chat deja de salir arriba en este pedido (no cambia nada más). Si el cliente vuelve a escribir desde ahí, vuelve a salir."}
                  </span>
                  <Button type="button" onClick={confirmando === "usar" ? usarEsteNumero : quitarEsteChat} disabled={ocupado} className="h-8 px-3 text-xs">
                    {ocupado ? "Guardando…" : "Sí, hacerlo"}
                  </Button>
                  <Button type="button" variant="secondary" onClick={() => setConfirmando(null)} disabled={ocupado} className="h-8 px-3 text-xs">
                    No
                  </Button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  {otro.descartado && (
                    <Button type="button" onClick={volverAPonerlo} disabled={ocupado} className="h-8 px-3 text-xs">
                      {ocupado ? "Guardando…" : "Volver a ponerlo arriba"}
                    </Button>
                  )}
                  {otro.telefono && (
                    <Button type="button" variant={otro.descartado ? "secondary" : "primary"} onClick={() => setConfirmando("usar")} disabled={ocupado} className="h-8 px-3 text-xs">
                      Usar este número en el pedido
                    </Button>
                  )}
                  {!otro.descartado && (
                    <Button type="button" variant="secondary" onClick={() => setConfirmando("quitar")} disabled={ocupado} className="h-8 px-3 text-xs">
                      No es de este pedido
                    </Button>
                  )}
                  <span className="text-muted-foreground">Si los dos números son buenos, déjalos: los dos chats siguen.</span>
                </div>
              ))}
          </>
        ) : editando ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2">
              <span className="text-muted-foreground">Teléfono del pedido</span>
              <input
                type="tel"
                inputMode="tel"
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && guardarEdicion()}
                placeholder="Ej: 6464-1958"
                autoFocus
                className={`${fieldClassSm} min-h-8 w-44`}
              />
            </label>
            <Button type="button" onClick={guardarEdicion} disabled={ocupado} className="h-8 px-3 text-xs">
              {ocupado ? "Guardando en Shopify…" : "Guardar en Shopify"}
            </Button>
            <Button type="button" variant="secondary" onClick={() => setEditando(false)} disabled={ocupado} className="h-8 px-3 text-xs">
              Cancelar
            </Button>
          </div>
        ) : (
          <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-muted-foreground">Teléfono del pedido</span>
            <span className="font-semibold tabular-nums text-foreground">{telefonoPedido ? formatearTelefono(telefonoPedido) : "sin teléfono"}</span>
            {telefonoPedido && <BotonLlamarSiHay ordenId={ordenId} codigoPais={codigoPais} />}
            {puedeEscribir && (
              <button
                type="button"
                onClick={() => {
                  setTexto(telefonoPedido ? formatearTelefono(telefonoPedido) : "");
                  setEditando(true);
                }}
                className={`cursor-pointer rounded px-1.5 py-0.5 font-medium text-primario hover:bg-muted ${anilloFoco}`}
              >
                Cambiar
              </button>
            )}
          </p>
        )}
      </div>
      <div className="min-h-0 flex-1">
        {otro ? (
          <ChatTienda key={otro.conversacion} destino={{ tienda: otro.tiendaId, conversacion: otro.conversacion! }} nombreCliente={nombre} puedeEscribir={puedeEscribir} />
        ) : (
          <ChatTienda key="pedido" destino={{ pedido: ordenId }} nombreCliente={nombre} puedeEscribir={puedeEscribir} respaldo={respaldo} />
        )}
      </div>
    </>
  );
}
