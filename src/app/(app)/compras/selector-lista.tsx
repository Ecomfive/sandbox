"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { anilloFoco } from "@/components/ui/field";
import { LapizIcon } from "@/lib/nav-icons";
import { COLORES_ETIQUETA } from "./selector-etiquetas";
import type { GestionOpciones } from "./tiendas";
import { claseCampoPanel, claseOpcionPanel, PanelCelda, type MotivoCierre } from "./panel-celda";

const normal = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Un nombre nuevo, limpio: sin comas (separan la lista al guardar), sin espacios de más y con un largo razonable. */
export const limpiarNombre = (texto: string) => texto.replace(/,/g, " ").trim().replace(/\s+/g, " ").slice(0, 60);

/**
 * El panel de una lista de nombres, como el de etiquetas de ClickUp: se busca, se pulsa uno para ponerlo o quitarlo, y si lo
 * escrito no existe aparece «Crear …» (también con Enter) y queda puesto ahí mismo. Lo usan la columna Tienda (celda y
 * ficha) y la barra de varias compras. No guarda nada por sí mismo: avisa qué se pulsó y quien lo usa decide.
 *
 * Con `gestion` (destinos y etiquetas, que tienen catálogo propio: migración 1021), cada nombre lleva un lápiz que despliega
 * su color, su nombre (al cambiarlo se cambia en todas las compras) y «Eliminar» (pide confirmar: se quita de las compras que
 * la tienen y deja de ofrecerse); `alRenombrado` y `alEliminado` avisan a quien lo tenga puesto sin guardar. Si la gestión
 * trae grupos (los destinos: Generales, Panamá, México…), la lista se muestra por grupos en ese orden.
 */
