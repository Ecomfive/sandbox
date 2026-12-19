/** `tiene` es una versión anterior a `pide` («0.10.1» < «0.11.0»). Compara número por número; lo que falta cuenta como 0. */
export function versionAnterior(tiene: string, pide: string): boolean {
  const a = tiene.split(".").map((n) => Number(n) || 0);
  const b = pide.split(".").map((n) => Number(n) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  return false;
}
