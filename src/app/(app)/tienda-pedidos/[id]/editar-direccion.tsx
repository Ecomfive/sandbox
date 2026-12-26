"use client";

import { useState, useTransition } from "react";
import { useRefrescarLista } from "@/components/tienda/refresco-lista";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { InteligenciaIcon } from "@/lib/nav-icons";
import { editarDireccionPedido, ordenarDireccionPedido, type ResultadoOrdenarDireccion } from "../gestion-actions";
import { useRecargarFicha } from "./recargar-ficha";

/**
 * «Editar dirección» en Datos del cliente (26 nov 2026, aviso de atención al cliente: el bot todavía no entiende las direcciones enredadas que escribe
 * el cliente). La asesora corrige el corregimiento y la dirección exacta; se cambia en Shopify y, si entró, en el sistema, con su línea en la cronología.
 */
export function EditarDireccion({ ordenId, direccion, corregimiento }: { ordenId: string; direccion: string | null; corregimiento: string | null }) {
  const refrescarLista = useRefrescarLista();
  const { mostrarToast } = useToast();
  // La ficha lateral guarda el pedido en su estado: sin volver a leerlo, «Editar dirección» se abría con la dirección de antes y un segundo cambio
  // borraba lo que acababa de guardar (17 dic 2026, #2772 de Kenku: las señas se perdieron).
  const recargarFicha = useRecargarFicha();
  const [abierto, setAbierto] = useState(false);
  const [dir, setDir] = useState(direccion ?? "");
  const [corr, setCorr] = useState(corregimiento ?? "");
  const [errorGuardar, setErrorGuardar] = useState<string | null>(null);
  const [pendiente, start] = useTransition();

  const [ia, setIa] = useState<Extract<ResultadoOrdenarDireccion, { ok: true }> | null>(null);
  const [errorIa, setErrorIa] = useState<string | null>(null);
  const [ordenando, ordenar] = useTransition();

  function pedirOrden() {
    setErrorIa(null);
    setIa(null);
    ordenar(async () => {
      const r = await ordenarDireccionPedido(ordenId);
      if ("error" in r) setErrorIa(r.error);
      else setIa(r);
    });
  }

  /** «Usar dirección»: la propuesta de la IA se guarda como se guarda una a mano (Shopify primero). */
  function usar() {
    if (!ia) return;
    setErrorGuardar(null);
    start(async () => {
      const r = await editarDireccionPedido(ordenId, ia.propuesta.direccion, ia.propuesta.corregimiento || corregimiento || "");
      if ("error" in r) {
        setErrorGuardar(r.error);
        mostrarToast(r.error, "destructive");
        return;
      }
      mostrarToast(r.texto);
      setIa(null);
      if (recargarFicha) await recargarFicha();
      refrescarLista();
    });
  }

  if (!abierto)
    return (
      <div className="flex w-full flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setDir(direccion ?? "");
              setCorr(corregimiento ?? "");
              setErrorGuardar(null);
              setAbierto(true);
            }}
            className={`flex min-h-8 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-xs font-medium hover:bg-muted ${anilloFoco}`}
          >
            Editar dirección
          </button>
          <button
            type="button"
            onClick={pedirOrden}
            disabled={ordenando || pendiente}
            aria-busy={ordenando}
            className={`flex min-h-8 items-center gap-1.5 rounded-md border border-primario/40 bg-card px-2.5 text-xs font-semibold text-primario hover:bg-primario-suave disabled:opacity-50 ${anilloFoco}`}
          >
            <InteligenciaIcon className="h-3.5 w-3.5" aria-hidden="true" />
            {ordenando ? "Ordenando…" : ia ? "Ordenar otra vez" : "Ordenar con IA"}
          </button>
        </div>
        {errorIa && (
          <p role="alert" className="m-0 text-xs text-destructive">
            {errorIa}
          </p>
        )}
        {ia && (
          <div role="status" className="flex flex-col gap-2 rounded-lg border border-primario/30 bg-primario-suave p-3 text-sm">
            <p className="m-0 flex items-center gap-2 text-xs font-semibold">
              <InteligenciaIcon className="h-3.5 w-3.5 text-primario" aria-hidden="true" />
              Dirección ordenada para la guía
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${ia.propuesta.completa ? "bg-success-soft text-success" : "bg-warning-soft text-warning"}`}>{ia.propuesta.completa ? "Completa" : "Le falta algo"}</span>
            </p>
            {!ia.propuesta.completa && (
              <p className="m-0 text-xs">
                <b>Falta:</b> {ia.propuesta.falta.join(" · ")}. Pídeselo al cliente por el chat.
              </p>
            )}
            <dl className="m-0 flex flex-col gap-1 text-sm">
              <div className="flex flex-wrap gap-x-2">
                <dt className="text-xs text-muted-foreground">Corregimiento</dt>
                <dd className="m-0 font-medium">{ia.propuesta.corregimiento || <span className="font-normal text-muted-foreground">sin deducir</span>}</dd>
              </div>
              <div className="flex flex-wrap gap-x-2">
                <dt className="text-xs text-muted-foreground">Dirección</dt>
                <dd className="m-0 font-medium break-words">{ia.propuesta.direccion}</dd>
              </div>
            </dl>
            {ia.propuesta.nota && <p className="m-0 text-xs text-muted-foreground">{ia.propuesta.nota}</p>}
            <div className="flex flex-wrap items-center gap-2">
              {ia.cambia ? (
                <button type="button" onClick={usar} disabled={pendiente} aria-busy={pendiente} className={`min-h-8 rounded-md bg-primario px-3 text-xs font-semibold text-white disabled:opacity-50 ${anilloFoco}`}>
                  {pendiente ? "Guardando en Shopify…" : "Usar dirección"}
                </button>
              ) : (
                <span className="text-xs text-muted-foreground">Ya está así en el pedido: no hay nada que cambiar.</span>
              )}
              <button type="button" onClick={() => setIa(null)} disabled={pendiente} className={`min-h-8 rounded-md border border-border bg-card px-3 text-xs font-medium hover:bg-muted ${anilloFoco}`}>
                Descartar
              </button>
            </div>
          </div>
        )}
      </div>
    );

  function guardar(e: React.FormEvent) {
    e.preventDefault();
    setErrorGuardar(null);
    start(async () => {
      const r = await editarDireccionPedido(ordenId, dir, corr);
      if ("error" in r) {
        setErrorGuardar(r.error);
        mostrarToast(r.error, "destructive");
        return;
      }
      mostrarToast(r.texto);
      setAbierto(false);
      if (recargarFicha) await recargarFicha();
      refrescarLista();
    });
  }

  return (
    <form onSubmit={guardar} className="flex w-full flex-col gap-2 rounded-lg border border-primario/30 bg-primario-suave p-3">
      <label className="flex flex-col gap-1 text-xs font-medium">
        Corregimiento
        <input value={corr} onChange={(e) => setCorr(e.target.value)} maxLength={120} className={fieldClassSm} placeholder="Ej.: Bella Vista" />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium">
        Dirección exacta
        <textarea value={dir} onChange={(e) => setDir(e.target.value)} required minLength={5} maxLength={255} rows={2} className={`${fieldClassSm} h-auto py-1.5`} placeholder="Calle, casa o edificio, punto de referencia" />
      </label>
      <p className="m-0 text-xs text-muted-foreground">Se cambia en Shopify (así le sale a despacho en el ticket) y queda en la cronología del pedido.</p>
      {errorGuardar && (
        <p role="alert" className="m-0 rounded-md border border-destructive/30 bg-destructive-soft px-2.5 py-1.5 text-xs text-destructive">
          {errorGuardar}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={pendiente} aria-busy={pendiente} className={`rounded-md bg-primario px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50 ${anilloFoco}`}>
          {pendiente ? "Guardando…" : "Guardar en Shopify"}
        </button>
        <button type="button" disabled={pendiente} onClick={() => setAbierto(false)} className={`rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium hover:bg-muted ${anilloFoco}`}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
