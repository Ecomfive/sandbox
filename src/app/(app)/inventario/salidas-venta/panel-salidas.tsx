"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useToast } from "@/components/ui/toast";
import { RESERVA_AL_CONFIRMAR_HABILITADA, WMS_ACTIVO_DESDE } from "@/lib/wms/wms-activo";
import { cambiarModoSalidas, revisarSalidasAhora } from "./actions";

export interface TiendaVista {
  unidadId: string;
  nombre: string;
  bodega: string;
  desde: string;
  modo: "sombra" | "activo";
  descontadas: number;
  simuladas: number;
  conProblema: number;
}

export interface FilaSalida {
  ordenId: string;
  numero: string;
  tienda: string;
  estado: "descontada" | "simulada" | "con_problema";
  detalle: string | null;
  revisadaEn: string;
}

const boton = "rounded-md border border-border bg-card px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-50";
const botonPrimario = "rounded-md border border-transparent bg-privado px-3 py-1.5 text-sm font-medium text-white hover:bg-privado/85 disabled:opacity-50";
const num = (n: number) => n.toLocaleString("es-PA");
const ETIQUETA = { descontada: "Descontada", simulada: "Sin contar: solo se anota", con_problema: "Con problema" } as const;

function fechaCorta(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("es-PA", { timeZone: "America/Panama", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

function TarjetaTienda({ t, puedeCambiar }: { t: TiendaVista; puedeCambiar: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, iniciar] = useTransition();
  const [confirmando, setConfirmando] = useState(false);

  const correr = (f: () => Promise<{ error?: string; mensaje?: string }>) =>
    iniciar(async () => {
      const r = await f().catch(() => ({ error: "No se pudo completar." }) as { error?: string; mensaje?: string });
      if (r.error) mostrarToast(r.error, "destructive");
      else mostrarToast(r.mensaje ?? "Listo.");
      setConfirmando(false);
      router.refresh();
    });

  return (
    <div className="rounded-lg border border-border px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">
            {t.nombre} <span className="font-normal text-muted-foreground">→ {t.bodega}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            Cuenta lo que sale desde el {t.desde.split("-").reverse().join("/")} ·{" "}
            <span className={t.modo === "activo" ? "font-medium text-privado" : "font-medium"}>{t.modo === "activo" ? "Descuenta lo contado y reserva al confirmar" : WMS_ACTIVO_DESDE === null ? "Descuento automático apagado: solo se anota lo que saldría" : "Descuenta lo ya contado; lo que no se ha contado solo se anota"}</span>
          </p>
        </div>
        <dl className="flex gap-5 text-center text-xs text-muted-foreground">
          <div>
            <dt>Descontados</dt>
            <dd className="text-base font-semibold text-foreground">{num(t.descontadas)}</dd>
          </div>
          <div>
            <dt>Sin contar</dt>
            <dd className="text-base font-semibold text-foreground">{num(t.simuladas)}</dd>
          </div>
          <div>
            <dt>Con problema</dt>
            <dd className={`text-base font-semibold ${t.conProblema ? "text-destructive" : "text-foreground"}`}>{num(t.conProblema)}</dd>
          </div>
        </dl>
        {puedeCambiar && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={boton} disabled={pendiente} onClick={() => correr(() => revisarSalidasAhora(t.unidadId))}>
              {pendiente ? "Revisando…" : "Revisar ahora"}
            </button>
            {t.modo === "sombra" ? (
              // El botón no se ve mientras `RESERVA_AL_CONFIRMAR_HABILITADA` esté apagado (hasta que termine la reportería).
              RESERVA_AL_CONFIRMAR_HABILITADA && (
                <button type="button" className={botonPrimario} disabled={pendiente} onClick={() => setConfirmando(true)}>
                  Activar reserva al confirmar
                </button>
              )
            ) : (
              <button type="button" className={boton} disabled={pendiente} onClick={() => correr(() => cambiarModoSalidas(t.unidadId, "sombra"))}>
                Quitar la reserva al confirmar
              </button>
            )}
          </div>
        )}
      </div>
      {confirmando && (
        <div className="mt-3 rounded-md bg-privado/10 px-3 py-2 text-sm">
          <p>
            Al activar, cada pedido que se confirme reserva su inventario en <b>{t.bodega}</b> y, si se cancela, lo libera. El descuento al salir el pedido no cambia: cada producto se descuenta desde que se cuenta en el Levantamiento, en todas las tiendas a la vez. Lo que no se ha contado solo se anota (el detalle lo dice).
          </p>
          <div className="mt-2 flex gap-2">
            <button type="button" className={botonPrimario} disabled={pendiente} onClick={() => correr(() => cambiarModoSalidas(t.unidadId, "activo"))}>
              {pendiente ? "Activando…" : "Sí, activar"}
            </button>
            <button type="button" className={boton} disabled={pendiente} onClick={() => setConfirmando(false)}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function PanelSalidasVenta({ tiendas, filas, puedeCambiar }: { tiendas: TiendaVista[]; filas: FilaSalida[]; puedeCambiar: boolean }) {
  const [soloProblemas, setSoloProblemas] = useState(false);
  const visibles = soloProblemas ? filas.filter((f) => f.estado === "con_problema") : filas;
  return (
    <div className="space-y-4">
      {tiendas.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">Ninguna tienda tiene todavía una bodega en el WMS.</p>
      ) : (
        <div className="space-y-3">
          {tiendas.map((t) => (
            <TarjetaTienda key={t.unidadId} t={t} puedeCambiar={puedeCambiar} />
          ))}
        </div>
      )}

      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Últimos pedidos revisados</h2>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <input type="checkbox" checked={soloProblemas} onChange={(e) => setSoloProblemas(e.target.checked)} />
          Solo con problema
        </label>
      </div>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Pedido</th>
              <th className="px-3 py-2 font-medium">Tienda</th>
              <th className="px-3 py-2 font-medium">Estado</th>
              <th className="px-3 py-2 font-medium">Detalle</th>
              <th className="px-3 py-2 font-medium">Revisado</th>
            </tr>
          </thead>
          <tbody>
            {visibles.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">
                  {soloProblemas ? "Ningún pedido con problema." : "Todavía no hay pedidos revisados."}
                </td>
              </tr>
            )}
            {visibles.map((f) => (
              <tr key={f.ordenId} className="border-t border-border">
                <td className="px-3 py-2 font-medium">{f.numero}</td>
                <td className="px-3 py-2">{f.tienda}</td>
                <td className={`px-3 py-2 ${f.estado === "con_problema" ? "font-medium text-destructive" : ""}`}>{ETIQUETA[f.estado]}</td>
                <td className="px-3 py-2 text-muted-foreground">{f.detalle ?? "—"}</td>
                <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{fechaCorta(f.revisadaEn)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
