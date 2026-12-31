"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import { BotonBarra, Punto } from "@/components/panel/piezas-panel";
import { Badge } from "@/components/ui/badge";
import { anilloFoco } from "@/components/ui/field";
import { Bandera } from "@/components/paises/bandera";
import { TarjetaEmergente } from "@/components/ui/tarjeta-emergente";
import { TableroCompras, TARJETAS_COMPRAS } from "./tablero-compras";
import { useToast } from "@/components/ui/toast";
import type { IconoComp } from "@/components/tabla/botones-vista";
import { TablaDatos, type ColumnaTabla } from "@/components/tabla/tabla-datos";
import { formatearFecha, formatearMoneda } from "@/lib/formato";
import { AdjuntoIcon, CalendarioIcon, ComprasIcon, EstadoIcon, EtiquetaIcon, GastoIcon, ProductoIcon } from "@/lib/nav-icons";
import { SIN_VALOR } from "@/lib/tabla/motor";
import type { NombreFilas } from "@/lib/tabla/pie";
import { combinarLista, type ModoLote } from "@/lib/compras/lote";
import { colorQuienPaga, etiquetaQuienPaga, sinPersona } from "@/lib/compras/pagos-finanzas";
import { actualizarCampoCompra, actualizarCampoComprasLote, contarComprasConOpcion, eliminarOpcionCompras, guardarColorEtiqueta, guardarColorTienda, renombrarOpcionCompras } from "./actions";
import { colorTiendaAutomatico, gruposDeDestino, ORDEN_GRUPOS_DESTINO, PastillaTienda, ProveedorEtiquetas, ProveedorTiendas, type DestinoCatalogo, type GestionOpciones } from "./tiendas";
import { BarraLoteCompras } from "./barra-lote-compras";
import { SIN_RESTRICCIONES, accionPermitidaEnCompras, campoOculto, celdaEditable, columnasOcultas, type RestriccionesCompras } from "./permisos-compras";
import { ProveedorRestricciones } from "./restricciones-contexto";
import { CeldaEditable, type GuardarCelda } from "./celda-editable";
import { colorEtiqueta, EtiquetasCompra, PastillaEtiqueta } from "./selector-etiquetas";
import type { SugeridoCompra } from "@/lib/compras/desde-filtro";
import { CrearCompraPanel } from "./crear-compra-panel";
import { campoEditable, normalizarValor } from "./def-edicion-compras";
import { SelectorVista } from "./selector-vista";
import {
  colorEstado,
  colorEtapa,
  compararPorCodigo,
  conEmoji,
  DEF_COMPRAS,
  DEF_COMPRAS_SIN_PERSONAS,
  diasDeCompra,
  etiquetaEstado,
  etiquetaEtapa,
  etiquetaVia,
  MONEDA_COMPRAS,
  numeroOC,
  resumenLineas,
  tituloCompra,
  valorUnitario,
  colorAgente,
  colorProveedor,
  otrosProductos,
  type FilaCompra,
} from "./def-compras";
import { FichaCompra } from "./ficha-compra";
import { EditorCajasCompra } from "./editor-cajas-compra";
import { diasEntre, enGrupo, estaAbierta, estaAtrasada, hoy, umbralesTransito, type Grupo } from "./calculos-compras";
import { BarraPlazo, MarcaPrioridad } from "@/components/compras/plazo-prioridad";
import { textoEspecificaciones } from "@/lib/proveedor/especificaciones";
import { etiquetaPrioridad, ordenPrioridad, plazoDeCompra, plazoTransitoDe, textoPlazoEtapa, type EstadoPlazo } from "@/lib/compras/plazos";
import { useListasEspacio } from "@/components/espacio-contexto";

const NOMBRE: NombreFilas = { singular: "compra", plural: "compras" };
const SIN_PLAZOS: Record<string, number> = {};
const SIN_CATALOGO: { destinos: DestinoCatalogo[]; etiquetas: string[] } = { destinos: [], etiquetas: [] };
const ICONOS: Record<string, IconoComp> = {
  pais: ComprasIcon,
  etapa: EstadoIcon,
  prioridad: EstadoIcon,
  estado: EstadoIcon,
  proveedor: ProductoIcon,
  agenteEnvio: ComprasIcon,
  ventaImportacion: ComprasIcon,
  tienda: ComprasIcon,
  viaEnvio: ComprasIcon,
  etiquetas: EtiquetaIcon,
  planificacionMes: CalendarioIcon,
  codigo: EtiquetaIcon,
  qtyTotal: ProductoIcon,
  cajasProveedor: ProductoIcon,
  etiquetaCajas: EtiquetaIcon,
  especificaciones: ProductoIcon,
  montoTotal: GastoIcon,
  valorUnitario: GastoIcon,
  primerPago: GastoIcon,
  segundoPago: GastoIcon,
  pago1Quien: GastoIcon,
  pago2Quien: GastoIcon,
  pagadoAProveedor: GastoIcon,
  fechaLimite: CalendarioIcon,
  fechaLlegada: CalendarioIcon,
  fechaLlegadaPuerto: CalendarioIcon,
  recepcionadoEl: CalendarioIcon,
  fechaPago1: CalendarioIcon,
  fechaPago2: CalendarioIcon,
  fechaEnvio: CalendarioIcon,
  creado: CalendarioIcon,
  cerrado: CalendarioIcon,
  dias: CalendarioIcon,
  factura: EstadoIcon,
  financiamiento: GastoIcon,
};

const usd = (v: number | null) => (v !== null ? formatearMoneda(v, MONEDA_COMPRAS) : "—");
/** La suma de un dato de todas las compras que deja ver la tabla (las que no lo tienen no cuentan); «—» si ninguna lo tiene. */
const sumar = (filas: FilaCompra[], dato: (c: FilaCompra) => number | null, formato: (n: number) => string) => {
  let total = 0;
  let hay = false;
  for (const c of filas) {
    const v = dato(c);
    if (v !== null) {
      total += v;
      hay = true;
    }
  }
  return hay ? formato(Math.round(total * 100) / 100) : "—";
};
const fecha = (v: string | null) => (v ? formatearFecha(v) : "—");
const siNo = (v: boolean) => (v ? "Sí" : <span className="text-muted-foreground">No</span>);
const lista = (v: string[], f: (x: string) => string = (x) => x) => (v.length ? v.map(f).join(", ") : "—");
/** Un valor de lista con su insignia de color (proveedor, agente); uno fuera de la lista, como texto. */
/** Quién paga, con su nombre (Finanzas en morado). */
function QuienPagaCelda({ valor }: { valor: string }) {
  const { principal } = useListasEspacio();
  const c = colorQuienPaga(valor);
  const texto = principal ? etiquetaQuienPaga(valor) : sinPersona(etiquetaQuienPaga(valor));
  return c ? <Badge color={c}>{texto}</Badge> : <>{texto}</>;
}
const quienPaga = (v: string | null) => (v ? <QuienPagaCelda valor={v} /> : "—");

