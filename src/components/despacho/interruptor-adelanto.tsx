"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cambiarModoAdelanto } from "@/app/(app)/despacho-ciudad/repartidores-actions";
import { useToast } from "@/components/ui/toast";
import { MODOS_ADELANTO, type ModoAdelanto } from "@/lib/despacho/pago-adelanto";

/**
 * Cuentas de repartidores › «El cliente pagó por adelantado» desde la app (31 dic 2026, pedido de María José): armado y apagado. Primero se prueba con el
 * usuario de prueba (los avisos llegan solo a administradores) y se enciende para todos hacia el 18 de enero de 2027. Solo administradores.
 */
export function InterruptorAdelanto({ modo, faltaMigracion }: { modo: ModoAdelanto; faltaMigracion: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [elegido, setElegido] = useState<ModoAdelanto>(modo);
  const [guardando, iniciar] = useTransition();
  const guardar = (m: ModoAdelanto) =>
    iniciar(async () => {
      const r = await cambiarModoAdelanto(m);
      if (r.error) return mostrarToast(r.error, "destructive");
      setElegido(m);
      mostrarToast(m === "apagado" ? "Apagado: siguen con el grupo de WhatsApp." : m === "prueba" ? "Encendido solo para el usuario de prueba." : "Encendido para todos los deliverys.");
      router.refresh();
    });
  return (
    <section aria-labelledby="interruptor-adelanto" className="flex flex-col gap-2 rounded-xl border border-primario/30 bg-card px-4 py-3">
      <h2 id="interruptor-adelanto" className="text-sm font-bold text-primario">
        Pago por adelantado desde la app
      </h2>
      <p className="m-0 text-xs text-muted-foreground">
        El delivery sube el comprobante, a Conciliación le llega el aviso en Cobros de tiendas y la respuesta sale en su app. Lunes a viernes de 7:00 a 16:00; si
        en 12 minutos no responden, llega también al respaldo. Sábados se valida el lunes.
      </p>
      {faltaMigracion ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          Falta correr en Supabase la migración 1276 (pago por adelantado).
        </p>
      ) : (
        <div role="radiogroup" aria-label="Pago por adelantado desde la app" className="flex flex-wrap gap-1.5">
          {MODOS_ADELANTO.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={elegido === m.id}
              disabled={guardando}
              onClick={() => elegido !== m.id && guardar(m.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold disabled:opacity-60 ${elegido === m.id ? "bg-primario text-white" : "border border-primario/40 text-primario"}`}
            >
              {m.texto}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
