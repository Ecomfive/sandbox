"use client";

import { createContext, useContext } from "react";
import { textoLegibleSobre } from "@/components/ui/badge";
import { COLORES_ETIQUETA } from "./selector-etiquetas";

/**
 * Las opciones de una lista de Compras que tienen catálogo propio (Destino —antes «Tienda»— y Etiquetas, migración 1021):
 * cada una con su color (elegido a mano o, si no, uno automático por su nombre), su nombre, que se puede cambiar en todas las
 * compras a la vez, y la opción de eliminarla (se quita de las compras que la tienen y deja de ofrecerse). Las opciones viven
 * en la base aunque no tengan compras. La lista (`TablaCompras`) lo pone a disposición de la columna, la ficha, la compra nueva
 * y la barra de varias compras, sin pasarlo campo por campo.
 */
export interface GestionOpciones {
  /** «destino» o «etiqueta»: cómo se nombra en los avisos. */
  nombreDe: string;
  colorDe: (nombre: string) => string;
  cambiarColor: (nombre: string, color: string) => void;
  /** Cambia el nombre en todas las compras; devuelve si se pudo. */
  renombrar: (antes: string, despues: string) => Promise<boolean>;
  /** Elimina la opción del catálogo y la quita de todas las compras que la tienen; devuelve si se pudo. */
  eliminar: (nombre: string) => Promise<boolean>;
  /** Cuántas compras la tienen, de todos los países (para avisar antes de eliminar). */
  usos: (nombre: string) => Promise<number>;
  /** Lugar de la opción en la lista (menor va antes), los grupos en que se muestra («Generales», «Panamá»…) y su orden. */
  orden?: (nombre: string) => number;
  grupos?: (nombre: string) => string[];
  ordenGrupos?: string[];
}

/** Los destinos (antes «tiendas»). */
export type GestionTiendas = GestionOpciones;

const Contexto = createContext<GestionOpciones | null>(null);
export const ProveedorTiendas = Contexto.Provider;
export const useTiendas = () => useContext(Contexto);

const ContextoEtiquetas = createContext<GestionOpciones | null>(null);
export const ProveedorEtiquetas = ContextoEtiquetas.Provider;
export const useGestionEtiquetas = () => useContext(ContextoEtiquetas);

/** Un destino del catálogo: países a los que pertenece (vacío = general) y su lugar en la lista. */
export interface DestinoCatalogo {
  nombre: string;
  color: string | null;
  paises: string[];
  orden: number;
}

const NOMBRE_PAIS: Record<string, string> = { PA: "Panamá", MX: "México", CR: "Costa Rica", VE: "Venezuela", HN: "Honduras", NI: "Nicaragua", CO: "Colombia" };
/** El orden de los grupos del selector de Destino. */
export const ORDEN_GRUPOS_DESTINO = ["Generales", "Panamá", "México", "Costa Rica"];
/** Los grupos en que se muestra un destino: «Generales» si es de todos los países; si no, cada país suyo. */
export const gruposDeDestino = (d: DestinoCatalogo | undefined) => (!d || d.paises.length === 0 ? ["Generales"] : d.paises.map((p) => NOMBRE_PAIS[p] ?? p));

/** El color automático de una tienda sin color elegido: siempre el mismo para el mismo nombre. */
export function colorTiendaAutomatico(nombre: string) {
  let h = 0;
  for (const ch of nombre.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORES_ETIQUETA[h % (COLORES_ETIQUETA.length - 1)];
}

/** Un destino como pastilla de su color (sin mayúsculas: es un nombre propio). */
export function PastillaTienda({ nombre }: { nombre: string }) {
  const color = useTiendas()?.colorDe(nombre) ?? colorTiendaAutomatico(nombre);
  return (
    <span style={{ backgroundColor: color, color: textoLegibleSobre(color) }} className="inline-flex max-w-full shrink-0 items-center truncate rounded-full px-2 py-px text-xs font-medium whitespace-nowrap">
      {nombre}
    </span>
  );
}
