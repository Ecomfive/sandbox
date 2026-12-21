"use client";

import { useMemo, useState, type ComponentType, type ReactNode } from "react";
import { Bandera } from "@/components/paises/bandera";
import { AvatarPersona } from "@/components/ui/avatar-persona";
import { anilloFoco, fieldClassSm, labelClassSm } from "@/components/ui/field";
import { BuscarIcon, ChevronRightIcon, EquipoIcon, MundoIcon, PersonaIcon } from "@/lib/nav-icons";
import type { FilaPuesto } from "@/lib/puestos/datos";
import { armarArbol, type Nodo } from "@/lib/puestos/organigrama";
import { bloquesDeRaiz, coincide, colorArea, columnasPorArea, puestosEnRama } from "@/lib/puestos/organigrama-vista";
import { AREAS_PUESTO } from "@/lib/puestos/puesto";
import { libres } from "../def-puestos";
import { FichaPuesto, type OpcionesFicha } from "../ficha-puesto";

type NodoP = Nodo<FilaPuesto>;

interface Contexto {
  abrir: (id: string) => void;
  busqueda: string;
  plegados: Set<string>;
  alternar: (id: string) => void;
}

/**
 * El organigrama (rediseño del 21 dic 2026, pedido de Alcides): arriba el puesto que no reporta a nadie y, debajo, el equipo central (una columna
 * por área) y los países (una columna por país con sus puestos locales); quien reporta a otro cuelga de su jefe con una línea. Cada persona es una tarjeta con su foto y cada plaza libre una tarjeta punteada.
 * Sigue siendo una lista anidada (se lee igual con lector de pantalla y en el celular, donde las columnas se apilan). Tocar una tarjeta abre la
 * ficha del puesto. El buscador resalta lo que coincide; el botón de cada puesto con gente a cargo pliega su rama.
 */
export function VistaOrganigrama({ puestos, opciones, codigoPais, puedeEscribir }: { puestos: FilaPuesto[]; opciones: Omit<OpcionesFicha, "puestos">; codigoPais: string; puedeEscribir: boolean }) {
  const [area, setArea] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [plegados, setPlegados] = useState<Set<string>>(() => new Set());
  const [abierto, setAbierto] = useState<string | null>(null);
  const arbol = useMemo(() => podar(armarArbol(puestos), area), [puestos, area]);
  const lista = puestos.map((p) => ({ id: p.id, nombre: p.nombre, activo: p.activo }));
  const activos = puestos.filter((p) => p.activo);
  const vacantes = activos.reduce((s, p) => s + libres(p), 0);
  const coincidencias = busqueda.trim() ? activos.filter((p) => coincide(p, busqueda)).length : null;
  // Los puestos con gente a cargo por debajo del primer nivel: son los que «Plegar todo» pliega.
  const plegables = useMemo(() => conHijos(arbol.flatMap((r) => r.hijos)), [arbol]);
  const todoPlegado = plegables.length > 0 && plegables.every((id) => plegados.has(id));
  const ctx: Contexto = {
    abrir: setAbierto,
    busqueda,
    plegados,
    alternar: (id) =>
      setPlegados((antes) => {
        const s = new Set(antes);
        if (s.has(id)) s.delete(id);
        else s.add(id);
        return s;
      }),
  };

  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1">
          <span className={labelClassSm}>Buscar</span>
          <span className="relative">
            <BuscarIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input type="search" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Persona o puesto" className={`${fieldClassSm} w-60 pl-8`} />
          </span>
        </label>
        <label className="flex flex-col gap-1">
          <span className={labelClassSm}>Área</span>
          <select value={area} onChange={(e) => setArea(e.target.value)} className={`${fieldClassSm} w-56`}>
            <option value="">Todas las áreas</option>
            {AREAS_PUESTO.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
        {plegables.length > 0 && (
          <button
            type="button"
            onClick={() => setPlegados(todoPlegado ? new Set() : new Set(plegables))}
            className={`h-9 rounded-lg border border-border-control bg-card px-3 text-sm font-medium hover:bg-muted ${anilloFoco}`}
          >
            {todoPlegado ? "Desplegar todo" : "Plegar todo"}
          </button>
        )}
        <p className="m-0 ml-auto flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
          {coincidencias !== null ? (
            `${coincidencias} ${coincidencias === 1 ? "coincidencia" : "coincidencias"}`
          ) : (
            <>
              {activos.length} {activos.length === 1 ? "puesto" : "puestos"}
              {vacantes > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span aria-hidden="true" className="h-2 w-2 rounded-full bg-warning" />
                  {vacantes} {vacantes === 1 ? "vacante" : "vacantes"}
                </>
              )}
            </>
          )}
        </p>
      </div>

      {arbol.length === 0 ? (
        <p className="rounded-[10px] border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">{area ? "No hay puestos en esta área." : "Todavía no hay puestos."}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-8 p-0">
          {arbol.map((raiz) => (
            <Raiz key={raiz.puesto.id} nodo={raiz} ctx={ctx} />
          ))}
        </ul>
      )}

      <FichaPuesto puesto={puestos.find((p) => p.id === abierto)} opciones={{ ...opciones, puestos: lista }} codigoPais={codigoPais} puedeEscribir={puedeEscribir} alCerrar={() => setAbierto(null)} />
    </>
  );
}

