"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { aplicarDescuentoPerdida } from "@/app/(app)/despacho-ciudad/fichas-actions";
import { anilloFoco } from "@/components/ui/field";
import type { PerdidaPorDescontar } from "@/lib/despacho/perdidas-delivery";

const dia = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "—");

/**
 * Control de envíos › pérdidas por descontar (29 dic 2026): los paquetes o productos de cambio que Despacho marcó perdidos sin el permiso del pago
 * semanal. Quien lo lleva aplica el descuento (el costo del producto, según Costos de producto) y entra en la semana abierta del delivery.
 */
export function PerdidasPorDescontar({ perdidas, puedeAplicar }: { perdidas: PerdidaPorDescontar[]; puedeAplicar: boolean }) {
  const router = useRouter();
  const [mensaje, setMensaje] = useState<{ tono: "ok" | "error"; texto: string } | null>(null);
  const [guardando, iniciar] = useTransition();
  const aplicar = (itemId: string) =>
    iniciar(async () => {
      setMensaje(null);
      const r = await aplicarDescuentoPerdida(itemId);
      if ("error" in r) return setMensaje({ tono: "error", texto: r.error });
      setMensaje({ tono: "ok", texto: r.texto });
      router.refresh();
    });
  return (
    <section aria-label="Pérdidas por descontar" className="flex flex-col gap-2 rounded-xl border border-primario/30 bg-card p-3">
      <h2 className="m-0 text-sm font-bold text-primario">
        {perdidas.length} pérdida{perdidas.length === 1 ? "" : "s"} por descontar a los deliverys
      </h2>
      <ul className="m-0 flex list-none flex-col divide-y divide-border p-0 text-[13px]">
        {perdidas.map((p) => (
          <li key={p.itemId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
            <b>{p.numero}</b>
            <span className="text-muted-foreground">{p.tienda}</span>
            <span>{p.tipo === "paquete" ? "Paquete perdido" : "Producto de cambio perdido"}</span>
            <span className="text-muted-foreground">
              {p.courier ?? "sin delivery"} · {dia(p.dia)}
            </span>
            {puedeAplicar && (
              <button type="button" disabled={guardando} onClick={() => aplicar(p.itemId)} className={`ml-auto min-h-8 rounded-md border border-border bg-card px-2.5 text-xs font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`}>
                Aplicar descuento
              </button>
            )}
          </li>
        ))}
      </ul>
      <p className="m-0 text-xs text-muted-foreground">
        Se le descuenta el costo del producto (Costos de producto) en su próxima semana abierta.{!puedeAplicar && " Lo aplica quien lleva el pago semanal de los deliverys."}
      </p>
      {mensaje && <p className={`m-0 text-xs ${mensaje.tono === "error" ? "text-destructive" : "text-primario"}`}>{mensaje.texto}</p>}
    </section>
  );
}
