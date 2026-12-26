"use client";

// La hoja de Costos de producto (migración 0992): una fila por compra, agrupada por el código único del producto. Lo que
// viene de Compras se ve en gris y no se edita; los costos asociados se escriben en la celda (clic, Enter o salir guardan,
// Escape deja lo que había). El % por financiamiento y el costo total los calcula la base y se ven al momento.

import { useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import type { IconoComp } from "@/components/tabla/botones-vista";
import { TablaDatos, type ColumnaTabla } from "@/components/tabla/tabla-datos";
import { claseCifra } from "@/components/af4/estilos-af4";
import { BotonAgregar } from "@/components/ui/boton-agregar";
import { FichaCrear } from "@/components/ui/ficha-crear";
import { Campo } from "@/components/ui/campo-ficha";
import { Seccion } from "@/components/ui/seccion-ficha";
import { fieldClass, anilloFoco } from "@/components/ui/field";
import { CampoSkuMaestro, ProveedorSkusMaestros, type OpcionSkuMaestro } from "@/components/ui/selector-sku-maestro";
import { Tooltip } from "@/components/ui/tooltip";
import { Ventana } from "@/components/ui/ventana";
import { usePuedeAbrir } from "@/components/modulos-contexto";
import { useToast } from "@/components/ui/toast";
import { CodigosProducto } from "@/components/ui/codigos-producto";
import { fechaCorta, hoyPanama } from "@/lib/af4/fecha";
import { compraAnterior, sugerirPrecio, type CompraDePrecio } from "@/lib/finanzas/precio-sugerido";
import { precioVigente, type PrecioVigencia } from "@/lib/finanzas/precios-tienda";
import { esSuplementoDeCampana } from "@/lib/meta-ads/suplementos";
import { dinero, entero, SIN_DATO } from "@/lib/af4/formato";
import { usd4 } from "./formato";
import { numeroProducto } from "@/lib/wms/codigos-producto";
import { COMISIONES_INFORMATIVAS, COSTOS_ASOCIADOS, ETIQUETA_FINANCIAMIENTO, TIENDAS_PRECIO, VARIACION_AVISO, calcularFila, codigoComparable, esCampoAsociado, finalDeCargaInicial, finalEscritoAMano, margenSobrePrecio, pesoDeFila, r2, repartirPorPeso, sinFinanciamiento, type Aprobacion, type CampoAsociado, type CampoComision, type ResumenProducto, type TiendaPrecio } from "@/lib/finanzas/hoja-costos";
import { KpiFiltro } from "@/components/ui/kpi-filtro";
import { KpiGrid } from "@/components/ui/kpi-card";
import { HistorialGenerico } from "@/components/ui/historial-generico";
import type { FilaHojaVista, PreciosTienda, CompraQuitada, ProductoQuitado, ProductoSinCosto } from "@/lib/finanzas/cargar-hoja-costos";
import { AlertaIcon, CalendarioIcon, CandadoIcon, ComprasIcon, GastoIcon, LapizIcon, PapeleraIcon, ProductoIcon } from "@/lib/nav-icons";
import type { DefTabla } from "@/lib/tabla/motor";
import type { NombreFilas } from "@/lib/tabla/pie";
import { buscarMovimientosCompra, crearCostoManual, decidirCostoFila, devolverCompraAHoja, devolverProductoAHoja, eliminarCostoManual, guardarAsociadosCompra, guardarCostoAsociado, guardarDesgloseFila, guardarNotaYCostoFinal, guardarPrecioTienda, obtenerHistorialCostoFila, quitarCompraDeHoja, quitarProductoDeHoja, type MovimientoLibro } from "./hoja-actions";
import { useListasEspacio } from "@/components/espacio-contexto";

/** Costos y precios por unidad o por compra: siempre con centavos («$3.43»). */
const usd = (v: number) => dinero(v, "USD", { decimales: 2 });
const usdU = usd4;

type Edicion = Partial<Record<CampoAsociado, number>> & {
  comisiones?: Partial<Record<CampoComision, number>>;
  costoTotal?: number;
  nota?: string | null;
  costoFinalManual?: number | null;
  costoFinalExcel?: boolean;
  financiamiento?: number;
  financiamientoTipo?: FilaHojaVista["financiamientoTipo"];
  costoUnitario?: number;
  aprobacion?: Aprobacion | null;
  costoAprobado?: number | null;
  aprobadoPor?: string | null;
};

/** Lo que cambia en pantalla cuando el servidor quitó la aprobación porque el costo calculado cambió. */
const SIN_APROBACION: Edicion = { aprobacion: null, costoAprobado: null, aprobadoPor: null };

interface Contexto {
  puedeEscribir: boolean;
  esAdmin: boolean;
  editar: (id: string, cambio: Edicion) => void;
  abrirNota: (f: FilaHojaVista) => void;
  abrirCompra: (f: FilaHojaVista) => void;
  /** Precio de venta a Kenku y ClickSi por producto, y el costo vigente de cada producto para su margen. */
  precios: PreciosTienda;
  vigente: (skuId: string) => number | null;
  ponerPrecios: (skuId: string, tienda: TiendaPrecio, historial: PrecioVigencia[]) => void;
  /** Las compras de un producto con su costo, para sugerir el precio de una nueva. */
  comprasDe: (skuId: string) => CompraDePrecio[];
  /** Solo la empresa principal vende a Kenku. */
  conKenku: boolean;
}

/** Se puede cambiar: con permiso, y si llegó en un mes ya cerrado, solo un administrador. */
const editable = (f: FilaHojaVista, ctx: Contexto) => ctx.puedeEscribir && (!f.cerrada || ctx.esAdmin);

// Regla de costeo del 16 dic 2026: ya no hay «pendiente de desglosar». Una fila con el costo de la carga inicial se aprueba
// o no como las demás; solo un costo final que escribió una persona queda fuera de la aprobación.
type Estado = "manual" | "aprobado" | "noAprobado" | "porCompletar" | "completo";
const estadoDe = (f: FilaHojaVista): Estado =>
  finalEscritoAMano(f)
    ? "manual"
    : f.aprobacion === "aprobado" && !finalDeCargaInicial(f)
      ? "aprobado"
      : f.aprobacion === "no_aprobado"
        ? "noAprobado"
        : COSTOS_ASOCIADOS.some((c) => f.asociados[c.id] > 0)
          ? "completo"
          : "porCompletar";
const ETIQUETA_ESTADO: Record<Estado, string> = {
  manual: "Costo final manual",
  aprobado: "Costo aprobado",
  noAprobado: "No aprobado",
  porCompletar: "Por aprobar (sin costos asociados)",
  completo: "Por aprobar (con costos asociados)",
};
const PUNTO_ESTADO: Record<Estado, string> = { manual: "bg-muted-foreground", aprobado: "bg-success", noAprobado: "bg-destructive", porCompletar: "bg-warning", completo: "bg-warning" };
const financiamientoDe = (f: FilaHojaVista) => (f.financiamientoTipo ? ETIQUETA_FINANCIAMIENTO[f.financiamientoTipo] : "No aplica (a mano o carga inicial)");

const DEF: DefTabla<FilaHojaVista> = {
  clave: "costos-producto-hoja",
  campos: [
    { id: "producto", etiqueta: "Producto", tipo: "seleccion", valores: (f) => [`${numeroProducto(f.numero)} · ${f.producto}`], agrupable: true },
    { id: "estado", etiqueta: "Estado", tipo: "seleccion", valores: (f) => [ETIQUETA_ESTADO[estadoDe(f)]], agrupable: true },
    { id: "aprobacion", etiqueta: "Aprobación", tipo: "seleccion", valores: (f) => [finalEscritoAMano(f) ? "No aplica (costo final manual)" : f.aprobadoDesfasado ? "Aprobado, el cálculo cambió" : f.aprobacion === "aprobado" ? "Aprobado" : f.aprobacion === "no_aprobado" ? "No aprobado" : "Por aprobar"], agrupable: true },
    { id: "financiamiento", etiqueta: "Financiamiento", tipo: "seleccion", valores: (f) => [financiamientoDe(f)], agrupable: true },
    { id: "cierre", etiqueta: "Mes", tipo: "seleccion", valores: (f) => [f.cerrada ? "Llegó en un mes cerrado" : "Mes abierto"], agrupable: true },
    { id: "origen", etiqueta: "Origen", tipo: "seleccion", valores: (f) => [f.origen === "manual" ? "A mano" : f.origen === "carga_inicial" ? "Carga inicial sin compra" : "Compras"], agrupable: true },
    { id: "texto", etiqueta: "Buscar", tipo: "texto", valor: (f) => `${numeroProducto(f.numero)} ${f.numero ?? ""} ${f.sku} ${f.producto} ${f.codigoCompra}` },
    { id: "llegada", etiqueta: "Llegada", tipo: "fecha", valor: (f) => f.llegada ?? "" },
    { id: "costoTotal", etiqueta: "Costo total unitario", tipo: "numero", valor: (f) => f.costoTotal },
  ],
  vistaInicial: { agrupar: "producto" },
  total: (f) => f.cantidad * f.costoTotal,
};
const NOMBRE: NombreFilas = { singular: "compra", plural: "compras" };
const ICONOS: Record<string, IconoComp> = { producto: ProductoIcon, estado: AlertaIcon, aprobacion: AlertaIcon, financiamiento: GastoIcon, cierre: CalendarioIcon, origen: ComprasIcon, texto: ProductoIcon, llegada: CalendarioIcon, costoTotal: GastoIcon };

/** Una celda de costo asociado: el total de esa compra en USD, editable con un clic. */
function CeldaAsociado({ fila, campo, ctx }: { fila: FilaHojaVista; campo: CampoAsociado; ctx: Contexto }) {
  const valor = fila.asociados[campo] ?? 0;
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState("");
  const [pendiente, start] = useTransition();
  const { mostrarToast } = useToast();
  const etiqueta = COSTOS_ASOCIADOS.find((c) => c.id === campo)!;
  const cancelado = useRef(false);

  if (!editable(fila, ctx)) return <span className={`${claseCifra} ${valor > 0 ? "" : "text-muted-foreground"}`}>{valor > 0 ? usd(valor) : SIN_DATO}</span>;

  const guardar = () => {
    setEditando(false);
    if (cancelado.current) return void (cancelado.current = false);
    const previo = valor;
    start(async () => {
      const r = await guardarCostoAsociado(fila.id, campo, texto);
      if ("error" in r) {
        ctx.editar(fila.id, { [campo]: previo });
        mostrarToast(r.error, "destructive");
      } else ctx.editar(fila.id, { costoTotal: r.costoTotal, ...(r.sinAprobacion ? SIN_APROBACION : {}) });
    });
    const n = Number(texto.replace(/[^0-9.,-]/g, "").replace(",", "."));
    if (Number.isFinite(n) && n >= 0) ctx.editar(fila.id, { [campo]: texto.trim() === "" ? 0 : Math.round(n * 100) / 100 });
  };

  if (editando)
    return (
      <input
        autoFocus
        inputMode="decimal"
        aria-label={`${etiqueta.etiqueta} de ${fila.producto}, compra ${fila.codigoCompra} (total en USD)`}
        className={`w-24 rounded border border-border-control bg-background px-1.5 py-0.5 text-right text-sm ${claseCifra} ${anilloFoco}`}
        value={texto}
        placeholder="0.00"
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            cancelado.current = true;
            (e.target as HTMLInputElement).blur();
          }
        }}
        onBlur={guardar}
      />
    );
  return (
    <button
      type="button"
      onClick={() => {
        setTexto(valor > 0 ? String(valor) : "");
        setEditando(true);
      }}
      aria-label={`${etiqueta.etiqueta} de ${fila.producto}, compra ${fila.codigoCompra}: ${valor > 0 ? usd(valor) : "sin cargar"}. Editar`}
      className={`w-full min-w-16 rounded px-1.5 py-0.5 text-right ${claseCifra} hover:bg-accent ${anilloFoco} ${valor > 0 ? "" : "text-muted-foreground"} ${pendiente ? "opacity-60" : ""}`}
    >
      {valor > 0 ? usd(valor) : "—"}
    </button>
  );
}

