// Las lecturas por `/api/lecturas` viajan en JSON, que perdería fechas, mapas y conjuntos (una acción del servidor sí los conserva): se marcan al
// empacar y se rearman al recibir.

const MARCA = "__tipo";

export function empacar(valor: unknown): string {
  return JSON.stringify(valor ?? null, function (this: Record<string, unknown>, llave, v) {
    // `toJSON` ya convirtió la fecha en texto: se mira el original.
    const original = this[llave];
    if (original instanceof Date) return { [MARCA]: "fecha", v: Number.isNaN(original.getTime()) ? null : original.toISOString() };
    if (original instanceof Map) return { [MARCA]: "mapa", v: [...original] };
    if (original instanceof Set) return { [MARCA]: "conjunto", v: [...original] };
    return v;
  });
}

export function desempacar<T>(texto: string): T {
  return JSON.parse(texto, (_llave, v) => {
    if (!v || typeof v !== "object" || !(MARCA in v)) return v;
    const { [MARCA]: tipo, v: dato } = v as { __tipo: string; v: unknown };
    if (tipo === "fecha") return new Date(typeof dato === "string" ? dato : Number.NaN);
    if (tipo === "mapa") return new Map(dato as [unknown, unknown][]);
    if (tipo === "conjunto") return new Set(dato as unknown[]);
    return v;
  }) as T;
}
