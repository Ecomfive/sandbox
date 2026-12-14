// Cómo se escriben los números, las iniciales y las fechas en el panel Tu Winner (sirve en el servidor y en el navegador).

export const n = (x: number | null | undefined) => (x === null || x === undefined ? "—" : Number(x).toLocaleString("es-PA"));
export const iniciales = (t: string) =>
  t
    .replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ0-9 ]/g, " ")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
export const NOMBRE_PAIS = { PA: "Panamá", MX: "México", CO: "Colombia", EC: "Ecuador", GT: "Guatemala" } as const;
/** El precio en la moneda del país (14 dic 2026): Panamá y Ecuador en dólares, México en pesos, Colombia en pesos colombianos, Guatemala en quetzales. */
export function precioPais(pais: keyof typeof NOMBRE_PAIS, v: number): string {
  if (pais === "PA" || pais === "EC") return `$${v.toFixed(2)}`;
  if (pais === "GT") return `Q${v.toFixed(2)}`;
  return `${pais === "MX" ? "MX$" : "COP$"}${n(Math.round(v))}`;
}
/** «25 oct» de un día AAAA-MM-DD. */
export const fechaCorta = (dia: string) => new Date(`${dia.slice(0, 10)}T12:00:00Z`).toLocaleDateString("es-PA", { day: "numeric", month: "short", timeZone: "UTC" });

/** Nuestro test de un ganador de Tu Winner (Test productos). */
export interface TestGanador {
  estado: string;
  cpa: number | null;
  numero: string | null;
  fecha: string | null;
}
/** Buen rendimiento en nuestro test: winner o ya mandado a Compras (14 dic 2026). */
export const testBueno = (t: TestGanador | null): boolean => !!t && (t.estado === "winner" || t.estado === "enviado_a_compras");

/** «24 de Panamá, 125 de México y 170 de Guatemala» (los países que trae una lectura). */
export function textoResumen(resumen: Partial<Record<keyof typeof NOMBRE_PAIS, number>> | null | undefined): string {
  const paises = (Object.keys(NOMBRE_PAIS) as (keyof typeof NOMBRE_PAIS)[]).filter((p) => resumen?.[p] !== undefined);
  if (!paises.length) return "0 ganadores";
  const partes = paises.map((p, i) => `${n(resumen![p]!)}${i === 0 ? " ganadores" : ""} de ${NOMBRE_PAIS[p]}`);
  return partes.length > 1 ? `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}` : partes[0];
}
