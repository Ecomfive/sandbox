"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { anilloFoco } from "@/components/ui/field";
import { FotoAmpliable } from "@/components/ui/foto-ampliable";
import { AdjuntoIcon } from "@/lib/nav-icons";
import type { Aviso } from "@/lib/agentes/compras/avisos";

const entero = (n: number) => n.toLocaleString("es-PA", { maximumFractionDigits: 0 });
const decimal = (n: number) => n.toLocaleString("es-PA", { maximumFractionDigits: 1 });

type Filtro = "urgente" | "pedir" | "vigilar" | "todos";

const NIVEL = {
  urgente: { texto: "Urgente", punto: "bg-destructive", barra: "bg-destructive", insignia: "border-destructive/30 bg-destructive/10 text-destructive", cifra: "text-destructive" },
  pedir: { texto: "Pedir ya", punto: "bg-warning", barra: "bg-warning", insignia: "border-warning/30 bg-warning/10 text-warning", cifra: "text-warning" },
  vigilar: { texto: "Vigilar", punto: "bg-primario/60", barra: "bg-primario/60", insignia: "border-border bg-muted text-muted-foreground", cifra: "text-foreground" },
} as const;

const TENDENCIA = { sube: "↗ sube", baja: "↘ baja", estable: "→ estable" } as const;

export interface AvisoFila {
  nivel: "urgente" | "pedir" | "vigilar";
  a: Aviso;
}

/** Un dato de la fila: la etiqueta chica arriba y el valor debajo. */
function Dato({ etiqueta, children, tono }: { etiqueta: string; children: React.ReactNode; tono?: string }) {
  return (
    <div className="flex min-w-[4.5rem] flex-col">
      <span className="text-[11px] tracking-wide text-muted-foreground uppercase">{etiqueta}</span>
      <span className={`text-sm font-semibold tabular-nums ${tono ?? ""}`}>{children}</span>
    </div>
  );
}

/**
 * La barra de cobertura: cuánto dura el stock contra lo que tarda una compra nueva. El tope de la barra es lo más largo entre el plazo y
 * lo que alcanza; la marca vertical es el día en que llegaría una compra pedida hoy. Si la barra termina antes de la marca, habrá días sin stock.
 */
function BarraCobertura({ a, barra }: { a: Aviso; barra: string }) {
  const alcanza = a.diasStock ?? 0;
  const total = a.diasConLoQueViene ?? alcanza;
  const tope = Math.max(a.plazoDias, total, 1) * 1.05;
  const pct = (d: number) => `${Math.min(100, Math.max(0, (d / tope) * 100))}%`;
  const sinStock = Math.max(0, a.plazoDias - total);
  return (
    <div className="min-w-[13rem] flex-1">
      <div className="relative h-2 rounded-full bg-muted" role="img" aria-label={`Alcanza ${entero(alcanza)} días; una compra nueva llega en ${a.plazoDias} días`}>
        {total > alcanza && <div className="absolute inset-y-0 left-0 rounded-full bg-primario/25" style={{ width: pct(total) }} />}
        <div className={`absolute inset-y-0 left-0 rounded-full ${barra}`} style={{ width: alcanza > 0 ? pct(alcanza) : "0.5%" }} />
        <div className="absolute -top-1 h-4 w-0.5 rounded bg-foreground/70" style={{ left: pct(a.plazoDias) }} title={`Una compra pedida hoy llega en ${a.plazoDias} días`} />
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">Alcanza {entero(alcanza)} d</span>
        {a.enCamino > 0 && total > alcanza ? ` (${entero(total)} con lo que viene)` : ""} · compra nueva llega en <span className="font-medium text-foreground">{a.plazoDias} d</span>
        {sinStock > 0 ? <span className="text-destructive"> · ~{entero(sinStock)} d sin stock</span> : null}
      </p>
    </div>
  );
}

