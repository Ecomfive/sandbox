"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { InstalarExtension } from "@/components/extension/instalar-extension";
import { Button } from "@/components/ui/button";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { actualizarMondayPedidos } from "./actualizar-estados-actions";
import { LeerSiscore } from "./logistica/leer-siscore";

/**
 * Barra compacta para actualizar manualmente Monday y Servientrega (SISCORE) desde Pedidos de tienda,
 * con la explicación e instrucciones de Chrome desplegables/replegables para no ocupar espacio.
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
  const [guiaAbierta, setGuiaAbierta] = useState(false);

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
    <div className="-mt-2 flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-1.5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium text-foreground">Actualizar estados:</span>
          <button
            type="button"
            onClick={() => setGuiaAbierta((v) => !v)}
            aria-expanded={guiaAbierta}
            className={`inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium text-primario hover:bg-muted ${anilloFoco}`}
          >
            <span aria-hidden="true">{guiaAbierta ? "▾" : "▸"}</span>
            {guiaAbierta ? "Ocultar instrucciones" : "¿Cómo actualizar?"}
          </button>
          {avisoMonday && (
            <span role="status" className="text-xs font-medium text-primario">
              · {avisoMonday}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={actualizarMonday}
            disabled={leyendoMonday}
            className="h-8 px-3 text-xs"
          >
            {leyendoMonday ? "Actualizando Monday…" : "Actualizar Monday"}
          </Button>
          <LeerSiscore
            key={tiendaId ?? "todas"}
            ultima={ultimaSiscore}
            tiendaId={tiendaId}
            tiendaNombre={tiendaNombre}
            automatico={false}
            ocultarGuia
          />
        </div>
      </div>

      {guiaAbierta && (
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-card px-3.5 py-2.5 text-xs text-muted-foreground">
          <p className="m-0">
            <b className="text-foreground">Monday:</b> se actualiza directo en la nube al pulsar el botón (cada 2 minutos máximo).
          </p>
          <p className="m-0">
            <b className="text-foreground">Servientrega (SISCORE):</b> requiere instalar la extensión de Chrome y tener abierta la pestaña de SISCORE con la cuenta de <b className="text-foreground">{tiendaNombre ?? "la tienda"}</b>.
          </p>
          <InstalarExtension abierto={false} />
        </div>
      )}
    </div>
  );
}
