"use client";

import { useState, type ComponentType, type ReactNode } from "react";
import { FichaProductoEmbebida } from "@/app/(app)/producto/ficha-producto-embebida";
import { usePuedeAbrir } from "@/components/modulos-contexto";
import { COLORES, type Color } from "@/components/panel/colores-tablero";
import { LOGO_PLATAFORMA } from "@/components/plataformas/selector-plataforma";
import { useFiltros, useVista } from "@/components/tabla/ganchos";
import { ListaDatos } from "@/components/tabla/lista-datos";
import { SelectorTipoProducto } from "@/components/tabla/selector-tipo-producto";
import type { IconoComp } from "@/components/tabla/botones-vista";
import { CodigosProducto } from "@/components/ui/codigos-producto";
import { anilloFoco } from "@/components/ui/field";
import { FotoAmpliable } from "@/components/ui/foto-ampliable";
import { ChevronRightIcon, InventarioIcon, PausaIcon, ProductoIcon, TiendaIcon } from "@/lib/nav-icons";
import { formatearFecha } from "@/lib/formato";
import { plataformaDe, type PlataformaId } from "@/lib/plataformas";
import { ETIQUETA_ESTADO_AQUI, stockTotal, type FilaPorPublicar, type Senal } from "@/lib/publicaciones/por-publicar";
import { alternarAtajo, atajoActivo, type AtajoFiltro } from "@/lib/tabla/atajos";
import type { NombreFilas } from "@/lib/tabla/pie";
import { DEFS_POR_PUBLICAR } from "./def-por-publicar";
import { BotonEspera, BotonQuitarEspera } from "./espera";

const NOMBRE: NombreFilas = { singular: "producto", plural: "productos" };
const ICONOS: Record<string, IconoComp> = {
  senal: TiendaIcon,
  estadoAqui: TiendaIcon,
  publicadoEn: TiendaIcon,
  tipo: ProductoIcon,
  productoVinculado: ProductoIcon,
  stockPais: InventarioIcon,
  stockTotal: InventarioIcon,
  espera: PausaIcon,
};

const COLUMNAS = "lg:grid-cols-[minmax(0,2.6fr)_minmax(0,1.6fr)_minmax(0,1.1fr)_minmax(0,1.1fr)_1rem]";
const entero = (n: number) => n.toLocaleString("es-PA", { maximumFractionDigits: 0 });

interface Tarjeta {
  id: Senal | "todos" | "espera";
  titulo: string;
  detalle: string;
  icono: ComponentType<{ className?: string }>;
  color: Color;
  cuenta: (f: FilaPorPublicar) => boolean;
  atajo: AtajoFiltro | null;
  /** La tarjeta «En espera» no filtra: muestra u oculta las filas en espera (el botón «En espera» de la barra). */
  espera?: boolean;
}

const senal = (id: Senal, etiqueta: string): AtajoFiltro => ({ id, etiqueta, ayuda: `Filtrar la lista: ${etiqueta.toLowerCase()}`, filtro: { campo: "senal", valor: { tipo: "seleccion", valores: [id] } } });

function tarjetas(nombrePlataforma: string, nombrePais: string): Tarjeta[] {
  return [
    {
      id: "otra_plataforma",
      titulo: "Con stock en otra plataforma",
      detalle: `Otra plataforma de ${nombrePais} tiene unidades`,
      icono: TiendaIcon,
      color: "verde",
      cuenta: (f) => f.senales.includes("otra_plataforma"),
      atajo: senal("otra_plataforma", "Con stock en otra plataforma"),
    },
    {
      id: "stock",
      titulo: "Con stock en las bodegas",
      detalle: `Hay unidades en las bodegas de ${nombrePais}`,
      icono: InventarioIcon,
      color: "azul",
      cuenta: (f) => f.senales.includes("stock"),
      atajo: senal("stock", "Con stock en las bodegas"),
    },
    {
      id: "todos",
      titulo: `Sin publicar en ${nombrePlataforma}`,
      detalle: "Con stock en el país y sin publicación activa aquí",
      icono: ProductoIcon,
      color: "violeta",
      cuenta: () => true,
      atajo: null,
    },
    {
      id: "espera",
      titulo: "En espera",
      detalle: "No se publican por ahora",
      icono: PausaIcon,
      color: "ambar",
      cuenta: () => true,
      atajo: null,
      espera: true,
    },
  ];
}