function Detalle({ a }: { a: Aviso }) {
  const origen = a.plazoOrigen === "producto" ? "lo que tardaron sus compras anteriores" : a.plazoOrigen === "pais" ? "la mediana de las compras del país" : "el valor por defecto";
  return (
    <div className="mt-3 grid gap-3 rounded-lg bg-muted/50 p-3 text-xs sm:grid-cols-2">
      <div className="flex flex-col gap-1">
        <span className="font-semibold text-foreground">Por qué lo avisa</span>
        <span className="text-muted-foreground">{a.motivo}</span>
        <span className="text-muted-foreground">
          El plazo de {a.plazoDias} días sale de {origen}. Venta estimada con confianza {a.confianza}
          {a.agotado ? "; estaba agotado, así que se usó lo que vendía antes de agotarse" : ""}.
        </span>
      </div>
      <div className="flex flex-col gap-1 sm:col-span-2">
        <span className="font-semibold text-foreground">Cuánto se vende de verdad</span>
        <span className="text-muted-foreground">
          Hoy vende <span className="font-medium text-foreground tabular-nums">{decimal(a.porDiaHoy ?? a.porDia)}</span> al día
          {a.porDiaSostenida != null ? (
            <>
              ; antes de las últimas 4 semanas vendía <span className="font-medium text-foreground tabular-nums">{decimal(a.porDiaSostenida)}</span> al día.
            </>
          ) : (
            ". No hay historia suficiente para compararlo con lo normal."
          )}
          {a.pico ? ` Es un pico: se calcula con ${decimal(a.porDia)} (1,5 veces lo normal) y no con ${decimal(a.porDiaHoy ?? a.porDia)}.` : ""}
          {a.pico && a.sugeridoSinAjuste > (a.sugeridoSinTope ?? a.sugerido) ? ` Tomando el pico tal cual se pedirían ${entero(a.sugeridoSinAjuste)} u.` : ""}
          {a.limitadoPorRotacion ? ` Además se limita a ${entero(a.sugerido)} u.: unos 4 meses de venta al ritmo real al que se vendieron los últimos lotes (${decimal(a.ritmoReal ?? 0)} u. por día; sin ese tope serían ${entero(a.sugeridoSinTope)}).` : ""}
        </span>
        {(a.lotes ?? []).length > 0 ? (
          <>
            <span className="mt-1 font-medium text-foreground">Cuánto tardaron en venderse los últimos lotes</span>
            {(a.lotes ?? []).map((l) => (
              <span key={l.numero} className="text-muted-foreground">
                {l.numero}: llegaron <span className="tabular-nums">{entero(l.unidades)}</span> u. el {l.llegada} ·{" "}
                {l.diasEnVender !== null ? (
                  <span className="font-medium text-foreground">se vendieron en {entero(l.diasEnVender)} días ({decimal(l.unidades / l.diasEnVender)} u. por día)</span>
                ) : (
                  <span className="font-medium text-foreground">
                    llevan {entero(l.diasDesdeLlegada)} días y se vendieron {entero(l.vendidas)}
                    {l.diasProyectados ? `: al ritmo actual tardarían ~${entero(l.diasProyectados)} días` : ""}
                  </span>
                )}
              </span>
            ))}
            <span className="text-[11px] text-muted-foreground">Cuenta los días hasta vender tanto como trajo el lote; si había sobrante de otro, parece que rotó más rápido.</span>
          </>
        ) : (
          <span className="text-muted-foreground">Sin lotes anteriores con fecha de llegada para medir cuánto tardaron en venderse.</span>
        )}
      </div>
      <div className="flex flex-col gap-1">
        <span className="font-semibold text-foreground">Lo que ya hay en Compras</span>
        {a.comprasEnCamino.length === 0 && a.cotizaciones.length === 0 && <span className="text-muted-foreground">Ninguna compra ni cotización abierta.</span>}
        {a.comprasEnCamino.map((c) => (
          <span key={c.numero} className="text-muted-foreground">
            <span className="font-medium text-foreground tabular-nums">{entero(c.unidades)} u.</span> en {c.numero} · {c.etapa.replace(/_/g, " ")}
            {c.etaDias !== null ? ` · llega en ${c.etaDias} d` : " · sin fecha de llegada"}
          </span>
        ))}
        {a.cotizaciones.map((c) => (
          <span key={c.numero} className="text-muted-foreground">
            <span className="font-medium text-foreground tabular-nums">{entero(c.unidades)} u.</span> en cotización ({c.numero}): todavía no es una compra
          </span>
        ))}
      </div>
    </div>
  );
}

