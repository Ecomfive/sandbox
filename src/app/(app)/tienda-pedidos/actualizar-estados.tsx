"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { InstalarExtension } from "@/components/extension/instalar-extension";
import { Button } from "@/components/ui/button";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { actualizarMondayPedidos } from "./actualizar-estados-actions";
import { LeerSiscore } from "./logistica/leer-siscore";
import type { TurnoServientrega } from "@/lib/tienda/lecturas-siscore";
import { formatoFecha } from "@/lib/dia-panama";

const horaDe = (iso: string) => formatoFecha(iso, "es-PA", { hour: "numeric", minute: "2-digit", timeZone: "America/Panama" });

/**
 * Barra compacta para actualizar manualmente Monday y Servientrega (SISCORE) desde Pedidos de tienda,
 * con la explicación e instrucciones de Chrome desplegables/replegables para no ocupar espacio.
 */
export function ActualizarEstadosPedidos({
  tiendaId,
  tiendaNombre,
  ultimaSiscore,
  turnos,
}: {
  tiendaId: string | null;
  tiendaNombre: string | null;
  ultimaSiscore: string | null;
  /** Servientrega de hoy: mañana, tarde y noche (31 dic 2026, pedido de María José). */
  turnos: TurnoServientrega[];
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
            destacado
          />
        </div>
        <ul aria-label={`Servientrega de ${tiendaNombre ?? "la tienda"} hoy`} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-1.5 text-xs">
          <li className="font-medium">Servientrega{tiendaNombre ? ` de ${tiendaNombre}` : ""} hoy:</li>
          {turnos.map((t) => (
            <li key={t.turno} className="flex items-center gap-1.5">
              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${t.en ? "bg-success" : t.falta ? "bg-destructive" : "bg-border"}`} />
              <span className="font-medium">{t.turno}</span>
              <span className={t.falta ? "font-semibold text-destructive" : "text-muted-foreground"}>{t.en ? `${horaDe(t.en)}${t.por ? ` · ${t.por}` : ""}` : t.falta ? "falta" : "pendiente"}</span>
            </li>
          ))}
        </ul>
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
