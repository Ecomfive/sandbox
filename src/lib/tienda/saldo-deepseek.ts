// Consulta el saldo de DeepSeek (30 dic 2026, pedido de Jhokser): iComfly usa su propia llave de DeepSeek para la IA del bot y avisa cuando se agota, pero no se lo cuenta al sistema ni lo deja en los
// registros del bot. Con una llave de DeepSeek propia (variable `DEEPSEEK_API_KEY`, que pone una persona en Vercel; nunca se guarda ni se muestra) el sistema pregunta el saldo directo: `GET /user/balance`,
// que solo lee. Solo servidor.

import { credenciales } from "@/lib/espacios/credenciales";
import { analizarSaldo, type SaldoDeepseek } from "./ia-icomfly";

export type LecturaDeSaldo = { estado: "sin_llave" } | { estado: "error"; motivo: string } | { estado: "ok"; saldo: SaldoDeepseek };

export async function leerSaldoDeepseek(): Promise<LecturaDeSaldo> {
  const llave = (await credenciales()).DEEPSEEK_API_KEY?.trim();
  if (!llave) return { estado: "sin_llave" };
  try {
    const res = await fetch("https://api.deepseek.com/user/balance", { method: "GET", headers: { Authorization: `Bearer ${llave}`, Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if (res.status === 401 || res.status === 403) return { estado: "error", motivo: "DeepSeek no aceptó la llave (inválida o cambiada)" };
    if (!res.ok) return { estado: "error", motivo: `DeepSeek respondió con el error ${res.status}` };
    return { estado: "ok", saldo: analizarSaldo(await res.json()) };
  } catch {
    return { estado: "error", motivo: "no se pudo llegar a DeepSeek (sin respuesta o tardó más de 15 s)" };
  }
}

/** Una línea para la prueba de la conexión: sin la llave, ni su forma. */
export async function resumenDeSaldo(): Promise<string> {
  const l = await leerSaldoDeepseek();
  if (l.estado === "sin_llave") return "sin llave de DeepSeek (DEEPSEEK_API_KEY en Vercel)";
  if (l.estado === "error") return `falló: ${l.motivo}`;
  return `${l.saldo.texto} (${l.saldo.nivel})`;
}
