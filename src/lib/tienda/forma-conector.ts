// Qué entrega el conector de iComfly (30 nov 2026, para la vista «Por atender» de Confirmación): los NOMBRES y tipos de los campos de una respuesta y los parámetros de sus funciones, nunca los valores (son conversaciones de clientes). La prueba que lo usa está en `prueba-conector.ts`.
// Lógica pura, con prueba.

const MAX_CAMPOS = 80;
const MAX_FONDO = 5;

/** Una llave que parezca un dato (un teléfono o un id usado como nombre de campo) no se escribe. */
const nombreSeguro = (k: string) => (/\d{5,}|@/.test(k) ? "#" : k.slice(0, 40));

/**
 * Los campos de una respuesta como «lista[].campo:tipo». De cada verdadero/falso dice además cuántos vienen en verdadero («3/50»), que es lo que permite saber si un campo como «bot apagado» se usa. Sin ningún otro valor.
 */
export function formaDe(datos: unknown): string[] {
  const campos = new Map<string, { tipos: Set<string>; verdaderos: number; booleanos: number; veces: number }>();
  const ver = (v: unknown, ruta: string, fondo: number) => {
    if (Array.isArray(v)) {
      if (!v.length) return anota(`${ruta}[]`, "vacía");
      for (const x of v.slice(0, 100)) ver(x, `${ruta}[]`, fondo + 1);
      return;
    }
    if (v && typeof v === "object") {
      const entradas = Object.entries(v as Record<string, unknown>);
      if (!entradas.length) return anota(ruta, "objeto vacío");
      if (fondo >= MAX_FONDO) return anota(ruta, "objeto");
      for (const [k, x] of entradas) ver(x, ruta ? `${ruta}.${nombreSeguro(k)}` : nombreSeguro(k), fondo + 1);
      return;
    }
    anota(ruta, v === null ? "nulo" : typeof v, v);
  };
  const anota = (ruta: string, tipo: string, v?: unknown) => {
    const c = campos.get(ruta) ?? { tipos: new Set<string>(), verdaderos: 0, booleanos: 0, veces: 0 };
    c.tipos.add(tipo);
    c.veces++;
    if (typeof v === "boolean") {
      c.booleanos++;
      if (v) c.verdaderos++;
    }
    campos.set(ruta, c);
  };
  ver(datos, "", 0);
  return [...campos].slice(0, MAX_CAMPOS).map(([ruta, c]) => `${ruta || "(respuesta)"}:${[...c.tipos].join("|")}${c.booleanos ? `(${c.verdaderos}/${c.booleanos})` : c.veces > 1 ? `×${c.veces}` : ""}`);
}

/** La primera conversación de una respuesta, para pedir su detalle: su id (null si no se ve). */
export function primeraConversacion(datos: unknown): number | null {
  const lista = (datos as { conversaciones?: unknown } | null)?.conversaciones;
  if (!Array.isArray(lista)) return null;
  for (const c of lista) {
    const id = Number((c as { id?: unknown; conversation_id?: unknown })?.id ?? (c as { conversation_id?: unknown })?.conversation_id);
    if (Number.isInteger(id) && id > 0) return id;
  }
  return null;
}

/**
 * Los chats que se abren para ver cómo marca iComfly a quien escribió cada mensaje (18 dic 2026): primero los que su último mensaje no es del cliente ni del bot (donde pudo escribir una persona),
 * después los demás, hasta `maximo`. Solo ids.
 */
export function conversacionesParaMirar(datos: unknown, maximo = 6): number[] {
  const lista = (datos as { conversaciones?: unknown } | null)?.conversaciones;
  if (!Array.isArray(lista)) return [];
  const persona: number[] = [];
  const resto: number[] = [];
  for (const c of lista) {
    const o = c as { id?: unknown; conversation_id?: unknown; last_message_sender?: unknown };
    const id = Number(o?.id ?? o?.conversation_id);
    if (!Number.isInteger(id) || id <= 0) continue;
    const ultimo = String(o.last_message_sender ?? "").toLowerCase();
    (ultimo && !/^(contact|customer|client|cliente|bot|ai|assistant|system|flow|automation)$/.test(ultimo) ? persona : resto).push(id);
  }
  return [...persona, ...resto].slice(0, maximo);
}