const conColor = (v: string | null, color: (x: string) => string | undefined) => {
  if (!v) return "—";
  const c = color(v);
  return c ? <Badge color={c}>{v}</Badge> : v;
};

/** Filtros de un toque sobre las abiertas (las cerradas se ven con el botón «Cerrados» de la barra). */
const RAPIDOS: { valor: Grupo; etiqueta: string }[] = [
  { valor: "por_cotizar", etiqueta: "Por cotizar" },
  { valor: "enviado_cotizacion", etiqueta: "Enviado a cotización" },
  { valor: "cotizado", etiqueta: "Cotizado" },
  { valor: "produccion", etiqueta: "Producción" },
  { valor: "transito", etiqueta: "En tránsito" },
  { valor: "fuera_plazo", etiqueta: "Fuera de plazo" },
];

/**
 * Quita de los cambios hechos en las celdas lo que el servidor ya trae igual (y las compras que ya no existen): lo que
 * queda es lo que todavía no llegó. Así un cambio de otra persona que llegue después no queda tapado por uno viejo.
 */
function podarCambios(cambios: Record<string, Partial<FilaCompra>>, servidor: FilaCompra[]): Record<string, Partial<FilaCompra>> {
  const porId = new Map(servidor.map((c) => [c.id, c]));
  const resultado: Record<string, Partial<FilaCompra>> = {};
  let cambio = false;
  for (const [id, parcial] of Object.entries(cambios)) {
    const fila = porId.get(id);
    const pendiente = Object.fromEntries(Object.entries(parcial).filter(([k, v]) => !fila || JSON.stringify(fila[k as keyof FilaCompra]) !== JSON.stringify(v)));
    if (fila && Object.keys(pendiente).length) resultado[id] = pendiente as Partial<FilaCompra>;
    if (!fila || Object.keys(pendiente).length !== Object.keys(parcial).length) cambio = true;
  }
  return cambio ? resultado : cambios;
}

/**
 * Una foto en su celda, del alto de la fila (pedido de Alcides, 2 nov 2026): la celda es `relative` y la foto la llena sin
 * agrandarla (va en `absolute`, cuadrada), así la fila sigue midiendo lo que mide la orden de compra. Se amplía al pasar el cursor;
 * sin foto, un cuadro punteado.
 */
function FotoCelda({ foto, alt, mas = 0 }: { foto: string | null; alt: string; mas?: number }) {
  return (
    <div className="absolute inset-y-1.5 left-2 aspect-square max-w-[calc(100%-1rem)]">
      {foto ? (
        <TarjetaEmergente
          clase="rounded-lg border border-border bg-card p-1.5 shadow-lg"
          claseEnvoltura="h-full w-full"
          contenido={
            // eslint-disable-next-line @next/next/no-img-element
            <img src={foto} alt={alt} className="max-h-72 max-w-72 rounded-md object-contain" />
          }
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={foto} alt={alt} className="h-full w-full rounded-md border border-border object-cover" />
        </TarjetaEmergente>
      ) : (
        <div className="flex h-full w-full items-center justify-center rounded-md border border-dashed border-border text-muted-foreground" role="img" aria-label={`Sin ${alt.toLowerCase()}`}>
          <AdjuntoIcon className="h-4 w-4" />
        </div>
      )}
      {mas > 0 && (
        <span className="pointer-events-none absolute -right-1 -bottom-1 rounded-full border-2 border-card bg-foreground px-1.5 text-[10px] leading-4 font-semibold text-background tabular-nums">
          <span aria-hidden="true">+{mas}</span>
          <span className="sr-only">y {mas === 1 ? "1 producto más" : `${mas} productos más`}</span>
        </span>
      )}
    </div>
  );
}

/** Una columna con el emoji de su campo delante del nombre, como en ClickUp. */
function col(id: string, nombre: string, resto: Omit<ColumnaTabla<FilaCompra>, "id" | "label">): ColumnaTabla<FilaCompra> {
  return { id, label: conEmoji(id, nombre), ...resto };
}

/**
 * Las columnas: primero las ocho del día a día (compra, etapa, vía, creada, llegada, QTY, pagado y días) y después el resto
 * de los campos de ClickUp; todas a la vista, y cada persona oculta o mueve las que quiera (arrastrando el título o desde
 * «Columnas»). La compra lleva un punto rojo si está atrasada (más días en tránsito de lo normal para su vía).
 */
/** El contenido de una celda de cajas o etiqueta: con permiso y portal, un botón que abre «Cajas y etiqueta» para anotarlas o corregirlas a mano; si no, solo el dato. */
function CeldaCajas({ c, etiqueta, puede, abrir, contenido }: { c: FilaCompra; etiqueta: string; puede: boolean; abrir: (c: FilaCompra) => void; contenido: ReactNode }) {
  if (!puede) return <>{contenido}</>;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        abrir(c);
      }}
      aria-label={`Anotar o corregir ${etiqueta} de ${c.codigo ?? "la compra"}`}
      className={`-mx-1.5 -my-1 min-h-8 min-w-10 cursor-pointer rounded-md px-1.5 py-1 text-left hover:bg-muted ${anilloFoco}`}
    >
      {contenido}
    </button>
  );
}

