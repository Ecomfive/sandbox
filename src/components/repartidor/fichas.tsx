"use client";

import Link from "next/link";
import type { FichaCuenta } from "@/lib/despacho/fichas-cuenta";
import { consultaDia } from "./piezas";
import { useVistaPanel } from "./vista";

/** Las cargas de un delivery con varias (Deimibel: Ciudad y Zona 5): cada una con sus pedidos y su cierre (30 dic 2026). Con una sola no sale. */
export function FichasCarga({ fichas, actual, dia, hoy, ruta = "" }: { fichas: FichaCuenta[]; actual: string | null; dia: string; hoy: string; ruta?: "" | "/cierre" }) {
  const { base } = useVistaPanel();
  if (fichas.length < 2) return null;
  return (
    <nav aria-label="Tus cargas" className="grid grid-cols-2 gap-2">
      {fichas.map((f) => {
        const activa = f.courier === actual;
        const cierre = f.cierre === "validado" ? "cierre validado" : f.cierre === "enviado" ? "cierre enviado" : f.cierre === "devuelto" ? "cierre devuelto" : null;
        return (
          <Link
            key={f.courier}
            href={`${base}${ruta}${consultaDia(dia, hoy, f.courier)}`}
            aria-current={activa ? "page" : undefined}
            className={`flex min-h-12 flex-col justify-center rounded-xl border px-3 py-1.5 no-underline ${activa ? "border-primario bg-primario text-white" : "border-[#dcc6f3] bg-white text-[#5b2386]"}`}
          >
            <b className="text-[15px] leading-tight">{f.titulo}</b>
            <span className={`text-xs ${activa ? "opacity-90" : "text-[#636363]"}`}>
              {f.pedidos} pedido{f.pedidos === 1 ? "" : "s"}
              {cierre ? ` · ${cierre}` : ""}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
