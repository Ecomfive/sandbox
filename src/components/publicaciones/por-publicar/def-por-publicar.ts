import { campoProductoVinculado } from "@/lib/publicaciones/buscar-producto";
import { ETIQUETA_ESTADO_AQUI, ETIQUETA_SENAL, stockTotal, valoresSenal, type FilaPorPublicar } from "@/lib/publicaciones/por-publicar";
import { PLATAFORMAS, type PlataformaId } from "@/lib/plataformas";
import type { DefTabla } from "@/lib/tabla/motor";

const opciones = (o: Record<string, string>) => () => Object.entries(o).map(([valor, etiqueta]) => ({ valor, etiqueta }));

function crear(plataforma: PlataformaId): DefTabla<FilaPorPublicar> {
  return {
    clave: `por-publicar-${plataforma}`,
    campos: [
      { id: "senal", etiqueta: "Dónde hay stock", tipo: "seleccion", valores: valoresSenal, opciones: opciones(ETIQUETA_SENAL), agrupable: true },
      { id: "espera", etiqueta: "En espera", tipo: "seleccion", valores: (f) => [f.espera ? "espera" : "lista"], opciones: opciones({ lista: "Por publicar", espera: "En espera" }) },
      { id: "estadoAqui", etiqueta: "Aquí", tipo: "seleccion", valores: (f) => [f.estadoAqui], opciones: opciones(ETIQUETA_ESTADO_AQUI), agrupable: true },
      {
        id: "publicadoEn",
        etiqueta: "Publicado en",
        tipo: "seleccion",
        valores: (f) => [...new Set(f.otras.map((o) => o.plataforma))],
        opciones: opciones(Object.fromEntries(PLATAFORMAS.filter((p) => p.id !== plataforma).map((p) => [p.id, p.nombre]))),
        etiquetaSinValor: "En ninguna otra",
        agrupable: true,
      },
      { id: "tipo", etiqueta: "Tipo de producto", tipo: "seleccion", valores: (f) => [f.tipo === "combo" ? "combo" : "simple"], opciones: opciones({ simple: "Producto simple", combo: "Pack o combo" }) },
      campoProductoVinculado<FilaPorPublicar>((f) => f),
      { id: "stockPais", etiqueta: "Stock en las bodegas", tipo: "numero", valor: (f) => f.stockPais },
      { id: "stockTotal", etiqueta: "Stock total en el país", tipo: "numero", valor: stockTotal },
    ],
    cerrados: { etiqueta: "En espera", esCerrado: (f) => !!f.espera, campoEstado: "espera", valoresCerrados: ["espera"], ocultosPorDefecto: true, exclusivo: true },
    csvAntes: [
      { etiqueta: "SKU", valor: (f) => f.codigo },
      { etiqueta: "Producto", valor: (f) => f.nombre },
      { etiqueta: "Motivo de la espera", valor: (f) => f.espera?.motivo ?? "" },
      { etiqueta: "En espera hasta", valor: (f) => f.espera?.hasta ?? "" },
    ],
  };
}

/** Una definición por plataforma (cada una guarda sus filtros aparte); constante del módulo, como pide la tabla. */
export const DEFS_POR_PUBLICAR = Object.fromEntries(PLATAFORMAS.map((p) => [p.id, crear(p.id)])) as Record<PlataformaId, DefTabla<FilaPorPublicar>>;