function columnas(
  umbral: Record<string, number>,
  dia: string,
  plazoDe: (c: FilaCompra) => EstadoPlazo | null,
  edicion: {
    puedeEscribir: boolean;
    restricciones: RestriccionesCompras;
    guardar: GuardarCelda;
    etiquetas: string[];
    tiendas: string[];
    colores: Record<string, string>;
    cambiarColor: (nombre: string, color: string) => void;
    /** Abre la ficha de la compra («Decidir» de una cotizada). */
    abrir: (c: FilaCompra) => void;
    /** Abre «Cajas y etiqueta» de una compra (anotarlas a mano). */
    editarCajas: (c: FilaCompra) => void;
  },
): ColumnaTabla<FilaCompra>[] {
  const resto = { ocultable: true } as const;
  /** El contenido de una celda, editable en su sitio si su dato se puede editar (ver `CAMPOS_EDITABLES`). */
  const ed = (c: FilaCompra, campo: string, contenido: ReactNode, opcionesLista?: string[]) => (
    <CeldaEditable compra={c} campo={campo} puedeEscribir={edicion.puedeEscribir && celdaEditable(edicion.restricciones, campo)} guardar={edicion.guardar} opcionesLista={opcionesLista}>
      {contenido}
    </CeldaEditable>
  );
  return [
    { id: "numero", label: "N.º OC", ocultable: true, clase: "whitespace-nowrap tabular-nums text-muted-foreground", render: (c) => numeroOC(c.numero) },
    // Código y las dos fotos van juntos antes de la orden (pedido de Alcides, 2 nov 2026). Ids nuevos («codigoOC», «fotoComercial»,
    // «fotoReal») para que también en quien ya tenía un orden guardado aparezcan aquí, justo después del N.º OC.
    { id: "codigoOC", label: conEmoji("codigo", "Código"), ...resto, clase: "text-muted-foreground tabular-nums whitespace-nowrap", render: (c) => c.codigo ?? "—" },
    {
      id: "fotoComercial",
      label: conEmoji("foto", "Foto del producto"),
      ...resto,
      clase: "relative w-20 min-w-20",
      // La foto comercial (la de Producto), la de referencia.
      render: (c) => <FotoCelda foto={c.fotoComercial} alt="Foto del producto" mas={otrosProductos(c.lineas)} />,
    },
    {
      id: "fotoReal",
      label: conEmoji("foto", "Foto real"),
      ...resto,
      clase: "relative w-20 min-w-20",
      // La foto real que manda el proveedor.
      render: (c) => <FotoCelda foto={c.fotoUrl} alt="Foto real" />,
    },
    // Solo lectura: las anota el proveedor en su portal (30 dic 2026), al lado de la foto real que sube ahí mismo.
    col("especificaciones", "Especificaciones", {
      ocultable: true,
      clase: "min-w-44 max-w-64 whitespace-normal tabular-nums",
      render: (c) => textoEspecificaciones(c.especificaciones) || <span className="text-muted-foreground">—</span>,
    }),
    {
      id: "nombre",
      label: "Orden de compra",
      ocultable: false,
      render: (c) => {
        // El punto rojo: pasó el plazo de su etapa (o, sin plazo conocido, lleva en tránsito más de lo normal para su vía).
        const atrasada = plazoDe(c)?.tono === "vencido" || estaAtrasada(c, umbral, dia);
        return (
          <span className="flex min-w-0 flex-col">
            <span className="flex items-center gap-1.5">
              {atrasada && <Punto tono="peligro" />}
              {atrasada && <span className="sr-only">Fuera de plazo. </span>}
              <span className="block max-w-[24rem] truncate font-medium" title={`${tituloCompra(c)}${c.codigo ? ` · ${c.codigo}` : ""}`}>
                {c.codigo && <span className="mr-1.5 font-normal text-muted-foreground">{c.codigo}</span>}
                {tituloCompra(c)}
              </span>
              {c.anulada && (
                <span className="shrink-0 rounded-full border border-destructive/40 bg-destructive/10 px-1.5 py-px text-[0.65rem] font-medium whitespace-nowrap text-destructive">
                  Anulada
                </span>
              )}
              {c.tipo === "pais" && c.productos === 0 && !c.anulada && (
                <span className="shrink-0 rounded-full border border-warning/40 bg-warning-soft px-1.5 py-px text-[0.65rem] font-medium whitespace-nowrap text-warning">
                  Sin productos
                </span>
              )}
              {c.etiquetas.map((e) => (
                <PastillaEtiqueta key={e} nombre={e} color={edicion.colores[e]} />
              ))}
            </span>
            <span className="block text-xs text-muted-foreground">{[c.paisCodigo ?? "Importadora", c.proveedor].filter(Boolean).join(" · ")}</span>
            {c.lineas.length > 0 && (
              <span className="block max-w-[28rem] truncate text-xs text-foreground-soft" title={resumenLineas(c.lineas, 50)}>
                {resumenLineas(c.lineas)}
              </span>
            )}
          </span>
        );
      },
    },
    col("etapa", "Etapa", { ocultable: true, render: (c) => ed(c, "etapa", <Badge color={colorEtapa(c.etapa)}>{etiquetaEtapa(c.etapa)}</Badge>) }),
    // Reunión con Alcides del 11 nov 2026: la prioridad (la ve Shen Zhen en su portal) y el plazo de la etapa en que está la compra.
    col("prioridad", "Prioridad", { ocultable: true, render: (c) => ed(c, "prioridad", <MarcaPrioridad prioridad={c.prioridad} texto={etiquetaPrioridad(c.prioridad)} />) }),
    col("plazo", "Plazo de la etapa", {
      ocultable: true,
      clase: "whitespace-nowrap",
      render: (c) => {
        const e = plazoDe(c);
        const puede = edicion.puedeEscribir && celdaEditable(edicion.restricciones, "etapa");
        return (
          <span className="flex items-center gap-2">
            <BarraPlazo estado={e} texto={e ? textoPlazoEtapa(e) : ""} titulo={e ? `${etiquetaEtapa(c.etapa)}: plazo de ${e.plazo} días` : undefined} />
            {c.etapa === "cotizar" && puede && (
              <button
                type="button"
                className="rounded-md border border-foreground bg-foreground px-2 py-0.5 text-xs font-medium whitespace-nowrap text-background hover:opacity-90"
                onClick={() => edicion.guardar(c, "etapa", "enviado_cotizacion")}
              >
                Enviar a cotización
              </button>
            )}
            {c.etapa === "cotizado" && (
              <button type="button" className="rounded-md border border-border-control bg-card px-2 py-0.5 text-xs font-medium whitespace-nowrap hover:bg-muted" onClick={() => edicion.abrir(c)}>
                Decidir
              </button>
            )}
          </span>
        );
      },
    }),
    col("viaEnvio", "Vía de envío", { ocultable: true, clase: "whitespace-nowrap text-muted-foreground", render: (c) => ed(c, "viaEnvio", lista(c.viaEnvio, etiquetaVia)) }),
    col("creado", "Creada", { ocultable: true, clase: "whitespace-nowrap", render: (c) => fecha(c.creadoEn) }),
    col("fechaLlegadaPuerto", "Fecha llegada a puerto", { ocultable: true, clase: "whitespace-nowrap", render: (c) => ed(c, "fechaLlegadaPuerto", fecha(c.fechaLlegadaPuerto)) }),
    // Solo lectura: la pone Despacho al archivar en Llegadas a puerto.
    col("recepcionadoEl", "Recepcionado (Despacho)", { ocultable: true, clase: "whitespace-nowrap", render: (c) => fecha(c.recepcionadoEl) }),
    col("fechaLlegada", "Fecha de llegada", {
      ocultable: true,
      clase: "whitespace-nowrap",
      render: (c) =>
        ed(
          c,
          "fechaLlegada",
          c.fechaLlegada ? (
            fecha(c.fechaLlegada)
          ) : c.fechaEnvio ? (
            <span className={estaAtrasada(c, umbral, dia) ? "text-destructive" : "text-muted-foreground"}>en tránsito {diasEntre(c.fechaEnvio, dia)} d</span>
          ) : (
            "—"
          ),
        ),
    }),
    col("qtyTotal", "Cantidad total", { ocultable: true, clase: "tabular-nums", total: (f) => sumar(f, (c) => c.qtyTotal, (n) => n.toLocaleString("es-PA")), render: (c) => ed(c, "qtyTotal", c.qtyTotal ?? "—") }),
    col("cajasProveedor", "Cajas (Cartons)", {
      ocultable: true,
      clase: "tabular-nums",
      total: (f) => sumar(f, (c) => c.cajasProveedor, (n) => n.toLocaleString("es-PA")),
      render: (c) => <CeldaCajas c={c} etiqueta="las cajas" puede={edicion.puedeEscribir && c.conPortal} abrir={edicion.editarCajas} contenido={c.cajasProveedor ?? <span className="text-muted-foreground">—</span>} />,
    }),
    col("etiquetaCajas", "Etiqueta de las cajas", {
      ocultable: true,
      render: (c) => (
        <CeldaCajas
          c={c}
          etiqueta="la etiqueta de las cajas"
          puede={edicion.puedeEscribir && c.conPortal}
          abrir={edicion.editarCajas}
          contenido={c.etiquetasCajas > 0 ? <Badge tone="info">{c.etiquetasCajas === 1 ? "1 imagen" : `${c.etiquetasCajas} imágenes`}</Badge> : <span className="text-muted-foreground">—</span>}
        />
      ),
    }),
    col("pagadoAProveedor", "Pagado a Proveedor", { ocultable: true, clase: "tabular-nums", total: (f) => sumar(f, (c) => c.pagadoAProveedor, usd), render: (c) => ed(c, "pagadoAProveedor", usd(c.pagadoAProveedor)) }),
    col("dias", "Días", { ocultable: true, clase: "tabular-nums", render: (c) => diasDeCompra(c) }),
    col("pais", "País", {
      ...resto,
      clase: "text-muted-foreground",
      render: (c) =>
        c.paisCodigo ? (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <Bandera codigo={c.paisCodigo} />
            {c.paisCodigo}
          </span>
        ) : c.paisesDestino.length ? (
          <span className="inline-flex flex-wrap items-center gap-1.5">
            →
            {c.paisesDestino.map((p) => (
              <span key={p} className="inline-flex items-center gap-1 whitespace-nowrap">
                <Bandera codigo={p} />
                {p}
              </span>
            ))}
          </span>
        ) : (
          "—"
        ),
    }),
    col("estado", "Estado", { ...resto, render: (c) => ed(c, "estado", <Badge color={colorEstado(c.estado)}>{etiquetaEstado(c.estado)}</Badge>) }),
    col("proveedor", "Proveedor", { ...resto, clase: "text-muted-foreground", render: (c) => ed(c, "proveedor", conColor(c.proveedor, colorProveedor)) }),
    col("ventaImportacion", "Tipo de venta", {
      ...resto,
      clase: "whitespace-nowrap",
      render: (c) => ed(c, "ventaImportacion", c.ventaImportacion ? <Badge tone="info">🌍 Venta de importación</Badge> : <span className="text-muted-foreground">Proveeduría</span>),
    }),
    col("agenteEnvio", "Agente de envío", { ...resto, clase: "text-muted-foreground", render: (c) => ed(c, "agenteEnvio", conColor(c.agenteEnvio, colorAgente)) }),
    col("tienda", "Destino", {
      ...resto,
      clase: "text-muted-foreground",
      // Una o varias tiendas, cada una en su línea; al pulsar se elige o se crea una nueva, como las etiquetas.
      render: (c) =>
        ed(
          c,
          "tienda",
          c.tiendas.length ? (
            <span className="flex flex-col items-start gap-0.5">
              {c.tiendas.map((t) => (
                <PastillaTienda key={t} nombre={t} />
              ))}
            </span>
          ) : (
            "—"
          ),
          edicion.tiendas,
        ),
    }),
    col("planificacion", "Planificación", { ...resto, clase: "text-muted-foreground", render: (c) => c.planificacion || "—" }),
    col("montoTotal", "Monto Total", { ...resto, clase: "tabular-nums", total: (f) => sumar(f, (c) => c.montoTotal, usd), render: (c) => ed(c, "montoTotal", usd(c.montoTotal)) }),
    col("valorUnitario", "Valor Unitario", { ...resto, clase: "tabular-nums", render: (c) => usd(valorUnitario(c)) }),
    col("primerPago", "Primer Pago", { ...resto, clase: "tabular-nums", total: (f) => sumar(f, (c) => c.primerPago, usd), render: (c) => ed(c, "primerPago", usd(c.primerPago)) }),
    col("pago1Quien", "Quién paga el 1.er pago", { ...resto, clase: "text-muted-foreground", render: (c) => ed(c, "pago1Quien", quienPaga(c.pago1Quien)) }),
    col("pago2Quien", "Quién paga el 2.º pago", { ...resto, clase: "text-muted-foreground", render: (c) => ed(c, "pago2Quien", quienPaga(c.pago2Quien)) }),
    col("segundoPago", "Segundo Pago", { ...resto, clase: "tabular-nums", total: (f) => sumar(f, (c) => c.segundoPago, usd), render: (c) => ed(c, "segundoPago", usd(c.segundoPago)) }),
    col("factura", "Factura", { ...resto, render: (c) => ed(c, "factura", siNo(c.factura)) }),
    col("financiamiento", "Financiamiento", { ...resto, render: (c) => ed(c, "financiamiento", siNo(c.financiamiento)) }),
    col("fechaPago1", "Fecha de Pago (1)", { ...resto, clase: "whitespace-nowrap", render: (c) => ed(c, "fechaPago1", fecha(c.fechaPago1)) }),
    col("fechaPago2", "Fecha de Pago (2)", { ...resto, clase: "whitespace-nowrap", render: (c) => ed(c, "fechaPago2", fecha(c.fechaPago2)) }),
    col("fechaEnvio", "Fecha de Envío", { ...resto, clase: "whitespace-nowrap", render: (c) => ed(c, "fechaEnvio", fecha(c.fechaEnvio)) }),
    col("fechaLimite", "Fecha límite", { ...resto, clase: "whitespace-nowrap", render: (c) => ed(c, "fechaLimite", fecha(c.fechaLimite)) }),
    col("cerrado", "Cerrada", { ...resto, clase: "whitespace-nowrap", render: (c) => fecha(c.cerradoEn) }),
  ];
}