/** Deja solo las ramas que tienen algún puesto del área (con sus jefes, para que se vea dónde cuelgan). */
function podar(nodos: NodoP[], area: string): NodoP[] {
  if (!area) return nodos;
  return nodos.flatMap((n) => {
    const hijos = podar(n.hijos, area);
    return n.puesto.area === area || hijos.length > 0 ? [{ ...n, hijos }] : [];
  });
}

function conHijos(nodos: NodoP[]): string[] {
  return nodos.flatMap((n) => (n.hijos.length ? [n.puesto.id, ...conHijos(n.hijos)] : []));
}

/** El puesto de arriba (sin jefe), centrado, y debajo dos bloques: el equipo central (columnas por área) y los países (una columna por país). */
function Raiz({ nodo, ctx }: { nodo: NodoP; ctx: Contexto }) {
  const { central, paises } = bloquesDeRaiz(nodo.hijos);
  const columnasCentral = columnasPorArea(central);
  const hayAmbos = columnasCentral.length > 0 && paises.length > 0;
  return (
    <li className="flex flex-col items-center">
      <div className="flex w-full max-w-sm flex-col gap-2">
        <Tarjetas puesto={nodo.puesto} ctx={ctx} grande aCargo={nodo.hijos.length} />
      </div>
      {(columnasCentral.length > 0 || paises.length > 0) && (
        <>
          <span aria-hidden="true" className="h-5 w-px bg-border-control" />
          <div className="flex w-full flex-col gap-5">
            {columnasCentral.length > 0 && (
              <Bloque titulo="Equipo central" icono={EquipoIcon} conMarco={hayAmbos}>
                {columnasCentral.map((c) => (
                  <Columna key={c.area} encabezado={<span className="truncate">{c.area}</span>} clase={colorArea(c.area)} nodos={c.nodos} ctx={ctx} />
                ))}
              </Bloque>
            )}
            {paises.length > 0 && (
              <Bloque titulo="Países" icono={MundoIcon} conMarco={hayAmbos}>
                {paises.map((p) => (
                  <Columna
                    key={p.codigo}
                    encabezado={
                      <span className="flex min-w-0 items-center gap-1.5">
                        <Bandera codigo={p.codigo} />
                        <span className="truncate">{p.nombre}</span>
                      </span>
                    }
                    clase="bg-muted text-foreground"
                    nodos={p.nodos}
                    ctx={ctx}
                  />
                ))}
              </Bloque>
            )}
          </div>
        </>
      )}
    </li>
  );
}

function Bloque({ titulo, icono: Icono, conMarco, children }: { titulo: string; icono: ComponentType<{ className?: string }>; conMarco: boolean; children: ReactNode }) {
  return (
    <section aria-label={titulo} className={conMarco ? "rounded-2xl border border-border bg-card/40 p-4" : ""}>
      {conMarco && (
        <h2 className="m-0 mb-3 flex items-center gap-2 text-sm font-semibold">
          <Icono aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
          {titulo}
        </h2>
      )}
      <ul className="m-0 grid w-full list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]">{children}</ul>
    </section>
  );
}

