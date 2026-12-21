// Medición TEMPORAL (21 dic 2026, velocidad de Gestión de tienda): con `?tiempos=1` la página muestra cuánto tardó cada tramo en el servidor.
// Se quita apenas se mida en producción.

export function cronometro(activo: boolean) {
  const t0 = Date.now();
  const marcas: string[] = [];
  const tramo = <T,>(nombre: string, p: Promise<T>): Promise<T> => {
    if (!activo) return p;
    const ini = Date.now();
    return p.then((v) => {
      marcas.push(`${nombre} ${ini - t0}→${Date.now() - t0}`);
      return v;
    });
  };
  return { tramo, texto: () => (activo ? `${marcas.join(" | ")} | total ${Date.now() - t0}` : null) };
}
