/**
 * Aviso de un envío del chat que no salió (23 dic 2026, pedido de Jhokser: «si sale que se envió pero sigue enviándose y falla, que salga una notificación»). Es un módulo chico y sin
 * dependencias para que lo escuche un componente global (en cualquier módulo) sin traer la cola de envío entera.
 */
export interface FalloSalida {
  tipo: "texto" | "archivo" | "plantilla";
  /** A quién iba (el nombre del cliente, si se sabe). */
  cliente: string | null;
  motivo: string;
}

const oyentes = new Set<(f: FalloSalida) => void>();
export const alFallarSalida = (f: (fallo: FalloSalida) => void): (() => void) => {
  oyentes.add(f);
  return () => void oyentes.delete(f);
};
export const avisarFalloSalida = (f: FalloSalida) => oyentes.forEach((o) => o(f));

/** La frase que ve la asesora. */
export function textoDeFallo(f: FalloSalida): string {
  const que = f.tipo === "archivo" ? "el archivo" : f.tipo === "plantilla" ? "la plantilla" : "el mensaje";
  return `No se envió ${que}${f.cliente ? ` a ${f.cliente}` : ""}: ${f.motivo} Abre el chat para reintentarlo.`;
}