function Columna({ encabezado, clase, nodos, ctx }: { encabezado: ReactNode; clase: string; nodos: NodoP[]; ctx: Contexto }) {
  const total = nodos.reduce((t, n) => t + puestosEnRama(n), 0);
  return (
    <li className="flex min-w-0 flex-col gap-2">
      <h3 className={`m-0 flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs font-semibold ${clase}`}>
        {encabezado}
        <span className="tabular-nums">
          {total}
          <span className="sr-only"> {total === 1 ? "puesto" : "puestos"}</span>
        </span>
      </h3>
      <Rama nodos={nodos} ctx={ctx} />
    </li>
  );
}

function Rama({ nodos, ctx, anidada }: { nodos: NodoP[]; ctx: Contexto; anidada?: boolean }) {
  return (
    <ul className={`m-0 flex list-none flex-col gap-2 p-0 ${anidada ? "ml-3 border-l-2 border-border-control pl-3" : ""}`}>
      {nodos.map((n) => {
        // Mientras se busca, todo queda desplegado para que se vea lo que coincide.
        const plegado = !ctx.busqueda.trim() && ctx.plegados.has(n.puesto.id);
        return (
          <li key={n.puesto.id} className="flex flex-col gap-2">
            <Tarjetas puesto={n.puesto} ctx={ctx} aCargo={n.hijos.length} />
            {n.hijos.length > 0 && (
              <button
                type="button"
                onClick={() => ctx.alternar(n.puesto.id)}
                aria-expanded={!plegado}
                className={`inline-flex min-h-8 w-fit items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground ${anilloFoco}`}
              >
                <ChevronRightIcon aria-hidden="true" className={`h-3.5 w-3.5 transition-transform motion-reduce:transition-none ${plegado ? "" : "rotate-90"}`} />
                {n.hijos.length} a cargo<span className="sr-only"> de {n.puesto.nombre}</span>
              </button>
            )}
            {n.hijos.length > 0 && !plegado && <Rama nodos={n.hijos} ctx={ctx} anidada />}
          </li>
        );
      })}
    </ul>
  );
}

/** Una tarjeta por persona que ocupa el puesto y una punteada por cada plaza libre. Todas abren la ficha del puesto. */
function Tarjetas({ puesto, ctx, grande, aCargo }: { puesto: FilaPuesto; ctx: Contexto; grande?: boolean; aCargo: number }) {
  const buscando = ctx.busqueda.trim() !== "";
  const resaltada = buscando && coincide(puesto, ctx.busqueda);
  const estado = !buscando ? "" : resaltada ? "ring-2 ring-primario" : "opacity-40";
  const base = `flex w-full min-w-0 items-center gap-2.5 rounded-xl border text-left transition-colors hover:bg-muted ${grande ? "px-4 py-3" : "px-3 py-2"} ${anilloFoco} ${estado}`;
  const vacantes = libres(puesto);
  const detalle = grande && aCargo > 0 ? `${puesto.nombre} · ${aCargo} a cargo` : puesto.nombre;
  return (
    <>
      {puesto.ocupantes.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => ctx.abrir(puesto.id)}
          aria-label={`${o.nombre || o.email}, ${puesto.nombre}. Abrir la ficha del puesto`}
          className={`${base} bg-card ${grande ? "border-primario" : "border-border"}`}
        >
          <AvatarPersona nombre={o.nombre} email={o.email} avatarUrl={o.avatarUrl} tamano={grande ? "md" : "sm"} />
          <span className="flex min-w-0 flex-col">
            <span className={`truncate font-semibold ${grande ? "text-base" : "text-sm"}`}>{o.nombre || o.email}</span>
            <span className="truncate text-xs text-muted-foreground">{detalle}</span>
          </span>
        </button>
      ))}
      {Array.from({ length: vacantes }, (_, i) => (
        <button
          key={`vacante-${i}`}
          type="button"
          onClick={() => ctx.abrir(puesto.id)}
          aria-label={`Plaza vacante de ${puesto.nombre}. Abrir la ficha del puesto`}
          className={`${base} border-dashed border-border-control bg-transparent`}
        >
          <span aria-hidden="true" className={`flex shrink-0 items-center justify-center rounded-full border border-dashed border-border-control text-muted-foreground ${grande ? "h-10 w-10" : "h-8 w-8"}`}>
            <PersonaIcon className="h-4 w-4" />
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-warning" />
              Vacante
            </span>
            <span className="truncate text-xs text-muted-foreground">{detalle}</span>
          </span>
        </button>
      ))}
    </>
  );
}
