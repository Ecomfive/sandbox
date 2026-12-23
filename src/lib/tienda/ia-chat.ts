/**
 * Escribirle a un cliente desde el sistema ya no apaga la IA del chat (23 dic 2026, pedido de Jhokser: «lo ideal es que el bot siguiera prendido y que se apague solo cuando nosotros queramos, o que se le
 * pregunte al asesor»). Después de mandar algo, si la IA sigue activa, se le pregunta una vez a la asesora si la apaga; su respuesta vale \`HORAS_SIN_VOLVER_A_PREGUNTAR\` horas en ese chat.
 */
export const HORAS_SIN_VOLVER_A_PREGUNTAR = 12;

export function debePreguntarIA(e: { botPausado: boolean; decididoEn: number | null; ahora: number }): boolean {
  if (e.botPausado) return false;
  if (e.decididoEn === null) return true;
  return e.ahora - e.decididoEn >= HORAS_SIN_VOLVER_A_PREGUNTAR * 3_600_000;
}
