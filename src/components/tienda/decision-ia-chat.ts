"use client";

const LLAVE = "chat-ia-decision-v1";

/** Cuándo la asesora decidió por última vez qué hacer con la IA de un chat (en este navegador). */
export function leerDecisionIA(clave: string): number | null {
  try {
    const todo = JSON.parse(window.localStorage.getItem(LLAVE) ?? "{}") as Record<string, number>;
    const t = todo[clave];
    return typeof t === "number" ? t : null;
  } catch {
    return null;
  }
}

export function guardarDecisionIA(clave: string): void {
  try {
    const todo = JSON.parse(window.localStorage.getItem(LLAVE) ?? "{}") as Record<string, number>;
    todo[clave] = Date.now();
    // Se guardan las últimas 200 para que no crezca sin fin.
    const recientes = Object.entries(todo).sort((a, b) => b[1] - a[1]).slice(0, 200);
    window.localStorage.setItem(LLAVE, JSON.stringify(Object.fromEntries(recientes)));
  } catch {
    // Sin almacenamiento del navegador, se vuelve a preguntar.
  }
}
