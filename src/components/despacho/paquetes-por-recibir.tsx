"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { anilloFoco } from "@/components/ui/field";
import type { FilaTablero } from "@/lib/despacho/datos";
import { nombreEstado } from "@/lib/despacho/etiquetas";
import { MOTIVO_FUERA_RUTA, MOTIVO_REPROGRAMO } from "@/lib/despacho/panel-repartidor";
import { diaCorto, motivoDeFila } from "@/lib/despacho/reprogramados";
import { marcarEntregaRevisada, marcarRecibidoBodega } from "@/app/(app)/despacho-ciudad/reprogramados-actions";

const plata = (n: number) => `$${n.toFixed(2)}`;
const botonChico = `min-h-8 rounded-md border border-border bg-card px-2.5 text-xs font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`;

/** A dónde va un paquete que vuelve: con fecha nueva o fuera de ruta, a Reprogramados; si no, a Devoluciones. */
function destino(f: FilaTablero): "Reprogramados" | "Devoluciones" {
  const motivo = motivoDeFila(f.motivoDevolver, f.comentario);
  if (f.estado === "POSPUESTO" && (motivo === MOTIVO_FUERA_RUTA || (f.reprogramadoPara && (motivo === MOTIVO_REPROGRAMO || !motivo)))) return "Reprogramados";
  return "Devoluciones";
}

/**
 * «Te tiene que entregar N paquetes» (29 dic 2026, pedido de María José, punto 1): en la ficha del delivery, los Fallido y Por devolver a bodega del día.
 * Despacho marca los que recibió y toca «Recibido en bodega»: el estado no cambia, el inventario deja de contarlos como salidos y los reprogramados
 * ya pueden volver a salir desde Reprogramados.
 */