export function PanelLista({
  ancla,
  etiqueta,
  ancho = 280,
  opciones,
  marca,
  renderOpcion,
  placeholder,
  alAlternar,
  alCrear,
  alCerrar,
  gestion,
  alRenombrado,
  alEliminado,
}: {
  ancla: RefObject<HTMLElement | null>;
  etiqueta: string;
  ancho?: number;
  /** Todos los nombres que existen. */
  opciones: string[];
  /** Si el nombre está puesto del todo, solo en algunas (varias compras marcadas) o en ninguna. */
  marca: (nombre: string) => "si" | "algunas" | "no";
  /** Cómo se dibuja un nombre (por defecto, el texto). */
  renderOpcion?: (nombre: string) => ReactNode;
  placeholder: string;
  alAlternar: (nombre: string) => void;
  alCrear: (nombre: string) => void;
  alCerrar: (motivo: MotivoCierre) => void;
  gestion?: GestionOpciones | null;
  alRenombrado?: (antes: string, despues: string) => void;
  alEliminado?: (nombre: string) => void;
}) {
  const [busqueda, setBusqueda] = useState("");
  // El nombre cuyo color y nombre se están editando, y lo escrito como nombre nuevo.
  const [editando, setEditando] = useState<string | null>(null);
  const [nombreNuevo, setNombreNuevo] = useState("");
  const [renombrando, setRenombrando] = useState(false);
  // La opción cuya eliminación se está confirmando, y si ya se está eliminando.
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [eliminando, setEliminando] = useState(false);
  // Cuántas compras la tienen (se pregunta al servidor al pedir eliminar: cuenta todas, no solo las de esta vista).
  const [usos, setUsos] = useState<number | null>(null);
  function pedirEliminar(nombre: string) {
    if (!gestion) return;
    setConfirmando(nombre);
    setUsos(null);
    void gestion.usos(nombre).then((n) => setUsos(n), () => setUsos(-1));
  }
  async function eliminar(nombre: string) {
    if (!gestion || eliminando) return;
    setEliminando(true);
    const ok = await gestion.eliminar(nombre);
    setEliminando(false);
    if (!ok) return;
    alEliminado?.(nombre);
    setConfirmando(null);
    setEditando(null);
  }
  async function renombrar(antes: string) {
    const despues = limpiarNombre(nombreNuevo);
    if (!gestion || !despues || despues === antes || renombrando) return;
    setRenombrando(true);
    const ok = await gestion.renombrar(antes, despues);
    setRenombrando(false);
    if (!ok) return;
    alRenombrado?.(antes, despues);
    setEditando(null);
  }
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => {
    campo.current?.focus();
  }, []);

  const q = normal(busqueda);
  const orden = gestion?.orden;
  const lista = [...new Set(opciones)].sort((a, b) => (orden ? orden(a) - orden(b) : 0) || a.localeCompare(b, "es"));
  const visibles = q ? lista.filter((o) => normal(o).includes(q)) : lista;
  const nueva = limpiarNombre(busqueda);
  const puedeCrear = !!nueva && !lista.some((o) => normal(o) === normal(nueva));
  const dibujar = renderOpcion ?? ((n: string) => <span className="truncate">{n}</span>);
  // Por grupos (los destinos): cada opción en cada grupo suyo; un grupo sin opciones visibles no se muestra.
  const gruposDe = gestion?.grupos;
  const ordenGrupos = gestion?.ordenGrupos ?? [];
  const secciones: { grupo: string | null; opciones: string[] }[] = gruposDe
    ? (() => {
        const mapa = new Map<string, string[]>();
        for (const o of visibles) for (const g of gruposDe(o)) mapa.set(g, [...(mapa.get(g) ?? []), o]);
        const rango = (g: string) => (ordenGrupos.includes(g) ? ordenGrupos.indexOf(g) : ordenGrupos.length);
        return [...mapa.keys()].sort((a, b) => rango(a) - rango(b) || a.localeCompare(b, "es")).map((g) => ({ grupo: g, opciones: mapa.get(g) ?? [] }));
      })()
    : [{ grupo: null, opciones: visibles }];

  function crear() {
    if (!puedeCrear) return;
    alCrear(nueva);
    setBusqueda("");
  }

  return (
    <PanelCelda ancla={ancla} etiqueta={etiqueta} ancho={ancho} alCerrar={alCerrar}>
      <input
        ref={campo}
        value={busqueda}
        onChange={(e) => setBusqueda(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          if (puedeCrear) crear();
          else if (visibles.length === 1) alAlternar(visibles[0]);
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        className={claseCampoPanel}
      />
      <ul className="m-0 flex max-h-64 list-none flex-col gap-0.5 overflow-y-auto p-1.5">
        {puedeCrear && (
          <li>
            <button type="button" onClick={crear} className={`${claseOpcionPanel} justify-start hover:bg-muted ${anilloFoco}`}>
              <span className="text-muted-foreground">Crear</span> {dibujar(nueva)}
            </button>
          </li>
        )}
        {secciones.flatMap(({ grupo, opciones: deGrupo }) => [
          ...(grupo ? [<li key={`g-${grupo}`} role="presentation" className="px-2 pt-2 pb-0.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{grupo}</li>] : []),
          ...deGrupo.map((o) => {
          const estado = marca(o);
          const clave = `${grupo ?? ""}|${o}`;
          return (
            <li key={clave} className="flex flex-col">
              <span className="flex items-center gap-1">
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={estado === "si" ? true : estado === "algunas" ? "mixed" : false}
                  onClick={() => alAlternar(o)}
                  className={`${claseOpcionPanel} min-w-0 flex-1 hover:bg-muted ${anilloFoco}`}
                >
                  {dibujar(o)}
                  {estado !== "no" && (
                    <span aria-hidden="true" className="text-xs text-primario">
                      {estado === "si" ? "✓" : "–"}
                    </span>
                  )}
                </button>
                {gestion && (
                  <button
                    type="button"
                    aria-label={`Editar ${o}`}
                    title="Color, nombre o eliminar"
                    aria-expanded={editando === clave}
                    onClick={() => {
                      setEditando((e) => (e === clave ? null : clave));
                      setConfirmando(null);
                      setNombreNuevo(o);
                    }}
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground ${anilloFoco}`}
                  >
                    <LapizIcon className="h-3.5 w-3.5" />
                  </button>
                )}
              </span>
              {gestion && editando === clave && (
                <span className="flex flex-col gap-2 px-2 pt-1 pb-2">
                  <span className="flex items-center gap-1.5">
                    <input
                      value={nombreNuevo}
                      onChange={(e) => setNombreNuevo(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter") return;
                        e.preventDefault();
                        e.stopPropagation();
                        void renombrar(o);
                      }}
                      aria-label={`Nuevo nombre de ${o}`}
                      className="min-w-0 flex-1 rounded-md border border-border-control bg-card px-2 py-1 text-sm"
                    />
                    <button
                      type="button"
                      disabled={renombrando || !limpiarNombre(nombreNuevo) || limpiarNombre(nombreNuevo) === o}
                      onClick={() => void renombrar(o)}
                      className={`rounded-md bg-foreground px-2 py-1 text-xs font-medium text-background disabled:opacity-40 ${anilloFoco}`}
                    >
                      {renombrando ? "…" : "Renombrar"}
                    </button>
                  </span>
                  <span role="group" aria-label={`Colores para ${o}`} className="flex flex-wrap gap-1.5">
                    {COLORES_ETIQUETA.map((color) => (
                      <button
                        key={color}
                        type="button"
                        aria-label={`Color ${color}`}
                        aria-pressed={gestion.colorDe(o) === color}
                        onClick={() => gestion.cambiarColor(o, color)}
                        style={{ backgroundColor: color }}
                        className={`h-5 w-5 rounded-full ${gestion.colorDe(o) === color ? "ring-2 ring-foreground ring-offset-1 ring-offset-card" : ""} ${anilloFoco}`}
                      />
                    ))}
                  </span>
                  {confirmando === o ? (
                    <span role="group" aria-label={`Eliminar ${o}`} className="flex flex-col gap-1.5 rounded-md bg-destructive-soft px-2 py-1.5 text-xs text-destructive">
                      {usos === null
                        ? `Contando las compras que tienen «${o}»…`
                        : usos > 0
                          ? `¿Eliminar «${o}»? Se quita de ${usos} ${usos === 1 ? "compra" : "compras"} y deja de ofrecerse. Queda anotado en la Actividad de cada una.`
                          : usos === 0
                            ? `¿Eliminar «${o}»? Ninguna compra lo tiene; deja de ofrecerse.`
                            : `¿Eliminar «${o}»? Se quita de las compras que lo tienen y deja de ofrecerse.`}
                      <span className="flex gap-1.5">
                        <button
                          type="button"
                          disabled={eliminando || usos === null}
                          onClick={() => void eliminar(o)}
                          className={`rounded-md bg-destructive px-2 py-0.5 font-medium text-white hover:opacity-90 disabled:opacity-50 ${anilloFoco}`}
                        >
                          {eliminando ? "Eliminando…" : "Sí, eliminar"}
                        </button>
                        <button type="button" onClick={() => setConfirmando(null)} className={`rounded-md px-2 py-0.5 text-foreground hover:bg-muted ${anilloFoco}`}>
                          Cancelar
                        </button>
                      </span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => pedirEliminar(o)}
                      className={`inline-flex items-center gap-1 self-start rounded-md px-1.5 py-0.5 text-xs text-destructive hover:bg-destructive-soft ${anilloFoco}`}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
                      </svg>
                      Eliminar {gestion.nombreDe}
                    </button>
                  )}
                </span>
              )}
            </li>
          );
        }),
        ])}
        {visibles.length === 0 && !puedeCrear && <li className="px-2 py-1.5 text-xs text-muted-foreground">Sin resultados.</li>}
      </ul>
    </PanelCelda>
  );
}
