"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Tooltip } from "@/components/ui/tooltip";
import { Ventana } from "@/components/ui/ventana";
import { diaCorto } from "@/lib/meta-ads/decision-anuncio";
import { cambioDeCpa, cpa, dolares, resultado } from "@/lib/meta-ads/metricas";
import { NUNCA } from "@/lib/meta-ads/sugerencias";
import { hrefDePestana } from "@/lib/pestanas";
import type { CampanaVista } from "@/lib/meta-ads/vistas";
import { useDecisiones } from "./decidir";
import { NOMBRE_VEREDICTO, veredictoDe, type Veredicto } from "./def-campanas";
import { InsigniaPrioridad, Resultado } from "./piezas";

export const COLOR_VEREDICTO: Record<Veredicto, string> = { deja: "var(--success)", pierde: "var(--destructive)", poca_data: "var(--warning)", sin_gasto: "var(--grafica-5)" };

/** En Campañas, la lista escucha este aviso para abrir la ficha encima del panel, sin recargar. */
export const EVENTO_ABRIR_CAMPANA = "anuncios-meta:abrir-campana";

const diaSiguiente = (fecha: string) => new Date(new Date(`${fecha}T00:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10);

/** Las campañas de un grupo, lo que más importa primero: la que más pierde, la que más deja o la que más gastó. */
function ordenar(campanas: CampanaVista[], v: Veredicto) {
  const valor = (c: CampanaVista) => (v === "pierde" ? -resultado(c.r, c.tope) : v === "deja" ? resultado(c.r, c.tope) : c.r.gasto);
  return [...campanas].sort((a, b) => valor(b) - valor(a));
}

/** «Para después: vuelve el 9 dic», si la persona omitió alguna sugerencia de esta campaña. */
function Omitida({ id }: { id: string }) {
  const { ocultas, vuelve } = useDecisiones();
  const suyas = [...ocultas].filter((k) => k.endsWith(`:${id}`));
  if (suyas.length === 0) return null;
  const fechas = suyas.map((k) => vuelve[k]).filter((f): f is string => !!f && f !== NUNCA).sort();
  return <span className="block text-xs text-muted-foreground">La omitiste en tus pendientes{fechas[0] ? ` · vuelve el ${diaCorto(diaSiguiente(fechas[0]))}` : ""}</span>;
}

const CAMBIO = { mejoro: { texto: "Mejoró", clase: "bg-success-soft text-success" }, empeoro: { texto: "Empeoró", clase: "bg-destructive-soft text-destructive" }, igual: { texto: "Sigue igual", clase: "bg-muted text-muted-foreground" } } as const;

/** Si mejoró frente al periodo anterior del mismo largo, con el CPA que tenía. */
function FrenteAAntes({ c }: { c: CampanaVista }) {
  const como = cambioDeCpa(c.antes, c.r);
  if (!como || !c.antes) return null;
  const antes = cpa(c.antes);
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className={`rounded-full px-2 py-0.5 font-medium ${CAMBIO[como].clase}`}>{CAMBIO[como].texto}</span>
      <span className="text-muted-foreground tabular-nums">antes CPA {antes === null ? "sin compras" : dolares(antes)}</span>
    </span>
  );
}

/** El nombre de la campaña, que abre su ficha: aquí mismo en Campañas; desde Resumen, yendo a Campañas con la misma cuenta y periodo. */
function NombreCampana({ c, enCampanas }: { c: CampanaVista; enCampanas: boolean }) {
  const actual = useSearchParams();
  const clase = "block w-full cursor-pointer break-words text-left text-sm font-medium underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground";
  if (enCampanas)
    return (
      <button type="button" className={clase} onClick={() => window.dispatchEvent(new CustomEvent(EVENTO_ABRIR_CAMPANA, { detail: c.id }))}>
        {c.nombre}
      </button>
    );
  const base = hrefDePestana("/anuncios-meta/campanas", "/anuncios-meta", new URLSearchParams(actual.toString()));
  return (
    <Link href={`${base}${base.includes("?") ? "&" : "?"}abrir=${c.id}`} className={clase}>
      {c.nombre}
    </Link>
  );
}

/**
 * La leyenda de «Cómo van» (7 dic 2026, pedido de Jhokser): tocar «Está perdiendo», «Deja ganancia» o «Poca data» muestra cuáles son, aunque sus sugerencias se hayan dejado para después. Usa las mismas campañas
 * del gráfico, así que respeta la cuenta y el periodo elegidos.
 */
export function LeyendaDeVeredictos({ campanas, explica, conPorcentaje = false, enCampanas = false }: { campanas: CampanaVista[]; explica?: Record<Veredicto, string>; conPorcentaje?: boolean; enCampanas?: boolean }) {
  const [abierto, setAbierto] = useState<Veredicto | null>(null);
  const grupos: Record<Veredicto, CampanaVista[]> = { deja: [], pierde: [], poca_data: [], sin_gasto: [] };
  for (const c of campanas) grupos[veredictoDe(c)].push(c);
  const tipos = Object.keys(grupos) as Veredicto[];
  const lista = abierto ? ordenar(grupos[abierto], abierto) : [];
  return (
    <>
      <ul role="list" className="m-0 flex list-none flex-col gap-0.5 p-0 text-sm">
        {tipos.map((v) => {
          const n = grupos[v].length;
          const fila = (
            <>
              <span className="inline-flex items-center gap-2">
                <span aria-hidden="true" className="h-2.5 w-2.5 rounded-[3px]" style={{ background: COLOR_VEREDICTO[v] }} />
                {NOMBRE_VEREDICTO[v]}
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold tabular-nums">
                {n}
                {conPorcentaje && <span className="text-xs font-normal text-muted-foreground">{Math.round((n / campanas.length) * 100)} %</span>}
                <span aria-hidden="true" className={`text-muted-foreground ${n ? "" : "invisible"}`}>›</span>
              </span>
            </>
          );
          const clase = "flex min-h-8 w-full items-center justify-between gap-3 rounded-md px-2 text-left";
          return (
            <li key={v}>
              {n > 0 ? (
                <button type="button" aria-haspopup="dialog" aria-label={`Ver las ${n} campañas: ${NOMBRE_VEREDICTO[v]}`} onClick={() => setAbierto(v)} className={`${clase} cursor-pointer hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground`}>
                  {fila}
                </button>
              ) : explica ? (
                <Tooltip texto={explica[v]}>
                  <span tabIndex={0} className={`${clase} text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground`}>
                    {fila}
                  </span>
                </Tooltip>
              ) : (
                <span className={`${clase} text-muted-foreground`}>{fila}</span>
              )}
            </li>
          );
        })}
      </ul>
      {abierto && (
        <Ventana abierto alCerrar={() => setAbierto(null)} titulo={`${NOMBRE_VEREDICTO[abierto]} · ${lista.length} ${lista.length === 1 ? "campaña" : "campañas"}`} lado="derecha">
          <div className="flex flex-col gap-3 p-4">
            {explica && <p className="m-0 text-xs text-muted-foreground">{explica[abierto]}</p>}
            <ul role="list" className="m-0 flex list-none flex-col divide-y divide-border rounded-lg border border-border p-0">
              {lista.map((c) => {
                const costo = cpa(c.r);
                return (
                  <li key={c.id} className="flex flex-col gap-1 px-3 py-2.5">
                    <NombreCampana c={c} enCampanas={enCampanas} />
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {c.cuentaNombre} · {dolares(c.r.gasto)} gastados · {c.r.compras} {c.r.compras === 1 ? "compra" : "compras"} · CPA {costo === null ? "sin compras" : dolares(costo)} (tope {dolares(c.tope)})
                    </span>
                    <span className="flex flex-wrap items-center gap-2 text-xs">
                      <span>
                        <Resultado r={c.r} tope={c.tope} /> estimado
                      </span>
                      <FrenteAAntes c={c} />
                      <InsigniaPrioridad pendiente={c.pendiente} />
                      {c.activa ? null : <span className="text-muted-foreground">Apagada en Meta</span>}
                    </span>
                    <Omitida id={c.id} />
                  </li>
                );
              })}
            </ul>
          </div>
        </Ventana>
      )}
    </>
  );
}
