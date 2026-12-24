"use client";

import { ContenedorTabla } from "@/components/tabla/contenedor-tabla";
import { Badge } from "@/components/ui/badge";
import { EstadoVacio } from "@/components/ui/estado-vacio";
import { anilloFoco } from "@/components/ui/field";
import { Tooltip } from "@/components/ui/tooltip";
import { BarraHerramientas } from "@/components/tabla/barra-herramientas";
import type { DescargaCompleta } from "@/components/tabla/boton-descargar";
import type { IconoComp } from "@/components/tabla/botones-vista";
import { EncabezadoGrupo } from "@/components/tabla/encabezado-grupo";
import { claseCeldaColumna, claseEncabezadoColumna, claseFilaEncabezado } from "@/components/tabla/estilos-tabla";
import { Paginacion } from "@/components/tabla/paginacion";
import { POR_PAGINA, textoEstadoTabla, useIrAPaginaArriba } from "@/components/tabla/usar-pagina-arriba";
import { useTablaInteractiva } from "@/components/tabla/usar-tabla";
import { toneEstadoPedido } from "@/lib/estados-pedido";
import { ETIQUETA_LLEGADA, llegadaDeDevolucion } from "@/lib/dropi/estados-grupos";
import { formatearFechaNumerica, formatearMoneda } from "@/lib/formato";
import { INFO_ALERTA, type CodigoAlerta } from "@/lib/dropi/seguimiento-guias";
import { CalendarioIcon, EstadoIcon, GastoIcon, InventarioIcon, PedidoIcon, ProductoIcon } from "@/lib/nav-icons";
import { notasPie, type NombreFilas } from "@/lib/tabla/pie";
import type { Grupo } from "@/lib/tabla/vista";
import { useState } from "react";
import type { EstadoCosto } from "@/lib/dropi/costos-pedidos";
import { ETIQUETA_ESTADO_PAGO, type EstadoPago, type MovimientoCartera } from "@/lib/dropi/pedidos-dinero";
import { DEF_PEDIDOS } from "./def-pedidos";
import { FichaPedido } from "./ficha-pedido";

/** Un producto de la orden, con su costo si ya se calculó. */
export interface LineaFila {
  nombre: string | null;
  dropiId: number | null;
  cantidad: number;
  costo: number | null;
  estadoCosto: EstadoCosto | null;
}

/** Una orden de Dropi lista para dibujar (lo que llega del servidor ya resuelto). */
export interface FilaPedido {
  referencia: string;
  fecha: string;
  fechaHora: string | null;
  producto: string | null;
  /** Los ID de Dropi de sus productos («8980, 6577»). */
  idsDropi: string;
  unidades: number;
  monto: number;
  estado: string;
  guia: string | null;
  transportadora: string | null;
  /** La etiqueta «Dev Confirmada por Bodega» de Dropi (ver `llegadaDeDevolucion`): null = sin leer; undefined = de este país no se lee. */
  devolucionConfirmada: boolean | null | undefined;
  /** El día en que el sistema la vio confirmada (AAAA-MM-DD): Dropi no da la fecha del escaneo. null si ya lo estaba en la primera lectura. */
  devolucionConfirmadaDia: string | null;
  bodega: number | null;
  bodegaTexto: string;
  /** «CIERRE SEP-2026» si la orden ya entró a un cierre; «Pendiente» si no; «—» si no cuenta (cancelada, rechazada). */
  cierre: string;
  /** La comisión de la bodega B280 (0 si es de otra). */
  comision: number;
  /** La alerta del Seguimiento de guías de esta orden (la misma en las dos pantallas), o null si está limpia. */
  alerta: CodigoAlerta | null;
  /** El costo de la orden ENTREGADA (suma de sus líneas, hoja de Costos de producto; solo Panamá). null = no aplica o no se pudo calcular. */
  costo: number | null;
  /** null = no aplica (no es entregada, otro país o sin permiso). «Por revisar»/«Sin costo» = la línea no llegó a un costo. */
  costoEstado: EstadoCosto | null;
  /** Por qué no hay costo (para el globo de ayuda). */
  costoMotivo: string | null;
  /** Costo de producto + comisión + lo cobrado en la billetera por esta orden. null si falta el costo de una entregada. */
  costeReal: number | null;
  pagado: number;
  nPagos: number;
  fechaPago: string | null;
  flete: number;
  recoleccion: number;
  devolucion: number;
  cobros: number;
  neto: number;
  estadoPago: EstadoPago;
  observacion: string | null;
  lineas: LineaFila[];
  movimientos: MovimientoCartera[];
}

