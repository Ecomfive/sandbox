// La ficha de una compra guarda solo lo que la persona tocó (14 dic 2026). Antes mandaba todos los datos como estaban al
// abrirla y pisaba lo que otra persona (o el sistema) había cambiado mientras tanto: una factura subida volvió a «No» porque
// alguien guardó una ficha abierta desde antes. Ahora la ficha recuerda cómo estaba al abrirse y aquí se compara:
// lo que no cambió respecto de eso no se escribe (queda lo de la base). Lógica pura, con prueba.

/** Lo que vale para comparar: vacío y lista vacía = nada; números escritos como texto = número; listas sin importar el orden. */
function normal(v: unknown): unknown {
  if (v === undefined || v === null || v === "") return null;
  if (Array.isArray(v)) return v.length ? JSON.stringify(v.map(String).sort()) : null;
  if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v);
  return v;
}

/** Si dos valores de un dato de la compra son el mismo (como los ve la persona). */
export function mismoValor(a: unknown, b: unknown): boolean {
  return normal(a) === normal(b);
}

/**
 * De lo que llegó en la ficha (`nuevo`), solo lo que la persona cambió respecto de cómo estaba al abrirla (`alAbrir`). Lo que
 * no se puede comparar (no estaba al abrirla) se guarda como antes. `choques` son los datos que la persona cambió y que,
 * mientras tanto, otra persona también cambió en la base (`enBase`) a otro valor: queda lo de la persona, pero se le avisa.
 */
export function soloLoTocado<T extends Record<string, unknown>>(
  nuevo: T,
  alAbrir: Record<string, unknown>,
  enBase: Record<string, unknown> | null,
): { cambios: Partial<T>; choques: string[] } {
  const cambios: Partial<T> = {};
  const choques: string[] = [];
  for (const [clave, valor] of Object.entries(nuevo) as [keyof T & string, unknown][]) {
    if (valor === undefined) continue;
    const comparable = Object.prototype.hasOwnProperty.call(alAbrir, clave);
    if (comparable && mismoValor(valor, alAbrir[clave])) continue;
    cambios[clave] = valor as T[keyof T & string];
    if (comparable && enBase && Object.prototype.hasOwnProperty.call(enBase, clave) && !mismoValor(enBase[clave], alAbrir[clave]) && !mismoValor(enBase[clave], valor)) choques.push(clave);
  }
  return { cambios, choques };
}

/** Lo que la ficha tenía al abrirse, como viaja en el campo `_inicial`: pares [nombre, valor] (solo texto). Mal formado, nada. */
export function leerAlAbrir(texto: unknown): FormData | null {
  if (typeof texto !== "string" || !texto || texto.length > 200_000) return null;
  try {
    const pares = JSON.parse(texto) as unknown;
    if (!Array.isArray(pares)) return null;
    const datos = new FormData();
    for (const p of pares) if (Array.isArray(p) && p.length === 2 && typeof p[0] === "string" && typeof p[1] === "string") datos.append(p[0], p[1]);
    return datos;
  } catch {
    return null;
  }
}

/** Los datos de un formulario como viajan en `_inicial` (sin archivos ni el propio `_inicial`). */
export function paresDeFormulario(datos: FormData): string {
  return JSON.stringify([...datos.entries()].filter(([k, v]) => typeof v === "string" && k !== "_inicial"));
}
