/** Los pasos del morado (y el gris de lo que se agota): un solo tono en toda la sección Desempeño. */
export const TONOS = {
  fuerte: "var(--primario)",
  medio: "color-mix(in oklab, var(--primario) 58%, var(--card))",
  suave: "color-mix(in oklab, var(--primario) 28%, var(--card))",
  claro: "color-mix(in oklab, var(--primario) 13%, var(--card))",
  gris: "var(--muted-foreground)",
  linea: "var(--border)",
} as const;
export type Tono = keyof typeof TONOS;
