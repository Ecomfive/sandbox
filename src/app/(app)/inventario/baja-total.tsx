"use client";

import { useState, useTransition } from "react";
import { BotonAccion } from "@/components/ui/boton-accion";
import { anilloFoco, fieldClassSm, labelClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { Ventana } from "@/components/ui/ventana";
import { PapeleraIcon } from "@/lib/nav-icons";
import { MAX_MOTIVO_BAJA } from "@/lib/wms/baja-total";
import { darDeBajaStockTotal, resumenBajaTotal, type ResumenBajaTotal } from "./stock-actions";

const n = (v: number) => v.toLocaleString("es-PA");

/**
 * «Dar de baja todo el stock» en la fila de acciones de la ficha (23 dic 2026, pedido de Jhokser: sacar un stock completo del sistema sin ir variante por variante). Primero se ve qué sale y qué
 * queda en cada variante y bodega (lo reservado, dañado o retenido se queda: tiene su propio camino), se elige de qué bodegas, se escribe el motivo y se confirma en un segundo paso. Todo se
 * revisa otra vez en el servidor con lo que hay en ese momento.
 */
export function BajaTotal({ skuId, nombre, alGuardar }: { skuId: string; nombre: string; alGuardar: () => void }) {
  const { mostrarToast } = useToast();
  const [abierto, setAbierto] = useState(false);
  const [datos, setDatos] = useState<ResumenBajaTotal | null>(null);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [elegidas, setElegidas] = useState<Set<string>>(new Set());
  const [motivo, setMotivo] = useState("");
  const [confirmando, setConfirmando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();

  function abrir() {
    setAbierto(true);
    setDatos(null);
    setErrorCarga(null);
    setMotivo("");
    setConfirmando(false);
    setError(null);
    resumenBajaTotal(skuId)
      .then((r) => {
        if ("error" in r) return setErrorCarga(r.error);
        setDatos(r);
        setElegidas(new Set(r.bodegas.filter((b) => b.unidades > 0 && !b.sinPermiso).map((b) => b.bodegaId)));
      })
      .catch(() => setErrorCarga("No se pudo leer el stock."));
  }

  const lineas = (datos?.lineas ?? []).filter((l) => elegidas.has(l.bodegaId));
  const total = lineas.reduce((t, l) => t + l.unidades, 0);
  const variantes = new Set(lineas.filter((l) => l.unidades > 0).map((l) => l.skuId)).size;
  const hayAlgo = (datos?.bodegas ?? []).some((b) => b.unidades > 0 && !b.sinPermiso);

  function cambiarBodega(id: string, marcada: boolean) {
    setElegidas((antes) => {
      const siguiente = new Set(antes);
      if (marcada) siguiente.add(id);
      else siguiente.delete(id);
      return siguiente;
    });
    setConfirmando(false);
    setError(null);
  }

  function pedirConfirmacion() {
    if (total <= 0) return setError("Elige al menos una bodega con unidades para dar de baja.");
    if (motivo.trim().length < 3) return setError("Escribe por qué se da de baja.");
    setError(null);
    setConfirmando(true);
  }

  function confirmar() {
    empezar(async () => {
      const r = await darDeBajaStockTotal({ skuId, bodegaIds: [...elegidas], motivo, visto: total }).catch(() => ({ error: "No se pudo comunicar con el servidor." }) as const);
      if ("error" in r) {
        setConfirmando(false);
        setError(r.error);
        return;
      }
      mostrarToast(`${n(r.unidades)} ${r.unidades === 1 ? "unidad dada" : "unidades dadas"} de baja. Quedó anotado en Defectuosos.`);
      setAbierto(false);
      alGuardar();
    });
  }

  return (
    <>
      <BotonAccion icono={PapeleraIcon} onClick={abrir} aria-haspopup="dialog" title="Dar de baja todo el stock de este producto y de sus variantes">
        Dar de baja todo
      </BotonAccion>
      <Ventana abierto={abierto} alCerrar={() => !pendiente && setAbierto(false)} ancho="lg" titulo={`Dar de baja todo el stock: ${nombre}`}>
        <div className="flex flex-col gap-4 p-5">
          {errorCarga ? (
            <p role="alert" className="m-0 text-sm text-destructive">
              {errorCarga}
            </p>
          ) : !datos ? (
            <p className="m-0 text-sm text-muted-foreground">Calculando lo que saldría…</p>
          ) : !datos.bodegas.length ? (
            <p className="m-0 text-sm text-muted-foreground">Este producto no tiene stock en ninguna bodega: no hay nada que dar de baja.</p>
          ) : (
            <>
              <p className="m-0 text-[13px] text-muted-foreground">
                Deja en cero el stock de {datos.producto.conVariantes ? "todas las variantes" : "este producto"} en las bodegas que elijas. Lo reservado para pedidos, dañado, retenido o en inspección no se toca: se resuelve en su propio lugar.
                Cada {datos.producto.conVariantes ? "variante" : "producto"} y bodega queda anotado en la pestaña Defectuosos, con el motivo y tu nombre. En Panamá, de ahí quien puede la pasa a Finanzas.
              </p>
              <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
                <legend className={`${labelClassSm} mb-1`}>Bodegas</legend>
                {datos.bodegas.map((b) => (
                  <label key={b.bodegaId} className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 text-sm ${b.sinPermiso ? "border-border opacity-70" : "cursor-pointer border-border"} ${elegidas.has(b.bodegaId) ? "bg-muted/50" : ""}`}>
                    <input type="checkbox" checked={elegidas.has(b.bodegaId)} disabled={!!b.sinPermiso || b.unidades <= 0} onChange={(e) => cambiarBodega(b.bodegaId, e.target.checked)} className="mt-1" />
                    <span className="flex flex-col">
                      <span className="font-medium">
                        {b.nombre} · <span className="tabular-nums">{n(b.unidades)}</span> {b.unidades === 1 ? "unidad" : "unidades"} saldrían
                      </span>
                      {b.sinPermiso && <span className="text-xs text-muted-foreground">{b.sinPermiso}</span>}
                      {!b.sinPermiso && b.unidades <= 0 && <span className="text-xs text-muted-foreground">No sale nada de aquí (mira el detalle).</span>}
                    </span>
                  </label>
                ))}
              </fieldset>

              <div className="max-h-72 overflow-auto rounded-lg border border-border">
                <table className="w-full border-collapse text-sm">
                  <caption className="sr-only">Lo que sale y lo que queda de cada variante en las bodegas elegidas</caption>
                  <thead className="sticky top-0 bg-muted text-left text-xs">
                    <tr>
                      <th scope="col" className="px-3 py-2 font-semibold">
                        {datos.producto.conVariantes ? "Variante" : "Producto"}
                      </th>
                      <th scope="col" className="px-3 py-2 font-semibold">
                        Bodega
                      </th>
                      <th scope="col" className="px-3 py-2 text-right font-semibold">
                        Hay
                      </th>
                      <th scope="col" className="px-3 py-2 text-right font-semibold">
                        Sale
                      </th>
                      <th scope="col" className="px-3 py-2 text-right font-semibold">
                        Queda
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {lineas.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-3 py-4 text-center text-muted-foreground">
                          Elige una bodega para ver el detalle.
                        </td>
                      </tr>
                    ) : (
                      lineas.map((l) => (
                        <tr key={`${l.skuId}-${l.bodegaId}`} className="border-t border-border align-top">
                          <td className="px-3 py-1.5">
                            <span className="font-medium">{l.variante ?? "Stock general"}</span>
                            {l.aviso && <span className="block text-xs text-warning">{l.aviso}</span>}
                          </td>
                          <td className="px-3 py-1.5 text-muted-foreground">{l.bodega}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{n(l.fisico)}</td>
                          <td className={`px-3 py-1.5 text-right font-semibold tabular-nums ${l.unidades > 0 ? "text-destructive" : "text-muted-foreground"}`}>{n(l.unidades)}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{n(l.queda)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <label className="flex flex-col gap-1">
                <span className={labelClassSm}>¿Por qué se da de baja?</span>
                <textarea
                  value={motivo}
                  onChange={(e) => {
                    setMotivo(e.target.value);
                    setConfirmando(false);
                    setError(null);
                  }}
                  rows={2}
                  maxLength={MAX_MOTIVO_BAJA}
                  placeholder="Ej.: se saca del sistema porque ya no se vende"
                  className={`${fieldClassSm} h-auto py-1.5`}
                />
                <span className="text-xs text-muted-foreground">Queda en el historial del producto, con tu nombre y la hora.</span>
              </label>

              {error && (
                <p role="alert" className="m-0 text-[13px] text-destructive">
                  {error}
                </p>
              )}
              {confirmando ? (
                <div role="alertdialog" aria-label="Confirmar la baja" className="flex flex-col gap-2 rounded-lg border border-destructive bg-destructive/5 px-3 py-2.5 text-sm">
                  <span>
                    Se darán de baja <strong className="tabular-nums">{n(total)}</strong> {total === 1 ? "unidad" : "unidades"} de {n(variantes)} {variantes === 1 ? "variante" : "variantes"} en {n(elegidas.size)} {elegidas.size === 1 ? "bodega" : "bodegas"}. Para
                    devolverlas habría que hacer una entrada o un ajuste a mano.
                  </span>
                  <div className="flex gap-2">
                    <button type="button" disabled={pendiente} onClick={confirmar} className={`rounded-md bg-destructive px-3 py-1.5 text-sm font-medium text-background hover:opacity-90 disabled:opacity-60 ${anilloFoco}`}>
                      {pendiente ? "Dando de baja…" : "Sí, dar de baja"}
                    </button>
                    <button type="button" disabled={pendiente} onClick={() => setConfirmando(false)} className={`rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted ${anilloFoco}`}>
                      No
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setAbierto(false)} className={`rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted ${anilloFoco}`}>
                    Cancelar
                  </button>
                  <button type="button" disabled={!hayAlgo || total <= 0} onClick={pedirConfirmacion} className={`rounded-md bg-primario px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50 ${anilloFoco}`}>
                    Dar de baja {total > 0 ? `${n(total)} ${total === 1 ? "unidad" : "unidades"}` : "el stock"}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </Ventana>
    </>
  );
}