/**
 * El tablero de Compras, una sola vista: la tabla con la barra de herramientas común (agrupar —arranca por Etapa—, filtros,
 * columnas, cerrados, descarga y «Agregar»), los filtros de un toque (cotizando, producción, en tránsito, atrasadas) y la
 * ficha completa. Pulsar la descripción de una compra abre directo su ficha completa, con la actividad (comentarios, adjuntos,
 * historial) (13 oct 2026: antes mostraba primero un resumen a la derecha); el resto de la fila no abre nada: sus celdas se
 * editan en su sitio, ver `CeldaEditable`.
 */
export function TablaCompras({
  compras: comprasServidor,
  vista,
  paises,
  puedeEscribir,
  puedeAgregarPais,
  grupoInicial,
  etapaInicial,
  abrirInicial = null,
  comentarioInicial = null,
  reponerInicial = null,
  proveedorInicial = null,
  filtroInicial = null,
  coloresEtiquetas = {},
  coloresTiendas: coloresTiendasServidor = {},
  catalogo = SIN_CATALOGO,
  restricciones = SIN_RESTRICCIONES,
  plazosTransito = SIN_PLAZOS,
}: {
  /** Plazo de tránsito prometido por agente, país y vía (Compras › Envíos), para el plazo de las compras en Tracking. */
  plazosTransito?: Record<string, number>;
  compras: FilaCompra[];
  vista: string;
  paises: { id: string; codigo: string; nombre: string }[];
  puedeEscribir: boolean;
  /** Lo que su rol tiene limitado dentro de Compras (Usuarios y roles › Afinar): columnas ocultas, datos de solo ver y acciones bloqueadas. */
  restricciones?: RestriccionesCompras;
  /** Puede modificar Configuración: agrega un país desde «Elige el país» de la compra nueva. */
  puedeAgregarPais: boolean;
  /** Filtro de un toque con que se llega (los enlaces del informe y del dashboard). */
  grupoInicial: Grupo | null;
  /** Etapa con que se llega desde el informe («ver las de esta etapa»). */
  etapaInicial: string;
  /** La compra que se abre al llegar (desde un aviso «Para ti») y el comentario que se señala. */
  abrirInicial?: string | null;
  comentarioInicial?: string | null;
  /** Desde Compras › Reponer: abre la compra nueva con ese producto y esa cantidad elegidos. */
  reponerInicial?: SugeridoCompra | null;
  /** `?filtro=<id>` (Filtro de productos › «Pasar a Compras»): al crear la compra, esa fila queda «Aprobado» y enlazada. */
  filtroInicial?: string | null;
  /** `?proveedor=Shen Zhen` (desde el Portal del proveedor): abre la compra nueva con ese proveedor. */
  proveedorInicial?: string | null;
  /** El color elegido de cada etiqueta (por su nombre). */
  coloresEtiquetas?: Record<string, string>;
  /** El color elegido de cada destino (antes «tienda»), por su nombre. */
  coloresTiendas?: Record<string, string>;
  /** Las opciones de Destino y Etiquetas guardadas en la base (migración 1021), aunque ninguna compra las tenga. */
  catalogo?: { destinos: DestinoCatalogo[]; etiquetas: string[] };
}) {
  const { mostrarToast } = useToast();
  // Un enlace viejo con «cotizando» abre «Por cotizar», que es la mayor parte de lo que juntaba.
  // «Atrasadas» (los enlaces del informe y del dashboard) es ahora parte de «Fuera de plazo».
  const grupoPedido = grupoInicial === "cotizando" ? "por_cotizar" : grupoInicial === "atrasadas" ? "fuera_plazo" : grupoInicial;
  const { principal } = useListasEspacio();
  const [rapido, setRapido] = useState<Grupo | null>(grupoPedido && RAPIDOS.some((r) => r.valor === grupoPedido) ? grupoPedido : null);
  const [soloSinProductos, setSoloSinProductos] = useState(false);
  const [etapa, setEtapa] = useState(etapaInicial);
  const [abierta, setAbierta] = useState<{ id: string; orden: string[] } | null>(abrirInicial && comprasServidor.some((c) => c.id === abrirInicial) ? { id: abrirInicial, orden: [abrirInicial] } : null);

  // Lo editado en una celda se ve al instante, sin esperar a rearmar la página: son cambios sobre las filas que llegaron del
  // servidor. Cuando llegan filas nuevas (otra edición, la ficha, recargar) se descarta lo que ya coincide con el servidor.
  const [cambios, setCambios] = useState<Record<string, Partial<FilaCompra>>>({});
  // «Cajas y etiqueta»: la compra cuyas cajas se anotan a mano.
  const [cajasDe, setCajasDe] = useState<FilaCompra | null>(null);
  const [comprasPrevias, setComprasPrevias] = useState(comprasServidor);
  if (comprasServidor !== comprasPrevias) {
    setComprasPrevias(comprasServidor);
    setCambios((actuales) => podarCambios(actuales, comprasServidor));
  }
  const compras = useMemo(
    // En secuencia por código (dentro de cada grupo se respeta este orden).
    () => (Object.keys(cambios).length ? comprasServidor.map((c) => (cambios[c.id] ? { ...c, ...cambios[c.id] } : c)) : [...comprasServidor]).sort(compararPorCodigo),
    [comprasServidor, cambios],
  );

  /** Guarda un dato de una compra: se ve de inmediato y, si el servidor lo rechaza, vuelve a como estaba y se avisa. */
  const guardarCelda = useCallback<GuardarCelda>(
    async (compra, campo, bruto) => {
      const def = campoEditable(campo);
      if (!def) return;
      const normalizado = normalizarValor(def, bruto);
      if ("error" in normalizado) {
        mostrarToast(normalizado.error, "destructive");
        return;
      }
      const anterior = compra[def.prop];
      const etapaDesdeAntes = compra.etapaDesde;
      const poner = (p: Partial<FilaCompra>) => setCambios((o) => ({ ...o, [compra.id]: { ...o[compra.id], ...p } }));
      // Al cambiar de etapa, su plazo empieza a contar de nuevo (lo mismo que hace la base, migración 0270).
      const cambiaEtapa = campo === "etapa" && normalizado.valor !== compra.etapa;
      poner({ [def.prop]: normalizado.valor, ...(cambiaEtapa ? { etapaDesde: new Date().toISOString() } : {}) } as Partial<FilaCompra>);
      const resultado = await actualizarCampoCompra(compra.id, campo, normalizado.valor).catch(() => ({ error: "No se pudo guardar. Inténtalo de nuevo." }) as { error?: string; cerradoEn?: string | null; planificacion?: string | null });
      if (resultado.error) {
        poner({ [def.prop]: anterior, ...(cambiaEtapa ? { etapaDesde: etapaDesdeAntes } : {}) } as Partial<FilaCompra>);
        mostrarToast(resultado.error, "destructive");
        return;
      }
      if ("cerradoEn" in resultado) poner({ cerradoEn: resultado.cerradoEn ?? null });
      // La fecha de envío y la vía mueven la planificación: se ve la que calculó el servidor.
      if ("planificacion" in resultado) poner({ planificacion: resultado.planificacion ?? null });
      mostrarToast(`${def.etiqueta} guardado`);
    },
    [mostrarToast],
  );
  /**
   * Cambia un mismo dato de todas las compras marcadas (la barra de abajo): se ve de inmediato en la lista y, si el servidor lo
   * rechaza, vuelve a como estaba y se avisa. Con las etiquetas, `agregar` y `quitar` respetan las que cada compra ya tenía.
   */
  const [guardandoLote, setGuardandoLote] = useState(false);
  const guardarLote = useCallback(
    async (marcadas: FilaCompra[], campo: string, bruto: unknown, modo: ModoLote = "poner") => {
      const def = campoEditable(campo);
      if (!def) return;
      const normalizado = normalizarValor(def, bruto);
      if ("error" in normalizado) {
        mostrarToast(normalizado.error, "destructive");
        return;
      }
      // Con productos vinculados, la cantidad y el monto se calculan de ellos: esas compras no se tocan.
      const objetivo = marcadas.filter((c) => !(def.soloSinProductos && c.productos > 0));
      if (objetivo.length === 0) {
        mostrarToast("Con productos vinculados, esto se calcula de ellos.", "destructive");
        return;
      }
      const nuevoDe = (c: FilaCompra) => (def.tipo === "lista" ? combinarLista(c[def.prop] as string[], modo, normalizado.valor as string[]) : normalizado.valor);
      const anteriores = new Map(objetivo.map((c) => [c.id, c[def.prop]]));
      setCambios((o) => {
        const siguiente = { ...o };
        for (const c of objetivo) siguiente[c.id] = { ...siguiente[c.id], [def.prop]: nuevoDe(c) } as Partial<FilaCompra>;
        return siguiente;
      });
      setGuardandoLote(true);
      const resultado = await actualizarCampoComprasLote(
        objetivo.map((c) => c.id),
        campo,
        normalizado.valor,
        modo,
      ).catch(() => ({ error: "No se pudo guardar. Inténtalo de nuevo." }) as Awaited<ReturnType<typeof actualizarCampoComprasLote>>);
      setGuardandoLote(false);
      if (resultado.error) {
        setCambios((o) => {
          const siguiente = { ...o };
          for (const c of objetivo) siguiente[c.id] = { ...siguiente[c.id], [def.prop]: anteriores.get(c.id) } as Partial<FilaCompra>;
          return siguiente;
        });
        mostrarToast(resultado.error, "destructive");
        return;
      }
      const cerradas = (resultado.aplicadas ?? []).filter((a) => "cerradoEn" in a || "planificacion" in a);
      if (cerradas.length) {
        setCambios((o) => {
          const siguiente = { ...o };
          for (const a of cerradas) {
            if ("cerradoEn" in a) siguiente[a.id] = { ...siguiente[a.id], cerradoEn: a.cerradoEn ?? null };
            if ("planificacion" in a) siguiente[a.id] = { ...siguiente[a.id], planificacion: a.planificacion ?? null };
          }
          return siguiente;
        });
      }
      const n = resultado.aplicadas?.length ?? objetivo.length;
      const omitidas = resultado.omitidas ?? 0;
      mostrarToast(`${def.etiqueta} guardado en ${n} ${n === 1 ? "compra" : "compras"}${omitidas ? ` (${omitidas} con productos no cambiaron)` : ""}`);
    },
    [mostrarToast],
  );
  // El catálogo de Destino y Etiquetas (migración 1021): las opciones se ofrecen aunque ninguna compra las tenga; lo que se
  // elimina o renombra aquí se ve al instante.
  const [destinosCat, setDestinosCat] = useState(catalogo.destinos);
  const [etiquetasCat, setEtiquetasCat] = useState(catalogo.etiquetas);
  const destinoPorNombre = useMemo(() => new Map(destinosCat.map((d) => [d.nombre, d])), [destinosCat]);
  /** Cambia la lista (destinos o etiquetas) de las compras que tienen ese nombre, como ya quedó en el servidor. */
  const reescribirEnCompras = useCallback(
    (prop: "tiendas" | "etiquetas", tiene: string, nueva: (lista: string[]) => string[]) =>
      setCambios((o) => {
        const siguiente = { ...o };
        for (const c of compras) if (c[prop].includes(tiene)) siguiente[c.id] = { ...siguiente[c.id], [prop]: nueva(c[prop]) };
        return siguiente;
      }),
    [compras],
  );
  // Todas las etiquetas para el selector: las del catálogo y las que ya están en alguna compra.
  const todasEtiquetas = useMemo(() => [...new Set([...etiquetasCat, ...compras.flatMap((c) => c.etiquetas)])].sort((a, b) => a.localeCompare(b, "es")), [etiquetasCat, compras]);
  // El color de cada etiqueta: se ve al instante al elegirlo; si el servidor lo rechaza, vuelve al de antes.
  const [colores, setColores] = useState(coloresEtiquetas);
  const cambiarColor = useCallback(
    (nombre: string, color: string) => {
      const antes = colores[nombre];
      setColores((c) => ({ ...c, [nombre]: color }));
      void guardarColorEtiqueta(nombre, color).then((r) => {
        if (!r.error) return;
        mostrarToast(r.error, "destructive");
        setColores((c) => {
          const siguiente = { ...c };
          if (antes) siguiente[nombre] = antes;
          else delete siguiente[nombre];
          return siguiente;
        });
      });
    },
    [colores, mostrarToast],
  );
  const gestionEtiquetas = useMemo<GestionOpciones>(
    () => ({
      nombreDe: "etiqueta",
      colorDe: (nombre) => colores[nombre] ?? colorEtiqueta(nombre).texto,
      cambiarColor,
      usos: (nombre) => contarComprasConOpcion("etiqueta", nombre),
      renombrar: async (antes, despues) => {
        const r = await renombrarOpcionCompras("etiqueta", antes, despues).catch(() => ({ error: "No se pudo cambiar el nombre." }) as { error?: string; compras?: number; nombre?: string });
        if (r.error) {
          mostrarToast(r.error, "destructive");
          return false;
        }
        const nombre = r.nombre ?? despues;
        reescribirEnCompras("etiquetas", antes, (l) => [...new Set(l.map((x) => (x === antes ? nombre : x)))]);
        setEtiquetasCat((e) => [...new Set(e.map((x) => (x === antes ? nombre : x)))]);
        setColores((c) => {
          const siguiente = { ...c };
          if (siguiente[antes] && !siguiente[nombre]) siguiente[nombre] = siguiente[antes];
          delete siguiente[antes];
          return siguiente;
        });
        mostrarToast(`Etiqueta renombrada en ${r.compras ?? 0} ${r.compras === 1 ? "compra" : "compras"}`);
        return true;
      },
      eliminar: async (nombre) => {
        const r = await eliminarOpcionCompras("etiqueta", nombre).catch(() => ({ error: "No se pudo eliminar." }) as { error?: string; compras?: number });
        if (r.error) {
          mostrarToast(r.error, "destructive");
          return false;
        }
        reescribirEnCompras("etiquetas", nombre, (l) => l.filter((x) => x !== nombre));
        setEtiquetasCat((e) => e.filter((x) => x !== nombre));
        mostrarToast(`Etiqueta «${nombre}» eliminada${r.compras ? ` (se quitó de ${r.compras} ${r.compras === 1 ? "compra" : "compras"})` : ""}`);
        return true;
      },
    }),
    [colores, cambiarColor, mostrarToast, reescribirEnCompras],
  );
  // Los destinos (antes «tiendas»): los del catálogo y los que ya están en alguna compra, para elegir.
  const todasTiendas = useMemo(() => [...new Set([...destinosCat.map((d) => d.nombre), ...compras.flatMap((c) => c.tiendas)])].sort((a, b) => a.localeCompare(b, "es")), [destinosCat, compras]);
  // Los destinos, como las etiquetas: su color (se ve al instante; si el servidor lo rechaza, vuelve), su nombre, que se cambia
  // en todas las compras a la vez, y eliminarlo. Se ofrecen por grupos (Generales y cada país) en el orden del catálogo.
  const [coloresTiendas, setColoresTiendas] = useState(coloresTiendasServidor);
  const gestionTiendas = useMemo<GestionOpciones>(
    () => ({
      nombreDe: "destino",
      colorDe: (nombre) => coloresTiendas[nombre] ?? colorTiendaAutomatico(nombre),
      cambiarColor: (nombre, color) => {
        const antes = coloresTiendas[nombre];
        setColoresTiendas((c) => ({ ...c, [nombre]: color }));
        void guardarColorTienda(nombre, color).then((r) => {
          if (!r.error) return;
          mostrarToast(r.error, "destructive");
          setColoresTiendas((c) => {
            const siguiente = { ...c };
            if (antes) siguiente[nombre] = antes;
            else delete siguiente[nombre];
            return siguiente;
          });
        });
      },
      usos: (nombre) => contarComprasConOpcion("destino", nombre),
      orden: (nombre) => destinoPorNombre.get(nombre)?.orden ?? 1000,
      grupos: (nombre) => gruposDeDestino(destinoPorNombre.get(nombre)),
      ordenGrupos: ORDEN_GRUPOS_DESTINO,
      renombrar: async (antes, despues) => {
        const r = await renombrarOpcionCompras("destino", antes, despues).catch(() => ({ error: "No se pudo cambiar el nombre." }) as { error?: string; compras?: number; nombre?: string });
        if (r.error) {
          mostrarToast(r.error, "destructive");
          return false;
        }
        const nombre = r.nombre ?? despues;
        reescribirEnCompras("tiendas", antes, (l) => [...new Set(l.map((t) => (t === antes ? nombre : t)))]);
        setDestinosCat((ds) => {
          const previa = ds.find((d) => d.nombre === antes);
          const resto = ds.filter((d) => d.nombre !== antes);
          return previa && !resto.some((d) => d.nombre === nombre) ? [...resto, { ...previa, nombre }] : resto;
        });
        setColoresTiendas((c) => {
          const siguiente = { ...c };
          if (siguiente[antes] && !siguiente[nombre]) siguiente[nombre] = siguiente[antes];
          delete siguiente[antes];
          return siguiente;
        });
        mostrarToast(`Destino renombrado en ${r.compras ?? 0} ${r.compras === 1 ? "compra" : "compras"}`);
        return true;
      },
      eliminar: async (nombre) => {
        const r = await eliminarOpcionCompras("destino", nombre).catch(() => ({ error: "No se pudo eliminar." }) as { error?: string; compras?: number });
        if (r.error) {
          mostrarToast(r.error, "destructive");
          return false;
        }
        reescribirEnCompras("tiendas", nombre, (l) => l.filter((x) => x !== nombre));
        setDestinosCat((ds) => ds.filter((d) => d.nombre !== nombre));
        setColoresTiendas((c) => {
          const siguiente = { ...c };
          delete siguiente[nombre];
          return siguiente;
        });
        mostrarToast(`Destino «${nombre}» eliminado${r.compras ? ` (se quitó de ${r.compras} ${r.compras === 1 ? "compra" : "compras"})` : ""}`);
        return true;
      },
    }),
    [coloresTiendas, destinoPorNombre, mostrarToast, reescribirEnCompras],
  );
  const edicion = useMemo(
    () => ({
      puedeEscribir,
      restricciones,
      guardar: guardarCelda,
      etiquetas: todasEtiquetas,
      tiendas: todasTiendas,
      colores,
      cambiarColor,
      abrir: (c: FilaCompra) => setAbierta({ id: c.id, orden: [c.id] }),
      editarCajas: (c: FilaCompra) => setCajasDe(c),
    }),
    [puedeEscribir, restricciones, guardarCelda, todasEtiquetas, todasTiendas, colores, cambiarColor],
  );

  // Una anulada es una descartada más (etapa Descartado, con su insignia «Anulada»): no va aparte.
  const base = compras;
  const umbral = useMemo(() => umbralesTransito(compras), [compras]);
  const dia = hoy();
  // El plazo de la etapa de cada compra abierta (reunión con Alcides del 11 nov 2026); «ahora» queda fijo mientras la página está abierta.
  const [ahora] = useState(() => Date.now());
  const plazoDe = useCallback(
    (c: FilaCompra) => (estaAbierta(c) && !c.anulada ? plazoDeCompra(c, plazoTransitoDe(plazosTransito, c), ahora) : null),
    [plazosTransito, ahora],
  );
  const fueraDePlazo = useCallback((c: FilaCompra) => plazoDe(c)?.tono === "vencido", [plazoDe]);
  // Las columnas de datos que su rol no ve no se dibujan (y sus datos ni siquiera llegan del servidor).
  const cols = useMemo(() => {
    const ocultas = columnasOcultas(restricciones);
    return columnas(umbral, dia, plazoDe, edicion).filter((c) => !ocultas.includes(c.id));
  }, [umbral, dia, plazoDe, edicion, restricciones]);
  const conteo = useMemo(() => Object.fromEntries(RAPIDOS.map((r) => [r.valor, base.filter((c) => enGrupo(c, r.valor, umbral, fueraDePlazo)).length])), [base, umbral, fueraDePlazo]);
  const filas = useMemo(() => {
    const quedan = base.filter((c) => (!rapido || enGrupo(c, rapido, umbral, fueraDePlazo)) && (!etapa || c.etapa === etapa) && (!soloSinProductos || (c.tipo === "pais" && c.productos === 0)));
    // Dentro de cada grupo, las urgentes primero (entre las de la misma prioridad sigue el orden por código).
    return quedan.some((c) => c.prioridad) ? [...quedan].sort((a, b) => ordenPrioridad(a.prioridad) - ordenPrioridad(b.prioridad)) : quedan;
  }, [base, rapido, etapa, umbral, fueraDePlazo, soloSinProductos]);
  // El avance de vincular productos a las compras de país (las de ClickUp llegaron sin productos).
  const dePais = compras.filter((c) => c.tipo === "pais" && !c.anulada);
  const sinProductos = dePais.filter((c) => c.productos === 0);
  // El monto de cada tarjeta, solo si su rol ve el monto (lo mismo que la columna).
  const montoVisible = !columnasOcultas(restricciones).includes("montoTotal");
  const completa = abierta ? compras.find((c) => c.id === abierta.id) : undefined;

  return (
    <ProveedorRestricciones value={restricciones}>
    <ProveedorTiendas value={gestionTiendas}>
    <ProveedorEtiquetas value={gestionEtiquetas}>
    <div className="flex flex-col">
      <div className="flex min-w-0 flex-col gap-3">
        {/* El tablero de arriba, como el de Gestión de IDs (30 oct 2026): cada tarjeta cuenta y filtra la lista. */}
        <TableroCompras
          tarjetas={TARJETAS_COMPRAS.filter((t) => t.id !== "sin_productos" || dePais.length > 0).map((t) => {
            const grupo = t.id === "sin_productos" ? sinProductos : base.filter((c) => enGrupo(c, t.id as Grupo, umbral, fueraDePlazo));
            const unidades = grupo.reduce((n, c) => n + (c.qtyTotal ?? 0), 0);
            return {
              t,
              fuera: t.id === "sin_productos" || t.id === "fuera_plazo" ? null : grupo.filter(fueraDePlazo).length,
              valor: t.id === "sin_productos" ? sinProductos.length : conteo[t.id],
              unidades: unidades > 0 ? unidades : null,
              // Sin compras (o sin montos cargados) no se escribe «—» suelto: la línea no sale.
              monto: montoVisible && t.id !== "sin_productos" && grupo.some((c) => c.montoTotal !== null) ? sumar(grupo, (c) => c.montoTotal, usd) : null,
            };
          })}
          activa={(id) => (id === "sin_productos" ? soloSinProductos : rapido === id)}
          alPulsar={(id) => (id === "sin_productos" ? setSoloSinProductos((v) => !v) : setRapido((v) => (v === id ? null : (id as Grupo))))}
        />
        {etapa && (
          <div className="flex flex-wrap gap-1.5">
            <BotonBarra activo onClick={() => setEtapa("")} aria-label={`Quitar el filtro de etapa ${etiquetaEtapa(etapa)}`}>
              Etapa: {etiquetaEtapa(etapa)} ✕
            </BotonBarra>
          </div>
        )}
        {dePais.length > 0 && (
          <p className="m-0 text-xs text-muted-foreground" role="status">
            {sinProductos.length === 0
              ? `Todas las compras tienen sus productos vinculados (${dePais.length}).`
              : `Productos vinculados: ${dePais.length - sinProductos.length} de ${dePais.length} compras. Faltan ${sinProductos.length}${
                  soloSinProductos ? " (las cerradas se ven con el botón «Cerrados» de la tabla)" : ""
                }.`}
          </p>
        )}
        <TablaDatos
          def={principal ? DEF_COMPRAS : DEF_COMPRAS_SIN_PERSONAS}
          filas={filas}
          columnas={cols}
          iconos={ICONOS}
          nombre={NOMBRE}
          claveFila={(c) => c.id}
          formatearTotal={(total) => formatearMoneda(total, MONEDA_COMPRAS)}
          // Al agrupar, el título de cada grupo lleva el color de su etapa o estado (como en ClickUp) y el de su etiqueta.
          etiquetaGrupo={(campo, grupo) =>
            campo === "etapa" ? (
              <Badge color={colorEtapa(grupo.clave)}>{grupo.etiqueta}</Badge>
            ) : campo === "estado" ? (
              <Badge color={colorEstado(grupo.clave)}>{grupo.etiqueta}</Badge>
            ) : campo === "etiquetas" && grupo.clave !== SIN_VALOR ? (
              <PastillaEtiqueta nombre={grupo.clave} color={colores[grupo.clave]} />
            ) : (
              <span className="font-semibold">{grupo.etiqueta}</span>
            )
          }
          sinDescarga={!accionPermitidaEnCompras(restricciones, "descargar")}
          anchoMinimo="72rem"
          porPagina={100}
          paginarSiempre
          // El encabezado se queda quieto al bajar aunque la tabla se desplace de lado, y las sumas quedan pegadas abajo.
          fijarEncabezado
          // La ficha se abre solo desde la descripción de la compra: el resto de las celdas se editan en su sitio.
          abrirFila={{
            etiqueta: (c) => `Ver la compra ${c.nombre}`,
            alAbrir: (c, orden) => setAbierta({ id: c.id, orden }),
            columna: "nombre",
            soloColumna: true,
            // El botón de etiquetas va junto al nombre, fuera del botón que abre la compra.
            junto: (c) =>
              campoOculto(restricciones, "etiquetas") ? null : (
              <span className="flex h-5 items-center">
                <EtiquetasCompra
                  compra={c}
                  todas={edicion.etiquetas}
                  colores={edicion.colores}
                  puedeEscribir={edicion.puedeEscribir && celdaEditable(restricciones, "etiquetas")}
                  guardar={edicion.guardar}
                  cambiarColor={edicion.cambiarColor}
                  sinPastillas
                />
              </span>
            ),
          }}
          claseFila={(c) => (c.id === abierta?.id ? "bg-accent" : "")}
          // Casillas y la barra de abajo para cambiar un dato de varias compras a la vez (solo con permiso de escritura).
          seleccion={
            puedeEscribir && accionPermitidaEnCompras(restricciones, "lote")
              ? {
                  etiqueta: (c) => `Seleccionar la compra ${c.productos > 0 ? numeroOC(c.numero) : c.nombre}`,
                  barra: (marcadas, quitar) => (
                    <BarraLoteCompras
                      filas={marcadas}
                      alQuitar={quitar}
                      aplicar={(campo, valor, modo) => void guardarLote(marcadas, campo, valor, modo)}
                      etiquetas={todasEtiquetas}
                      tiendas={todasTiendas}
                      colores={colores}
                      guardando={guardandoLote}
                    />
                  ),
                }
              : undefined
          }
          accionPrincipal={
            <div className="flex items-center gap-2">
              <SelectorVista vista={vista} paises={paises} />
              {puedeEscribir && accionPermitidaEnCompras(restricciones, "crear") && <CrearCompraPanel vista={vista} paises={paises} tiendas={todasTiendas} etiquetas={todasEtiquetas} colores={colores} puedeAgregarPais={puedeAgregarPais} inicial={reponerInicial} proveedorInicial={proveedorInicial} filtroId={filtroInicial} />}
            </div>
          }
          ariaLabel="Tablero de compras"
          aspecto="lista"
          vacio="Todavía no hay compras registradas."
        />
      </div>

      <FichaCompra
        tiendas={todasTiendas}
        etiquetas={todasEtiquetas}
        colores={colores}
        compra={completa}
        orden={abierta?.orden ?? []}
        paises={paises}
        puedeEscribir={puedeEscribir}
        alIr={(id) => setAbierta((a) => (a ? { ...a, id } : a))}
        alCerrar={() => setAbierta(null)}
        comentarioResaltado={abierta?.id === abrirInicial ? comentarioInicial : null}
      />
      {cajasDe && (
        <EditorCajasCompra
          key={cajasDe.id}
          compraId={cajasDe.id}
          titulo={cajasDe.codigo ?? numeroOC(cajasDe.numero)}
          alCerrar={() => setCajasDe(null)}
          alGuardar={(r) => setCambios((o) => ({ ...o, [cajasDe.id]: { ...o[cajasDe.id], cajasProveedor: r.cajas, etiquetasCajas: r.etiquetas } }))}
        />
      )}
    </div>
    </ProveedorEtiquetas>
    </ProveedorTiendas>
    </ProveedorRestricciones>
  );
}
