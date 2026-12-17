"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { formatearTiempoRelativo } from "@/lib/formato";

/**
 * «Actualizar Monday» (17 dic 2026, pedido de Jhokser: los asesores preguntaron cada cuánto se actualiza y querían forzarlo). Dice cuándo se leyó Monday por última vez y la
 * lee ahora con un botón; sola se lee cada 30 minutos de 7:15 a. m. a 9:45 p. m. (hora de Panamá). La acción es de cada pantalla (la recibe como prop: es una acción del servidor).
 */
export function ActualizarMonday({
  ultima,
  actualizar,
  puedeEscribir,
}: {
  /** Cuándo se leyó Monday por última vez (ISO); null si no hay registro. */
  ultima: string | null;
  actualizar: () => Promise<{ ok: true; texto: string } | { error: string }>;
  puedeEscribir: boolean;
}) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [leyendo, empezar] = useTransition();
  const [aviso, setAviso] = useState<string | null>(null);

  const pulsar = () => {
    setAviso(null);
    empezar(async () => {
      const r = await actualizar().catch(() => ({ error: "No se pudo actualizar Monday." }) as const);
      if ("error" in r) {
        setAviso(r.error);
        mostrarToast(r.error, "destructive");
        return;
      }
      setAviso(r.texto);
      mostrarToast(r.texto);
      router.refresh();
    });
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-1.5">
      <p className="m-0 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">Monday se lee solo cada 30 minutos</span> (de 7:15 a. m. a 9:45 p. m., hora de Panamá).{" "}
        {ultima ? (
          <>
            Última lectura: <span suppressHydrationWarning>{formatearTiempoRelativo(ultima)}</span>.
          </>
        ) : (
          "Todavía no hay una lectura registrada."
        )}
        {aviso && (
          <span role="status" className="ml-1 font-medium text-primario">
            · {aviso}
          </span>
        )}
      </p>
      {puedeEscribir && (
        <Button type="button" variant="secondary" onClick={pulsar} disabled={leyendo} className="h-8 px-3 text-xs">
          {leyendo ? "Actualizando Monday…" : "Actualizar Monday"}
        </Button>
      )}
    </div>
  );
}