const NOMBRE_FILAS: NombreFilas = { singular: "orden", plural: "órdenes" };

const ICONOS: Record<string, IconoComp> = {
  estado: EstadoIcon,
  producto: ProductoIcon,
  alerta: PedidoIcon,
  orden: PedidoIcon,
  fecha: CalendarioIcon,
  cantidad: InventarioIcon,
  monto: GastoIcon,
  transportadora: InventarioIcon,
  pago: GastoIcon,
};

type ColumnaId =
  | "orden" | "producto" | "fecha" | "estado" | "guia" | "transportadora" | "bodega" | "ids" | "unidades" | "cierre"
  | "total" | "ganancia" | "flete" | "recoleccion" | "comision" | "costo" | "costeReal"
  | "fechaPago" | "pagado" | "cobros" | "neto" | "estadoPago"
  | "llego" | "observacion";

/** `ancho`: el ancho mínimo de la columna (la tabla se desplaza de lado si no caben): nada se corta ni se parte en dos renglones. */
const COLUMNAS: Record<ColumnaId, { label: string; numerica?: boolean; ayuda?: string; ancho?: string }> = {
  orden: { label: "Orden", ancho: "min-w-[7rem]" },
  producto: { label: "Producto", ancho: "min-w-[14rem]" },
  fecha: { label: "Fecha", ancho: "min-w-[7.5rem]" },
  estado: { label: "Estado", ancho: "min-w-[9rem]" },
  guia: { label: "Guía", ancho: "min-w-[9rem]" },
  transportadora: { label: "Transportadora", ancho: "min-w-[9rem]" },
  bodega: { label: "Bodega", ancho: "min-w-[7rem]" },
  ids: { label: "ID Dropi", ancho: "min-w-[6rem]" },
  unidades: { label: "Unid.", numerica: true },
  cierre: { label: "Cierre" },
  total: { label: "Total", numerica: true },
  ganancia: { label: "Ganancia", numerica: true, ayuda: "Lo que Dropi pagó de ganancia por esta orden (suma de todos sus pagos)" },
  flete: { label: "Flete", numerica: true, ayuda: "Cobros de flete de la billetera por esta orden" },
  recoleccion: { label: "Costo dev. flete", numerica: true, ayuda: "Cobro de flete por recolectar la devolución" },
  comision: { label: "Comisión B280", numerica: true },
  costo: { label: "Costo producto", numerica: true },
  costeReal: { label: "Coste real", numerica: true, ayuda: "Costo de producto + comisión B280 + fletes y cobros de la billetera de esta orden" },
  fechaPago: { label: "Fecha de pago" },
  pagado: { label: "Monto pagado", numerica: true },
  cobros: { label: "Cobros", numerica: true, ayuda: "Todo lo que Dropi cobró de la billetera por esta orden (fletes, garantías, correcciones)" },
  neto: { label: "Neto", numerica: true, ayuda: "Entradas menos salidas de todos los movimientos de la orden, de cualquier mes" },
  estadoPago: { label: "Pago" },
  llego: { label: "Llegó a bodega" },
  observacion: { label: "Observación" },
};

type VistaId = "operacion" | "dinero" | "cartera" | "devolucion";

const VISTAS: { id: VistaId; label: string }[] = [
  { id: "operacion", label: "Operación" },
  { id: "dinero", label: "Dinero" },
  { id: "cartera", label: "Cartera" },
  { id: "devolucion", label: "Devolución" },
];

