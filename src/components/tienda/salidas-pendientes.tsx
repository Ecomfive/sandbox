"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { descartarSalidaPendiente, reintentarSalidaPendiente } from "@/app/(app)/tienda-pedidos/chat-actions";
import { usePuedeAbrir } from "@/components/modulos-contexto";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { conPausaAlVolver } from "@/lib/consulta-con-pausa";
import { leerDelServidor } from "@/lib/lecturas/leer";
import { textoDeSalidaPendiente, type SalidaPendienteVista } from "@/lib/tienda/salida-servidor";
import { textoDeError } from "@/lib/tienda/salida-chat";

/**
 * Los mensajes del chat que no salieron (31 dic 2026, pedido de Jhokser): el servidor los sigue reintentando solo y, mientras no salgan, se ven marcados para TODOS los que pueden ver esa
 * tienda (no solo para quien los escribió): en el pedido, en la lista de pedidos y en un aviso en cualquier pantalla, con «Reintentar ahora» y «Quitar» para quien puede escribir.
 * Se leen cada 45 segundos con la pestaña a la vista (una sola lectura para toda la página).
 */

const VACIA: SalidaPendienteVista[] = [];
let lista: SalidaPendienteVista[] = VACIA;
const oyentes = new Set<() => void>();
const EVENTO = "salidas-pendientes-leer";

function poner(nueva: SalidaPendienteVista[]) {
  // Sin cambios no se vuelve a dibujar nada.
  if (JSON.stringify(nueva) === JSON.stringify(lista)) return;
  lista = nueva.length ? nueva : VACIA;
  oyentes.forEach((f) => f());
}

/** Los mensajes sin enviar de las tiendas que la persona ve. */
export function useSalidasPendientes(): SalidaPendienteVista[] {
  return useSyncExternalStore(
    (f) => {
      oyentes.add(f);
      return () => void oyentes.delete(f);
    },
    () => lista,
    () => VACIA,
  );
}

/** Pide leerlas ya (después de reintentar o quitar uno, o cuando un envío acaba de fallar). */
export function leerSalidasPendientes(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENTO));
}

/** Lee la lista cada 45 s y cuando se pide. Se monta una vez en el layout; solo lee quien puede abrir Pedidos o Confirmación de tienda. */
export function VigilanteSalidasPendientes() {
  const enPedidos = usePuedeAbrir("tienda-pedidos");
  const enConfirmacion = usePuedeAbrir("tienda-confirmacion");
  const puede = enPedidos || enConfirmacion;
  useEffect(() => {
    if (!puede) return;
    const leer = () =>
      void leerDelServidor("salidasPendientes", [])
        .then(poner)
        .catch(() => undefined);
    const pausa = conPausaAlVolver(leer);
    pausa.ahora();
    const t = setInterval(pausa.ahora, 45_000);
    const volver = () => pausa.alVolver();
    document.addEventListener("visibilitychange", volver);
    window.addEventListener(EVENTO, leer);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", volver);
      window.removeEventListener(EVENTO, leer);
    };
  }, [puede]);
  return null;
}

const hace = (iso: string) => {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (min < 1) return "hace un momento";
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  return h < 24 ? `hace ${h} h` : `hace ${Math.round(h / 24)} d`;
};

/** Los botones de un mensaje sin enviar: reintentarlo ahora o quitarlo. */
export function AccionesDeSalida({ s, compacta = false }: { s: SalidaPendienteVista; compacta?: boolean }) {
  const { mostrarToast } = useToast();
  const [ocupada, setOcupada] = useState(false);
  const hacer = useCallback(
    async (accion: "reintentar" | "quitar") => {
      setOcupada(true);
      try {
        const r = await (accion === "reintentar" ? reintentarSalidaPendiente(s.clave) : descartarSalidaPendiente(s.clave));
        if (r.error) mostrarToast(r.error, "destructive");
        else mostrarToast(accion === "reintentar" ? "Se está reintentando el envío." : "Se quitó el mensaje sin enviar.");
      } catch {
        mostrarToast("No se pudo hacer. Si no puedes escribir en este chat, pídelo a quien sí.", "destructive");
      } finally {
        setOcupada(false);
        leerSalidasPendientes();
        // El envío corre por detrás: se vuelve a leer en unos segundos para ver cómo quedó.
        if (accion === "reintentar") setTimeout(leerSalidasPendientes, 8_000);
      }
    },
    [s.clave, mostrarToast],
  );
  const boton = `cursor-pointer rounded py-1 ${compacta ? "text-[11px]" : "text-xs"} font-medium whitespace-nowrap underline disabled:cursor-not-allowed disabled:opacity-60 ${anilloFoco}`;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3">
      <button type="button" onClick={() => void hacer("reintentar")} disabled={ocupada} className={boton}>
        Reintentar ahora
      </button>
      <button type="button" onClick={() => void hacer("quitar")} disabled={ocupada} className={boton}>
        Quitar
      </button>
    </span>
  );
}

