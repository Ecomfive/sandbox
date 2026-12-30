"use client";

import Link from "next/link";
import { useState } from "react";
import type { PedidoRuta } from "@/lib/despacho/datos-repartidor";
import { grupoRuta, horaPanama, siguienteALlamar, textoLlamada, type GrupoRuta } from "@/lib/despacho/llamadas";
import { HojaLlamada } from "./hoja-llamada";
import { useVistaPanel } from "./vista";

// «Planear mi día» (pantalla 7 del prototipo aprobado, 4 dic 2026): antes de salir, el delivery llama a sus clientes de hoy. Primero los que falta
// llamar, luego los que no contestaron (vuelven a salir a su hora); los que lo esperan pasan a «Mi ruta» en orden.

const ORDEN: Record<GrupoRuta, number> = { sin_llamar: 0, volver: 1, espera: 2, fuera: 3 };

const ESTILO: Record<GrupoRuta, string> = {
  espera: "border-primario bg-primario text-white",
  sin_llamar: "border-[#dcc6f3] bg-white text-[#5b2386]",
  volver: "border-primario-suave bg-primario-suave text-[#5b2386]",
  fuera: "border-[#f4f4f5] bg-[#f4f4f5] text-[#3f3f46]",
};

export function PlanearDia({ delivery, diaTexto, pedidos, ahora, consulta = "" }: { delivery: string; diaTexto: string; pedidos: PedidoRuta[]; ahora: string; /** `?ficha=` si tiene varias cargas. */ consulta?: string }) {
  const { base } = useVistaPanel();
  const [abierto, setAbierto] = useState<string | null>(null);
  const llamados = pedidos.filter((p) => p.llamada).length;
  const avance = pedidos.length ? Math.round((llamados / pedidos.length) * 100) : 0;
  const cuenta = (g: GrupoRuta) => pedidos.filter((p) => grupoRuta(p.llamada) === g).length;
  const siguiente = siguienteALlamar(pedidos, new Date(ahora));
  const proximo = pedidos
    .filter((p) => p.llamada?.resultado === "no_contesto" && p.llamada.volverA && p.llamada.volverA > ahora)
    .map((p) => p.llamada!.volverA!)
    .sort()[0];
  const lista = pedidos
    .map((p, i) => ({ p, i }))
    .sort((a, b) => ORDEN[grupoRuta(a.p.llamada)] - ORDEN[grupoRuta(b.p.llamada)] || (a.p.llamada?.volverA ?? "").localeCompare(b.p.llamada?.volverA ?? "") || a.i - b.i)
    .map((x) => x.p);
  const elegido = pedidos.find((p) => p.itemId === abierto) ?? null;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex flex-col gap-3 bg-primario px-[18px] pt-3.5 pb-4 text-white">
        <div className="flex items-start gap-2">
          <Link href={`${base}${consulta}`} aria-label="Volver a mi ruta" className="-ml-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] text-white">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </Link>
          <div className="flex flex-col gap-0.5 pt-1">
            <span className="text-[13px] opacity-90">{diaTexto}</span>
            <span className="text-xl font-bold">Planear mi día</span>
            <span className="text-[13px] opacity-95">Llama a tus clientes antes de salir: así saben que hoy les llega.</span>
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <div className="flex justify-between text-[13px]">
            <span>
              Llamaste a {llamados} de {pedidos.length}
            </span>
            <b>{avance} %</b>
          </div>
          <div className="h-2 rounded-full bg-white/25">
            <div className="h-2 rounded-full bg-white" style={{ width: `${avance}%` }} />
          </div>
        </div>
      </header>

      <div className="flex flex-col gap-2.5 px-3.5 pt-3.5">
        <div className="grid grid-cols-4 gap-2">
          {[
            { n: cuenta("espera"), t: "Me esperan" },
            { n: cuenta("volver"), t: "No contestó" },
            { n: cuenta("fuera"), t: "Otro día" },
            { n: cuenta("sin_llamar"), t: "Falta llamar" },
          ].map((c) => (
            <div key={c.t} className="flex flex-col items-center gap-0.5 rounded-xl border border-[#e3e3e3] bg-white px-1 py-2">
              <span className="text-xl font-bold">{c.n}</span>
              <span className="text-center text-[11px] text-[#636363]">{c.t}</span>
            </div>
          ))}
        </div>

        {siguiente ? (
          <button type="button" onClick={() => setAbierto(siguiente.itemId)} className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-primario text-[15px] font-bold text-white">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" />
            </svg>
            Llamar al siguiente · #{siguiente.numero}
          </button>
        ) : (
          pedidos.length > 0 && (
            <Link href={`${base}${consulta}`} className="flex min-h-[52px] items-center justify-center rounded-xl bg-primario text-[15px] font-bold text-white no-underline">
              {proximo ? `Ya llamaste a todos · vuelve a intentar a las ${horaPanama(proximo)}` : "Ya llamaste a todos · ver mi ruta en orden"}
            </Link>
          )
        )}
        <span className="text-xs text-[#636363]">Primero los que no has llamado; los que no contestaron vuelven a salir en media hora.</span>
      </div>

      <div className="flex flex-1 flex-col gap-2 px-3.5 pt-2.5 pb-4">
        {pedidos.length === 0 && <p className="m-0 rounded-[14px] border border-dashed border-[#dcc6f3] bg-white px-4 py-6 text-center text-sm text-[#636363]">No tienes pedidos en ruta hoy.</p>}
        {lista.map((p) => {
          const g = grupoRuta(p.llamada);
          return (
            <button
              key={p.itemId}
              type="button"
              onClick={() => setAbierto(p.itemId)}
              className="flex items-center justify-between gap-2 rounded-[14px] border border-[#e3e3e3] bg-white px-3 py-2.5 text-left text-[#18181b]"
            >
              <span className="flex min-w-0 flex-col gap-1">
                <span className="flex items-center gap-1.5">
                  <b className="text-sm">#{p.numero}</b>
                  <span className="rounded-full bg-primario-suave px-1.5 py-px text-[11px] font-semibold text-[#5b2386]">{(p.tienda ?? "Sin tienda").toUpperCase()}</span>
                  <span className="truncate text-xs text-[#636363]">{p.cliente?.corregimiento?.trim() || "Sin zona"}</span>
                </span>
                <span className="truncate text-xs text-[#3f3f46]">{p.productos.length ? `${p.productos[0]}${p.productos.length > 1 ? ` +${p.productos.length - 1}` : ""}` : "Productos: en la ficha"}</span>
              </span>
              <span className={`shrink-0 rounded-lg border px-2 py-1 text-right text-[11px] font-semibold ${ESTILO[g]}`}>{textoLlamada(p.llamada)}</span>
            </button>
          );
        })}
      </div>

      {elegido && <HojaLlamada pedido={elegido} delivery={delivery} ficha={`${base}/pedido/${elegido.itemId}${consulta}`} alCerrar={() => setAbierto(null)} />}
    </div>
  );
}
