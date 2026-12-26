"use client";

import { useContext, useState, useTransition } from "react";
import { cambiarCelda } from "@/app/(app)/despacho-ciudad/actions";
import { Pastilla } from "@/components/panel/piezas-panel";
import { useRefrescarLista } from "@/components/tienda/refresco-lista";
import { anilloFoco, fieldClassSm, labelClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { CheckIcon } from "@/lib/nav-icons";
import type { DevolucionOrden } from "@/lib/tienda/orden-detalle";
import { RecargarFichaContexto } from "./recargar-ficha";

const MARCAS = [
  { valor: "VERIFICADO", texto: "Verificado", puesta: "border-success bg-success-soft text-success" },
  { valor: "RECHAZADO", texto: "Rechazado", puesta: "border-destructive bg-destructive-soft text-destructive" },
  { valor: "PENDIENTE", texto: "Pendiente", puesta: "border-warning bg-warning-soft text-warning" },
] as const;

/**
 * Verificado, rechazado o pendiente desde la ficha, con la nota para despacho (11 dic 2026, las asesoras: al salir a marcarlo en la lista perdían el pedido). Guarda lo
 * mismo que las columnas «Estado asesores» y «Observaciones asesores» de Devoluciones, así que llega también a Monday. Volver a tocar la marca puesta la
 * deja en PENDIENTE.
 */
export function VerificarDevolucion({ fila, puede }: { fila: DevolucionOrden; puede: boolean }) {
  const [nota, setNota] = useState(fila.nota ?? "");
  const [guardando, empezar] = useTransition();
  const { mostrarToast } = useToast();
  const recargar = useContext(RecargarFichaContexto);
  const refrescarLista = useRefrescarLista();
  const cambiada = nota.trim() !== (fila.nota ?? "").trim();
  const idNota = `nota-despacho-${fila.itemId}`;

  const guardar = (marca: string | null) =>
    empezar(async () => {
      // La nota va primero: si se marca con una nota escrita, despacho ve las dos cosas juntas.
      let r: { error?: string } = {};
      if (cambiada) r = await cambiarCelda(fila.itemId, "obs_asesores", nota);
      let marcado: { error?: string } = {};
      if (marca) marcado = await cambiarCelda(fila.itemId, "estado_asesores", marca);
      const error = r.error ?? marcado.error;
      if (error) mostrarToast(error, "destructive");
      else mostrarToast(marca ? `Quedó como ${marca} en Devoluciones` : "Nota guardada en Devoluciones");
      await recargar?.();
      refrescarLista();
    });

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border p-3" aria-busy={guardando}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <b>Devolución{fila.repartidor ? ` · ${fila.repartidor}` : ""}</b>
        <Pastilla tono={fila.asesores === "VERIFICADO" ? "exito" : fila.asesores === "RECHAZADO" ? "peligro" : fila.asesores === "PENDIENTE" ? "aviso" : "neutro"}>{fila.asesores ?? "Sin revisar"}</Pastilla>
      </div>
      {puede ? (
        <>
          <label htmlFor={idNota} className={labelClassSm}>
            Nota para despacho
          </label>
          <textarea id={idNota} value={nota} onChange={(e) => setNota(e.target.value)} maxLength={500} rows={2} disabled={guardando} className={`${fieldClassSm} w-full resize-y !text-sm`} />
          <div className="flex flex-wrap items-center gap-2">
            {MARCAS.map((m) => {
              const puesta = fila.asesores === m.valor;
              return (
                <button
                  key={m.valor}
                  type="button"
                  aria-pressed={puesta}
                  disabled={guardando}
                  onClick={() => guardar(puesta ? "PENDIENTE" : m.valor)}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-md border px-3 text-[13px] font-semibold disabled:opacity-50 ${puesta ? m.puesta : "border-border-control bg-card hover:bg-muted"} ${anilloFoco}`}
                >
                  {puesta && <CheckIcon className="h-3.5 w-3.5" aria-hidden="true" />}
                  {m.texto}
                </button>
              );
            })}
            {cambiada && (
              <button type="button" disabled={guardando} onClick={() => guardar(null)} className={`min-h-9 rounded-md bg-primario px-3 text-[13px] font-semibold text-white disabled:opacity-50 ${anilloFoco}`}>
                Guardar nota
              </button>
            )}
            {guardando && <span role="status" className="text-xs text-muted-foreground">Guardando…</span>}
          </div>
        </>
      ) : (
        fila.nota && <p className="m-0 text-xs break-words text-muted-foreground">Nota para despacho: {fila.nota}</p>
      )}
    </div>
  );
}
