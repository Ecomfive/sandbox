import { textoCodigos } from "@/lib/wms/codigos-producto";

/** Lo que se sabe del producto de Producto con que se vinculó una publicación (de cualquier plataforma). */
export interface ProductoParaBuscar {
  codigo: string;
  nombre: string;
  numero?: number | null;
  barras?: string | null;
}

/**
 * El texto con que la lupa de Gestión de IDs encuentra una publicación por su producto vinculado: SKU, nombre, N.º («#0484») y código de
 * barras (21 dic 2026, pedido de Alcides: buscaba «ACEITE/ANTICELULITICO» y no salía su ID de Dropi). Sin producto vinculado, vacío.
 */
export function textoProductoVinculado(p: ProductoParaBuscar | null | undefined): string {
  if (!p) return "";
  return [p.codigo, p.nombre, textoCodigos(p)].filter(Boolean).join(" ");
}

/** El campo de texto común a todas las Gestiones de IDs: solo busca (su SKU ya sale en otra columna al descargar). */
export function campoProductoVinculado<F>(producto: (fila: F) => ProductoParaBuscar | null | undefined) {
  return {
    id: "productoVinculado",
    etiqueta: "SKU del producto",
    tipo: "texto" as const,
    sinCsv: true,
    valor: (fila: F) => textoProductoVinculado(producto(fila)),
  };
}
