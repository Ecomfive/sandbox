"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { actualizarMondayPedidos } from "./actualizar-estados-actions";
import { LeerSiscore } from "./logistica/leer-siscore";

/**
 * Controles para actualizar manualmente los estados de entrega desde Pedidos de tienda:
 * - Monday (en la nube, con enfriamiento de 2 min en servidor).
 * - Servientrega / SISCORE (usando la extensión de Chrome y la pestaña de SISCORE de la tienda).
 */
export function ActualizarEstadosPedidos({
  tiendaId,
  tiendaNombre,
  ultimaSiscore,
}: {
  tiendaId: string | null;
  tiendaNombre: string | null;
  ultimaSiscore: string | null;
}) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [leyendoMonday, empezarMonday] = useTransition();
  const [avisoMonday, setAvisoMonday] = useState<string | null>(null);

  function actualizarMonday() {
    setAvisoMonday(null);
    empezarMonday(async () => {
      const r = await actualizarMondayPedidos().catch(() => ({
        error: "No se pudo actualizar Monday.",
      }));
      if ("error" in r) {
        setAvisoMonday(r.error);
        mostrarToast(r.error, "destructive");
        return;
      }
      setAvisoMonday(r.texto);
      mostrarToast(r.texto);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
      <div className="flex flex-col gap-1">
        <span className="text-xs font-semibold text-foreground">Actualizar estados de pedidos</span>
        <p className="m-0 text-xs text-muted-foreground">
          <b>Monday</b> se actualiza directo en la nube. Para <b>Servientrega (SISCORE)</b>, instala la extensión de Chrome y mantén abierta la pestaña de SISCORE con la cuenta de {tiendaNombre ?? "la tienda"}.
        </p>
        {avisoMonday && (
          <p role="status" className="m-0 text-xs font-medium text-primario">
            {avisoMonday}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-start justify-end gap-2">
        <Button type="button" variant="secondary" onClick={actualizarMonday} disabled={leyendoMonday}>
          {leyendoMonday ? "Actualizando Monday…" : "Actualizar Monday"}
        </Button>
        <LeerSiscore
          key={tiendaId ?? "todas"}
          ultima={ultimaSiscore}
          tiendaId={tiendaId}
          tiendaNombre={tiendaNombre}
          automatico={false}
        />
      </div>
    </div>
  );
}
