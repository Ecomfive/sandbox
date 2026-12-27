"use client";

import Link from "next/link";
import { useState } from "react";
import { usePuedeAbrir } from "@/components/modulos-contexto";
import { Badge, type Tone } from "@/components/ui/badge";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { VisorImagen } from "@/components/ui/visor-imagen";
import type { EstadoVista, PedidoVista } from "@/lib/conciliacion/cobros-tiendas-datos";
import { verComprobanteCobro } from "./actions";

export const ESTADOS: Record<EstadoVista, { texto: string; tono: Tone }> = {
  conciliado: { texto: "Conciliado", tono: "success" },
  por_revisar: { texto: "Por revisar", tono: "warning" },
  otro_ingreso: { texto: "Otro ingreso", tono: "azul" },
  sin_cruzar: { texto: "Sin cruzar", tono: "neutral" },
};
export const EstadoLinea = ({ estado }: { estado: EstadoVista }) => <Badge tone={ESTADOS[estado].tono}>{ESTADOS[estado].texto}</Badge>;

export const ORIGEN_COMPROBANTE = { cierre: "Cierre del repartidor", reparto: "Lo subió el repartidor", asesor: "Lo subió el asesor", servientrega: "Consulta de Servientrega" } as const;
export const claseBoton = `min-h-9 rounded-md border border-border-control bg-card px-3 text-[13px] font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`;
const claseEnlace = `rounded font-medium text-primario underline-offset-2 hover:underline ${anilloFoco}`;

/** Abre la imagen del comprobante encima; un PDF, en otra pestaña. */
export function VerComprobante({ id, nombre, pdf }: { id: string; nombre: string; pdf: boolean }) {
  const [src, setSrc] = useState<string | null>(null);
  const [abriendo, setAbriendo] = useState(false);
  const { mostrarToast } = useToast();
  async function abrir() {
    // Un PDF va en otra pestaña, que se abre en el clic: después de esperar al servidor el navegador la bloquearía.
    const pestana = pdf ? window.open("", "_blank") : null;
    setAbriendo(true);
    try {
      const r = await verComprobanteCobro(id);
      if ("error" in r) {
        pestana?.close();
        mostrarToast(r.error, "destructive");
      } else if (r.esPdf) {
        if (pestana) {
          pestana.opener = null;
          pestana.location.href = r.url;
        } else if (!window.open(r.url, "_blank", "noopener")) mostrarToast("El navegador bloqueó la pestaña. Permite las ventanas de este sitio y vuelve a pulsar.", "info");
      } else {
        pestana?.close();
        setSrc(r.url);
      }
    } catch {
      pestana?.close();
      mostrarToast("No se pudo abrir el comprobante.", "destructive");
    } finally {
      setAbriendo(false);
    }
  }
  return (
    <>
      <button type="button" onClick={abrir} disabled={abriendo} className={claseBoton}>
        {abriendo ? "Abriendo…" : "Ver comprobante"}
        <span className="sr-only"> de {nombre}</span>
      </button>
      <VisorImagen src={src} alt={`Comprobante de ${nombre}`} onClose={() => setSrc(null)} />
    </>
  );
}

/** Los dos lugares donde se sigue un pedido: la Reportería y Pedidos de tienda. */
export function EnlacesPedido({ p }: { p: Pick<PedidoVista, "ordenId" | "numero" | "unidadId" | "mes"> }) {
  const reporteria = usePuedeAbrir("tienda-reporteria-acreditar");
  const reporteriaToda = usePuedeAbrir("tienda-reporteria");
  const pedidos = usePuedeAbrir("tienda-pedidos");
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
      {(reporteria || reporteriaToda) && (
        <Link href={`/tienda-reporteria/cobros?tienda=${p.unidadId}&mes=${p.mes}&pedido=${p.ordenId}`} className={claseEnlace} aria-label={`Pedido ${p.numero} en la Reportería`}>
          Reportería
        </Link>
      )}
      {pedidos && (
        <Link href={`/tienda-pedidos?pedido=${p.ordenId}`} className={claseEnlace} aria-label={`Pedido ${p.numero} en Pedidos de tienda`}>
          Pedido
        </Link>
      )}
    </span>
  );
}
