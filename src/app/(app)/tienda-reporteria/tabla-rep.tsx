"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ContenedorTabla } from "@/components/tabla/contenedor-tabla";
import { claseCeldaColumna, claseEncabezadoColumna, claseFilaEncabezado } from "@/components/tabla/estilos-tabla";
import { Paginacion } from "@/components/tabla/paginacion";
import { EstadoVacio } from "@/components/ui/estado-vacio";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { nombreArchivoCsv, type CeldaCsv } from "@/lib/tabla/csv";
import { tamanoDePagina } from "@/lib/tabla/filas-por-pagina";
import { calcularPagina } from "@/lib/tabla/paginacion";
import { useFilasPorPagina } from "@/components/tabla/usar-filas-por-pagina";

export interface ColumnaRep<T> {
  id: string;
  titulo: string;
  /** Lo que sale en la descarga (y en la celda, si no hay `celda`). */
  valor: (f: T) => CeldaCsv;
  celda?: (f: T) => ReactNode;
  derecha?: boolean;
}

export const dinero = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
export const cuantos = (n: number) => `${n} ${n === 1 ? "pedido" : "pedidos"}`;
export const diaCorto = (iso: string | null | undefined) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("es-PA", { day: "numeric", month: "short", timeZone: "UTC" }) : "—");

export const porciento = (parte: number, total: number) => (total > 0 ? `${((parte / total) * 100).toFixed(1)} %` : "—");

/** Fechas, números enteros y montos van como tales en el Excel; lo demás, como texto. */
function tipoDeColumna(valores: CeldaCsv[]): "texto" | "entero" | "dinero" | "fecha" {
  const v = valores.filter((x) => x !== null && x !== undefined && x !== "");
  if (!v.length) return "texto";
  if (v.every((x) => typeof x === "number")) return v.every((x) => Number.isInteger(x)) ? "entero" : "dinero";
  return v.every((x) => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x)) ? "fecha" : "texto";
}

/** La tabla de las pestañas de la Reportería: paginada, con «Descargar» lo que se ve. */
export function TablaRep<T>({ clave, etiqueta, filas, columnas, llave, vacio, extra, alAbrir, antesDeDescargar }: { clave: string; etiqueta: string; filas: T[]; columnas: ColumnaRep<T>[]; llave: (f: T) => string; vacio: string; extra?: ReactNode; /** Pulsar la fila la abre; un botón, un enlace o un campo de adentro hace lo suyo. */ alAbrir?: (f: T) => void; /** Se llama antes de descargar; con false no se descarga. */ antesDeDescargar?: (formato: "Excel", filas: number) => Promise<boolean> }) {
  const [pedida, setPedida] = useState(1);
  const [elegidas] = useFilasPorPagina();
  const pagina = calcularPagina(filas.length, tamanoDePagina(elegidas, 50), pedida);
  const visibles = useMemo(() => filas.slice(pagina.inicio, pagina.fin), [filas, pagina.inicio, pagina.fin]);

  const [bajando, setBajando] = useState(false);
  const { mostrarToast } = useToast();
  async function descargar() {
    setBajando(true);
    try {
      if (antesDeDescargar && !(await antesDeDescargar("Excel", filas.length))) throw new Error("sin registro");
      const { filasAXlsx } = await import("@/lib/proveedor/excel");
      const datos = filas.map((f) => columnas.map((c) => c.valor(f)));
      const cols = columnas.map((c, i) => ({ titulo: c.titulo, tipo: tipoDeColumna(datos.map((d) => d[i])) }));
      const archivo = await filasAXlsx(etiqueta, cols, datos.map((d) => d.map((v) => (typeof v === "number" || typeof v === "string" ? v : v === null || v === undefined ? null : String(v)))));
      const url = URL.createObjectURL(new Blob([archivo as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = nombreArchivoCsv(clave, new Date()).replace(/\.csv$/, ".xlsx");
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      mostrarToast("No se pudo armar el Excel. Vuelve a intentarlo.", "destructive");
    } finally {
      setBajando(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">{extra}</div>
        <button type="button" onClick={descargar} disabled={!filas.length || bajando} className={`min-h-9 rounded-md border border-border-control bg-card px-3 text-[13px] font-medium hover:bg-muted disabled:opacity-40 ${anilloFoco}`}>
          {bajando ? "Preparando…" : "Descargar Excel"}
        </button>
      </div>
      {!filas.length ? (
        <EstadoVacio mensaje={vacio} />
      ) : (
        <ContenedorTabla ariaLabel={etiqueta}>
          <table className="tabla-datos w-full text-sm">
            <thead>
              <tr className={claseFilaEncabezado}>
                {columnas.map((c) => (
                  <th key={c.id} scope="col" className={`${claseEncabezadoColumna} whitespace-nowrap ${c.derecha ? "text-right" : ""}`}>
                    {c.titulo}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibles.map((f) => (
                <tr
                  key={llave(f)}
                  onClick={alAbrir ? (e) => !(e.target as HTMLElement).closest("a, button, input, select, label") && !window.getSelection()?.toString() && alAbrir(f) : undefined}
                  className={`border-b border-border/60 align-top last:border-0 hover:bg-muted/40 ${alAbrir ? "cursor-pointer" : ""}`}
                >
                  {columnas.map((c) => (
                    <td key={c.id} className={`${claseCeldaColumna} ${c.derecha ? "text-right tabular-nums" : ""}`}>
                      {c.celda ? c.celda(f) : (c.valor(f) ?? "—")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </ContenedorTabla>
      )}
      <Paginacion pagina={pagina} nombre={{ singular: "fila", plural: "filas" }} alIrA={setPedida} />
    </div>
  );
}

/** Los botones que encienden o eligen algo (columnas, filtros). */
export function BotonFiltro({ activo, alPulsar, children }: { activo: boolean; alPulsar: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={activo}
      onClick={alPulsar}
      className={`min-h-9 rounded-md border px-3 text-[13px] font-medium ${activo ? "border-foreground bg-foreground text-background" : "border-border-control bg-card hover:bg-muted"} ${anilloFoco}`}
    >
      {children}
    </button>
  );
}

export function EnlacePedido({ numero, alAbrir }: { numero: string; alAbrir: () => void }) {
  return (
    <button type="button" onClick={alAbrir} className={`self-start rounded text-left font-semibold whitespace-nowrap text-primario underline-offset-2 hover:underline ${anilloFoco}`}>
      {numero}
    </button>
  );
}
