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
import { useColumnas, type ColumnaDef } from "@/components/tabla/ganchos";
import { Paginacion } from "@/components/tabla/paginacion";
import { POR_PAGINA, textoEstadoTabla, useIrAPaginaArriba } from "@/components/tabla/usar-pagina-arriba";
import { useTablaInteractiva } from "@/components/tabla/usar-tabla";
import { toneEstadoPedido } from "@/lib/estados-pedido";
import { formatearFecha, formatearFechaHora, formatearMoneda } from "@/lib/formato";
import { CalendarioIcon, EstadoIcon, GastoIcon, InventarioIcon, PedidoIcon, ProductoIcon } from "@/lib/nav-icons";
import { notasPie, type NombreFilas } from "@/lib/tabla/pie";
import type { Grupo } from "@/lib/tabla/vista";
import type { EstadoCosto } from "@/lib/dropi/costos-pedidos";
import { DEF_PEDIDOS } from "./def-pedidos";

/** Una orden de Dropi lista para dibujar (lo que llega del servidor ya resuelto). */
export interface FilaPedido {
  referencia: string;
  fecha: string;
  fechaHora: string | null;
  producto: string | null;
  cantidad: number;
  monto: number;
  estado: string;
  /** Liquidado en cartera pero todavía no marcado ENTREGADO en Dropi. */
  alerta: boolean;
  /** El costo de la orden ENTREGADA (suma de sus líneas, hoja de Costos de producto; solo Panamá). null = no aplica o no se pudo calcular. */
  costo: number | null;
  /** null = no aplica (no es entregada, otro país o sin permiso). «Por revisar»/«Sin costo» = la línea no llegó a un costo. */
  costoEstado: EstadoCosto | null;
  /** Por qué no hay costo (para el globo de ayuda). */
  costoMotivo: string | null;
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
};

type ColumnaId = "fecha" | "fechaHora" | "orden" | "producto" | "cantidad" | "monto" | "costo" | "estado";

const COLUMNAS: (ColumnaDef & { id: ColumnaId })[] = [
  { id: "fecha", label: "Fecha", ocultable: true },
  { id: "fechaHora", label: "Fecha y hora del pedido", ocultable: true },
  { id: "orden", label: "Orden", ocultable: false },
  { id: "producto", label: "Producto", ocultable: true },
  { id: "cantidad", label: "Cantidad", ocultable: true },
  { id: "monto", label: "Monto", ocultable: true },
  { id: "costo", label: "Costo producto", ocultable: true },
  { id: "estado", label: "Estado", ocultable: true },
];
const COLUMNAS_POR_ID = new Map(COLUMNAS.map((c) => [c.id, c]));

function etiquetaGrupo(campo: string, grupo: Grupo<FilaPedido>) {
  if (campo === "estado") return <Badge tone={toneEstadoPedido(grupo.clave)}>{grupo.etiqueta}</Badge>;
  return <span className="font-semibold">{grupo.etiqueta}</span>;
}

/**
 * Tabla de órdenes de Dropi con la barra de herramientas común. Trabaja sobre las órdenes ya cargadas
 * (el período y el orden se eligen arriba, en el servidor).
 */
export function TablaPedidos({
  pedidos,
  codigoPais,
  descargaCompleta,
}: {
  pedidos: FilaPedido[];
  codigoPais: string;
  /** Todas las órdenes del período, que arma el servidor (la tabla solo trae las primeras). */
  descargaCompleta?: DescargaCompleta;
}) {
  const tabla = useTablaInteractiva(DEF_PEDIDOS, pedidos, { porPagina: POR_PAGINA });
  const [columnasGuardadas, cambiarColumnas] = useColumnas("pedidos-dropi", COLUMNAS);
  const { vista, resultado, visibles, grupos, contraidos, hayFiltros, agrupado, paginacion } = tabla;
  const { raiz, alIrA } = useIrAPaginaArriba(tabla.irAPagina);

  const columnasVisibles = columnasGuardadas.orden
    .filter((id) => !columnasGuardadas.ocultas.has(id))
    .map((id) => COLUMNAS_POR_ID.get(id as ColumnaId)!);

  function celda(id: ColumnaId, p: FilaPedido) {
    switch (id) {
      case "fecha":
        return formatearFecha(p.fecha);
      case "fechaHora":
        return formatearFechaHora(p.fechaHora);
      case "orden":
        return (
          <>
            {p.alerta && (
              // La alerta se marca con un punto rojo antes de la referencia (igual que las tarjetas de resumen), no con
              // el renglón entero teñido de rojo.
              <Tooltip texto="Liquidado en cartera, sin marcar ENTREGADO en Dropi">
                <span
                  role="img"
                  aria-label="Alerta: liquidado en cartera, sin marcar ENTREGADO en Dropi"
                  tabIndex={0}
                  className={`mr-2 inline-block h-2 w-2 rounded-full bg-destructive align-middle ${anilloFoco}`}
                />
              </Tooltip>
            )}
            {p.referencia}
          </>
        );
      case "producto":
        return p.producto ?? "—";
      case "cantidad":
        return p.cantidad;
      case "monto":
        return formatearMoneda(p.monto, codigoPais);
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
      case "estado":
        return <Badge tone={toneEstadoPedido(p.estado)}>{p.estado}</Badge>;
    }
  }

  const fila = (p: FilaPedido) => (
    <tr key={p.referencia} className="border-b border-border/60 last:border-0">
      {columnasVisibles.map((columna) => {
        const color = columna.id === "fechaHora" || columna.id === "producto" ? "text-muted-foreground" : "";
        const tipo = columna.id === "orden" ? "font-medium" : columna.id === "cantidad" || columna.id === "monto" || columna.id === "costo" ? "tabular-nums" : "";
        return (
          <td key={columna.id} className={`${claseCeldaColumna} ${color} ${tipo}`}>
            {celda(columna.id, p)}
          </td>
        );
      })}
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
      <BarraHerramientas
        def={DEF_PEDIDOS}
        filas={pedidos}
        tabla={tabla}
        iconos={ICONOS}
        nombreFilas="órdenes"
        columnas={{ defs: COLUMNAS, estado: columnasGuardadas, cambiar: cambiarColumnas }}
        descargaCompleta={descargaCompleta}
      />
      <ContenedorTabla ariaLabel="Tabla de órdenes de Dropi">
        <table className="tabla-datos w-full min-w-[52rem] border-collapse text-sm">
          <thead>
            <tr className={claseFilaEncabezado}>
              {columnasVisibles.map((columna) => (
                <th key={columna.id} scope="col" className={claseEncabezadoColumna}>
                  {columna.label}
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
    </div>
  );
}