/** El precio de venta de un producto a una tienda: el vigente hoy, el mismo en todas sus filas. Se cambia (con su fecha) en una ventana. */
function CeldaPrecio({ fila, tienda, ctx }: { fila: FilaHojaVista; tienda: TiendaPrecio; ctx: Contexto }) {
  const historial = ctx.precios[fila.skuId]?.[tienda] ?? [];
  const hoy = hoyPanama();
  const precio = precioVigente(historial, hoy);
  const proximo = [...historial].reverse().find((p) => p.desde > hoy);
  const [abierta, setAbierta] = useState(false);
  const nombre = TIENDAS_PRECIO.find((t) => t.id === tienda)!.etiqueta;
  const margen = margenSobrePrecio(precio, ctx.vigente(fila.skuId));
  const mostrar = (
    <span className="flex flex-col items-end">
      <span className={claseCifra}>{precio ? usd(precio) : SIN_DATO}</span>
      {margen !== null && <span className={`text-xs ${margen < 0 ? "text-destructive" : "text-muted-foreground"}`}>margen {margen.toLocaleString("es-PA", { maximumFractionDigits: 1 })} %</span>}
      {proximo && <span className="text-xs text-muted-foreground">cambia el {fechaCorta(proximo.desde)}</span>}
    </span>
  );
  if (!ctx.puedeEscribir && historial.length === 0) return mostrar;
  return (
    <>
      <button
        type="button"
        onClick={() => setAbierta(true)}
        aria-label={`Precio de venta a ${nombre} de ${fila.producto}: ${precio ? usd(precio) : "sin precio"}. ${ctx.puedeEscribir ? "Cambiar y ver historial" : "Ver historial"}`}
        className={`w-full min-w-16 rounded px-1.5 py-0.5 text-right hover:bg-accent ${anilloFoco}`}
      >
        {mostrar}
      </button>
      {abierta && <VentanaPrecio fila={fila} tienda={tienda} ctx={ctx} alCerrar={() => setAbierta(false)} />}
    </>
  );
}