function Fila({ f, pais }: { f: AvisoFila; pais: string }) {
  const [abierto, setAbierto] = useState(false);
  const n = NIVEL[f.nivel];
  const a = f.a;
  return (
    <li className="px-4 py-4">
      <div className="flex items-start gap-3">
        <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${n.punto}`} aria-hidden />
        {a.foto ? (
          <FotoAmpliable src={a.foto} alt={a.nombre} className="h-16 w-16 shrink-0 rounded-lg border border-border bg-card object-cover" />
        ) : (
          <span role="img" aria-label={`${a.nombre}: sin foto`} className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg border border-dashed border-border text-muted-foreground">
            <AdjuntoIcon className="h-4 w-4" aria-hidden="true" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div className="min-w-0 flex-1 basis-64">
              <p className="text-[15px] leading-snug font-semibold">{a.nombre}</p>
              <p className="mt-0.5 flex flex-wrap items-center gap-2">
                <span className={`rounded-full border px-2 py-px text-[11px] font-medium ${n.insignia}`}>{n.texto}</span>
                <span className="font-mono text-[11px] text-muted-foreground">{a.codigo}</span>
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-3">
              {a.sugerido > 0 && (
                <div className="text-right leading-tight whitespace-nowrap">
                  <span className="block text-[11px] tracking-wide text-muted-foreground uppercase">Pedir</span>
                  <span className="text-lg font-bold tabular-nums">{entero(a.sugerido)} u.</span>
                  {(a.pico || a.limitadoPorRotacion) && a.sugeridoSinAjuste > a.sugerido && <span className="block text-[11px] text-muted-foreground">sin recortar: {entero(a.sugeridoSinAjuste)}</span>}
                  {a.limitadoPorRotacion && <span className="block text-[11px] text-warning">tope por rotación de lotes</span>}
                </div>
              )}
              {a.sugerido > 0 && (
                <Link
                  href={`/compras/lista?ver=${encodeURIComponent(pais)}&reponer=${a.skuId}.${a.sugerido}`}
                  className={`inline-flex items-center rounded-md border border-primario/40 bg-primario-suave px-3 py-1.5 text-xs font-medium whitespace-nowrap text-primario hover:border-primario ${anilloFoco}`}
                >
                  Crear compra
                </Link>
              )}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-3">
            <Dato etiqueta="Stock" tono={a.stock <= 0 ? "text-destructive" : undefined}>
              {entero(a.stock)}
            </Dato>
            <Dato etiqueta="Vende por día">
              {decimal(a.porDia)} <span className="text-xs font-normal text-muted-foreground">{a.pico ? "recortado por pico" : a.agotado ? "estaba agotado" : TENDENCIA[a.tendencia]}</span>
              {a.pico && <span className="block text-[11px] font-normal text-warning">hoy {decimal(a.porDiaHoy ?? a.porDia)} · lo normal ~{decimal(a.porDiaSostenida ?? 0)}</span>}
            </Dato>
            <BarraCobertura a={a} barra={n.barra} />
          </div>

          <button type="button" onClick={() => setAbierto(!abierto)} aria-expanded={abierto} className={`mt-2.5 text-xs font-medium text-primario underline-offset-2 hover:underline ${anilloFoco}`}>
            {abierto ? "Ocultar detalle" : "Ver detalle"}
            {!abierto && (a.comprasEnCamino.length > 0 || a.cotizaciones.length > 0) ? ` · ${a.comprasEnCamino.length ? "tiene compra en camino" : "tiene cotización abierta"}` : ""}
          </button>
          {abierto && <Detalle a={a} />}
        </div>
      </div>
    </li>
  );
}

/**
 * El listado de productos por pedir: cuatro indicadores que también filtran, un buscador y una fila por producto con lo esencial a la vista
 * (cuánto stock, cuánto vende, para cuántos días alcanza contra lo que tarda una compra nueva y cuánto pedir). El resto va en «Ver detalle».
 */
export function PanelAvisos({ avisos, revisados, pais }: { avisos: AvisoFila[]; revisados: number | null; pais: string }) {
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [buscar, setBuscar] = useState("");
  const cuenta = (n: string) => avisos.filter((x) => x.nivel === n).length;
  const visibles = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return avisos.filter((x) => (filtro === "todos" || x.nivel === filtro) && (!q || x.a.nombre.toLowerCase().includes(q) || x.a.codigo.toLowerCase().includes(q)));
  }, [avisos, filtro, buscar]);

  const tarjetas: { id: Filtro; titulo: string; valor: number | null; ayuda: string; tono: string }[] = [
    { id: "urgente", titulo: "Urgentes", valor: cuenta("urgente"), ayuda: "ya no llegan a tiempo", tono: cuenta("urgente") ? "text-destructive" : "" },
    { id: "pedir", titulo: "Pedir ya", valor: cuenta("pedir"), ayuda: "alcanzan, sin margen", tono: cuenta("pedir") ? "text-warning" : "" },
    { id: "vigilar", titulo: "Vigilar", valor: cuenta("vigilar"), ayuda: "cerca de pedir", tono: "" },
    { id: "todos", titulo: "Revisados", valor: revisados, ayuda: "con ventas y activos", tono: "" },
  ];

  return (
    <section aria-labelledby="ag-avisos" className="flex min-w-0 flex-col gap-4">
      <h2 id="ag-avisos" className="sr-only">
        Productos por pedir
      </h2>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tarjetas.map((t) => {
          const activa = filtro === t.id && t.id !== "todos";
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setFiltro(activa || t.id === "todos" ? "todos" : t.id)}
              aria-pressed={activa}
              className={`flex flex-col rounded-[10px] border bg-card px-4 py-3 text-left transition-colors hover:border-primario/50 ${activa ? "border-primario ring-1 ring-primario/30" : "border-border"} ${anilloFoco}`}
            >
              <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{t.titulo}</span>
              <span className={`mt-1 text-3xl leading-none font-bold tabular-nums ${t.tono}`}>{t.valor === null ? "—" : entero(t.valor)}</span>
              <span className="mt-1.5 text-xs text-muted-foreground">{t.ayuda}</span>
            </button>
          );
        })}
      </div>

      <div className="min-w-0 rounded-[10px] border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-t-[10px] border-b border-border bg-muted px-4 py-2.5">
          <p className="text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">
            {filtro === "todos" ? "Productos por pedir" : NIVEL[filtro].texto} ({visibles.length})
          </p>
          <label className="flex items-center gap-2">
            <span className="sr-only">Buscar producto</span>
            <input
              type="search"
              value={buscar}
              onChange={(e) => setBuscar(e.target.value)}
              placeholder="Buscar producto o SKU…"
              className={`h-8 w-56 rounded-md border border-border bg-card px-2.5 text-xs ${anilloFoco}`}
            />
          </label>
        </div>
        {visibles.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">
            {avisos.length === 0 ? "Nada por pedir: todo lo que se vende alcanza hasta que llegue una compra nueva." : "Ningún producto coincide con ese filtro."}
          </p>
        ) : (
          <ul className="divide-y divide-border/60">
            {visibles.map((f) => (
              <Fila key={f.a.clave} f={f} pais={pais} />
            ))}
          </ul>
        )}
        <p className="rounded-b-[10px] border-t border-border/60 px-4 py-2.5 text-xs text-muted-foreground">
          La barra compara cuánto dura el stock contra lo que tarda una compra nueva (la marca negra). «Ya viene» cuenta solo compras en producción o más adelante; una cotización no es mercancía en camino. Lo que se pide deja stock para el plazo, el margen y 30 días más de venta.
        </p>
      </div>
    </section>
  );
}
