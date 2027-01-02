"use client";

import { useState } from "react";
import { anilloFoco } from "@/components/ui/field";
import { DetalleTiendaPanel } from "../tienda-pedidos/detalle-tienda";

/** El detalle de una tienda (18 nov 2026; antes se abría desde su tarjeta en «Tablero de tiendas»): quién registró cada entrega y cómo se confirma y entrega cada producto. Se pide al abrirlo, porque lee las líneas de todos los pedidos. */
export function DetalleDesplegable({ tienda, href }: { tienda: { id: string; nombre: string }; href: string }) {
  const [abierto, setAbierto] = useState(false);
  if (abierto) return <DetalleTiendaPanel tienda={tienda} href={href} cerrar={() => setAbierto(false)} />;
  return (
    <button type="button" onClick={() => setAbierto(true)} className={`min-h-10 w-fit rounded-lg border border-border bg-card px-3.5 text-[13px] font-semibold text-primario hover:bg-muted ${anilloFoco}`}>
      Ver entregas y confirmación por producto
    </button>
  );
}
