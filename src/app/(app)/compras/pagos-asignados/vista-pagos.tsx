"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { FotoAmpliable } from "@/components/ui/foto-ampliable";
import { useToast } from "@/components/ui/toast";
import { clavePago, cortoQuienPaga, QUIEN_PAGA, totalDePagos } from "@/lib/compras/pagos-finanzas";
import { deshacerPagoFinanzas, marcarPagadosFinanzas } from "./actions";
import type { FilaPago, FilaPagado, PanelPagos } from "./datos";

type Vista = "primeros" | "recibida" | "pagados";

const dinero = (n: number | null) => (n === null ? "—" : `$${n.toLocaleString("es-PA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const dia = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("es-PA", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—");
const claseQuien = (activa: boolean) =>
  `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium ${anilloFoco} ${activa ? "border-primario bg-primario-suave text-primario" : "border-border bg-card text-foreground-soft hover:bg-muted"}`;
const claseVista = (activa: boolean) =>
  `inline-flex min-h-10 items-center gap-2 rounded-lg border px-3.5 text-sm font-medium ${anilloFoco} ${activa ? "border-primario bg-primario-suave text-primario" : "border-border bg-card text-foreground-soft hover:bg-muted"}`;

/**
 * Compras › Pagos asignados (5 dic 2026, pedido de Hernán): lo que Francis le asignó a Finanzas (Panamá, México o Costa Rica desde el 9 dic 2026), en una lista y no compra por compra, separada en «Primeros pagos» (de la mercancía en
 * producción o en camino) y «Mercancía recibida» (el segundo pago de lo que ya llegó a bodega). Se eligen uno o varios y «Marcar pagado» con el día; lo pagado pasa a «Pagados», donde se puede
 * deshacer. Arriba se elige de quién de Finanzas ver (todas, PA, MX o CR). Un solo tono, compacto.
 */
export function VistaPagos({ panel: completo }: { panel: PanelPagos }) {
  const [quien, setQuien] = useState<string>("todas");
  const deQuien = <T extends FilaPago>(filas: T[]) => (quien === "todas" ? filas : filas.filter((f) => f.quien === quien));
  const panel = { ...completo, primeros: deQuien(completo.primeros), recibida: deQuien(completo.recibida), pagados: deQuien(completo.pagados) };
  const [vista, setVista] = useState<Vista>(completo.primeros.length === 0 && completo.recibida.length > 0 ? "recibida" : "primeros");
  const tPrimeros = totalDePagos(panel.primeros);
  const tRecibida = totalDePagos(panel.recibida);
  const pendientesDe = (valor: string) => [...completo.primeros, ...completo.recibida].filter((f) => valor === "todas" || f.quien === valor).length;
  const resumen = (n: number, t: { total: number }) => `${n}${panel.verMontos && n > 0 ? ` · ${dinero(t.total)}` : ""}`;

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="De quién de Finanzas" className="flex flex-wrap gap-1.5">
        {[{ valor: "todas", corto: "Todas" }, ...QUIEN_PAGA].map((q) => (
          <button key={q.valor} type="button" onClick={() => setQuien(q.valor)} aria-pressed={quien === q.valor} className={claseQuien(quien === q.valor)}>
            {"etiqueta" in q ? q.etiqueta : q.corto} <span className="tabular-nums text-muted-foreground">{pendientesDe(q.valor)}</span>
          </button>
        ))}
      </nav>
      <nav aria-label="Qué pagos ver" className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setVista("primeros")} aria-pressed={vista === "primeros"} className={claseVista(vista === "primeros")}>
          Primeros pagos <span className="tabular-nums">({resumen(panel.primeros.length, tPrimeros)})</span>
        </button>
        <button type="button" onClick={() => setVista("recibida")} aria-pressed={vista === "recibida"} className={claseVista(vista === "recibida")}>
          Mercancía recibida <span className="tabular-nums">({resumen(panel.recibida.length, tRecibida)})</span>
        </button>
        <button type="button" onClick={() => setVista("pagados")} aria-pressed={vista === "pagados"} className={claseVista(vista === "pagados")}>
          Pagados <span className="tabular-nums">({panel.pagados.length})</span>
        </button>
      </nav>
      <p className="m-0 text-sm text-muted-foreground">
        {vista === "primeros"
          ? "El primer pago de las compras que Francis asignó a Finanzas (mercancía en producción o en camino)."
          : vista === "recibida"
            ? "El segundo pago de lo que ya llegó a bodega y Francis asignó a Finanzas."
            : "Lo marcado pagado en los últimos 60 días."}
      </p>
      {vista === "pagados" ? (
        <ListaPagados filas={panel.pagados} verMontos={panel.verMontos} />
      ) : (
        <ListaPorPagar key={`${vista}-${quien}`} filas={vista === "primeros" ? panel.primeros : panel.recibida} verMontos={panel.verMontos} puedeMarcar={panel.puedeMarcar} hoy={panel.hoy} recibida={vista === "recibida"} />
      )}
    </div>
  );
}

function Producto({ f }: { f: FilaPago }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      {f.foto ? (
        <FotoAmpliable src={f.foto} alt={f.productos[0] ?? f.orden} className="h-10 w-10 shrink-0 rounded-md border border-border object-cover" />
      ) : (
        <span aria-hidden="true" className="h-10 w-10 shrink-0 rounded-md border border-border bg-muted" />
      )}
      <div className="min-w-0">
        <p className="m-0 truncate text-sm font-medium">
          {f.productos[0] ?? "Sin producto"}
          {f.productos.length > 1 && <span className="font-normal text-muted-foreground"> y {f.productos.length - 1} más</span>}
        </p>
        <p className="m-0 text-xs text-muted-foreground tabular-nums">
          {f.orden}
          {f.codigo ? ` · ${f.codigo}` : ""}
          {f.pais ? ` · ${f.pais}` : ""}
          {f.unidades != null ? ` · ${f.unidades.toLocaleString("es-PA")} u.` : ""}
          {f.quien ? ` · ${cortoQuienPaga(f.quien)}` : ""}
        </p>
      </div>
    </div>
  );
}

function ListaPorPagar({ filas, verMontos, puedeMarcar, hoy, recibida }: { filas: FilaPago[]; verMontos: boolean; puedeMarcar: boolean; hoy: string; recibida: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [diaPago, setDiaPago] = useState(hoy);
  const [pendiente, start] = useTransition();
  const elegibles = filas.filter((f) => f.monto !== null);
  const elegidas = filas.filter((f) => marcadas.has(clavePago(f.compraId, f.pago)));
  const t = totalDePagos(elegidas);
  const todas = elegibles.length > 0 && elegidas.length === elegibles.length;

  if (filas.length === 0) return <p className="m-0 rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">{recibida ? "No hay mercancía recibida por pagar." : "No hay primeros pagos por hacer."}</p>;

  const alternar = (f: FilaPago) =>
    setMarcadas((antes) => {
      const nuevo = new Set(antes);
      const k = clavePago(f.compraId, f.pago);
      if (nuevo.has(k)) nuevo.delete(k);
      else nuevo.add(k);
      return nuevo;
    });

  function marcar() {
    start(async () => {
      const r = await marcarPagadosFinanzas(
        elegidas.map((f) => ({ compraId: f.compraId, pago: f.pago, monto: f.monto })),
        diaPago,
      );
      if (r.error) {
        mostrarToast(r.error, "destructive");
        return;
      }
      mostrarToast(r.marcados === 1 ? "Un pago marcado pagado." : `${r.marcados} pagos marcados pagados.`);
      setMarcadas(new Set());
      router.refresh();
    });
  }

  const total = totalDePagos(filas);
  return (
    <div className="flex flex-col gap-3">
      {puedeMarcar && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primario/30 bg-primario-suave px-3 py-2 text-sm">
          <label className="flex min-h-9 cursor-pointer items-center gap-2 font-medium">
            <input type="checkbox" checked={todas} onChange={() => setMarcadas(todas ? new Set() : new Set(elegibles.map((f) => clavePago(f.compraId, f.pago))))} className="h-4 w-4 accent-[var(--primario)]" />
            {todas ? "Quitar la selección" : "Elegir todos"}
          </label>
          <span className="ml-auto flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5">
              <span className="text-muted-foreground">Pagado el</span>
              <input type="date" value={diaPago} max={hoy} onChange={(e) => setDiaPago(e.target.value)} className={fieldClassSm} />
            </label>
            <button type="button" disabled={pendiente || elegidas.length === 0 || !diaPago} onClick={marcar} className={`inline-flex min-h-9 items-center rounded-md bg-primario px-3.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50 ${anilloFoco}`}>
              {pendiente ? "Guardando…" : `Marcar pagado${elegidas.length ? ` (${elegidas.length}${verMontos ? ` · ${dinero(t.total)}` : ""})` : ""}`}
            </button>
          </span>
        </div>
      )}
      <ul className="m-0 flex list-none flex-col divide-y divide-border rounded-lg border border-border bg-card p-0">
        {filas.map((f) => {
          const k = clavePago(f.compraId, f.pago);
          return (
            <li key={k} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2 sm:grid-cols-[auto_minmax(0,1fr)_9rem_7rem_7rem]">
              {puedeMarcar ? (
                <label className="flex min-h-10 min-w-8 cursor-pointer items-center justify-center">
                  <input type="checkbox" checked={marcadas.has(k)} disabled={f.monto === null} onChange={() => alternar(f)} className="h-4 w-4 accent-[var(--primario)]" />
                  <span className="sr-only">Elegir {f.orden}</span>
                </label>
              ) : (
                <span />
              )}
              <Producto f={f} />
              <span className="hidden text-xs text-muted-foreground sm:block">{f.etapa}</span>
              <span className="hidden text-xs text-muted-foreground tabular-nums sm:block">
                {recibida ? "Llegó" : "1.er pago"} {dia(f.fecha)}
              </span>
              <span className="text-right text-sm font-semibold tabular-nums">{f.monto === null ? <span className="text-xs font-normal text-destructive">{verMontos ? "Sin monto" : "—"}</span> : dinero(f.monto)}</span>
            </li>
          );
        })}
      </ul>
      {verMontos && (
        <p className="m-0 text-right text-sm">
          Total: <span className="font-semibold tabular-nums">{dinero(total.total)}</span>
          {total.sinMonto > 0 && <span className="text-muted-foreground"> · {total.sinMonto === 1 ? "1 sin monto (anótalo en la compra)" : `${total.sinMonto} sin monto (anótalos en la compra)`}</span>}
        </p>
      )}
    </div>
  );
}

function ListaPagados({ filas, verMontos }: { filas: FilaPagado[]; verMontos: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, start] = useTransition();
  if (filas.length === 0) return <p className="m-0 rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">Todavía no hay pagos marcados.</p>;

  function deshacer(id: string) {
    start(async () => {
      const r = await deshacerPagoFinanzas(id);
      if (r.error) mostrarToast(r.error, "destructive");
      else {
        mostrarToast("Listo: el pago volvió a su lista.");
        router.refresh();
      }
    });
  }

  return (
    <ul className="m-0 flex list-none flex-col divide-y divide-border rounded-lg border border-border bg-card p-0">
      {filas.map((f) => (
        <li key={f.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_8rem_10rem_7rem_auto]">
          <Producto f={f} />
          <span className="hidden text-xs text-muted-foreground sm:block">{f.pago === 1 ? "Primer pago" : "Mercancía recibida"}</span>
          <span className="hidden text-xs text-muted-foreground sm:block">
            {dia(f.dia)}
            {f.pagadoPor ? ` · ${f.pagadoPor}` : ""}
          </span>
          <span className="text-right text-sm font-semibold tabular-nums">{verMontos ? dinero(f.monto) : "—"}</span>
          {f.puedeDeshacer ? (
            <button type="button" disabled={pendiente} onClick={() => deshacer(f.id)} className={`min-h-9 rounded-md px-2 text-xs font-medium text-primario underline-offset-2 hover:underline disabled:opacity-50 ${anilloFoco}`}>
              Deshacer
            </button>
          ) : (
            <span className="hidden sm:block" />
          )}
        </li>
      ))}
    </ul>
  );
}
