"use client";

import { useState } from "react";
import { AvatarPersona } from "@/components/ui/avatar-persona";
import { Badge } from "@/components/ui/badge";
import { CodigosProducto } from "@/components/ui/codigos-producto";
import { TarjetaEmergente } from "@/components/ui/tarjeta-emergente";
import type { IconoComp } from "@/components/tabla/botones-vista";
import { TablaDatos, type ColumnaTabla } from "@/components/tabla/tabla-datos";
import { formatearMoneda } from "@/lib/formato";
import { AdjuntoIcon, EstadoIcon, FiltroIcon, GastoIcon, PersonaIcon, PrioridadIcon, TiendaIcon } from "@/lib/nav-icons";
import type { NombreFilas } from "@/lib/tabla/pie";
import { BarraLoteFiltros } from "./barra-lote-filtros";
import { CrearFiltroPanel } from "./crear-filtro-panel";
import {
  colorEstado,
  colorEstadoRegistro,
  colorPrioridad,
  DEF_FILTROS,
  DEF_FILTROS_OTRO_ESPACIO,
  etiquetaEstado,
  etiquetaEstadoRegistro,
  etiquetaPrioridad,
  etiquetaTipoEnvio,
  fotoDeFiltro,
  type FilaFiltro,
} from "./def-filtros";
import { IconoMetricasMeta } from "@/components/metricas-meta/popover";
import { EtiquetaTienda } from "./etiqueta-tienda";
import { FichaFiltro } from "./ficha-filtro";
import { PasarAComprasLote } from "./pasar-a-compras-lote";
import { useListasEspacio } from "@/components/espacio-contexto";

const NOMBRE: NombreFilas = { singular: "producto", plural: "productos" };
const ICONOS: Record<string, IconoComp> = {
  estadoRegistro: EstadoIcon,
  estado: EstadoIcon,
  tipoEnvio: FiltroIcon,
  tienda: TiendaIcon,
  prioridad: PrioridadIcon,
  asignado: PersonaIcon,
  qtyProducto: FiltroIcon,
  precioTotal: GastoIcon,
  precioUnitario: GastoIcon,
  comentarios: EstadoIcon,
};

const COLUMNAS: ColumnaTabla<FilaFiltro, string>[] = [
  {
    id: "foto",
    label: "Foto",
    ocultable: true,
    render: (f) => {
      const foto = fotoDeFiltro(f);
      return foto ? (
        <TarjetaEmergente clase="rounded-lg border border-border bg-card p-1.5 shadow-lg" contenido={
          // eslint-disable-next-line @next/next/no-img-element
          <img src={foto} alt="" className="max-h-72 max-w-72 rounded-md object-contain" />
        }>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={foto} alt="" className="h-8 w-8 rounded-md border border-border object-cover" />
        </TarjetaEmergente>
      ) : (
        <div className="flex h-8 w-8 items-center justify-center rounded-md border border-dashed border-border text-muted-foreground">
          <AdjuntoIcon className="h-3.5 w-3.5" />
        </div>
      );
    },
  },
  {
    id: "nombre",
    label: "Producto",
    ocultable: false,
    clase: "font-medium",
    render: (f) => (
      <div className="flex min-w-0 items-center gap-2">
        {f.tienda && <EtiquetaTienda valor={f.tienda} />}
        <IconoMetricasMeta metricas={f} />
        <span className="flex min-w-0 flex-col">
          <span className="block max-w-[22rem] truncate" title={f.nombre}>
            {f.nombre}
          </span>
          <span className="flex flex-wrap items-center gap-x-1.5 text-xs font-normal text-muted-foreground">
            {f.producto ? (
              <>
                {f.producto.codigo}
                <CodigosProducto numero={f.producto.numero} barras={f.producto.barras} />
              </>
            ) : (
              "Sin producto vinculado"
            )}
          </span>
        </span>
      </div>
    ),
  },
  { id: "estadoRegistro", label: "Estado del Registro", ocultable: true, render: (f) => <Badge color={colorEstadoRegistro(f.estadoRegistro)}>{etiquetaEstadoRegistro(f.estadoRegistro)}</Badge> },
  { id: "estado", label: "Estado", ocultable: true, render: (f) => <Badge color={colorEstado(f.estado)}>{etiquetaEstado(f.estado)}</Badge> },
  { id: "tipoEnvio", label: "Tipo de Envío", ocultable: true, clase: "text-muted-foreground", render: (f) => etiquetaTipoEnvio(f.tipoEnvio) || "—" },
  { id: "qtyProducto", label: "QTY Producto", ocultable: true, clase: "tabular-nums", render: (f) => f.qtyProducto ?? "—" },
  { id: "precioTotal", label: "Precio Total", ocultable: true, clase: "tabular-nums", render: (f, codigoPais) => (f.precioTotal !== null ? formatearMoneda(f.precioTotal, codigoPais) : "—") },
  { id: "precioUnitario", label: "Precio Unitario", ocultable: true, clase: "tabular-nums", render: (f, codigoPais) => (f.precioUnitario !== null ? formatearMoneda(f.precioUnitario, codigoPais) : "—") },
  { id: "prioridad", label: "Prioridad", ocultable: true, render: (f) => <Badge color={colorPrioridad(f.prioridad)}>{etiquetaPrioridad(f.prioridad)}</Badge> },
  {
    id: "asignado",
    label: "Asignado a:",
    ocultable: true,
    render: (f) =>
      f.asignadoNombre ? (
        <span title={f.asignadoNombre}>
          <AvatarPersona nombre={f.asignadoNombre} email={f.asignadoEmail ?? ""} avatarUrl={f.asignadoAvatarUrl} tamano="sm" />
        </span>
      ) : (
        <span className="text-muted-foreground">—</span>
      ),
  },
];

