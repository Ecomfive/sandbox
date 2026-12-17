import { telefonoParaIcomfly } from "./chat-tienda";

// El teléfono del cliente tal como se ve y se escribe arriba del chat de un pedido (17 dic 2026, pedido de Jhokser: «que se vean los números completos y se puedan modificar»).

/** Lo que escribe una persona (con o sin país, con espacios o guiones) → «+50764641958»; null si no parece un teléfono. */
export function telefonoDeTexto(texto: string | null | undefined, codigoPais: string): string | null {
  const t = String(texto ?? "").trim();
  if (!t || !/^[+\d\s().-]+$/.test(t)) return null;
  const d = telefonoParaIcomfly(t, codigoPais);
  return d && d.length >= 10 && d.length <= 15 ? `+${d}` : null;
}

/** «+50764641958» → «+507 6464-1958» (Panamá y Costa Rica), «+52 55 1234 5678» (México); otro país, con espacios cada tres. */
export function formatearTelefono(e164: string | null | undefined): string {
  const d = String(e164 ?? "").replace(/\D/g, "");
  if (!d) return "";
  if ((d.startsWith("507") || d.startsWith("506")) && d.length === 11) return `+${d.slice(0, 3)} ${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.startsWith("52") && d.length === 12) return `+52 ${d.slice(2, 4)} ${d.slice(4, 8)} ${d.slice(8)}`;
  return `+${d.replace(/(\d{3})(?=\d)/g, "$1 ")}`;
}