/** El aviso de que hay mensajes por enviar, con el detalle de cada uno. `clase` cambia dónde se pone (en el chat, o fijo en la pantalla). */
function Detalle({ lista: items, abrir }: { lista: SalidaPendienteVista[]; abrir: boolean }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {items.map((s) => {
        const fallo = s.estado === "fallido";
        const href = s.pedidoId ? `/tienda-pedidos/${s.pedidoId}` : `/tienda-pedidos/confirmacion/por-atender?tienda=${s.tiendaId}`;
        return (
          <li key={s.id} className="flex flex-col gap-0.5 rounded-lg border border-border bg-background px-3 py-2 text-xs">
            <span className="flex items-center gap-1.5 font-semibold">
              <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${fallo ? "bg-destructive" : "bg-warning"}`} />
              {fallo ? "No salió: hay que verlo" : "Por enviar: se reintenta solo"}
              {s.cliente ? <span className="font-normal text-muted-foreground"> · {s.cliente}</span> : null}
            </span>
            <span className="break-words text-muted-foreground">
              «{s.texto}»{s.por ? ` · lo escribió ${s.por}` : ""} · {hace(s.creadoEn)}
              {s.intentos ? ` · ${s.intentos} ${s.intentos === 1 ? "intento" : "intentos"}` : ""}
            </span>
            {s.error && <span className={`break-words ${fallo ? "font-medium text-destructive" : "text-muted-foreground"}`}>{textoDeError(s.error)}</span>}
            <span className="mt-0.5 flex flex-wrap items-center gap-x-3">
              <AccionesDeSalida s={s} compacta />
              {abrir && (
                <Link href={href} className={`rounded py-1 text-[11px] font-medium underline ${anilloFoco}`}>
                  Abrir el chat
                </Link>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Un aviso fijo, en cualquier pantalla, mientras haya mensajes sin enviar de las tiendas de la persona: cerrado es una pastilla con el número; abierto, la lista con sus botones.
 * Lo ven todos los que pueden ver esa tienda, no solo quien escribió el mensaje.
 */
export function AvisoSalidasPendientes() {
  const salidas = useSalidasPendientes();
  const [abierto, setAbierto] = useState(false);
  if (!salidas.length) return null;
  const hayFallido = salidas.some((s) => s.estado === "fallido");
  return (
    <div className="fixed bottom-4 left-4 z-50 flex max-w-[calc(100vw-2rem)] flex-col items-start gap-2 pb-[env(safe-area-inset-bottom,0px)]">
      {abierto && (
        <section aria-label="Mensajes sin enviar" className="flex max-h-[70vh] w-96 max-w-full flex-col gap-2 overflow-y-auto rounded-xl border border-border bg-card p-3 shadow-lg">
          <h2 className="m-0 text-sm font-semibold">Mensajes al cliente sin enviar</h2>
          <p className="m-0 text-xs text-muted-foreground">El sistema los reintenta solo hasta por 24 horas. Cualquiera que escriba en esa tienda puede reintentarlos o quitarlos.</p>
          <Detalle lista={salidas} abrir />
        </section>
      )}
      <button
        type="button"
        aria-expanded={abierto}
        onClick={() => setAbierto((v) => !v)}
        className={`inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full border border-border bg-card px-3 text-xs font-semibold shadow-lg ${anilloFoco}`}
      >
        <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${hayFallido ? "bg-destructive" : "bg-warning"}`} />
        {salidas.length === 1 ? "1 mensaje sin enviar" : `${salidas.length} mensajes sin enviar`}
        <span className="sr-only">{salidas.map((s) => textoDeSalidaPendiente(s)).join(". ")}</span>
      </button>
    </div>
  );
}

/** Dentro del chat de un pedido o conversación: los mensajes sin enviar que no son de esta pestaña (los de esta se ven como burbuja). */
export function SalidasDelChat({ salidas }: { salidas: SalidaPendienteVista[] }) {
  if (!salidas.length) return null;
  return (
    <li className="m-0 list-none self-stretch rounded-xl border border-warning/40 bg-card px-3 py-2" aria-label="Mensajes sin enviar a este cliente">
      <p className="m-0 mb-1.5 text-xs font-semibold">Hay {salidas.length === 1 ? "un mensaje" : `${salidas.length} mensajes`} sin enviar a este cliente</p>
      <Detalle lista={salidas} abrir={false} />
    </li>
  );
}