/** Tabla de Filtros (Sistema WMS › Compras › Filtros): el embudo de cotización de productos candidatos,
 * calcado de la lista de ClickUp «Productos y Filtro PA», con la barra de herramientas común. */
export function TablaFiltros({
  filtros,
  codigoPais,
  paisId,
  puedeEscribir,
  puedeCrearCompra = false,
}: {
  filtros: FilaFiltro[];
  codigoPais: string;
  paisId: string;
  puedeEscribir: boolean;
  /** Tiene Compras con escritura: ve «Pasar a Compras» en la ficha y en la barra de seleccionados. */
  puedeCrearCompra?: boolean;
}) {
  const [abierta, setAbierta] = useState<{ id: string; orden: string[] } | null>(null);
  // Los marcados al pulsar «Pasar a Compras»: la ventana sigue con esos aunque, al crearse las compras, sus filas cambien de grupo.
  const { principal } = useListasEspacio();
  const [pasando, setPasando] = useState<{ ids: string[]; quitar: () => void } | null>(null);
  const filtro = abierta ? filtros.find((f) => f.id === abierta.id) : undefined;

  return (
    <>
      <TablaDatos
        def={principal ? DEF_FILTROS : DEF_FILTROS_OTRO_ESPACIO}
        filas={filtros}
        columnas={COLUMNAS}
        contexto={codigoPais}
        iconos={ICONOS}
        nombre={NOMBRE}
        claveFila={(f) => f.id}
        formatearTotal={(total) => formatearMoneda(total, codigoPais)}
        anchoMinimo="56rem"
        abrirFila={{
          etiqueta: (f) => `Abrir la ficha del producto ${f.nombre}`,
          alAbrir: (f, orden) => setAbierta({ id: f.id, orden }),
        }}
        seleccion={
          puedeEscribir || puedeCrearCompra
            ? {
                etiqueta: (f) => `Seleccionar el producto ${f.nombre}`,
                barra: (marcadas, quitar) => <BarraLoteFiltros filas={marcadas} alQuitar={quitar} puedeEscribir={puedeEscribir} puedeCrearCompra={puedeCrearCompra} alPasar={() => setPasando({ ids: marcadas.map((f) => f.id), quitar })} />,
              }
            : undefined
        }
        accionPrincipal={puedeEscribir ? <CrearFiltroPanel paisId={paisId} /> : undefined}
        ariaLabel="Tabla de productos y filtros"
        vacio="Todavía no hay productos registrados."
      />
      {pasando && (
        <PasarAComprasLote
          ids={pasando.ids}
          codigoPais={codigoPais}
          alCerrar={(paso) => {
            if (paso) pasando.quitar();
            setPasando(null);
          }}
        />
      )}
      <FichaFiltro
        filtro={filtro}
        orden={abierta?.orden ?? []}
        paisId={paisId}
        codigoPais={codigoPais}
        puedeEscribir={puedeEscribir}
        puedeCrearCompra={puedeCrearCompra}
        alIr={(id) => setAbierta((a) => (a ? { ...a, id } : a))}
        alCerrar={() => setAbierta(null)}
      />
    </>
  );
}