export function PaquetesPorRecibir({ filas, puedeEscribir }: { filas: FilaTablero[]; puedeEscribir: boolean }) {
  const router = useRouter();
  const [marcados, setMarcados] = useState<string[]>([]);
  const [mensaje, setMensaje] = useState<{ tono: "ok" | "error"; texto: string } | null>(null);
  const [guardando, iniciar] = useTransition();
  const vuelven = filas.filter((f) => f.estado === "FALLIDO" || f.estado === "POSPUESTO");
  // Entregas en parte (punto 5): lo entregado «por revisar» y, debajo, lo que volvió de ese envío.
  const porRevisar = filas.filter((f) => f.estado === "ENTREGADO" && f.entregaParcial === "por_revisar");
  if (!vuelven.length && !porRevisar.length) return null;
  const sinMigracion = vuelven.some((f) => f.recibidoBodega === undefined);
  const porRecibir = vuelven.filter((f) => !f.recibidoBodega);
  const aReprogramados = vuelven.filter((f) => destino(f) === "Reprogramados").length;
  const efectivo = filas.filter((f) => f.estado === "ENTREGADO" && /EFECTIVO/i.test(f.formaPago ?? "")).reduce((t, f) => t + (f.cobrado ?? 0), 0);
  const ids = porRecibir.map((f) => f.itemId);
  const todos = ids.length > 0 && ids.every((id) => marcados.includes(id));
  const revisar = (itemId: string) =>
    iniciar(async () => {
      setMensaje(null);
      const r = await marcarEntregaRevisada(itemId);
      if ("error" in r) return setMensaje({ tono: "error", texto: r.error });
      setMensaje({ tono: "ok", texto: "Entrega revisada." });
      router.refresh();
    });
  const accion = (lista: string[], recibido: boolean) =>
    iniciar(async () => {
      setMensaje(null);
      const r = await marcarRecibidoBodega(lista, recibido);
      if ("error" in r) return setMensaje({ tono: "error", texto: r.error });
      setMensaje({ tono: "ok", texto: recibido ? `${r.cuantos} ${r.cuantos === 1 ? "paquete recibido" : "paquetes recibidos"} en bodega.` : "Se quitó «Recibido en bodega»." });
      setMarcados([]);
      router.refresh();
    });

  return (
    <section aria-label="Paquetes que devuelve" className="flex flex-col gap-2 rounded-xl border border-primario/30 bg-card p-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="m-0 text-sm font-bold text-primario">
          {!vuelven.length ? "No te tiene que devolver paquetes" : porRecibir.length ? `Te tiene que entregar ${porRecibir.length} paquete${porRecibir.length === 1 ? "" : "s"}` : "Todos los paquetes están recibidos"}
        </h2>
        <span className="text-xs text-muted-foreground">
          {aReprogramados} van a Reprogramados y {vuelven.length - aReprogramados} a Devoluciones. Efectivo cobrado: {plata(efectivo)}
        </span>
      </div>
      {!vuelven.length ? null : sinMigracion ? (
        <p className="m-0 text-xs text-destructive">Falta correr en Supabase la migración 1251 para marcar «Recibido en bodega».</p>
      ) : (
        <>
          {puedeEscribir && porRecibir.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => setMarcados(todos ? [] : ids)} className={botonChico}>
                {todos ? "Desmarcar todos" : "Marcar todos"}
              </button>
              <button type="button" disabled={!marcados.length || guardando} onClick={() => accion(marcados, true)} className={`boton-neon min-h-8 rounded-md px-3 text-xs font-medium text-white disabled:opacity-50 ${anilloFoco}`}>
                Recibido en bodega ({marcados.length})
              </button>
            </div>
          )}
          <ul className="m-0 flex list-none flex-col divide-y divide-border p-0 text-[13px]">
            {vuelven.map((f) => {
              const motivo = motivoDeFila(f.motivoDevolver, f.comentario);
              return (
                <li key={f.itemId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                  {puedeEscribir && !f.recibidoBodega ? (
                    <input type="checkbox" aria-label={`Recibido ${f.numero}`} checked={marcados.includes(f.itemId)} onChange={() => setMarcados((m) => (m.includes(f.itemId) ? m.filter((x) => x !== f.itemId) : [...m, f.itemId]))} />
                  ) : (
                    <span className="w-[13px]" />
                  )}
                  <b>{f.numero}</b>
                  <span className="text-muted-foreground">{f.tienda}</span>
                  <span>{nombreEstado(f.estado)}</span>
                  {motivo && <span className="text-muted-foreground">{motivo}</span>}
                  {f.reprogramadoPara && <span className="text-muted-foreground">para el {diaCorto(f.reprogramadoPara)}</span>}
                  <span className="text-xs text-muted-foreground">Va a {destino(f)}</span>
                  <span className="ml-auto flex items-center gap-2">
                    {f.recibidoBodega ? (
                      <>
                        <span className="text-primario">Recibido ✓</span>
                        {puedeEscribir && (
                          <button type="button" disabled={guardando} onClick={() => accion([f.itemId], false)} className={botonChico}>
                            Quitar
                          </button>
                        )}
                      </>
                    ) : (
                      <span className="text-destructive">Falta el paquete</span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {porRevisar.length > 0 && (
        <div className="flex flex-col gap-1.5 border-t border-border pt-2">
          <h3 className="m-0 text-[13px] font-bold text-primario">
            {porRevisar.length} entrega{porRevisar.length === 1 ? "" : "s"} por revisar: el cliente se quedó solo con una parte
          </h3>
          <ul className="m-0 flex list-none flex-col divide-y divide-border p-0 text-[13px]">
            {porRevisar.map((f) => {
              const volvieron = filas.filter((x) => x.ibaCon === f.itemId);
              return (
                <li key={f.itemId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                  <b>{f.numero}</b>
                  <span className="text-muted-foreground">{f.tienda}</span>
                  <span>Entregado, por revisar</span>
                  <span className="text-muted-foreground">Cobró {plata(f.cobrado ?? 0)}{f.formaPago ? `, ${f.formaPago.toLowerCase()}` : ""}</span>
                  {volvieron.length > 0 && <span className="text-xs text-muted-foreground">Vuelve: {volvieron.map((v) => `${v.numero} (${motivoDeFila(v.motivoDevolver, v.comentario) ?? "sin motivo"})`).join(", ")}</span>}
                  {puedeEscribir && (
                    <button type="button" disabled={guardando} onClick={() => revisar(f.itemId)} className={`ml-auto ${botonChico}`}>
                      Revisado
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="m-0 text-xs text-muted-foreground">Revisa con el paquete en la mano: lo que volvió se recibe arriba con «Recibido en bodega». El envío lo paga solo lo entregado.</p>
        </div>
      )}
      {mensaje && <p className={`m-0 text-xs ${mensaje.tono === "error" ? "text-destructive" : "text-primario"}`}>{mensaje.texto}</p>}
    </section>
  );
}
