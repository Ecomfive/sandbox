"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { entenderAviso } from "@/app/repartidor/actions";
import { useToast } from "@/components/ui/toast";
import { textoAviso } from "@/lib/despacho/avisos-repartidor";
import type { AvisoRepartidor } from "@/lib/despacho/avisos-repartidor-servidor";
import { PastillaTienda } from "./piezas";
import { useVistaPanel } from "./vista";

const hora = (iso: string) => new Date(iso).toLocaleTimeString("es-PA", { hour: "numeric", minute: "2-digit", timeZone: "America/Panama" });

/**
 * Avisos que le llegan al delivery (29 dic 2026, App 7 del pedido de María José): atención al cliente cambió algo de un pedido que ya va en la calle.
 * Cada uno pide «Entendido» y queda a qué hora lo vio. En la demostración de Despacho se ven, pero no se marcan.
 */
export function AvisosRepartidor({ avisos }: { avisos: AvisoRepartidor[] }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const { soloVista, practica } = useVistaPanel();
  const [vistos, setVistos] = useState<string[]>([]);
  const [guardando, iniciar] = useTransition();
  const pendientes = avisos.filter((a) => !vistos.includes(a.id));
  if (!pendientes.length) return null;
  const entendido = (id: string) =>
    iniciar(async () => {
      if (soloVista || practica) return void setVistos((v) => [...v, id]);
      const r = await entenderAviso(id);
      if (r.error) return mostrarToast(r.error, "destructive");
      setVistos((v) => [...v, id]);
      router.refresh();
    });
  return (
    <section aria-label="Avisos de atención al cliente" className="flex flex-col gap-2">
      {pendientes.map((a) => {
        const t = textoAviso(a.tipo, a.detalle);
        return (
          <div key={a.id} role="alert" className="flex flex-col gap-1.5 rounded-xl border-2 border-primario bg-white p-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-bold text-[#5b2386]">{t.titulo}</span>
              <span className="text-xs text-[#636363]">{hora(a.creadoEn)}</span>
            </div>
            <span className="text-base font-extrabold tracking-wide text-[#18181b]">{t.grande}</span>
            <span className="text-[13px] font-semibold">
              #{a.numero ?? "—"}
              {a.tienda && <> <PastillaTienda tienda={a.tienda} /></>}
            </span>
            <span className="text-[13px] text-[#3f3f46]">{t.texto}</span>
            <button type="button" disabled={guardando} onClick={() => entendido(a.id)} className="boton-neon mt-1 min-h-11 rounded-xl text-[15px] font-semibold text-white disabled:opacity-50">
              Entendido
            </button>
          </div>
        );
      })}
    </section>
  );
}
