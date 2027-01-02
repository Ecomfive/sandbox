"use client";

import { useState, type PointerEvent, type ReactNode } from "react";
import { TONOS, type Tono } from "./tonos";

/** El cuadro que sigue al cursor; el texto sale del `data-t` de lo que se señala. */
function ConCuadro({ children, className }: { children: ReactNode; className?: string }) {
  const [cuadro, setCuadro] = useState<{ x: number; y: number; texto: string } | null>(null);
  const mover = (e: PointerEvent) => {
    const texto = (e.target as Element).closest<HTMLElement>("[data-t]")?.dataset.t;
    setCuadro(texto ? { x: e.clientX, y: e.clientY, texto } : null);
  };
  return (
    <div className={className} onPointerMove={mover} onPointerLeave={() => setCuadro(null)}>
      {children}
      {cuadro && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-50 max-w-[260px] rounded-md bg-foreground px-2.5 py-1 text-[13px] text-background"
          style={{ left: Math.max(4, Math.min(cuadro.x + 12, window.innerWidth - 272)), top: Math.max(4, cuadro.y - 36) }}
        >
          {cuadro.texto}
        </div>
      )}
    </div>
  );
}

export interface Columna {
  /** Lo que apila la columna, de abajo hacia arriba en el orden contrario al de `tonos`. Lo negativo no se dibuja, pero se dice en `texto`. */
  valores: number[];
  texto: string;
  /** El número que va escrito encima. */
  encima?: string;
}

/** Columnas por día o por mes, con el detalle al señalar y los mismos textos para lectores de pantalla. */
export function Columnas({ datos, etiqueta, eje, alto = 150, maximo, tonos = ["fuerte", "suave"], centrado = false }: { datos: Columna[]; etiqueta: string; eje: string[]; alto?: number; maximo?: number; tonos?: Tono[]; centrado?: boolean }) {
  const suma = (c: Columna) => c.valores.reduce((t, v) => t + Math.max(0, v), 0);
  const tope = Math.max(1, maximo ?? Math.max(...datos.map(suma), 1));
  return (
    <ConCuadro className="mt-5">
      <div aria-hidden="true" className="flex items-end gap-0.5 border-b border-border" style={{ height: alto }}>
        {datos.map((c, i) => {
          const h = (suma(c) / tope) * 100;
          return (
            <div key={i} data-t={c.texto} className="relative flex h-full min-w-0 flex-1 flex-col justify-end hover:bg-muted">
              {c.encima && (
                <span className="absolute left-1/2 -translate-x-1/2 text-[13px] whitespace-nowrap tabular-nums" style={{ bottom: `calc(${h}% + 2px)` }}>
                  {c.encima}
                </span>
              )}
              {c.valores.map((v, j) => (
                <div key={j} className={j === 0 ? "rounded-t-[3px]" : ""} style={{ height: `${(Math.max(0, v) / tope) * 100}%`, background: TONOS[tonos[j] ?? "suave"] }} />
              ))}
            </div>
          );
        })}
      </div>
      <div aria-hidden="true" className="mt-1 flex justify-between text-[13px] text-muted-foreground">
        {eje.map((t, i) => (
          <span key={i} className={centrado ? "flex-1 text-center" : ""}>
            {t}
          </span>
        ))}
      </div>
      <ul className="sr-only" aria-label={etiqueta}>
        {datos.map((c, i) => (
          <li key={i}>{c.texto}</li>
        ))}
      </ul>
    </ConCuadro>
  );
}

export interface Parte {
  etiqueta: string;
  valor: number;
  texto: string;
  tono: Tono;
}

/** Una barra partida (de qué se compone un total). */
export function Pila({ partes, etiqueta }: { partes: Parte[]; etiqueta: string }) {
  const total = partes.reduce((t, p) => t + Math.max(0, p.valor), 0);
  return (
    <ConCuadro>
      <div role="img" aria-label={`${etiqueta}: ${partes.map((p) => p.texto).join("; ")}`} className="flex h-[22px] gap-0.5">
        {total > 0 && partes.filter((p) => p.valor > 0).map((p) => <span key={p.etiqueta} data-t={p.texto} className="block min-w-0.5 rounded-[3px]" style={{ width: `${(p.valor / total) * 100}%`, background: TONOS[p.tono] }} />)}
      </div>
    </ConCuadro>
  );
}

export function Leyenda({ partes }: { partes: { etiqueta: string; tono: Tono; valor?: string }[] }) {
  return (
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px]">
      {partes.map((p) => (
        <span key={p.etiqueta} className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-[3px]" style={{ background: TONOS[p.tono] }} />
          {p.etiqueta}
          {p.valor && <b className="font-semibold tabular-nums">{p.valor}</b>}
        </span>
      ))}
    </div>
  );
}
