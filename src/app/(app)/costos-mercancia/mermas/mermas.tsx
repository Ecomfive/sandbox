"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { FilaKpiAF4, KpiAF4 } from "@/components/af4/kpi-af4";
import { ContenedorTabla } from "@/components/tabla/contenedor-tabla";
import { claseCeldaColumna, claseEncabezadoColumna, claseFilaEncabezado } from "@/components/tabla/estilos-tabla";
import { Badge } from "@/components/ui/badge";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { dinero } from "@/lib/af4/formato";
import type { CasoMerma } from "@/lib/finanzas/cargar-mermas";
import { formatearFecha } from "@/lib/formato";
import { ETIQUETA_ESTADO_CASO, MOTIVO_CORTO, RESULTADOS_RECLAMO, esOrigenDePerdida, etiquetaOrigen, lineasParaLibro, numeroDiferencia, type EstadoCaso, type Motivo } from "@/lib/wms/diferencias";
import { anotarReclamo, aprobarMermas, marcarCobradoClicksi, pasarMermasAlLibro, quitarMermaDelLibro } from "./actions";
import { useListasEspacio } from "@/components/espacio-contexto";

const usd = (v: number) => dinero(v, "USD", { decimales: 2 });
const usdU = (v: number) => dinero(v, "USD", { decimales: 4 });
const entero = (n: number) => n.toLocaleString("es-PA");

type Vista = "revisar" | "aprobar" | "libro" | "clicksi" | "todo";
const VISTAS: { id: Vista; etiqueta: string; estados: EstadoCaso[] | null }[] = [
  { id: "revisar", etiqueta: "Reclamos y por revisar", estados: ["reclamo_abierto", "sin_costo"] },
  { id: "aprobar", etiqueta: "Mermas por aprobar", estados: ["merma_por_aprobar"] },
  { id: "libro", etiqueta: "Mermas por pasar al libro", estados: ["merma_aprobada"] },
  { id: "clicksi", etiqueta: "Por cobrar a Clicksi", estados: ["por_cobrar"] },
  { id: "todo", etiqueta: "Todo", estados: null },
];
const TONO: Record<EstadoCaso, "neutral" | "warning" | "success" | "destructive" | "azul"> = {
  informativo: "neutral",
  sin_costo: "destructive",
  reclamo_abierto: "warning",
  reclamo_resuelto: "success",
  merma_por_aprobar: "warning",
  merma_aprobada: "azul",
  en_libro: "success",
  por_cobrar: "warning",
  cobrado: "success",
};

/**
 * Mermas y reclamos: lo de Recepción y Defectuosos con su costo. Cada vista es un paso: revisar reclamos, aprobar mermas,
 * pasarlas al libro (una línea por tienda y origen) y cobrarle a Clicksi lo suyo.
 */
