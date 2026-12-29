// Cambios y reembolsos › plantilla: la búsqueda del producto que se le envía al cliente en un cambio. Antes pedía el nombre tal cual (una frase pegada con «x1»
// o con otro guion no encontraba nada y no decía por qué): ahora busca por palabras, sin tildes, mayúsculas ni signos, y avisa cuando no hay resultados.

export interface ProductoBuscable {
  varianteId: string;
  nombre: string;
  skuMaestroId: string | null;
}

export interface LineaBuscable {
  producto: string;
  skuMaestroId: string | null;
}

/** Minúsculas, sin tildes y sin signos (guiones largos, paréntesis…): solo letras y números separados por un espacio. */
export function normalizarTexto(t: string): string {
  return t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Las palabras de lo escrito. Una cantidad como «x1» o «x2» no es parte del nombre. */
export function palabrasDeBusqueda(q: string): string[] {
  return normalizarTexto(q)
    .split(" ")
    .filter((p) => p && !/^x\d+$/.test(p));
}

/** Una palabra larga escrita con otra terminación («autolimpiable» por «autolimpiante») vale si coincide su comienzo. */
const raiz = (p: string) => (p.length >= 6 ? p.slice(0, p.length - 3) : p);

/**
 * Los productos que llevan todas las palabras escritas, en cualquier orden. Si ninguno las lleva exactas, se vuelve a intentar con el comienzo de las
 * palabras largas. Sin palabras no hay resultados (la lista solo sale al escribir).
 */
export function filtrarProductosEnvio<T extends ProductoBuscable>(productos: T[], q: string, limite = 12): T[] {
  const palabras = palabrasDeBusqueda(q);
  if (!palabras.length) return [];
  const nombres = productos.map((p) => normalizarTexto(p.nombre));
  const busca = (usar: (p: string) => string) => productos.filter((_, i) => palabras.every((p) => nombres[i].includes(usar(p))));
  const exactos = busca((p) => p);
  return (exactos.length ? exactos : busca(raiz)).slice(0, limite);
}

/** Los productos de la tienda que son los mismos que ya lleva el pedido: el cambio más común es el mismo producto, y se elige con un clic. */
export function mismosDelPedido<T extends ProductoBuscable>(productos: T[], lineas: LineaBuscable[]): T[] {
  const vistos = new Set<string>();
  const salida: T[] = [];
  for (const l of lineas) {
    const nombre = normalizarTexto(l.producto);
    const p = productos.find((x) => (l.skuMaestroId && x.skuMaestroId === l.skuMaestroId) || normalizarTexto(x.nombre) === nombre);
    if (p && !vistos.has(p.varianteId)) {
      vistos.add(p.varianteId);
      salida.push(p);
    }
  }
  return salida;
}