const COLUMNAS_DE_VISTA: Record<VistaId, ColumnaId[]> = {
  operacion: ["orden", "producto", "fecha", "estado", "guia", "transportadora", "bodega", "ids", "unidades", "cierre"],
  dinero: ["orden", "estado", "total", "ganancia", "flete", "recoleccion", "comision", "costo", "costeReal"],
  cartera: ["orden", "estado", "fechaPago", "pagado", "cobros", "neto", "estadoPago"],
  devolucion: ["orden", "estado", "guia", "transportadora", "llego", "observacion"],
};

function etiquetaGrupo(campo: string, grupo: Grupo<FilaPedido>) {
  if (campo === "estado") return <Badge tone={toneEstadoPedido(grupo.clave)}>{grupo.etiqueta}</Badge>;
  return <span className="font-semibold">{grupo.etiqueta}</span>;
}

/**
 * Tabla de órdenes de Dropi con la barra de herramientas común. Trabaja sobre las órdenes ya cargadas (el período y los estados se
 * eligen fuera, en el servidor). Cuatro vistas de columnas —Operación, Dinero, Cartera y Devolución— cambian al instante porque cada
 * fila ya trae todo; pulsar el número de una orden abre su ficha.
 */
export function TablaPedidos({
  pedidos,
  codigoPais,
  paisId,
  puedeEscribir,
  verCostos,
  descargaCompleta,
}: {
  pedidos: FilaPedido[];
  codigoPais: string;
  paisId: string;
  puedeEscribir: boolean;
  /** Si puede ver los costos de producto (dinero de Finanzas): sin esto se esconden «Costo producto» y «Coste real». */
  verCostos: boolean;
  /** Todas las órdenes del período, que arma el servidor (la tabla solo trae las primeras). */
  descargaCompleta?: DescargaCompleta;
}) {
  const tabla = useTablaInteractiva(DEF_PEDIDOS, pedidos, { porPagina: POR_PAGINA });
  const { vista, resultado, visibles, grupos, contraidos, hayFiltros, agrupado, paginacion } = tabla;
  const { raiz, alIrA } = useIrAPaginaArriba(tabla.irAPagina);
  const [vistaColumnas, setVistaColumnas] = useState<VistaId>("operacion");
  const [abierta, setAbierta] = useState<string | null>(null);

  const columnasVisibles = COLUMNAS_DE_VISTA[vistaColumnas].filter((id) => verCostos || (id !== "costo" && id !== "costeReal"));
  const dinero = (v: number | null) => (v === null ? <span className="text-muted-foreground">—</span> : formatearMoneda(v, codigoPais));
  const dineroSiHay = (v: number) => (v > 0 ? formatearMoneda(v, codigoPais) : <span className="text-muted-foreground">—</span>);

  function celda(id: ColumnaId, p: FilaPedido) {
    switch (id) {
      case "orden":
        return (
          <>
            {p.alerta && (
              // La alerta se marca con un punto rojo antes de la referencia (igual que la lista de estados), no con el renglón teñido.
              <Tooltip texto={INFO_ALERTA.get(p.alerta)?.titulo ?? "Alerta"}>
                <span
                  role="img"
                  aria-label={`Alerta: ${INFO_ALERTA.get(p.alerta)?.titulo ?? "por revisar"}`}
                  tabIndex={0}
                  className={`mr-2 inline-block h-2 w-2 rounded-full bg-destructive align-middle ${anilloFoco}`}
                />
              </Tooltip>
            )}
            <button type="button" onClick={() => setAbierta(p.referencia)} className={`font-medium underline-offset-2 hover:underline ${anilloFoco}`}>
              {p.referencia}
            </button>
          </>
        );
      case "producto":
        return p.producto ? <span className="block max-w-[18rem] truncate" title={p.producto}>{p.producto}</span> : <span className="text-muted-foreground">—</span>;
      case "fecha":
        return formatearFechaNumerica(p.fecha);
      case "estado":
        return <Badge tone={toneEstadoPedido(p.estado)}>{p.estado}</Badge>;
      case "guia":
        return p.guia ?? "—";
      case "transportadora":
        return p.transportadora ?? "—";
      case "bodega":
        return p.bodegaTexto;
      case "ids":
        return p.idsDropi || "—";
      case "unidades":
        return p.unidades;
      case "cierre":
        return p.cierre === "Pendiente" || p.cierre === "—" ? <span className="text-muted-foreground">{p.cierre}</span> : p.cierre;
      case "total":
        return formatearMoneda(p.monto, codigoPais);
      case "ganancia":
        return dineroSiHay(p.pagado);
      case "flete":
        return dineroSiHay(p.flete);
      case "recoleccion":
        return dineroSiHay(p.recoleccion);
      case "comision":
        return dineroSiHay(p.comision);
      case "costo":
        if (p.costoEstado === null) return <span className="text-muted-foreground">—</span>;
        if (p.costo !== null)
          return (
            <Tooltip texto="Costos de producto: la última compra llegada en el mes de la orden o antes">
              <span tabIndex={0}>{formatearMoneda(p.costo, codigoPais)}</span>
            </Tooltip>
          );
        return (
          <Tooltip texto={p.costoMotivo ?? "No se pudo calcular el costo"}>
            <span tabIndex={0} className="text-xs font-medium text-warning">
              {p.costoEstado === "sin_costo" ? "Sin costo" : "Por revisar"}
            </span>
          </Tooltip>
        );
      case "costeReal":
        return p.costeReal === null && p.costoEstado ? <span className="text-xs font-medium text-warning">Falta el costo</span> : dinero(p.costeReal);
      case "fechaPago":
        return p.fechaPago ? formatearFechaNumerica(p.fechaPago) : <span className="text-muted-foreground">—</span>;
      case "pagado":
        return p.pagado > 0 ? (
          <>
            {formatearMoneda(p.pagado, codigoPais)}
            {p.nPagos > 1 && <span className="ml-1 text-xs text-muted-foreground">({p.nPagos} pagos)</span>}
          </>
        ) : (
          <span className="text-muted-foreground">—</span>
        );
      case "cobros":
        return dineroSiHay(p.cobros);
      case "neto":
        return p.movimientos.length ? formatearMoneda(p.neto, codigoPais) : <span className="text-muted-foreground">—</span>;
      case "estadoPago": {
        const texto = ETIQUETA_ESTADO_PAGO[p.estadoPago];
        if (p.estadoPago === "no_aplica") return <span className="text-muted-foreground">—</span>;
        const tono = p.estadoPago === "pagada" ? "success" : p.estadoPago === "sin_pago" ? "warning" : "destructive";
        return <Badge tone={tono}>{texto}</Badge>;
      }
      case "llego": {
        const llegada = llegadaDeDevolucion(p.estado, p.bodega, p.devolucionConfirmada);
        if (llegada === "por_confirmar") return <Badge tone="warning">{ETIQUETA_LLEGADA[llegada]}</Badge>;
        if (llegada === "llego" && p.devolucionConfirmadaDia) return `Sí · ${formatearFechaNumerica(p.devolucionConfirmadaDia)}`;
        return llegada ? ETIQUETA_LLEGADA[llegada] : <span className="text-muted-foreground">—</span>;
      }
      case "observacion":
        return p.observacion ? <span className="block max-w-[22rem] truncate" title={p.observacion}>{p.observacion}</span> : <span className="text-muted-foreground">—</span>;
    }
  }

  const fila = (p: FilaPedido) => (
    <tr key={p.referencia} className="border-b border-border/60 last:border-0">
      {columnasVisibles.map((id) => (
        <td key={id} className={`${claseCeldaColumna} whitespace-nowrap ${COLUMNAS[id].ancho ?? ""} ${COLUMNAS[id].numerica ? "tabular-nums" : ""}`}>
          {celda(id, p)}
        </td>
      ))}
    </tr>
  );

  const notas = notasPie({
    hayFiltros,
    agrupado,
    visibles: visibles.length,
    base: resultado.base.length,
    grupos: grupos.length,
    nombre: NOMBRE_FILAS,
    cerradosVisibles: resultado.cerradosVisibles,
    cerradosOcultos: resultado.cerradosOcultos,
    etiquetaCerrados: DEF_PEDIDOS.cerrados?.etiqueta,
  });

  return (
    <div ref={raiz} className="min-w-0 rounded-xl border border-border bg-card">
      <div role="group" aria-label="Vista de columnas" className="flex flex-wrap items-center gap-1 border-b border-border px-3 py-2">
        <span className="mr-1 text-xs text-muted-foreground">Ver:</span>
        {VISTAS.map((v) => (
          <button
            key={v.id}
            type="button"
            aria-pressed={vistaColumnas === v.id}
            onClick={() => setVistaColumnas(v.id)}
            className={`rounded px-3 py-1 text-xs ${anilloFoco} ${vistaColumnas === v.id ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-muted"}`}
          >
            {v.label}
          </button>
        ))}
      </div>
      <BarraHerramientas
        def={DEF_PEDIDOS}
        filas={pedidos}
        tabla={tabla}
        iconos={ICONOS}
        nombreFilas="órdenes"
        descargaCompleta={descargaCompleta}
      />
      <ContenedorTabla ariaLabel="Tabla de órdenes de Dropi">
        <table className="tabla-datos w-max min-w-full border-collapse text-sm">
          <thead>
            <tr className={claseFilaEncabezado}>
              {columnasVisibles.map((id) => (
                <th key={id} scope="col" className={`${claseEncabezadoColumna} whitespace-nowrap ${COLUMNAS[id].ancho ?? ""}`}>
                  {COLUMNAS[id].ayuda ? <Tooltip texto={COLUMNAS[id].ayuda!}><span tabIndex={0}>{COLUMNAS[id].label}</span></Tooltip> : COLUMNAS[id].label}
                </th>
              ))}
            </tr>
          </thead>
          {vista.agrupar ? (
            grupos.map((grupo) => {
              const contraido = contraidos.has(grupo.clave);
              return (
                <tbody key={grupo.clave}>
                  <EncabezadoGrupo
                    columnas={columnasVisibles.length}
                    contraido={contraido}
                    alAlternar={() => tabla.alternarGrupo(grupo.clave)}
                    etiqueta={etiquetaGrupo(vista.agrupar!, grupo)}
                    cantidad={grupo.filas.length}
                    nombre={NOMBRE_FILAS}
                    total={formatearMoneda(grupo.total, codigoPais)}
                  />
                  {!contraido && grupo.filas.map((p) => fila(p))}
                </tbody>
              );
            })
          ) : (
            <tbody>{visibles.map((p) => fila(p))}</tbody>
          )}
        </table>
      </ContenedorTabla>
      {paginacion && <Paginacion pagina={paginacion} nombre={NOMBRE_FILAS} alIrA={alIrA} />}
      {pedidos.length > 0 && visibles.length === 0 && (
        <EstadoVacio
          mensaje={
            hayFiltros
              ? "Ninguna orden coincide con los filtros."
              : `Todas las órdenes están entregadas. Pulsa «Entregados» para ver las ${resultado.cerradosOcultos}.`
          }
        />
      )}
      <p role="status" className="sr-only">
        {pedidos.length > 0 ? textoEstadoTabla(NOMBRE_FILAS, paginacion ? paginacion.total : visibles.length, paginacion) : ""}
      </p>
      {notas.length > 0 && (
        <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">{notas.join(" · ")}</p>
      )}
      <FichaPedido
        pedido={abierta ? pedidos.find((p) => p.referencia === abierta) : undefined}
        codigoPais={codigoPais}
        paisId={paisId}
        puedeEscribir={puedeEscribir}
        verCostos={verCostos}
        alCerrar={() => setAbierta(null)}
      />
    </div>
  );
}