export function Mermas({ casos, puedeEscribir, puedeLibro }: { casos: CasoMerma[]; puedeEscribir: boolean; puedeLibro: boolean }) {
  const { principal } = useListasEspacio();
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, start] = useTransition();
  const [vista, setVista] = useState<Vista>(() => VISTAS.find((v) => v.estados && casos.some((c) => v.estados!.includes(c.estado)))?.id ?? "todo");
  const meses = useMemo(() => [...new Set(casos.map((c) => c.fecha.slice(0, 7)))].sort().reverse(), [casos]);
  const [mes, setMes] = useState("");
  const [marcados, setMarcados] = useState<Set<string>>(new Set());

  const cuenta = (estados: EstadoCaso[]) => casos.filter((c) => estados.includes(c.estado));
  const suma = (lista: CasoMerma[]) => lista.reduce((t, c) => t + (c.monto ?? 0), 0);
  const estados = VISTAS.find((v) => v.id === vista)?.estados ?? null;
  const visibles = casos.filter((c) => (!estados || estados.includes(c.estado)) && (!mes || c.fecha.startsWith(mes)));
  const elegidos = visibles.filter((c) => marcados.has(c.id));
  const conCasilla = puedeEscribir && (vista === "aprobar" || vista === "libro" || vista === "clicksi");
  const cambiarVista = (v: Vista) => {
    setVista(v);
    setMarcados(new Set());
  };
  const alternar = (id: string) =>
    setMarcados((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const todos = visibles.length > 0 && visibles.every((c) => marcados.has(c.id));
  const hacer = (accion: () => Promise<{ error?: string }>, exito: string) =>
    start(async () => {
      const r = await accion();
      if (r.error) return mostrarToast(r.error, "destructive");
      mostrarToast(exito, "success");
      setMarcados(new Set());
      router.refresh();
    });
  const lineas = vista === "libro" ? lineasParaLibro(elegidos.filter((c) => c.costo).map((c) => ({ id: c.id, numero: c.numero, fecha: c.fecha, origen: c.origen, asume: c.asume, unidades: c.unidades, costo: c.costo as number }))) : [];

  return (
    <div className="flex flex-col gap-4">
      <FilaKpiAF4>
        <KpiAF4 titulo="Reclamos abiertos" tono={cuenta(["reclamo_abierto"]).length ? "warning" : "neutral"} valor={entero(cuenta(["reclamo_abierto"]).length)} subtexto={usd(suma(cuenta(["reclamo_abierto"])))} />
        <KpiAF4 titulo="Mermas por aprobar" tono={cuenta(["merma_por_aprobar"]).length ? "warning" : "neutral"} valor={entero(cuenta(["merma_por_aprobar"]).length)} subtexto={usd(suma(cuenta(["merma_por_aprobar"])))} />
        <KpiAF4 titulo="Por pasar al libro" valor={entero(cuenta(["merma_aprobada"]).length)} subtexto={usd(suma(cuenta(["merma_aprobada"])))} />
        {principal && <KpiAF4 titulo="Por cobrar a Clicksi" valor={entero(cuenta(["por_cobrar"]).length)} subtexto={usd(suma(cuenta(["por_cobrar"])))} />}
      </FilaKpiAF4>

      <div className="flex flex-wrap items-end gap-3">
        <div role="group" aria-label="Qué ver" className="flex flex-wrap gap-1">
          {VISTAS.filter((v) => principal || v.id !== "clicksi").map((v) => {
            const n = v.estados ? cuenta(v.estados).length : casos.length;
            return (
              <button key={v.id} type="button" aria-pressed={vista === v.id} onClick={() => cambiarVista(v.id)} className={`min-h-9 rounded-md border px-3 text-sm ${vista === v.id ? "border-foreground bg-foreground text-background" : "border-border-control hover:bg-muted"} ${anilloFoco}`}>
                {v.etiqueta} <span className="tabular-nums opacity-80">{n}</span>
              </button>
            );
          })}
        </div>
        <label className="ml-auto flex flex-col gap-1">
          <span className="text-xs font-semibold text-muted-foreground">Mes</span>
          <select value={mes} onChange={(e) => { setMes(e.target.value); setMarcados(new Set()); }} className={`${fieldClassSm} min-w-32`}>
            <option value="">Todos</option>
            {meses.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
      </div>

      {conCasilla && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-4 py-3">
          <p className="m-0 text-sm">
            <strong className="tabular-nums">{elegidos.length}</strong> elegidas · <strong className="tabular-nums">{usd(suma(elegidos))}</strong>
          </p>
          {vista === "libro" && lineas.length > 0 && (
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-xs text-muted-foreground">
              {lineas.map((l) => (
                <li key={l.clave}>
                  {l.periodo.slice(0, 7)} · {l.asume} · {etiquetaOrigen(l.origen)}: <span className="tabular-nums text-foreground">{usd(l.monto)}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="ml-auto flex flex-wrap gap-2">
            {vista === "aprobar" && (
              <button type="button" disabled={pendiente || !elegidos.length} onClick={() => hacer(() => aprobarMermas([...marcados], true), "Mermas aprobadas")} className={`min-h-10 rounded-md bg-foreground px-4 text-sm font-semibold text-background disabled:bg-muted disabled:text-muted-foreground ${anilloFoco}`}>
                Aprobar mermas
              </button>
            )}
            {vista === "libro" && (
              <>
                <button type="button" disabled={pendiente || !elegidos.length} onClick={() => hacer(() => aprobarMermas([...marcados], false), "Volvieron a por aprobar")} className={`min-h-10 rounded-md border border-border-control px-3 text-sm hover:bg-muted disabled:text-muted-foreground ${anilloFoco}`}>
                  Quitar aprobación
                </button>
                <button
                  type="button"
                  disabled={pendiente || !elegidos.length || !puedeLibro}
                  onClick={() => {
                    if (!confirm(`¿Pasar al libro ${elegidos.length} mermas por ${usd(suma(elegidos))} en ${lineas.length} ${lineas.length === 1 ? "línea" : "líneas"}?`)) return;
                    hacer(() => pasarMermasAlLibro([...marcados]), "Mermas pasadas al libro");
                  }}
                  className={`min-h-10 rounded-md bg-foreground px-4 text-sm font-semibold text-background disabled:bg-muted disabled:text-muted-foreground ${anilloFoco}`}
                >
                  Pasar al libro
                </button>
              </>
            )}
            {vista === "clicksi" && (
              <button type="button" disabled={pendiente || !elegidos.length} onClick={() => hacer(() => marcarCobradoClicksi([...marcados], true), "Marcado como cobrado a Clicksi")} className={`min-h-10 rounded-md bg-foreground px-4 text-sm font-semibold text-background disabled:bg-muted disabled:text-muted-foreground ${anilloFoco}`}>
                Marcar cobrado en su factura
              </button>
            )}
          </div>
          {vista === "libro" && !puedeLibro && <p className="m-0 w-full text-xs text-warning">Para pasar al libro necesitas poder modificar el Libro de movimientos.</p>}
        </div>
      )}

      <ContenedorTabla ariaLabel="Mermas y reclamos">
        <table className="tabla-datos w-full min-w-[70rem] border-collapse text-sm">
          <thead>
            <tr className={claseFilaEncabezado}>
              {conCasilla && (
                <th scope="col" className={`${claseEncabezadoColumna} w-8`}>
                  <input type="checkbox" aria-label="Marcar todas las que se ven" checked={todos} onChange={() => setMarcados(todos ? new Set() : new Set(visibles.map((c) => c.id)))} />
                </th>
              )}
              <th scope="col" className={claseEncabezadoColumna}>N.º y fecha</th>
              <th scope="col" className={claseEncabezadoColumna}>Origen</th>
              <th scope="col" className={claseEncabezadoColumna}>Producto</th>
              <th scope="col" className={`${claseEncabezadoColumna} text-right`}>Unidades</th>
              <th scope="col" className={`${claseEncabezadoColumna} text-right`}>Costo (u.)</th>
              <th scope="col" className={`${claseEncabezadoColumna} text-right`}>Monto</th>
              <th scope="col" className={claseEncabezadoColumna}>La asume</th>
              <th scope="col" className={claseEncabezadoColumna}>Estado</th>
              <th scope="col" className={claseEncabezadoColumna}>Detalle y pruebas</th>
            </tr>
          </thead>
          <tbody>
            {visibles.length === 0 && (
              <tr>
                <td colSpan={conCasilla ? 10 : 9} className="px-4 py-8 text-center text-sm text-muted-foreground">
                  Nada en esta vista.
                </td>
              </tr>
            )}
            {visibles.map((c) => (
              <tr key={c.id} className="border-b border-border align-top">
                {conCasilla && (
                  <td className={claseCeldaColumna}>
                    <input type="checkbox" aria-label={`Elegir ${numeroDiferencia(c.numero)}`} checked={marcados.has(c.id)} onChange={() => alternar(c.id)} />
                  </td>
                )}
                <td className={`${claseCeldaColumna} whitespace-nowrap`}>
                  <span className="block font-medium">{numeroDiferencia(c.numero)}</span>
                  <span className="block text-xs text-muted-foreground">{formatearFecha(c.fecha)}</span>
                </td>
                <td className={claseCeldaColumna}>
                  {etiquetaOrigen(c.origen)}
                  {esOrigenDePerdida(c.origen) ? "" : ` · ${MOTIVO_CORTO[c.motivo as Motivo] ?? c.motivo}`}
                  <span className="block text-xs text-muted-foreground">{c.compra ?? (c.pedido ? `Pedido ${c.pedido}` : c.tienda)}</span>
                </td>
                <td className={claseCeldaColumna}>{c.producto}</td>
                <td className={`${claseCeldaColumna} text-right tabular-nums`}>{entero(c.unidades)}</td>
                <td className={`${claseCeldaColumna} text-right tabular-nums`}>{c.costo ? usdU(c.costo) : "—"}</td>
                <td className={`${claseCeldaColumna} text-right tabular-nums font-semibold`}>{c.monto !== null ? usd(c.monto) : "—"}</td>
                <td className={claseCeldaColumna}>{c.tratamiento === "informativo" ? "—" : c.asume}</td>
                <td className={claseCeldaColumna}>
                  <Badge tone={TONO[c.estado]}>{ETIQUETA_ESTADO_CASO[c.estado]}</Badge>
                  {c.tratamiento === "reclamo" && <Reclamo caso={c} puedeEscribir={puedeEscribir && !c.aprobadaPor && !c.movimientoId} alGuardar={() => router.refresh()} />}
                  {c.aprobadaPor && <span className="mt-0.5 block text-xs text-muted-foreground">Aprobó {c.aprobadaPor}</span>}
                  {c.cobradoPor && <span className="mt-0.5 block text-xs text-muted-foreground">Cobró {c.cobradoPor}</span>}
                  {c.estado === "en_libro" && c.movimientoId && puedeEscribir && puedeLibro && (
                    <button
                      type="button"
                      disabled={pendiente}
                      onClick={() => {
                        if (!confirm("¿Quitar del libro la línea de este registro? Todos los registros de esa línea vuelven a «Merma aprobada».")) return;
                        hacer(() => quitarMermaDelLibro(c.movimientoId as string), "Línea quitada del libro");
                      }}
                      aria-label={`Quitar del libro la línea de ${numeroDiferencia(c.numero)}`}
                      className={`mt-1 block rounded border border-border-control px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted ${anilloFoco}`}
                    >
                      Quitar del libro
                    </button>
                  )}
                  {c.estado === "cobrado" && puedeEscribir && (
                    <button type="button" disabled={pendiente} onClick={() => hacer(() => marcarCobradoClicksi([c.id], false), "Volvió a por cobrar")} aria-label={`Devolver ${numeroDiferencia(c.numero)} a por cobrar`} className={`mt-1 block rounded border border-border-control px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted ${anilloFoco}`}>
                      Deshacer
                    </button>
                  )}
                </td>
                <td className={claseCeldaColumna}>
                  {c.descripcion && <span className="block text-xs">{c.descripcion}</span>}
                  {c.pedido && (
                    <span className="block text-xs text-muted-foreground">
                      Pedido {c.pedido}
                      {c.guia ? ` · guía ${c.guia}` : ""}
                      {c.transportista ? ` · ${c.transportista}` : ""}
                      {c.fechaDevolucion ? ` · devuelto el ${formatearFecha(c.fechaDevolucion)}` : ""}
                    </span>
                  )}
                  {c.culpaNuestra && <span className="block text-xs text-warning">Mal empaquetado nuestro</span>}
                  <span className="mt-0.5 flex flex-wrap gap-1">
                    {c.pruebas.map((p, i) => (
                      <a key={p.url} href={p.url} target="_blank" rel="noopener noreferrer" className={`rounded border border-border-control px-1.5 py-0.5 text-xs hover:bg-muted ${anilloFoco}`}>
                        {p.video ? "Video" : "Foto"} {i + 1}
                        <span className="sr-only"> de {numeroDiferencia(c.numero)} (se abre en otra pestaña)</span>
                      </a>
                    ))}
                  </span>
                  {c.por && <span className="mt-0.5 block text-xs text-muted-foreground">Registró {c.por}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ContenedorTabla>
    </div>
  );
}

/** En qué quedó el reclamo al proveedor: lo anota Compras. «No respondió» lo pasa a merma. */
function Reclamo({ caso, puedeEscribir, alGuardar }: { caso: CasoMerma; puedeEscribir: boolean; alGuardar: () => void }) {
  const { mostrarToast } = useToast();
  const [pendiente, start] = useTransition();
  const [resultado, setResultado] = useState(caso.reclamoResultado ?? "");
  const [nota, setNota] = useState(caso.reclamoNota ?? "");
  const cambio = resultado !== (caso.reclamoResultado ?? "") || nota !== (caso.reclamoNota ?? "");
  if (!puedeEscribir)
    return caso.reclamoResultado ? (
      <span className="mt-0.5 block text-xs text-muted-foreground">
        {RESULTADOS_RECLAMO.find((r) => r.id === caso.reclamoResultado)?.etiqueta}
        {caso.reclamoNota ? `: ${caso.reclamoNota}` : ""}
        {caso.reclamoPor ? ` · ${caso.reclamoPor}` : ""}
      </span>
    ) : null;
  return (
    <span className="mt-1 flex flex-col gap-1">
      <select aria-label={`En qué quedó el reclamo ${numeroDiferencia(caso.numero)}`} value={resultado} disabled={pendiente} onChange={(e) => setResultado(e.target.value)} className={`${fieldClassSm} w-52`}>
        <option value="">Reclamo abierto</option>
        {RESULTADOS_RECLAMO.map((r) => (
          <option key={r.id} value={r.id}>
            {r.etiqueta}
          </option>
        ))}
      </select>
      <input aria-label={`Nota del reclamo ${numeroDiferencia(caso.numero)}`} value={nota} disabled={pendiente} maxLength={600} onChange={(e) => setNota(e.target.value)} placeholder="Nota: qué dijo el proveedor" className={`${fieldClassSm} w-52`} />
      {cambio && (
        <button
          type="button"
          disabled={pendiente}
          onClick={() =>
            start(async () => {
              const r = await anotarReclamo(caso.id, resultado, nota);
              if (r.error) return mostrarToast(r.error, "destructive");
              mostrarToast("Reclamo guardado", "success");
              alGuardar();
            })
          }
          className={`w-fit rounded border border-border-control px-2 py-0.5 text-xs font-medium hover:bg-muted ${anilloFoco}`}
        >
          Guardar reclamo
        </button>
      )}
    </span>
  );
}
