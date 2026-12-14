"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { MAX_NOTA_SHOPIFY } from "@/lib/tienda/nota-shopify";
import { editarNotaPedido, leerNotaShopifyPedido } from "../gestion-actions";
import { useRecargarFicha } from "./recargar-ficha";

/**
 * «Editar nota de Shopify» en Datos del cliente (14 dic 2026, pedido de Jhokser): la nota del pedido en Shopify sale en el ticket de despacho y antes solo se
 * cambiaba en Shopify. Al abrir lee la nota de hoy (no la copia cortada del sistema); al guardar la cambia en Shopify y, si alguien la había cambiado mientras
 * tanto, avisa antes de pisarla. Sirve también en un pedido entregado o cancelado. Las notas del equipo son aparte.
 */
export function EditarNota({ ordenId }: { ordenId: string }) {
  const router = useRouter();
  const recargarFicha = useRecargarFicha();
  const { mostrarToast } = useToast();
  const [abierto, setAbierto] = useState(false);
  const [leyendo, setLeyendo] = useState(false);
  const [texto, setTexto] = useState("");
  /** La nota que la persona vio al abrir: con ella el servidor sabe si alguien la cambió en Shopify mientras tanto. */
  const [vista, setVista] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nueva, setNueva] = useState<string | null>(null);
  const [pendiente, start] = useTransition();

  async function abrir() {
    setAbierto(true);
    setError(null);
    setNueva(null);
    setLeyendo(true);
    const r = await leerNotaShopifyPedido(ordenId);
    setLeyendo(false);
    if ("error" in r) {
      setError(r.error);
      setVista(null);
      return;
    }
    setTexto(r.nota);
    setVista(r.nota);
  }

  function cerrar() {
    setAbierto(false);
    setError(null);
    setNueva(null);
  }

  function guardar(sinComprobar: boolean) {
    setError(null);
    start(async () => {
      const r = await editarNotaPedido(ordenId, texto, sinComprobar ? null : vista);
      if ("error" in r) {
        setError(r.error);
        mostrarToast(r.error, "destructive");
        return;
      }
      if ("cambio" in r) {
        setNueva(r.actual);
        return;
      }
      mostrarToast(r.texto);
      cerrar();
      if (recargarFicha) await recargarFicha();
      else router.refresh();
    });
  }

  if (!abierto)
    return (
      <button type="button" onClick={abrir} className={`flex min-h-8 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-xs font-medium hover:bg-muted ${anilloFoco}`}>
        Editar nota de Shopify
      </button>
    );

  const sinLeer = vista === null;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        guardar(false);
      }}
      className="flex w-full flex-col gap-2 rounded-lg border border-primario/30 bg-primario-suave p-3"
    >
      <label className="flex flex-col gap-1 text-xs font-medium">
        Nota del pedido en Shopify
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          disabled={leyendo || sinLeer || pendiente}
          maxLength={MAX_NOTA_SHOPIFY}
          rows={4}
          aria-busy={leyendo}
          className={`${fieldClassSm} h-auto py-1.5`}
          placeholder={leyendo ? "Leyendo la nota de Shopify…" : "Sin nota"}
        />
      </label>
      {nueva !== null && (
        <div role="alert" className="flex flex-col gap-2 rounded-md border border-warning/40 bg-warning-soft px-2.5 py-2 text-xs">
          <p className="m-0">
            <b>Alguien cambió la nota en Shopify mientras la editabas.</b> Ahora dice:
          </p>
          <p className="m-0 whitespace-pre-line break-words rounded bg-card px-2 py-1.5 text-sm">{nueva || "Sin nota"}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setTexto(nueva);
                setVista(nueva);
                setNueva(null);
              }}
              disabled={pendiente}
              className={`min-h-8 rounded-md border border-border bg-card px-3 text-xs font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`}
            >
              Usar la nota nueva
            </button>
            <button type="button" onClick={() => guardar(true)} disabled={pendiente} aria-busy={pendiente} className={`min-h-8 rounded-md bg-primario px-3 text-xs font-semibold text-white disabled:opacity-50 ${anilloFoco}`}>
              {pendiente ? "Guardando…" : "Guardar la mía de todos modos"}
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="m-0 rounded-md border border-destructive/30 bg-destructive-soft px-2.5 py-1.5 text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={leyendo || sinLeer || pendiente || nueva !== null} aria-busy={pendiente} className={`rounded-md bg-primario px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50 ${anilloFoco}`}>
          {pendiente && nueva === null ? "Guardando en Shopify…" : "Guardar en Shopify"}
        </button>
        <button type="button" disabled={pendiente} onClick={cerrar} className={`rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium hover:bg-muted ${anilloFoco}`}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
