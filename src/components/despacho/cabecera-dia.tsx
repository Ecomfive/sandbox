"use client";

import { useId, useMemo, useState } from "react";
import { anilloFoco, fieldClass } from "@/components/ui/field";

export interface ResumenDelivery {
  courier: string;
  asignados: number;
  entregados: number;
  pendientes: number;
}

const fechaLarga = (dia: string) => {
  const d = new Date(`${dia}T12:00:00Z`);
  return { semana: d.toLocaleDateString("es-PA", { weekday: "long", timeZone: "UTC" }), fecha: `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}` };
};

/**
 * Envíos Delivery › Asignación del día (29 dic 2026, pedido de María José, pantalla 1 del PDF): la fecha bien grande, «Cambiar el día» y «Escoger
 * delivery» con buscador (los repartidores no salen todos juntos). Con un delivery elegido, su nombre, «Cambiar de delivery» y los estados con su conteo.
 */
export function CabeceraDia({
  dia,
  hoy,
  deliverys,
  elegido,
  alElegir,
  alCambiarDia,
  conteos,
  estados,
  alFiltrar,
}: {
  dia: string;
  hoy: string;
  deliverys: ResumenDelivery[];
  /** El courier elegido, o null para escoger. "" = los pedidos sin repartidor. */
  elegido: string | null;
  alElegir: (courier: string | null) => void;
  alCambiarDia: (dia: string) => void;
  conteos: { id: string; nombre: string; cuantos: number }[];
  estados: string[];
  alFiltrar: (id: string) => void;
}) {
  const [texto, setTexto] = useState("");
  const [abierto, setAbierto] = useState(false);
  const lista = useId();
  const { semana, fecha } = fechaLarga(dia);
  const coinciden = useMemo(() => {
    const t = texto.trim().toUpperCase();
    return deliverys.filter((d) => !t || (d.courier || "SIN REPARTIDOR").toUpperCase().includes(t)).slice(0, 12);
  }, [deliverys, texto]);
  const total = conteos.reduce((s, c) => s + c.cuantos, 0);

  return (
    <section aria-label="Día y delivery" className="flex flex-col gap-3 rounded-xl border border-primario/30 bg-card p-4">
      <div className="flex flex-wrap items-end gap-x-5 gap-y-2">
        <div className="flex flex-col">
          <span className="text-xs text-muted-foreground">Estás viendo el {semana}</span>
          <span className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            {fecha}
            {dia === hoy && <span className="rounded-md bg-primario px-2 py-0.5 text-[11px] font-semibold text-white">HOY</span>}
          </span>
        </div>
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
          Cambiar el día
          <input type="date" value={dia} onChange={(e) => e.target.value && alCambiarDia(e.target.value)} className={`${fieldClass} font-normal`} />
        </label>

        {elegido === null ? (
          <div className="relative flex min-w-64 flex-1 flex-col gap-1 text-xs font-semibold text-muted-foreground">
            <label htmlFor={`${lista}-q`}>Escoger delivery</label>
            <input
              id={`${lista}-q`}
              role="combobox"
              aria-expanded={abierto}
              aria-controls={lista}
              aria-autocomplete="list"
              value={texto}
              autoComplete="off"
              placeholder={deliverys.length ? "Escribe su nombre" : "Nadie tiene pedidos este día"}
              onChange={(e) => {
                setTexto(e.target.value);
                setAbierto(true);
              }}
              onFocus={() => setAbierto(true)}
              onBlur={() => setTimeout(() => setAbierto(false), 150)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && coinciden[0]) alElegir(coinciden[0].courier);
                if (e.key === "Escape") setAbierto(false);
              }}
              className={`${fieldClass} font-normal`}
            />
            {abierto && coinciden.length > 0 && (
              <ul id={lista} role="listbox" className="absolute top-full z-20 mt-1 flex max-h-80 w-full list-none flex-col overflow-auto rounded-md border border-border bg-card p-1 shadow-lg">
                {coinciden.map((d) => (
                  <li key={d.courier || "sin"} role="option" aria-selected={false}>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => alElegir(d.courier)}
                      className={`flex w-full items-center justify-between gap-3 rounded px-2.5 py-2 text-left text-sm font-medium text-foreground hover:bg-primario-suave ${anilloFoco}`}
                    >
                      <span>{d.courier || "Sin repartidor"}</span>
                      <span className="text-[11px] font-normal text-muted-foreground">
                        {d.asignados} asignados · {d.entregados} entregados · {d.pendientes} pendientes
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col">
              <span className="text-xs text-muted-foreground">Delivery</span>
              <span className="text-lg font-bold">{elegido || "Sin repartidor"}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setTexto("");
                alElegir(null);
              }}
              className={`min-h-9 rounded-md border border-border px-3 text-[13px] font-medium ${anilloFoco}`}
            >
              Cambiar de delivery
            </button>
          </div>
        )}
      </div>

      {elegido !== null && (
        <div role="group" aria-label="Filtrar por estado" className="flex flex-wrap gap-1.5">
          <button type="button" aria-pressed={estados.length === 0} onClick={() => alFiltrar("")} className={chip(estados.length === 0)}>
            Todo <b>{total}</b>
          </button>
          {conteos.map((c) => (
            <button key={c.id} type="button" aria-pressed={estados.includes(c.id)} onClick={() => alFiltrar(c.id)} className={chip(estados.includes(c.id))}>
              {c.nombre} <b>{c.cuantos}</b>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

const chip = (activo: boolean) =>
  `inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-xs ${activo ? "border-primario bg-primario text-white" : "border-border bg-card text-foreground hover:bg-muted"} ${anilloFoco}`;
