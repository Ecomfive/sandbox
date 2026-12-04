"use client";

import type { ComponentType } from "react";
import { COLORES, type Color } from "@/components/panel/colores-tablero";
import { useFiltros } from "@/components/tabla/ganchos";
import { anilloFoco } from "@/components/ui/field";
import { DropshipperIcon, EnlaceIcon, InventarioIcon, MargenIcon, TiendaIcon } from "@/lib/nav-icons";
import { MARGEN_BAJO } from "@/lib/publicaciones/publicacion";
import { alternarAtajo, atajoActivo, type AtajoFiltro } from "@/lib/tabla/atajos";
import {
  DEF_PUBLICACIONES_DROPLATAM,
  POCO_STOCK_DROPLATAM,
  activoDroplatam,
  estadoVinculoDroplatam,
  margenBajoDroplatam,
  pocoStockDroplatam,
  sinStockDroplatam,
  type FilaPublicacionDroplatam,
} from "./def-publicaciones-droplatam";

const seleccion = (campo: string, ...valores: string[]) => ({ campo, valor: { tipo: "seleccion" as const, valores } });

interface Tarjeta {
  id: string;
  titulo: string;
  detalle: string;
  icono: ComponentType<{ className?: string }>;
  color: Color;
  cuenta: (f: FilaPublicacionDroplatam) => boolean;
  atajo: AtajoFiltro;
}

/** Solo las tarjetas que Droplatam puede llenar: lo que la plataforma no usa no se dibuja. */
const TARJETAS: Tarjeta[] = [
  {
    id: "en-droplatam",
    titulo: "En Droplatam",
    detalle: "Productos activos",
    icono: TiendaIcon,
    color: "verde",
    cuenta: activoDroplatam,
    atajo: { id: "en-droplatam", etiqueta: "En Droplatam", ayuda: "Filtrar la lista: activos en Droplatam", filtro: seleccion("conexion", "conectado") },
  },
  {
    id: "verificar-dropshipper",
    titulo: "Verificar con dropshipper",
    detalle: "Privatizado a un dropshipper que no vendió en 30 días",
    icono: DropshipperIcon,
    color: "azul",
    cuenta: (f) => f.verificarDropshipper,
    atajo: { id: "verificar-dropshipper", etiqueta: "Verificar con dropshipper", ayuda: "Filtrar la lista: privatizados sin ventas en 30 días", filtro: seleccion("dropshipper", "verificar") },
  },
  {
    id: "sin-vincular",
    titulo: "Sin vincular producto",
    detalle: "Su ID de Droplatam sin vincular a un producto",
    icono: EnlaceIcon,
    color: "violeta",
    cuenta: (f) => estadoVinculoDroplatam(f) !== "vinculado",
    atajo: { id: "sin-vincular", etiqueta: "Sin vincular producto", ayuda: "Filtrar la lista: sin vincular a Producto", filtro: seleccion("vinculo", "sugerido", "sin_vincular") },
  },
  {
    id: "margen-bajo",
    titulo: "Margen bajo",
    detalle: `Utilidad por debajo del ${Math.round(MARGEN_BAJO * 100)} %`,
    icono: MargenIcon,
    color: "rojo",
    cuenta: margenBajoDroplatam,
    atajo: { id: "margen-bajo", etiqueta: "Margen bajo", ayuda: "Filtrar la lista: margen bajo", filtro: seleccion("margenNivel", "bajo") },
  },
  {
    id: "sin-stock",
    titulo: "Sin stock",
    detalle: "Con 0 unidades en Droplatam",
    icono: InventarioIcon,
    color: "rojo",
    cuenta: sinStockDroplatam,
    atajo: { id: "sin-stock", etiqueta: "Sin stock", ayuda: "Filtrar la lista: sin stock en Droplatam", filtro: seleccion("stockNivel", "sin_stock") },
  },
  {
    id: "poco-stock",
    titulo: "Poco stock",
    detalle: `Menos de ${POCO_STOCK_DROPLATAM} unidades en Droplatam`,
    icono: InventarioIcon,
    color: "ambar",
    cuenta: pocoStockDroplatam,
    atajo: { id: "poco-stock", etiqueta: "Poco stock", ayuda: `Filtrar la lista: menos de ${POCO_STOCK_DROPLATAM} unidades`, filtro: seleccion("stockNivel", "poco") },
  },
];

/** El tablero de Gestión de IDs Droplatam: cada tarjeta cuenta y, al pulsarla, filtra la lista; pulsarla otra vez quita el filtro. */
export function TableroDroplatam({ publicaciones }: { publicaciones: FilaPublicacionDroplatam[] }) {
  const [filtros, cambiarFiltros] = useFiltros(DEF_PUBLICACIONES_DROPLATAM);
  return (
    <section aria-label="Tablero de acciones" className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]">
      {TARJETAS.map((t) => {
        const c = COLORES[t.color];
        const Icono = t.icono;
        const activa = atajoActivo(filtros, t.atajo);
        return (
          <button
            key={t.id}
            type="button"
            aria-pressed={activa}
            onClick={() => cambiarFiltros(alternarAtajo(filtros, t.atajo))}
            className={`group flex min-w-0 flex-col gap-3 rounded-2xl border bg-card p-4 text-left shadow-sm transition duration-150 hover:-translate-y-0.5 hover:shadow-md motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${anilloFoco} ${
              activa ? `ring-2 ${c.activa}` : "border-border"
            }`}
          >
            <span className="flex items-center gap-3">
              <span aria-hidden="true" className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${c.icono}`}>
                <Icono className="h-[18px] w-[18px]" />
              </span>
              <span className="min-w-0 text-xs leading-tight font-medium tracking-wide text-muted-foreground uppercase hyphens-auto">{t.titulo}</span>
            </span>
            <span className={`text-3xl leading-none font-semibold tabular-nums ${c.numero}`}>{publicaciones.filter(t.cuenta).length.toLocaleString("es-PA")}</span>
            <span className="text-xs text-muted-foreground">
              {t.detalle}
              <span className="sr-only">. {activa ? "Filtrando la lista." : t.atajo.ayuda}</span>
            </span>
          </button>
        );
      })}
    </section>
  );
}