function Tablero({ filas, plataforma, nombrePais }: { filas: FilaPorPublicar[]; plataforma: PlataformaId; nombrePais: string }) {
  const def = DEFS_POR_PUBLICAR[plataforma];
  const [filtros, cambiar] = useFiltros(def);
  const [vista, cambiarVista] = useVista(def);
  const listas = filas.filter((f) => !f.espera);
  const enEspera = filas.filter((f) => f.espera);
  return (
    <section aria-label="Tablero de lo que falta publicar" className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]">
      {tarjetas(plataformaDe(plataforma).nombre, nombrePais).map((t) => {
        const c = COLORES[t.color];
        const Icono = t.icono;
        const activa = t.espera ? vista.mostrarCerrados : t.atajo ? atajoActivo(filtros, t.atajo) : false;
        const cuantos = (t.espera ? enEspera : listas).filter(t.cuenta).length;
        const contenido = (
          <>
            <span className="flex items-center gap-3">
              <span aria-hidden="true" className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${c.icono}`}>
                <Icono className="h-[18px] w-[18px]" />
              </span>
              <span className="min-w-0 text-xs leading-tight font-medium tracking-wide text-muted-foreground uppercase hyphens-auto">{t.titulo}</span>
            </span>
            <span className={`text-3xl leading-none font-semibold tabular-nums ${c.numero}`}>{cuantos.toLocaleString("es-PA")}</span>
            <span className="text-xs text-muted-foreground">
              {t.detalle}
              {t.atajo && <span className="sr-only">. {activa ? "Filtrando la lista." : t.atajo.ayuda}</span>}
              {t.espera && <span className="sr-only">. {activa ? "Mostrando los que están en espera." : "Ver los que están en espera."}</span>}
            </span>
          </>
        );
        const clase = `group flex min-w-0 flex-col gap-3 rounded-2xl border bg-card p-4 text-left shadow-sm ${activa ? `ring-2 ${c.activa}` : "border-border"}`;
        return t.atajo || t.espera ? (
          <button
            key={t.id}
            type="button"
            aria-pressed={activa}
            onClick={() => (t.espera ? cambiarVista({ mostrarCerrados: !vista.mostrarCerrados }) : cambiar(alternarAtajo(filtros, t.atajo!)))}
            className={`${clase} transition duration-150 hover:-translate-y-0.5 hover:shadow-md motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${anilloFoco}`}
          >
            {contenido}
          </button>
        ) : (
          <div key={t.id} className={clase}>
            {contenido}
          </div>
        );
      })}
    </section>
  );
}

function Celda({ nombre, principal, apoyo, alinear = "izquierda" }: { nombre: string; principal: ReactNode; apoyo?: ReactNode; alinear?: "izquierda" | "derecha" }) {
  return (
    <span className={`flex min-w-0 flex-col gap-0.5 ${alinear === "derecha" ? "lg:items-end lg:text-right" : ""}`}>
      <span className="sr-only">{nombre}: </span>
      <span className="min-w-0 max-w-full overflow-hidden text-sm">{principal}</span>
      {apoyo && <span className="min-w-0 max-w-full text-xs text-muted-foreground">{apoyo}</span>}
    </span>
  );
}

function Encabezado({ conAcciones }: { conAcciones: boolean }) {
  const columnas: { nombre: string; derecha?: boolean }[] = [
    { nombre: "Producto" },
    { nombre: "En otras plataformas del país" },
    { nombre: "Stock en las bodegas", derecha: true },
    { nombre: "Stock total en el país", derecha: true },
  ];
  return (
    <div className={`hidden items-center gap-x-4 px-4 py-2.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase lg:grid ${COLUMNAS} ${conAcciones ? "lg:pr-[12.5rem]" : ""}`}>
      {columnas.map((c) => (
        <span key={c.nombre} className={`min-w-0 truncate ${c.derecha ? "text-right" : ""}`}>
          {c.nombre}
        </span>
      ))}
      <span aria-hidden="true" />
    </div>
  );
}

function Fila({ f, nombrePlataforma, alAbrir }: { f: FilaPorPublicar; nombrePlataforma: string; alAbrir: (() => void) | null }) {
  const cuerpo = (
    <>
      <span className="flex min-w-0 items-center gap-3">
        {f.foto ? (
          <FotoAmpliable src={f.foto} alt="" className="h-12 w-12 shrink-0 rounded-lg border border-border object-cover" />
        ) : (
          <span aria-hidden="true" className="h-12 w-12 shrink-0 rounded-lg border border-dashed border-border-control" />
        )}
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-sm font-medium">{f.nombre}</span>
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">
            <span className="font-mono font-semibold text-foreground">{f.codigo}</span>
            <CodigosProducto numero={f.numero} barras={f.barras} />
            {f.tipo === "combo" && <span>Pack o combo</span>}
          </span>
          <span className="text-xs text-muted-foreground">
            En {nombrePlataforma}: {ETIQUETA_ESTADO_AQUI[f.estadoAqui].toLowerCase()}
            {f.idsAqui.length > 0 && ` (ID ${f.idsAqui.join(", ")})`}
          </span>
          {f.espera && (
            <span className="flex min-w-0 items-start gap-1 text-xs text-warning">
              <PausaIcon aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 [overflow-wrap:anywhere]">
                En espera{f.espera.todas ? " en todas las plataformas" : ""}: {f.espera.motivo}
                {f.espera.hasta ? ` · hasta el ${formatearFecha(f.espera.hasta)}` : ""} · {f.espera.quien}, {formatearFecha(f.espera.desde)}
              </span>
            </span>
          )}
        </span>
      </span>

      <span className="order-last col-span-2 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:order-none lg:contents">
        <Celda
          nombre="En otras plataformas del país"
          principal={
            f.otras.length ? (
              <span className="flex flex-wrap gap-1.5">
                {f.otras.map((o) => {
                  const Logo = LOGO_PLATAFORMA[o.plataforma];
                  return (
                    <span key={`${o.plataforma}-${o.id}`} className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs">
                      <Logo marca className="h-3.5 w-3.5" />
                      {plataformaDe(o.plataforma).nombre} · {o.id}
                      {o.stock !== null && <span className="text-muted-foreground">· {entero(o.stock)} u.</span>}
                    </span>
                  );
                })}
              </span>
            ) : (
              <span className="text-muted-foreground">En ninguna</span>
            )
          }
        />
        <Celda
          nombre="Stock en las bodegas"
          alinear="derecha"
          principal={f.stockPais > 0 ? <span className="font-medium tabular-nums">{entero(f.stockPais)} u.</span> : <span className="text-muted-foreground">—</span>}
          apoyo={f.bodegas.length ? f.bodegas.map((b) => `${b.nombre} ${entero(b.unidades)}`).join(" · ") : undefined}
        />
        <Celda nombre="Stock total en el país" alinear="derecha" principal={<span className="font-semibold tabular-nums">{entero(stockTotal(f))} u.</span>} />
      </span>

      {alAbrir ? <ChevronRightIcon aria-hidden="true" className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 lg:order-last" /> : <span aria-hidden="true" />}
    </>
  );
  const clase = `group grid w-full grid-cols-[minmax(0,1fr)_1rem] items-center gap-x-4 gap-y-3 px-4 py-3 text-left ${COLUMNAS}`;
  return alAbrir ? (
    <button type="button" onClick={alAbrir} aria-label={`Abrir el producto ${f.nombre}`} className={`${clase} cursor-pointer transition-colors hover:bg-muted/50 ${anilloFoco}`}>
      {cuerpo}
    </button>
  ) : (
    <div className={clase}>{cuerpo}</div>
  );
}

/**
 * «Por publicar» de Gestión de IDs: los productos activos con stock en el país (en sus bodegas o en otra plataforma del país) que no están publicados
 * en esta plataforma; primero los que más unidades tienen. Lo comprado o en camino no cuenta: sin stock no se puede publicar. Tocar una fila abre la ficha del producto (si la persona puede abrir Producto).
 */
export function ListaPorPublicar({ filas, plataforma, nombrePais, puedeEscribir }: { filas: FilaPorPublicar[]; plataforma: PlataformaId; nombrePais: string; puedeEscribir: boolean }) {
  const def = DEFS_POR_PUBLICAR[plataforma];
  const nombrePlataforma = plataformaDe(plataforma).nombre;
  const veProducto = usePuedeAbrir("producto");
  const [abierto, setAbierto] = useState<string | null>(null);
  return (
    <>
      <Tablero filas={filas} plataforma={plataforma} nombrePais={nombrePais} />
      <SelectorTipoProducto def={def} campo="tipo" cuentas={{ todos: filas.length, simple: filas.filter((f) => f.tipo !== "combo").length, pack: filas.filter((f) => f.tipo === "combo").length }} />
      <ListaDatos
        def={def}
        filas={filas}
        iconos={ICONOS}
        nombre={NOMBRE}
        claveFila={(f) => f.id}
        variante="filas"
        encabezado={<Encabezado conAcciones={puedeEscribir} />}
        renderFila={(f) => {
          const fila = <Fila f={f} nombrePlataforma={nombrePlataforma} alAbrir={veProducto ? () => setAbierto(f.id) : null} />;
          if (!puedeEscribir) return fila;
          return (
            <div className="flex flex-col lg:flex-row lg:items-center lg:gap-2 lg:pr-4">
              <div className="min-w-0 flex-1">{fila}</div>
              <div className="flex px-4 pb-3 lg:w-40 lg:shrink-0 lg:justify-end lg:p-0">
                {f.espera ? <BotonQuitarEspera fila={f} plataforma={plataforma} /> : <BotonEspera fila={f} plataforma={plataforma} nombrePais={nombrePais} />}
              </div>
            </div>
          );
        }}
        vacio={`Todo lo que tiene stock en ${nombrePais} ya está publicado en ${nombrePlataforma} o en espera.`}
      />
      <FichaProductoEmbebida productoId={abierto} alCerrar={() => setAbierto(null)} />
    </>
  );
}
