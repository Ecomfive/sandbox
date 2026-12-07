// Pide una lectura a `/api/lecturas` desde el navegador: a diferencia de una acción del servidor, no hace fila detrás de las demás.

import type { Lecturas } from "@/app/api/lecturas/route";
import { desempacar } from "./paquete";

export async function leerDelServidor<K extends keyof Lecturas>(que: K, ...con: Parameters<Lecturas[K]>): Promise<Awaited<ReturnType<Lecturas[K]>>> {
  // Sin seguir redirecciones: una lectura sin permiso o sin sesión es un fallo, no una página.
  const r = await fetch("/api/lecturas", { method: "POST", redirect: "manual", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ que, con }) });
  if (!r.ok) throw new Error(`No se pudo leer (${r.status}).`);
  return desempacar<Awaited<ReturnType<Lecturas[K]>>>(await r.text());
}
