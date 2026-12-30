import { campoProductoVinculado } from "@/lib/publicaciones/buscar-producto";
import { ESTADOS_PREPUBLICACION, resultadoDe, type EstadoPrepublicacion, type Falta } from "@/lib/publicaciones/prepublicacion";
import type { FilaPrepublicacion } from "@/lib/publicaciones/prepublicacion-datos";
import type { DefTabla } from "@/lib/tabla/motor";

/** La fila con su margen ya calculado (el fulfillment es de la página, no de la fila). */
export interface FilaConMargen extends FilaPrepublicacion {
  margen: number | null;
}

export const conMargen = (f: FilaPrepublicacion, fulfillment: number): FilaConMargen => ({ ...f, margen: resultadoDe(f.precio, f.costo, fulfillment)?.margen ?? null });

const opciones = (o: Record<string, string>) => () => Object.entries(o).map(([valor, etiqueta]) => ({ valor, etiqueta }));
const FALTA: Record<Falta | "listo", string> = { listo: "Listo para publicar", precio: "Aprobar el precio", fotos: "Fotos", datos: "Datos", llegada: "Que llegue a bodega" };

/** Lo que muestra el estado de una fila: en bodega y con todo completo es «Listo para publicar». */
export const valorEstado = (f: FilaPrepublicacion): EstadoPrepublicacion | "listo" => (f.estado === "bodega" && !f.falta.length ? "listo" : f.estado);
export const ETIQUETA_ESTADO: Record<EstadoPrepublicacion | "listo", string> = {
  por_aprobar: ESTADOS_PREPUBLICACION.por_aprobar.etiqueta,
  aprobado: ESTADOS_PREPUBLICACION.aprobado.etiqueta,
  bodega: "En bodega / Despacho · Falta completar",
  listo: "En bodega / Despacho · Listo para publicar",
  publicado: "Publicado",
};

export const DEF_PREPUBLICACION: DefTabla<FilaConMargen> = {
  clave: "prepublicacion",
  campos: [
    { id: "estado", etiqueta: "Estado", tipo: "seleccion", valores: (f) => [valorEstado(f)], opciones: opciones(ETIQUETA_ESTADO), agrupable: true },
    { id: "falta", etiqueta: "Qué falta", tipo: "seleccion", valores: (f) => (f.falta.length ? f.falta : ["listo"]), opciones: opciones(FALTA) },
    { id: "competencia", etiqueta: "Competencia", tipo: "seleccion", valores: (f) => [f.masBarato ? "si" : f.competidores.length ? "parecidos" : "no"], opciones: opciones({ si: "Con competencia", parecidos: "Solo parecidos", no: "Sin competencia" }), agrupable: true },
    campoProductoVinculado<FilaConMargen>((f) => ({ codigo: f.codigo, nombre: `${f.datos.nombre} ${f.producto}`, numero: f.numero, barras: f.barras })),
    { id: "llegada", etiqueta: "Llegada", tipo: "fecha", valor: (f) => f.llegada },
    { id: "unidades", etiqueta: "Unidades", tipo: "numero", valor: (f) => f.unidades },
    { id: "costo", etiqueta: "Costo de mercancía", tipo: "numero", valor: (f) => f.costo },
    { id: "precio", etiqueta: "Precio de venta", tipo: "numero", valor: (f) => f.precio },
    { id: "margen", etiqueta: "Margen %", tipo: "numero", valor: (f) => (f.margen === null ? null : Math.round(f.margen * 1000) / 10) },
  ],
  cerrados: { etiqueta: "Publicados", esCerrado: (f) => f.estado === "publicado", campoEstado: "estado", valoresCerrados: ["publicado"], ocultosPorDefecto: true, exclusivo: true },
  csvAntes: [
    { etiqueta: "SKU", valor: (f) => f.codigo },
    { etiqueta: "Nombre público", valor: (f) => f.datos.nombre },
    { etiqueta: "Costo real (US$)", valor: (f) => f.costoRealUsd },
    { etiqueta: "Precio sugerido", valor: (f) => f.precioSugerido },
    { etiqueta: "Precio de la competencia", valor: (f) => f.masBarato?.equivalente ?? null },
    { etiqueta: "Stock de la competencia", valor: (f) => f.masBarato?.stock ?? null },
    { etiqueta: "Fotos", valor: (f) => f.fotos.length },
    { etiqueta: "Compras", valor: (f) => f.compras.map((c) => c.codigo ?? c.numero).join(", ") },
  ],
};