/** El precio nuevo con su fecha de vigencia y, debajo, todos los anteriores (no se borran). */
function VentanaPrecio({ fila, tienda, ctx, alCerrar }: { fila: FilaHojaVista; tienda: TiendaPrecio; ctx: Contexto; alCerrar: () => void }) {
  const historial = ctx.precios[fila.skuId]?.[tienda] ?? [];
  const hoy = hoyPanama();
  const actual = precioVigente(historial, hoy);
  const vigente = historial.find((p) => p.desde <= hoy);
  const [texto, setTexto] = useState(actual ? String(actual) : "");
  const [desde, setDesde] = useState(hoy);
  const [pendiente, start] = useTransition();
  const { mostrarToast } = useToast();
  const nombre = TIENDAS_PRECIO.find((t) => t.id === tienda)!.etiqueta;
  const guardar = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await guardarPrecioTienda(fila.skuId, tienda, texto, desde);
      if ("error" in r) return void mostrarToast(r.error, "destructive");
      ctx.ponerPrecios(fila.skuId, tienda, r.historial);
      alCerrar();
    });
  };
  return (
    <Ventana abierto alCerrar={alCerrar} titulo={`Precio ${nombre} · ${fila.producto}`} ancho="sm">
      <div className="flex flex-col gap-4 text-sm">
        {ctx.puedeEscribir && (
          <form onSubmit={guardar} className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">Precio (USD)</span>
                <input autoFocus inputMode="decimal" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="0.00" className={`${fieldClass} text-right ${claseCifra}`} />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">Vigente desde</span>
                <input type="date" required value={desde} onChange={(e) => setDesde(e.target.value)} className={fieldClass} />
              </label>
            </div>
            <p className="text-xs text-muted-foreground">
              Cada pedido toma el precio vigente a su fecha; los anteriores a la primera fecha quedan sin precio. Para corregir un precio, usa su misma fecha. Vacío = desde esa fecha no tiene precio.
            </p>
            <button type="submit" disabled={pendiente} className={`self-end rounded-md bg-primario px-4 py-1.5 text-sm font-medium text-white disabled:opacity-60 ${anilloFoco}`}>
              {pendiente ? "Guardando…" : "Guardar"}
            </button>
          </form>
        )}
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted-foreground uppercase">Historial</span>
          {historial.length === 0 ? (
            <span className="text-muted-foreground">Todavía no tiene precio.</span>
          ) : (
            <ul className="divide-y divide-border">
              {historial.map((p) => (
                <li key={p.desde}>
                  <button
                    type="button"
                    disabled={!ctx.puedeEscribir}
                    onClick={() => {
                      setDesde(p.desde);
                      setTexto(p.precio === null ? "" : String(p.precio));
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded px-1 py-1.5 text-left enabled:hover:bg-accent ${anilloFoco}`}
                  >
                    <span>
                      Desde {fechaCorta(p.desde)}
                      {p === vigente && <span className="ml-2 rounded-full bg-primario-suave px-2 py-px text-[11px] text-primario">vigente hoy</span>}
                      {p.desde > hoy && <span className="ml-2 text-[11px] text-muted-foreground">programado</span>}
                      {p.por && <span className="block text-xs text-muted-foreground">{p.por}</span>}
                    </span>
                    <span className={claseCifra}>{p.precio === null ? "sin precio" : usd(p.precio)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Ventana>
  );
}

const COLUMNAS: ColumnaTabla<FilaHojaVista, Contexto>[] = [
  {
    id: "codigo",
    label: "Código único",
    ocultable: false,
    clase: "whitespace-nowrap",
    render: (f) => (
      <span className="flex flex-col">
        <span className={`font-medium ${claseCifra}`}>{numeroProducto(f.numero) || SIN_DATO}</span>
        <span className="text-xs text-muted-foreground">{f.sku}</span>
      </span>
    ),
  },
  { id: "producto", label: "Producto", ocultable: true, clase: "max-w-60", render: (f) => <span className="line-clamp-2">{f.producto}</span> },
  {
    id: "compra",
    label: "Código ECOM",
    ocultable: false,
    clase: "whitespace-nowrap",
    render: (f, ctx) => (
      <span className="inline-flex items-center gap-1.5">
        {f.codigoCompra ? (
          <Tooltip texto="Costos de toda la compra">
            <button type="button" onClick={() => ctx.abrirCompra(f)} aria-label={`Costos de toda la compra ${f.codigoCompra}`} className={`rounded px-1 underline decoration-dotted underline-offset-2 hover:bg-accent ${claseCifra} ${anilloFoco}`}>
              {f.codigoCompra}
            </button>
          </Tooltip>
        ) : (
          SIN_DATO
        )}
        {f.cerrada && (
          <Tooltip texto="Llegó en un mes cerrado: solo un administrador la cambia">
            <span tabIndex={0} role="img" aria-label="Llegó en un mes cerrado" className="text-muted-foreground">
              <CandadoIcon className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </Tooltip>
        )}
      </span>
    ),
  },
  { id: "llegada", label: "Llegada", ocultable: true, clase: `whitespace-nowrap ${claseCifra}`, render: (f) => (f.llegada ? fechaCorta(f.llegada) : SIN_DATO) },
  { id: "cantidad", label: "Cantidad", ocultable: true, alinear: "derecha", clase: `text-right ${claseCifra}`, render: (f) =>
      f.recibida !== null && f.recibida !== undefined && f.recibida !== f.cantidad ? (
        <span className="flex flex-col items-end">
          <span>{entero(f.cantidad)}</span>
          <span className="text-xs text-warning">llegaron {entero(f.recibida)}</span>
        </span>
      ) : f.cantidadPedida && f.cantidadPedida !== f.cantidad ? (
        <span className="flex flex-col items-end">
          <span>{entero(f.cantidad)}</span>
          <span className="text-xs text-warning">de {entero(f.cantidadPedida)} compradas: pulsa «Traer compras»</span>
        </span>
      ) : (
        entero(f.cantidad)
      ),
  },
  { id: "unitario", label: "Costo compra (u.)", ocultable: true, alinear: "derecha", clase: `text-right text-muted-foreground ${claseCifra}`, render: (f) => usdU(f.costoUnitario) },
  ...COSTOS_ASOCIADOS.map(
    (c): ColumnaTabla<FilaHojaVista, Contexto> => ({
      id: c.id,
      label: c.corta,
      ocultable: true,
      alinear: "derecha",
      clase: "text-right",
      render: (f, ctx) => (
        <Tooltip texto={`${c.etiqueta}: total de la compra (USD)`}>
          <span className="block">
            <CeldaAsociado fila={f} campo={c.id} ctx={ctx} />
          </span>
        </Tooltip>
      ),
    }),
  ),
  {
    id: "financiamiento",
    label: "% financ.",
    ocultable: true,
    alinear: "derecha",
    clase: `text-right ${claseCifra}`,
    render: (f) =>
      f.pctFinanciamiento && f.pctFinanciamiento > 0 ? (
        <Tooltip texto={f.financiamientoTipo === "estimado" ? `Estimado con la tasa del financista, congelado al llegar${f.financiamientoFijadoEn ? ` (${fechaCorta(f.financiamientoFijadoEn)})` : ""}` : f.financiamientoTipo === "real" ? "Lo que cobró el financista" : f.financiamientoTipo === "manual" ? "Escrito a mano en la hoja" : "Financiamiento"}>
          <span tabIndex={0} className="flex flex-col items-end">
            <span>{f.pctFinanciamiento.toLocaleString("es-PA", { maximumFractionDigits: 2 })} %</span>
            <span className="text-xs text-muted-foreground">
              {usdU(f.financiamiento)} u. · {f.financiamientoTipo === "real" ? "cobrado" : f.financiamientoTipo === "manual" ? "a mano" : "estimado"}
            </span>
          </span>
        </Tooltip>
      ) : sinFinanciamiento(f) ? (
        <Tooltip texto="Sin préstamo registrado en Préstamos del grupo con el código de esta compra">
          <span tabIndex={0} className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-warning" />0 %<span className="sr-only">, sin préstamo registrado</span>
          </span>
        </Tooltip>
      ) : (
        <span className="text-muted-foreground">0 %</span>
      ),
  },
  {
    id: "total",
    label: "Costo total (u.)",
    ocultable: false,
    alinear: "derecha",
    clase: `text-right font-semibold ${claseCifra}`,
    render: (f, ctx) => (
      <span className="flex items-center justify-end gap-1.5">
        {f.costoFinalManual ? (
          <Tooltip texto={`${finalDeCargaInicial(f) ? "Costo de la carga inicial del 26 nov 2026: al aprobar se cambia por el calculado" : "Costo final manual"}. Calculado: ${usdU(f.costoCalculado)}`}>
            <span tabIndex={0} role="img" aria-label={finalDeCargaInicial(f) ? "Costo de la carga inicial, por aprobar" : "Costo final escrito a mano"} className="h-2 w-2 rounded-full bg-warning" />
          </Tooltip>
        ) : f.aprobacion === "aprobado" ? (
          <Tooltip texto={`Costo aprobado${f.aprobadoPor ? ` por ${f.aprobadoPor}` : ""}. Calculado hoy: ${usdU(f.costoCalculado)}`}>
            <span tabIndex={0} role="img" aria-label="Costo aprobado" className={`h-2 w-2 rounded-full ${f.aprobadoDesfasado ? "bg-warning" : "bg-success"}`} />
          </Tooltip>
        ) : null}
        <span>{usdU(f.costoTotal)}</span>
        <Tooltip texto={editable(f, ctx) ? "Detalle, nota y costo final" : "Ver detalle y actividad"}>
          <button type="button" onClick={() => ctx.abrirNota(f)} aria-label={`Detalle de ${f.producto}, compra ${f.codigoCompra}`} className={`rounded p-1 text-muted-foreground hover:bg-accent ${anilloFoco}`}>
            <LapizIcon className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
      </span>
    ),
  },
  ...TIENDAS_PRECIO.map(
    (t): ColumnaTabla<FilaHojaVista, Contexto> => ({
      id: `precio-${t.id}`,
      label: `Precio ${t.etiqueta}`,
      ocultable: true,
      alinear: "derecha",
      clase: "text-right",
      render: (f, ctx) => <CeldaPrecio fila={f} tienda={t.id} ctx={ctx} />,
    }),
  ),
  {
    id: "estado",
    label: "Estado",
    ocultable: true,
    clase: "whitespace-nowrap text-xs",
    render: (f, ctx) => {
      const e = estadoDe(f);
      return (
        <span className="flex flex-col gap-0.5">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className={`h-2 w-2 rounded-full ${PUNTO_ESTADO[e]}`} />
            {ETIQUETA_ESTADO[e]}
          </span>
          {f.estatus?.startsWith("Revisar") && <span className="text-destructive">{f.estatus}</span>}
          {f.aprobacion && f.aprobadoPor ? <span className="text-muted-foreground">{f.aprobadoPor}</span> : f.editadoPor && <span className="text-muted-foreground">{f.editadoPor}</span>}
          <BotonesAprobar fila={f} ctx={ctx} />
        </span>
      );
    },
  },
];

/**
 * Aprobar o no el costo calculado de la fila (1032). Aprobar deja como costo el calculado de hoy a 2 decimales; si después
 * el cálculo cambia, la fila lo avisa y se aprueba de nuevo. Con costo final escrito a mano no hay nada que aprobar.
 */
function BotonesAprobar({ fila, ctx }: { fila: FilaHojaVista; ctx: Contexto }) {
  const [pendiente, start] = useTransition();
  const { mostrarToast } = useToast();
  const [kenku, setKenku] = useState<string | null>(null);
  if (!editable(fila, ctx) || finalEscritoAMano(fila)) return null;
  const deCarga = finalDeCargaInicial(fila);
  // El precio Kenku se propone solo al aprobar por primera vez una compra que ya llegó (la fecha desde la que vale es la de llegada).
  const sugerido =
    ctx.conKenku && fila.llegada && !fila.aprobacion && !deCarga
      ? sugerirPrecio({
          costo: r2(fila.costoCalculado),
          llegada: fila.llegada,
          historial: ctx.precios[fila.skuId]?.kenku ?? [],
          anterior: compraAnterior(ctx.comprasDe(fila.skuId), fila),
          suplemento: esSuplementoDeCampana(fila.producto),
        })
      : null;
  const precioKenku = kenku ?? (sugerido ? sugerido.precio.toFixed(2) : "");
  const decidir = (decision: "aprobar" | "no_aprobar" | "quitar") =>
    start(async () => {
      const guardaPrecio = decision === "aprobar" && sugerido !== null && precioKenku.trim() !== "";
      if (guardaPrecio && !(Number(precioKenku.replace(",", ".")) > 0)) return mostrarToast("El precio Kenku no es válido: escríbelo de nuevo o déjalo vacío.", "destructive");
      const r = await decidirCostoFila(fila.id, decision);
      if ("error" in r) return mostrarToast(r.error, "destructive");
      ctx.editar(fila.id, { aprobacion: r.aprobacion, costoAprobado: r.costoAprobado, aprobadoPor: r.aprobadoPor, costoTotal: r.costoTotal, ...(r.quitoFinal ? { costoFinalManual: null, costoFinalExcel: false } : {}) });
      if (guardaPrecio) {
        const p = await guardarPrecioTienda(fila.skuId, "kenku", precioKenku, fila.llegada!);
        if ("error" in p) return mostrarToast(`Costo aprobado, pero el precio Kenku no se guardó: ${p.error}`, "destructive");
        ctx.ponerPrecios(fila.skuId, "kenku", p.historial);
        return mostrarToast(`Costo aprobado: ${usd(r.costoTotal)}. Precio Kenku ${usd(Number(precioKenku.replace(",", ".")))} desde el ${fechaCorta(fila.llegada!)}.`, "success");
      }
      mostrarToast(decision === "aprobar" ? `Costo aprobado: ${usd(r.costoTotal)}` : decision === "no_aprobar" ? "Marcado como no aprobado" : "Volvió a por aprobar", "success");
    });
  const de = `${fila.producto}, compra ${fila.codigoCompra}`;
  const boton = `rounded border border-border-control px-2 py-0.5 text-xs hover:bg-accent disabled:opacity-50 ${anilloFoco}`;
  const nuevo = usd(r2(fila.costoCalculado));
  return (
    <span className="mt-1 flex flex-col gap-1">
      {fila.aprobadoDesfasado && (
        <span className="inline-flex items-center gap-1.5 text-warning">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-warning" />
          El cálculo cambió: hoy da {nuevo}
        </span>
      )}
      {sugerido && (
        <label className="flex flex-col gap-0.5">
          <span className="flex items-center gap-1.5">
            Precio Kenku
            <input
              inputMode="decimal"
              value={precioKenku}
              onChange={(e) => setKenku(e.target.value)}
              disabled={pendiente}
              aria-label={`Precio Kenku de ${de}, vigente desde ${fechaCorta(fila.llegada!)}`}
              className={`w-20 rounded border border-border-control bg-background px-1.5 py-0.5 text-right ${claseCifra} ${anilloFoco}`}
            />
          </span>
          <span className="whitespace-normal text-muted-foreground">{sugerido.motivo}</span>
        </label>
      )}
      <span className="flex flex-wrap gap-1">
        {(fila.aprobacion !== "aprobado" || fila.aprobadoDesfasado || deCarga) && (
          <button type="button" disabled={pendiente} onClick={() => decidir("aprobar")} aria-label={`Aprobar el costo ${nuevo} de ${de}`} className={`${boton} font-medium`}>
            {fila.aprobadoDesfasado || deCarga ? `Aprobar ${nuevo}` : "Aprobar"}
          </button>
        )}
        {!fila.aprobacion && (
          <button type="button" disabled={pendiente} onClick={() => decidir("no_aprobar")} aria-label={`No aprobar el costo de ${de}`} className={`${boton} text-muted-foreground`}>
            No aprobar
          </button>
        )}
        {fila.aprobacion && (
          <button type="button" disabled={pendiente} onClick={() => decidir("quitar")} aria-label={`Quitar la ${fila.aprobacion === "aprobado" ? "aprobación" : "marca de no aprobado"} de ${de}`} className={`${boton} text-muted-foreground`}>
            Deshacer
          </button>
        )}
      </span>
    </span>
  );
}

/** Nota de la fila y costo final manual (vacío = se calcula con los costos asociados). */
function EditorNota({ fila, soloLectura, alCerrar, alGuardar, alQuitar }: { fila: FilaHojaVista; soloLectura: boolean; alCerrar: () => void; alGuardar: (e: Edicion) => void; alQuitar: () => void }) {
  const [nota, setNota] = useState(fila.nota ?? "");
  const [final, setFinal] = useState(fila.costoFinalManual ? String(fila.costoFinalManual) : "");
  const deCompras = fila.origen === "compras";
  const [compraU, setCompraU] = useState(deCompras ? "" : String(fila.costoUnitario || ""));
  const [finU, setFinU] = useState(fila.financiamientoTipo === "manual" ? String(fila.financiamiento) : "");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, start] = useTransition();
  const [borrando, setBorrando] = useState(false);
  const [quitandoCompra, setQuitandoCompra] = useState(false);
  const [motivoCompra, setMotivoCompra] = useState("");
  const { mostrarToast } = useToast();
  return (
    <Ventana abierto alCerrar={alCerrar} titulo={`${numeroProducto(fila.numero)} · ${fila.codigoCompra}`} ancho="sm">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          start(async () => {
            const d = await guardarDesgloseFila(fila.id, compraU, finU);
            if ("error" in d) return setError(d.error);
            const r = await guardarNotaYCostoFinal(fila.id, nota, final);
            if ("error" in r) return setError(r.error);
            const nuevoFinal = final.trim() ? Number(final) : null;
            const finNum = finU.trim() ? Number(finU.replace(",", ".")) : null;
            alGuardar({
              nota: nota.trim() || null,
              costoFinalManual: nuevoFinal,
              costoTotal: r.costoTotal,
              ...(d.sinAprobacion ? SIN_APROBACION : {}),
              ...(nuevoFinal !== fila.costoFinalManual || nuevoFinal !== null ? { costoFinalExcel: false } : {}),
              ...(finNum !== null && Number.isFinite(finNum) ? { financiamiento: finNum, financiamientoTipo: "manual" as const } : fila.financiamientoTipo === "manual" ? { financiamientoTipo: null } : {}),
              ...(!deCompras && compraU.trim() && Number.isFinite(Number(compraU.replace(",", "."))) ? { costoUnitario: Number(compraU.replace(",", ".")) } : {}),
            });
            mostrarToast("Guardado", "success");
            alCerrar();
          });
        }}
      >
        <p className="text-sm">{fila.producto}</p>
        {COMISIONES_INFORMATIVAS.some((c) => (fila.comisiones?.[c.id] ?? 0) > 0) && (
          <p className="text-xs text-muted-foreground">
            Comisiones del pago al proveedor (informativo, no suman al costo):{" "}
            {COMISIONES_INFORMATIVAS.filter((c) => (fila.comisiones?.[c.id] ?? 0) > 0)
              .map((c) => `${c.corta} ${usd(fila.comisiones?.[c.id] ?? 0)}`)
              .join(" · ")}
            . Se cambian en «Costos de la compra».
          </p>
        )}
        {finalDeCargaInicial(fila) && (
          <p className="flex items-start gap-2 rounded-md border border-border px-3 py-2 text-xs">
            <span aria-hidden="true" className="mt-1 h-2 w-2 shrink-0 rounded-full bg-warning" />
            Este costo final viene del archivo de la carga inicial del 26 nov 2026 (lo armó técnica con las compras que tenían stock ese día). Al pulsar «Aprobar» en la fila se cambia por el costo calculado (hoy {usdU(fila.costoCalculado)}). Si este costo está bien, pulsa «Guardar» sin cambiarlo: queda como costo final manual a tu nombre.
          </p>
        )}
        {fila.cerrada && soloLectura && (
          <p className="flex items-start gap-2 rounded-md border border-border px-3 py-2 text-xs">
            <CandadoIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Llegó en un mes ya cerrado: ya costeó pedidos de ese mes. Solo un administrador la cambia.
          </p>
        )}
        <fieldset disabled={soloLectura} className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Campo etiqueta="Costo de compra por unidad" id="costo-compra">
            {deCompras ? (
              <p className={`py-2 text-sm ${claseCifra}`}>
                {usdU(fila.costoUnitario)} <span className="text-xs text-muted-foreground">(de Compras)</span>
              </p>
            ) : (
              <input id="costo-compra" inputMode="decimal" className={fieldClass} value={compraU} placeholder="Ej: 0.72" onChange={(e) => setCompraU(e.target.value)} />
            )}
          </Campo>
          <Campo etiqueta="Financiamiento por unidad" id="costo-fin">
            <input
              id="costo-fin"
              inputMode="decimal"
              className={fieldClass}
              value={finU}
              placeholder={fila.financiamientoTipo && fila.financiamientoTipo !== "manual" ? `Automático: ${usdU(fila.financiamiento)}` : "Ej: 0.19"}
              onChange={(e) => setFinU(e.target.value)}
            />
          </Campo>
        </div>
        <p className="text-xs text-muted-foreground">
          {deCompras ? "El costo de compra sale de la compra (monto ÷ unidades compradas, no las recibidas): si está mal, se corrige en Compras. " : ""}
          El financiamiento sale de Préstamos del grupo con el código de la compra; si lo escribes aquí, manda sobre ese cálculo. Vacío vuelve al automático.
        </p>
        <Campo etiqueta="Costo final por unidad (opcional)" id="costo-final">
          <input id="costo-final" data-enfocar inputMode="decimal" className={fieldClass} value={final} placeholder={`Calculado: ${usdU(fila.costoCalculado)}`} onChange={(e) => setFinal(e.target.value)} />
        </Campo>
        <p className="text-xs text-muted-foreground">Si lo escribes, manda sobre el cálculo. Déjalo vacío para que el costo salga del costo de compra, los asociados y el financiamiento.</p>
        <Campo etiqueta="Nota" id="nota-costo">
          <textarea id="nota-costo" rows={3} maxLength={500} className={fieldClass} value={nota} placeholder="Ej: factura 1234 del agente de carga" onChange={(e) => setNota(e.target.value)} />
        </Campo>
        </fieldset>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {quitandoCompra && !soloLectura && (
          <div className="flex flex-col gap-2 rounded-md border border-border p-3">
            <p className="text-xs">
              Solo sale esta compra ({fila.codigoCompra}, {entero(fila.cantidad)} u.): las demás compras del producto se quedan. «Traer compras» no la vuelve a crear y se
              devuelve desde «Quitados de la hoja».
            </p>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium">Por qué se quita</span>
              <input className={fieldClass} value={motivoCompra} maxLength={200} placeholder="Ej: compra duplicada, sin registro" onChange={(e) => setMotivoCompra(e.target.value)} />
            </label>
            <button
              type="button"
              disabled={pendiente || motivoCompra.trim().length < 3}
              onClick={() =>
                start(async () => {
                  const r = await quitarCompraDeHoja(fila.id, motivoCompra);
                  if (r.error) return setError(r.error);
                  mostrarToast(`${fila.codigoCompra} salió de la hoja`, "success");
                  alCerrar();
                })
              }
              className={`self-start rounded-md bg-destructive px-3 py-2 text-sm font-medium text-background disabled:opacity-50 ${anilloFoco}`}
            >
              Quitar esta compra de la hoja
            </button>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {(fila.origen === "manual" || (fila.origen === "compras" && fila.estatus?.startsWith("Revisar"))) && !soloLectura ? (
            <button
              type="button"
              disabled={pendiente}
              onClick={() => {
                if (!borrando) return setBorrando(true);
                start(async () => {
                  const r = await eliminarCostoManual(fila.id);
                  if (r.error) return setError(r.error);
                  mostrarToast("Fila quitada", "success");
                  alCerrar();
                });
              }}
              className={`inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm text-destructive hover:bg-accent ${anilloFoco}`}
            >
              <PapeleraIcon className="h-4 w-4" />
              {borrando ? "Confirmar: quitar la fila" : "Quitar esta fila"}
            </button>
          ) : !soloLectura ? (
            <span className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={pendiente}
                onClick={() => setQuitandoCompra((v) => !v)}
                aria-expanded={quitandoCompra}
                className={`inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm text-destructive hover:bg-accent ${anilloFoco}`}
              >
                <PapeleraIcon className="h-4 w-4" />
                Quitar esta compra
              </button>
              <button type="button" onClick={alQuitar} className={`inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm text-destructive hover:bg-accent ${anilloFoco}`}>
                Quitar el producto de la hoja
              </button>
            </span>
          ) : (
            <span />
          )}
          {!soloLectura && (
            <button type="submit" disabled={pendiente} className={`rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50 ${anilloFoco}`}>
              {pendiente ? "Guardando…" : "Guardar"}
            </button>
          )}
        </div>
      </form>
      <div className="mt-6 border-t border-border pt-4">
        <HistorialGenerico id={fila.id} codigoPais="PA" titulo="Actividad de esta fila" obtener={obtenerHistorialCostoFila} />
      </div>
    </Ventana>
  );
}

/** Los costos asociados de toda una compra: se escriben una vez y se reparten entre sus productos por su costo de compra. */
function VentanaCompra({ filas, soloLectura, alCerrar, alGuardar }: { filas: FilaHojaVista[]; soloLectura: boolean; alCerrar: () => void; alGuardar: (id: string, e: Edicion) => void }) {
  const codigo = filas[0]?.codigoCompra ?? "";
  const sumaDe = (c: CampoAsociado | CampoComision) =>
    Math.round(filas.reduce((a, f) => a + ((esCampoAsociado(c) ? f.asociados[c] : f.comisiones?.[c]) ?? 0), 0) * 100) / 100;
  const [textos, setTextos] = useState<Record<string, string>>(() =>
    Object.fromEntries([...COSTOS_ASOCIADOS, ...COMISIONES_INFORMATIVAS].map((c) => [c.id, sumaDe(c.id) > 0 ? String(sumaDe(c.id)) : ""])),
  );
  const [error, setError] = useState<string | null>(null);
  const [pendiente, start] = useTransition();
  const [movs, setMovs] = useState<MovimientoLibro[] | null | undefined>(undefined);
  const { mostrarToast } = useToast();
  const verLibro = usePuedeAbrir("libro-movimientos") && !soloLectura;
  const pesos = filas.map(pesoDeFila);
  const total = (c: CampoAsociado | CampoComision) => {
    const n = Number(String(textos[c] ?? "").replace(/,/g, ""));
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const cargarLibro = () => {
    setMovs(null);
    void buscarMovimientosCompra(codigo).then((r) => setMovs("error" in r ? [] : r.movimientos));
  };
  const usar = (campo: CampoAsociado | CampoComision, monto: number) => setTextos((p) => ({ ...p, [campo]: String(Math.round((total(campo) + monto) * 100) / 100) }));

  return (
    <Ventana abierto alCerrar={alCerrar} titulo={`Costos de la compra ${codigo}`} ancho="lg">
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          start(async () => {
            const r = await guardarAsociadosCompra(filas.map((f) => f.id), textos);
            if ("error" in r) return setError(r.error);
            for (const f of r.filas) alGuardar(f.id, { ...f.asociados, comisiones: f.comisiones, costoTotal: f.costoTotal, ...(f.sinAprobacion ? SIN_APROBACION : {}) });
            mostrarToast("Costos de la compra repartidos", "success");
            alCerrar();
          });
        }}
      >
        <p className="text-sm text-muted-foreground">
          Escribe el total de cada costo para toda la compra (USD). Se reparte entre {filas.length === 1 ? "su producto" : `sus ${filas.length} productos`} por su costo de compra. Las comisiones del pago al proveedor se anotan aparte, abajo: no suman al costo.
        </p>
        <fieldset disabled={soloLectura} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {COSTOS_ASOCIADOS.map((c) => (
            <Campo key={c.id} etiqueta={c.etiqueta} id={`compra-${c.id}`}>
              <input id={`compra-${c.id}`} inputMode="decimal" className={fieldClass} placeholder="0.00" value={textos[c.id] ?? ""} onChange={(e) => setTextos((p) => ({ ...p, [c.id]: e.target.value }))} />
            </Campo>
          ))}
        </fieldset>
        <fieldset disabled={soloLectura} className="rounded-md border border-border p-3">
          <legend className="px-1 text-sm font-semibold">Comisiones del pago al proveedor · informativo</legend>
          <p className="mb-3 text-xs text-muted-foreground">No suman al costo del producto: en el Libro van como gasto financiero («Comisiones bancarias»).</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {COMISIONES_INFORMATIVAS.map((c) => (
              <Campo key={c.id} etiqueta={c.etiqueta} id={`compra-${c.id}`}>
                <input id={`compra-${c.id}`} inputMode="decimal" className={fieldClass} placeholder="0.00" value={textos[c.id] ?? ""} onChange={(e) => setTextos((p) => ({ ...p, [c.id]: e.target.value }))} />
              </Campo>
            ))}
          </div>
        </fieldset>
        {filas.length > 1 && (
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <caption className="sr-only">Cómo se reparte entre los productos</caption>
              <thead className="bg-muted text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-2 text-left font-medium">Producto</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Peso</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Le toca</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filas.map((f, i) => {
                  const suma = pesos.reduce((a, b) => a + b, 0);
                  const leToca = COSTOS_ASOCIADOS.reduce((a, c) => a + (repartirPorPeso(total(c.id), pesos)[i] ?? 0), 0);
                  return (
                    <tr key={f.id}>
                      <td className="px-3 py-2">
                        {numeroProducto(f.numero)} · {f.producto}
                      </td>
                      <td className={`px-3 py-2 text-right ${claseCifra}`}>{suma > 0 ? `${((pesos[i] / suma) * 100).toFixed(1)} %` : SIN_DATO}</td>
                      <td className={`px-3 py-2 text-right ${claseCifra}`}>{usd(leToca)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {verLibro && (
        <section aria-labelledby="libro-compra" className="rounded-md border border-border">
          <h3 id="libro-compra" className="flex items-center justify-between gap-2 border-b border-border px-3 py-2 text-sm font-semibold">
            En el Libro de movimientos con «{codigo}»
            {movs === undefined && (
              <button type="button" onClick={cargarLibro} className={`rounded-md border border-border-control px-2.5 py-1 text-xs font-normal hover:bg-accent ${anilloFoco}`}>
                Buscar
              </button>
            )}
          </h3>
          {movs === null && <p className="px-3 py-2 text-sm text-muted-foreground">Buscando…</p>}
          {movs && movs.length === 0 && <p className="px-3 py-2 text-sm text-muted-foreground">No hay movimientos con ese código en la descripción ni en la factura.</p>}
          {movs && movs.length > 0 && (
            <ul className="divide-y divide-border text-sm">
              {movs.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">{m.descripcion || m.tipo}</span>
                    <span className="text-xs text-muted-foreground">
                      {m.fecha ? fechaCorta(m.fecha) : SIN_DATO} · {m.tipo || "Sin tipo"}
                      {m.comision ? " · parece comisión" : ""}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className={claseCifra}>{usd(m.monto)}</span>
                    {!soloLectura && (
                      <select
                        aria-label={`Sumar ${usd(m.monto)} a un costo de la compra`}
                        className={`${fieldClass} w-auto py-1 text-xs`}
                        value=""
                        onChange={(e) => e.target.value && usar(e.target.value as CampoAsociado | CampoComision, m.monto)}
                      >
                        <option value="">Sumar a…</option>
                        <optgroup label="Costo de la compra">
                          {COSTOS_ASOCIADOS.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.etiqueta}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Comisiones (informativo)">
                          {COMISIONES_INFORMATIVAS.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.etiqueta}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!soloLectura && (
          <div className="flex justify-end">
            <button type="submit" disabled={pendiente} className={`rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50 ${anilloFoco}`}>
              {pendiente ? "Repartiendo…" : "Guardar y repartir"}
            </button>
          </div>
        )}
      </form>
    </Ventana>
  );
}

/** Quitar un producto de la hoja (duplicado, marca que ya no se trae, inventario mal cargado), con su motivo. */
function QuitarProducto({ producto, alCerrar }: { producto: { skuId: string; numero: number | null; nombre: string }; alCerrar: () => void }) {
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, start] = useTransition();
  const { mostrarToast } = useToast();
  const rapidos = ["Producto duplicado", "Ya no se trae (marca descontinuada)", "No tenemos stock: el inventario estaba mal cargado"];
  return (
    <Ventana abierto alCerrar={alCerrar} titulo={`Quitar ${numeroProducto(producto.numero)} de la hoja`} ancho="sm">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          start(async () => {
            const r = await quitarProductoDeHoja(producto.skuId, motivo);
            if (r.error) return setError(r.error);
            mostrarToast(`${producto.nombre} salió de la hoja`, "success");
            alCerrar();
          });
        }}
      >
        <p className="text-sm">{producto.nombre}</p>
        <p className="text-xs text-muted-foreground">Sus filas salen de la hoja (no se borran), no vuelve a entrar desde Compras y deja de salir en «Con stock y sin costo». Se devuelve desde «Quitados de la hoja».</p>
        <div className="flex flex-wrap gap-2">
          {rapidos.map((r) => (
            <button key={r} type="button" onClick={() => setMotivo(r)} className={`rounded-full border border-border-control px-2.5 py-1 text-xs hover:bg-accent ${anilloFoco} ${motivo === r ? "bg-accent" : ""}`}>
              {r}
            </button>
          ))}
        </div>
        <Campo etiqueta="Motivo" id="quitar-motivo" obligatorio>
          <input id="quitar-motivo" data-enfocar required minLength={3} maxLength={300} className={fieldClass} value={motivo} placeholder="Ej: duplicado del #0115" onChange={(e) => setMotivo(e.target.value)} />
        </Campo>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-end">
          <button type="submit" disabled={pendiente || motivo.trim().length < 3} className={`rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50 ${anilloFoco}`}>
            {pendiente ? "Quitando…" : "Quitar de la hoja"}
          </button>
        </div>
      </form>
    </Ventana>
  );
}

/** Los productos quitados de la hoja, con su motivo y «Volver a la hoja». */
function Quitados({ quitados, compras, puedeEscribir }: { quitados: ProductoQuitado[]; compras: CompraQuitada[]; puedeEscribir: boolean }) {
  const [pendiente, start] = useTransition();
  const { mostrarToast } = useToast();
  if (!quitados.length && !compras.length) return null;
  return (
    <details className="rounded-xl border border-border bg-card">
      <summary className={`cursor-pointer px-4 py-3 text-sm font-semibold ${anilloFoco}`}>Quitados de la hoja · {quitados.length + compras.length}</summary>
      {compras.length > 0 && (
        <>
          <p className="border-t border-border px-4 pt-3 text-xs font-semibold text-muted-foreground">Compras quitadas solas · {compras.length}</p>
          <ul className="divide-y divide-border">
            {compras.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-medium">{c.producto}</span>
                  <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <CodigosProducto numero={c.numero} />
                    <span>{c.linea}</span>
                    {c.fecha && <span>· {fechaCorta(c.fecha)}</span>}
                    <span>· {entero(c.cantidad)} u.</span>
                    <span>· {c.motivo}</span>
                  </span>
                </span>
                {puedeEscribir && (
                  <button
                    type="button"
                    disabled={pendiente}
                    onClick={() =>
                      start(async () => {
                        const r = await devolverCompraAHoja(c.id);
                        mostrarToast(r.error ?? `${c.linea} volvió a la hoja`, r.error ? "destructive" : "success");
                      })
                    }
                    className={`rounded-md border border-border-control px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-50 ${anilloFoco}`}
                  >
                    Volver a la hoja
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {quitados.length > 0 && compras.length > 0 && <p className="border-t border-border px-4 pt-3 text-xs font-semibold text-muted-foreground">Productos quitados · {quitados.length}</p>}
      <ul className="divide-y divide-border border-t border-border">
        {quitados.map((q) => (
          <li key={q.skuId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm">
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium">{q.producto}</span>
              <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <CodigosProducto numero={q.numero} />
                <span>{q.motivo}</span>
                {q.por && <span>· {q.por}</span>}
                {q.en && <span>· {fechaCorta(q.en.slice(0, 10))}</span>}
              </span>
            </span>
            {puedeEscribir && (
              <button
                type="button"
                disabled={pendiente}
                onClick={() =>
                  start(async () => {
                    const r = await devolverProductoAHoja(q.skuId);
                    mostrarToast(r.error ?? `${q.producto} volvió a la hoja`, r.error ? "destructive" : "success");
                  })
                }
                className={`rounded-md border border-border-control px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-50 ${anilloFoco}`}
              >
                Volver a la hoja
              </button>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Las tarjetas que filtran la hoja: lo que falta por hacer. */
function TarjetasHoja({ filas }: { filas: FilaHojaVista[] }) {
  const tarjeta = (id: string, campo: string, valor: string, titulo: string, n: number, tono: "warning" | "neutral") => (
    <KpiFiltro
      key={id}
      def={DEF}
      compacta
      atajo={{ id, etiqueta: titulo, ayuda: `Filtrar la hoja: ${titulo.toLowerCase()}`, filtro: { campo, valor: { tipo: "seleccion", valores: [valor] } } }}
      titulo={titulo}
      valor={entero(n)}
      tono={n ? tono : "neutral"}
    />
  );
  return (
    <KpiGrid compacta>
      {tarjeta("por-completar", "estado", ETIQUETA_ESTADO.porCompletar, "Por aprobar, sin costos asociados", filas.filter((f) => estadoDe(f) === "porCompletar").length, "warning")}
      {tarjeta("por-aprobar", "estado", ETIQUETA_ESTADO.completo, "Por aprobar, con costos asociados", filas.filter((f) => estadoDe(f) === "completo").length, "neutral")}
      {tarjeta("no-aprobado", "estado", ETIQUETA_ESTADO.noAprobado, "No aprobadas", filas.filter((f) => estadoDe(f) === "noAprobado").length, "warning")}
      {tarjeta("cambio", "aprobacion", "Aprobado, el cálculo cambió", "Aprobadas que cambiaron", filas.filter((f) => f.aprobadoDesfasado).length, "warning")}
      {tarjeta("sin-fin", "financiamiento", ETIQUETA_FINANCIAMIENTO.ninguno, "Sin préstamo registrado", filas.filter(sinFinanciamiento).length, "warning")}
      {tarjeta("cerrado", "cierre", "Llegó en un mes cerrado", "En meses cerrados", filas.filter((f) => f.cerrada).length, "neutral")}
    </KpiGrid>
  );
}

/** La ficha para una fila a mano: un imprevisto o un producto con stock sin compra vinculada. */
function FichaManual({ skuInicial, boton }: { skuInicial: string | null; boton: (abrir: () => void) => ReactNode }) {
  const [sku, setSku] = useState<string | null>(skuInicial);
  return (
    <FichaCrear
      titulo="Costo a mano"
      etiquetaCrear="Guardar costo"
      action={crearCostoManual}
      mensajeExito="Costo agregado a la hoja"
      alAbrir={() => setSku(skuInicial)}
      boton={boton}
    >
      {({ faltante, invalido }) => (
        <>
          <Seccion icono={ProductoIcon} titulo="Producto">
            <Campo etiqueta="Producto" id="cm-producto" obligatorio faltante={faltante}>
              <CampoSkuMaestro valor={sku} alCambiar={(o) => setSku(o?.id ?? null)} etiquetaAria="Producto" placeholder="Código único, SKU o nombre" claseContenedor="w-full" />
              <input id="cm-producto" type="hidden" name="sku_maestro_id" value={sku ?? ""} required aria-invalid={invalido("cm-producto")} />
            </Campo>
          </Seccion>
          <Seccion icono={ComprasIcon} titulo="Compra">
            <Campo etiqueta="Referencia (código de compra, factura o motivo)" id="cm-ref" obligatorio faltante={faltante}>
              <input id="cm-ref" name="referencia" required maxLength={80} className={fieldClass} placeholder="Ej: ECOM01-0412 o Factura 889" aria-invalid={invalido("cm-ref")} />
            </Campo>
            <div className="grid grid-cols-2 gap-3">
              <Campo etiqueta="Fecha de llegada" id="cm-fecha" obligatorio faltante={faltante}>
                <input id="cm-fecha" name="fecha_llegada" type="date" required className={fieldClass} aria-invalid={invalido("cm-fecha")} />
              </Campo>
              <Campo etiqueta="Unidades" id="cm-cant" obligatorio faltante={faltante}>
                <input id="cm-cant" name="cantidad" type="number" min={1} step={1} required className={fieldClass} placeholder="Ej: 500" aria-invalid={invalido("cm-cant")} />
              </Campo>
            </div>
          </Seccion>
          <Seccion icono={GastoIcon} titulo="Costo">
            <div className="grid grid-cols-2 gap-3">
              <Campo etiqueta="Costo de compra por unidad (USD)" id="cm-unit">
                <input id="cm-unit" name="costo_unitario" inputMode="decimal" className={fieldClass} placeholder="Ej: 1.10" />
              </Campo>
              <Campo etiqueta="Costo final por unidad (USD)" id="cm-final">
                <input id="cm-final" name="costo_final" inputMode="decimal" className={fieldClass} placeholder="Ej: 1.43" />
              </Campo>
            </div>
            <p className="text-xs text-muted-foreground">Escribe al menos uno. Los costos asociados se completan después en la hoja.</p>
            <Campo etiqueta="Nota" id="cm-nota">
              <textarea id="cm-nota" name="nota" rows={2} maxLength={500} className={fieldClass} placeholder="Ej: compra local de reposición" />
            </Campo>
          </Seccion>
        </>
      )}
    </FichaCrear>
  );
}

/** En otro espacio no están los precios que se les da a las tiendas del Espacio 1. */
const COLUMNAS_SIN_PRECIOS = COLUMNAS.filter((c) => !TIENDAS_PRECIO.some((t) => c.id === `precio-${t.id}`));

export function HojaCostos({
  filas,
  resumen,
  sinCosto,
  quitados,
  comprasQuitadas,
  precios: preciosIniciales,
  opciones,
  puedeEscribir,
  esAdmin,
}: {
  filas: FilaHojaVista[];
  resumen: Record<string, ResumenProducto>;
  sinCosto: ProductoSinCosto[];
  quitados: ProductoQuitado[];
  comprasQuitadas: CompraQuitada[];
  precios: PreciosTienda;
  opciones: OpcionSkuMaestro[];
  puedeEscribir: boolean;
  esAdmin: boolean;
}) {
  const { principal } = useListasEspacio();
  const [ediciones, setEdiciones] = useState<Record<string, Edicion>>({});
  const [nota, setNota] = useState<FilaHojaVista | null>(null);
  const [compra, setCompra] = useState<FilaHojaVista | null>(null);
  const [skuManual, setSkuManual] = useState<string | null>(null);
  const [precios, setPrecios] = useState<PreciosTienda>(preciosIniciales);
  const [quitar, setQuitar] = useState<{ skuId: string; numero: number | null; nombre: string } | null>(null);
  const abrirManual = useRef<() => void>(() => undefined);

  const vistas = useMemo(
    () =>
      filas.map((f) => {
        const e = ediciones[f.id];
        if (!e) return f;
        const asociados = { ...f.asociados };
        for (const c of COSTOS_ASOCIADOS) if (e[c.id] !== undefined) asociados[c.id] = e[c.id]!;
        const base = {
          ...f,
          asociados,
          comisiones: e.comisiones ? { ...f.comisiones, ...e.comisiones } : f.comisiones,
          nota: e.nota !== undefined ? e.nota : f.nota,
          costoFinalManual: e.costoFinalManual !== undefined ? e.costoFinalManual : f.costoFinalManual,
          costoFinalExcel: e.costoFinalExcel !== undefined ? e.costoFinalExcel : f.costoFinalExcel,
          financiamiento: e.financiamiento !== undefined ? e.financiamiento : f.financiamiento,
          financiamientoTipo: e.financiamientoTipo !== undefined ? e.financiamientoTipo : f.financiamientoTipo,
          costoUnitario: e.costoUnitario !== undefined ? e.costoUnitario : f.costoUnitario,
          aprobacion: e.aprobacion !== undefined ? e.aprobacion : f.aprobacion,
          costoAprobado: e.costoAprobado !== undefined ? e.costoAprobado : f.costoAprobado,
          aprobadoPor: e.aprobadoPor !== undefined ? e.aprobadoPor : f.aprobadoPor,
        };
        const calc = calcularFila(base);
        return { ...base, ...calc, costoTotal: e.costoTotal ?? calc.costoTotal };
      }),
    [filas, ediciones],
  );
  const comprasPorSku = useMemo(() => {
    const m = new Map<string, CompraDePrecio[]>();
    for (const f of vistas) m.set(f.skuId, [...(m.get(f.skuId) ?? []), { id: f.id, llegada: f.llegada, costo: f.costoTotal }]);
    return m;
  }, [vistas]);
  const ctx: Contexto = {
    puedeEscribir,
    esAdmin,
    editar: (id, cambio) => setEdiciones((p) => ({ ...p, [id]: { ...p[id], ...cambio } })),
    abrirNota: setNota,
    abrirCompra: setCompra,
    precios,
    vigente: (skuId) => resumen[skuId]?.vigente ?? null,
    comprasDe: (skuId) => comprasPorSku.get(skuId) ?? [],
    conKenku: principal,
    ponerPrecios: (skuId, tienda, historial) => setPrecios((p) => ({ ...p, [skuId]: { ...(p[skuId] ?? {}), [tienda]: historial } })),
  };
  const filasDeCompra = compra ? vistas.filter((v) => codigoComparable(v.codigoCompra) === codigoComparable(compra.codigoCompra)) : [];

  const manual = (sku: string | null) => {
    setSkuManual(sku);
    // La ficha toma el producto al abrirse (alAbrir), así que se abre en el siguiente pintado.
    requestAnimationFrame(() => abrirManual.current());
  };

  return (
    <ProveedorSkusMaestros opciones={opciones}>
      {sinCosto.length > 0 && (
        <section aria-labelledby="sin-costo-titulo" className="rounded-xl border border-border bg-card">
          <h2 id="sin-costo-titulo" className="flex items-center gap-2 border-b border-border px-4 py-3 text-sm font-semibold">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-destructive" />
            Con stock y sin costo · {sinCosto.length}
          </h2>
          <ul className="divide-y divide-border">
            {sinCosto.map((p) => (
              <li key={p.skuId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-medium">{p.producto}</span>
                  <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <CodigosProducto numero={p.numero} />
                    <span>{p.sku}</span>
                    {p.stock > 0 && <span>{entero(p.stock)} u. en bodega</span>}
                    {p.sinCompra && <span>Sin compra vinculada</span>}
                  </span>
                </span>
                {puedeEscribir && (
                  <span className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => setQuitar({ skuId: p.skuId, numero: p.numero, nombre: p.producto })} className={`rounded-md border border-border px-3 py-1.5 text-sm text-muted-foreground hover:bg-accent ${anilloFoco}`}>
                      Quitar de la lista
                    </button>
                    <button type="button" onClick={() => manual(p.skuId)} className={`rounded-md border border-border-control px-3 py-1.5 text-sm hover:bg-accent ${anilloFoco}`}>
                      Cargar costo
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <TarjetasHoja filas={vistas} />
      <TablaDatos
        def={DEF}
        filas={vistas}
        columnas={principal ? COLUMNAS : COLUMNAS_SIN_PRECIOS}
        contexto={ctx}
        iconos={ICONOS}
        nombre={NOMBRE}
        claveFila={(f) => f.id}
        formatearTotal={(v) => dinero(v, "USD")}
        ariaLabel="Hoja de costos de producto"
        anchoMinimo="80rem"
        fijarEncabezado
        etiquetaGrupo={(campo, grupo) => {
          if (campo !== "producto") return <span className="font-semibold">{grupo.etiqueta}</span>;
          const r = grupo.filas[0] ? resumen[grupo.filas[0].skuId] : undefined;
          return (
            <span className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="font-semibold">{grupo.etiqueta}</span>
              {r?.vigente != null && (
                <span className={`text-sm ${claseCifra}`}>
                  Vigente {usdU(r.vigente)}
                  {r.promedio != null && r.compras > 1 && <span className="text-muted-foreground"> · promedio {usdU(r.promedio)}</span>}
                </span>
              )}
              {r?.variacion != null && Math.abs(r.variacion) >= VARIACION_AVISO && r.compras > 1 && (
                <span className="inline-flex items-center gap-1 text-xs">
                  <span aria-hidden="true" className="h-2 w-2 rounded-full bg-warning" />
                  La última compra está {Math.abs(r.variacion).toFixed(0)} % {r.variacion > 0 ? "más cara" : "más barata"} que el promedio
                </span>
              )}
            </span>
          );
        }}
        accionPrincipal={
          puedeEscribir ? (
            <FichaManual
              skuInicial={skuManual}
              boton={(abrir) => {
                abrirManual.current = abrir;
                return <BotonAgregar etiqueta="Agregar a mano" onClick={() => manual(null)} />;
              }}
            />
          ) : undefined
        }
        vacio="Todavía no hay compras en la hoja. Entran solas cuando una compra de Panamá pasa a En Bodega o Completado."
      />
      {nota && (() => {
        const f = vistas.find((v) => v.id === nota.id) ?? nota;
        return (
          <EditorNota
            fila={f}
            soloLectura={!editable(f, ctx)}
            alCerrar={() => setNota(null)}
            alGuardar={(e) => ctx.editar(nota.id, e)}
            alQuitar={() => {
              setNota(null);
              setQuitar({ skuId: f.skuId, numero: f.numero, nombre: f.producto });
            }}
          />
        );
      })()}
      <Quitados quitados={quitados} compras={comprasQuitadas} puedeEscribir={puedeEscribir} />
      {quitar && <QuitarProducto producto={quitar} alCerrar={() => setQuitar(null)} />}
      {compra && filasDeCompra.length > 0 && (
        <VentanaCompra filas={filasDeCompra} soloLectura={!filasDeCompra.every((f) => editable(f, ctx))} alCerrar={() => setCompra(null)} alGuardar={(id, e) => ctx.editar(id, e)} />
      )}
    </ProveedorSkusMaestros>
  );
}
