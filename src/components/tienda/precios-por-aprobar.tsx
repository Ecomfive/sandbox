"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { preciosPorAprobar, responderPrecio, type PrecioPorAprobar } from "@/app/(app)/tienda-pedidos/precio-actions";
import { anilloFoco, fieldClass } from "@/components/ui/field";

const plata = (n: number) => `$${n.toFixed(2)}`;
const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("es-PA", { hour: "numeric", minute: "2-digit", timeZone: "America/Panama" }) : "");

/**
 * Pedidos de tienda › «El cliente muestra otro precio» (29 dic 2026, pedido de María José, Ficha A4): el delivery está en la puerta y el cliente muestra
 * otro precio con la captura del chat. Sale arriba, al momento (se pregunta cada 10 segundos; en rojo desde el 31 dic 2026), solo con lo de la tienda que se mira. Responder ahora.
 */
export function PreciosPorAprobar({ unidades }: { unidades: string[] }) {
  const [precios, setPrecios] = useState<PrecioPorAprobar[]>([]);
  const [puedeResponder, setPuedeResponder] = useState(false);
  const clave = unidades.join(",");
  const leer = useCallback(async () => {
    const r = await preciosPorAprobar(clave ? clave.split(",") : []).catch(() => null);
    if (r && !("error" in r)) {
      setPrecios(r.precios);
      setPuedeResponder(r.puedeResponder);
    }
  }, [clave]);
  useEffect(() => {
    const primera = setTimeout(() => void leer(), 0);
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void leer();
    }, 10_000);
    return () => {
      clearTimeout(primera);
      clearInterval(t);
    };
  }, [leer]);
  if (!precios.length) return null;
  return (
    <section aria-label="El cliente muestra otro precio" role="alert" className="flex flex-col gap-2 rounded-xl border-[3px] border-destructive bg-card p-3">
      <h2 className="m-0 rounded-lg bg-destructive px-3 py-2 text-lg font-bold text-white">
        {precios.length === 1 ? "Un cliente muestra otro precio" : `${precios.length} clientes muestran otro precio`}: responde ahora, el delivery está esperando
      </h2>
      {precios.map((p) => (
        <TarjetaPrecio key={p.itemId} p={p} puedeResponder={puedeResponder} alResponder={leer} />
      ))}
    </section>
  );
}

function TarjetaPrecio({ p, puedeResponder, alResponder }: { p: PrecioPorAprobar; puedeResponder: boolean; alResponder: () => Promise<void> }) {
  const [modo, setModo] = useState<null | "otro" | "no">(null);
  const [monto, setMonto] = useState("");
  const [motivo, setMotivo] = useState("");
  const [mensaje, setMensaje] = useState<{ tono: "ok" | "error"; texto: string } | null>(null);
  const [guardando, iniciar] = useTransition();
  const responder = (decision: "aprobar" | "otro" | "no") =>
    iniciar(async () => {
      setMensaje(null);
      const r = await responderPrecio(p.itemId, decision, monto, motivo);
      if ("error" in r) return setMensaje({ tono: "error", texto: r.error });
      setMensaje({ tono: "ok", texto: r.texto });
      await alResponder();
    });
  const boton = `min-h-9 rounded-md border border-border bg-card px-3 text-xs font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`;
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border px-3 py-2.5 text-[15px]">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <b>#{p.numero}</b>
        <span className="text-muted-foreground">{p.tienda}</span>
        <span>{p.delivery} está con el cliente</span>
        <span className="text-xs text-muted-foreground">desde las {hora(p.pedidoEn)}</span>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <span>
          En el sistema <b>{plata(p.original)}</b>
        </span>
        <span>
          El cliente dice <b className="text-lg text-destructive">{plata(p.cliente)}</b>
        </span>
        <span className="text-muted-foreground">Diferencia {plata(Math.round((p.original - p.cliente) * 100) / 100)}</span>
        {p.foto ? (
          <a href={p.foto} target="_blank" rel="noreferrer" className="font-medium text-primario underline">
            Ver la captura del chat
          </a>
        ) : (
          <span className="text-destructive">Sin la captura</span>
        )}
      </div>
      {puedeResponder && (
        <div className="flex flex-wrap items-end gap-2">
          <button type="button" disabled={guardando} onClick={() => responder("aprobar")} className={`boton-neon min-h-9 rounded-md px-3 text-xs font-medium text-white disabled:opacity-50 ${anilloFoco}`}>
            Aprobar {plata(p.cliente)}
          </button>
          <button type="button" disabled={guardando} onClick={() => setModo(modo === "otro" ? null : "otro")} className={boton}>
            Poner otro monto
          </button>
          <button type="button" disabled={guardando} onClick={() => setModo(modo === "no" ? null : "no")} className={boton}>
            No aprobar
          </button>
        </div>
      )}
      {modo && (
        <div className="flex flex-wrap items-end gap-2">
          {modo === "otro" && (
            <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
              Monto que se cobra
              <input value={monto} onChange={(e) => setMonto(e.target.value)} inputMode="decimal" placeholder="Ej. 37.00" className={`${fieldClass} w-32 font-normal`} />
            </label>
          )}
          <label className="flex flex-1 flex-col gap-1 text-xs font-semibold text-muted-foreground">
            {modo === "otro" ? "Motivo" : "Motivo (opcional)"}
            <input value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} className={`${fieldClass} font-normal`} />
          </label>
          <button type="button" disabled={guardando} onClick={() => responder(modo)} className={`boton-neon min-h-10 rounded-md px-4 text-sm font-medium text-white disabled:opacity-50 ${anilloFoco}`}>
            {modo === "otro" ? "Guardar monto" : "No aprobar"}
          </button>
        </div>
      )}
      {modo === "no" && <span className="text-xs text-muted-foreground">Al delivery le sale «Cobra {plata(p.original)}». Si el cliente no acepta, vuelve a bodega y va a Devoluciones.</span>}
      {mensaje && <p className={`m-0 text-xs ${mensaje.tono === "error" ? "text-destructive" : "text-primario"}`}>{mensaje.texto}</p>}
    </div>
  );
}
