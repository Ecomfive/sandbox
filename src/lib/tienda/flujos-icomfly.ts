// ¿Un mensaje del equipo sin nombre lo mandó un flujo de iComfly o lo escribió una persona en su panel? (18 dic 2026, pedido de Jhokser). iComfly marca igual a los dos
// (`sender_type` = admin, sin nombre ni id), pero un flujo manda un texto que está escrito en el propio flujo: si el mensaje dice lo mismo que el texto de un flujo de la tienda,
// es de ese flujo; si no, lo escribió una persona. Sin red ni base, con prueba (`flujos-icomfly.test.ts`); la lectura de los flujos está en `icomfly.ts`.

type Obj = Record<string, unknown>;
const esObjeto = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** Las llaves donde un flujo guarda el texto que manda. */
const CLAVES_DE_TEXTO = /^(text|texto|mensaje|message|msg|caption|body|content|contenido|cuerpo|template_body|plantilla_texto|text_preview)$/i;
/** Las llaves donde la lista de flujos dice el id de cada uno. */
const CLAVES_DE_ID = ["flujo_id", "flow_id", "rule_id", "regla_id", "id"] as const;

/** Los ids de los flujos de la respuesta de `reglas_automatizacion` (la primera lista de objetos que traiga un id). */
export function idsDeFlujos(datos: unknown, max = 40): (string | number)[] {
  const lista = primeraListaDeObjetos(datos);
  const ids: (string | number)[] = [];
  for (const o of lista) {
    for (const k of CLAVES_DE_ID) {
      const v = o[k];
      if ((typeof v === "number" && Number.isFinite(v)) || (typeof v === "string" && v.trim())) {
        if (!ids.includes(v)) ids.push(v);
        break;
      }
    }
    if (ids.length >= max) break;
  }
  return ids;
}

function primeraListaDeObjetos(datos: unknown, fondo = 0): Obj[] {
  if (Array.isArray(datos)) return datos.filter(esObjeto);
  if (!esObjeto(datos) || fondo > 3) return [];
  for (const v of Object.values(datos)) {
    const l = primeraListaDeObjetos(v, fondo + 1);
    if (l.length) return l;
  }
  return [];
}

/** Los textos que manda un flujo (de la respuesta de `ver_flujo`): lo que esté en una llave de texto, en cualquier nodo, con al menos tres palabras. */
export function textosDeFlujo(datos: unknown, max = 80): string[] {
  const textos: string[] = [];
  const ver = (v: unknown, fondo: number) => {
    if (textos.length >= max || fondo > 9) return;
    if (Array.isArray(v)) {
      for (const x of v) ver(x, fondo + 1);
      return;
    }
    if (!esObjeto(v)) return;
    for (const [k, x] of Object.entries(v)) {
      if (typeof x === "string") {
        if (CLAVES_DE_TEXTO.test(k) && x.trim().split(/\s+/).length >= 3 && !textos.includes(x)) textos.push(x);
      } else ver(x, fondo + 1);
    }
  };
  ver(datos, 0);
  return textos;
}

/** Los marcadores de lo que el flujo rellena: {{nombre}}, {1}, [[producto]], %nombre%, <nombre>. */
const MARCADOR = /\{\{[^}]*\}\}|\{[^}]*\}|\[\[[^\]]*\]\]|%[a-z_]+%|<[a-z_]+>/gi;
const COMODIN = "\u25CA";

function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(new RegExp(`[^a-z0-9${COMODIN}\\s]`, "g"), " ")
    .replace(/\s+/g, " ")
    .trim();
}

const escapar = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Los textos de los flujos listos para comparar: sin tildes, mayúsculas ni emojis, y lo que el flujo rellena (nombre, producto…) queda como un comodín. Un texto con menos de tres
 * palabras fijas no se usa (un «ok» o un «gracias» valdría para cualquier mensaje).
 */
export function compilarFlujos(textos: readonly string[]): RegExp[] {
  const reg: RegExp[] = [];
  for (const t of textos) {
    const n = normalizar(t.replace(MARCADOR, COMODIN));
    const fijas = n.split(" ").filter((p) => p && !p.includes(COMODIN));
    if (fijas.length < 3) continue;
    const fuente = n.split(COMODIN).map(escapar).join(".+?");
    try {
      reg.push(new RegExp(`^${fuente}$`));
    } catch {
      // Un texto que no se puede comparar se salta.
    }
  }
  return reg;
}

/** ¿El mensaje dice lo mismo que el texto de algún flujo? */
export function esDeUnFlujo(texto: string, flujos: readonly RegExp[]): boolean {
  const n = normalizar(texto);
  return n.length > 0 && flujos.some((r) => r.test(n));
}
