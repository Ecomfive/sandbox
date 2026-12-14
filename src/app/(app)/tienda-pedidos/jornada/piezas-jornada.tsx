"use client";

import type { ReactNode } from "react";
import { NOMBRE_SEVERIDAD, type DiaCalculado, type DiaJornada, type Segmento, type Severidad } from "@/lib/jornada/calculo";
import type { AsesorJornada } from "@/lib/jornada/datos";
import { hm } from "@/lib/jornada/zona";

/** Un asesor con sus 14 días ya calculados (los 7 de la semana anterior y los 7 de la elegida). */
export interface Calculado {
  asesor: AsesorJornada;
  dias: DiaJornada[];
}

export const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
export const DIAS_LARGOS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

export const claseChip = (activo: boolean) =>
  `min-h-9 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors ${activo ? "border-foreground bg-foreground text-background" : "border-border bg-card text-muted-foreground hover:bg-muted"}`;

const PUNTO: Record<string, string> = { ok: "bg-success", "0": "bg-muted-foreground", "1": "bg-[#d9a21b]", "2": "bg-[#e0701b]", "3": "bg-destructive" };

/** Un punto de color según la gravedad; el texto que lo acompaña dice lo mismo, así que el color nunca va solo. */
export function Punto({ s }: { s: Severidad | "ok" }) {
  return <span aria-hidden="true" className={`inline-block size-2 shrink-0 rounded-full ${PUNTO[String(s)]}`} />;
}

const PILDORA: Record<Severidad, string> = { 0: "bg-muted text-muted-foreground", 1: "bg-warning-soft text-warning", 2: "bg-warning-soft text-warning", 3: "bg-destructive-soft text-destructive" };

export function Pildora({ s, texto, sobreFondo }: { s: Severidad; texto?: string; sobreFondo?: boolean }) {
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ${sobreFondo ? "bg-card text-current" : PILDORA[s]}`}>{texto ?? NOMBRE_SEVERIDAD[s]}</span>;
}

export function Tarjeta({ titulo, nota, children, sinRelleno, acciones }: { titulo: string; nota?: ReactNode; children: ReactNode; sinRelleno?: boolean; acciones?: ReactNode }) {
  return (
    <section className="min-w-0 rounded-xl border border-border bg-card">
      <header className="flex flex-wrap items-center justify-between gap-2 rounded-t-xl border-b border-border bg-muted px-3.5 py-2.5">
        <h2 className="text-sm font-semibold">{titulo}</h2>
        {nota ? <span className="text-[13px] text-muted-foreground">{nota}</span> : null}
        {acciones}
      </header>
      <div className={sinRelleno ? "" : "px-3.5 pb-3.5 pt-2"}>{children}</div>
    </section>
  );
}

export function Cifra({ titulo, valor, detalle, punto }: { titulo: string; valor: ReactNode; detalle?: ReactNode; punto?: Severidad | "ok" }) {
  return (
    <div className="min-w-0 rounded-[10px] border border-border bg-card px-3.5 py-3">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
        {punto !== undefined && <Punto s={punto} />}
        {titulo}
      </div>
      <div className="my-1 text-2xl font-bold tabular-nums">{valor}</div>
      {detalle ? <div className="text-xs text-muted-foreground">{detalle}</div> : null}
    </div>
  );
}

export function Rejilla({ children, minimo = 176 }: { children: ReactNode; minimo?: number }) {
  return (
    <div className="grid gap-2.5" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(${minimo}px, 1fr))` }}>
      {children}
    </div>
  );
}

const CLASE_SEGMENTO: Record<Segmento["tipo"], string> = { trab: "jornada-trab", fuera: "jornada-fuera", aus: "jornada-aus", alm: "jornada-alm", mal: "jornada-mal" };

export function Leyenda() {
  const items: [string, string][] = [
    ["jornada-plan", "Horario del turno"],
    ["jornada-trab", "Trabajando en el sistema"],
    ["jornada-fuera", "Activo fuera del horario"],
    ["jornada-alm", "Almuerzo"],
    ["jornada-aus", "Sin actividad"],
    ["jornada-mal", "Sin conexión (llegó tarde o salió antes)"],
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
      {items.map(([clase, texto]) => (
        <li key={texto} className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className={`inline-block h-2.5 w-[18px] rounded-sm ${clase}`} />
          {texto}
        </li>
      ))}
    </ul>
  );
}

/** El día completo en una franja, de `desde` a `hasta` (minutos del día). */
export function FranjaDelDia({ dia, desde = 420, hasta = 1320 }: { dia: DiaCalculado; desde?: number; hasta?: number }) {
  const k = 100 / (hasta - desde);
  const pos = (m: number) => Math.max(0, Math.min(100, (m - desde) * k));
  const ancho = (a: number, b: number) => Math.max(0, pos(b) - pos(a));
  const horas = Array.from({ length: Math.floor((hasta - desde) / 120) + 1 }, (_, i) => desde + i * 120);
  return (
    <div>
      <div className="relative h-4 text-[11px] tabular-nums text-muted-foreground" aria-hidden="true">
        {horas.map((m) => (
          <span key={m} className="absolute -translate-x-1/2" style={{ left: `${pos(m)}%` }}>
            {Math.floor(m / 60)}:00
          </span>
        ))}
      </div>
      <div className="relative h-[30px] overflow-hidden rounded-md bg-muted" role="img" aria-label="El día completo: horario, trabajo, almuerzo y pausas">
        <i className="jornada-plan absolute inset-y-0" style={{ left: `${pos(dia.ini)}%`, width: `${ancho(dia.ini, dia.fin)}%` }} />
        {dia.segmentos.map((s, i) => (
          <i key={i} title={`${s.texto}: ${hm(s.desde)} – ${hm(s.hasta)}`} className={`absolute inset-y-0 ${CLASE_SEGMENTO[s.tipo]}`} style={{ left: `${pos(s.desde)}%`, width: `${ancho(s.desde, s.hasta)}%` }} />
        ))}
      </div>
    </div>
  );
}

/** Los 60 minutos de una hora: cada barra dice qué pasó minuto a minuto. */
export function TiraDeHora({ dia, hora }: { dia: DiaCalculado; hora: number }) {
  const a = hora * 60;
  const b = a + 60;
  const trozo = (x: number, y: number) => ({ left: `${((Math.max(x, a) - a) / 0.6).toFixed(2)}%`, width: `${((Math.min(y, b) - Math.max(x, a)) / 0.6).toFixed(2)}%` });
  return (
    <div
      className="relative h-4 min-w-[240px] overflow-hidden rounded-[3px] bg-background"
      style={{ backgroundImage: "linear-gradient(90deg, var(--border) 1px, transparent 1px)", backgroundSize: "25% 100%" }}
      role="img"
      aria-label={`Los minutos de las ${hora}:00`}
    >
      {dia.ini < b && dia.fin > a && <i className="jornada-plan absolute inset-y-0" style={trozo(dia.ini, dia.fin)} />}
      {dia.segmentos
        .filter((s) => Math.min(s.hasta, b) > Math.max(s.desde, a))
        .map((s, i) => (
          <i key={i} className={`absolute inset-y-0 ${CLASE_SEGMENTO[s.tipo]}`} style={trozo(s.desde, s.hasta)} />
        ))}
    </div>
  );
}
