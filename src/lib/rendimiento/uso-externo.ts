// Lo que manda la extensión «Ecomfive · Uso» (migración 0240): en qué plataforma estaba la persona y en qué sección. La extensión ya limpia la sección; aquí se
// revisa de nuevo porque la ruta es pública para quien tenga sesión. Nunca entra un número, un id ni el nombre de una tienda. Sin base ni React, con prueba.

export const PLATAFORMAS_EXTERNAS = [
  { id: "dropi", etiqueta: "Dropi" },
  { id: "effi", etiqueta: "Effi" },
  { id: "drop", etiqueta: "Drop" },
  { id: "shopify", etiqueta: "Shopify" },
  { id: "icomfly", etiqueta: "iComfly" },
  { id: "siscore", etiqueta: "Servientrega" },
] as const;

export type PlataformaExterna = (typeof PLATAFORMAS_EXTERNAS)[number]["id"];

/**
 * iComfly (2 ene 2027, pedido de Jhokser: las asesoras contestan chats directo en iComfly y ese tiempo no se veía en Rendimiento ni en la Jornada). Sus minutos **no** van a
 * `uso_externo_minutos` (su check solo admite las cuatro plataformas de antes y esa tabla no entra en las cuentas de Rendimiento ni de la Jornada): se guardan junto a los
 * del sistema, en `actividad_minutos`, con esta ruta, así que el tiempo total, las horas extra y los ratos de la Jornada los cuentan sin tocar sus cuentas, y el nombre de la
 * ruta los muestra aparte como «iComfly».
 */
export const RUTA_ICOMFLY = "/externo/icomfly";
/** Servientrega (2 ene 2027, pedido de Jhokser): el tiempo en SISCORE y en servientrega.com.pa, sobre todo de quien coordina la logística (devoluciones y otras cosas que el sistema aún no contempla). Igual que iComfly. */
export const RUTA_SISCORE = "/externo/siscore";
const RUTAS_EN_ACTIVIDAD = { icomfly: RUTA_ICOMFLY, siscore: RUTA_SISCORE } as const;
export type PlataformaEnActividad = keyof typeof RUTAS_EN_ACTIVIDAD;
export const enActividadDelSistema = (p: PlataformaExterna): p is PlataformaEnActividad => p in RUTAS_EN_ACTIVIDAD;
/** La ruta con que se guardan los minutos de una plataforma que va con los del sistema. */
export const rutaExterna = (p: PlataformaEnActividad) => RUTAS_EN_ACTIVIDAD[p];
/** De qué plataforma externa es una ruta de `actividad_minutos`; null si es una página del sistema. */
export function plataformaDeRutaExterna(ruta: string): PlataformaEnActividad | null {
  return (Object.keys(RUTAS_EN_ACTIVIDAD) as PlataformaEnActividad[]).find((p) => RUTAS_EN_ACTIVIDAD[p] === ruta) ?? null;
}
export const esMinutoExterno = (ruta: string) => plataformaDeRutaExterna(ruta) !== null;

/**
 * Los segundos desde el último uso que se anotan en un minuto de la extensión: ella solo sabe si hubo uso en el último minuto y cuarto (el mismo umbral del uso «estricto»,
 * `USO_ESTRICTO_SEG` de `latido.ts`) o, si no, dentro de los cinco minutos con que decide que la persona está activa. Es una aproximación, no la medida exacta del sistema.
 */
export const usoHaceSegDeExtension = (estricto: boolean) => (estricto ? 60 : 150);

/**
 * La versión de la extensión «Ecomfive · Uso» que hoy tiene que tener todo el que trabaja chats (es la del manifiesto: una prueba lo exige). Quien no la tenga ve la franja roja
 * `AvisoExtensionUso` hasta que la extensión avise su versión nueva. Al cambiar algo de la extensión: subir el manifiesto, esta constante y volver a armar el .zip.
 */
export const VERSION_EXTENSION_USO = "0.3.0";

/** Si la versión que avisó la extensión es la de ahora o una más nueva. `null` (nunca avisó) no lo es. */
export function versionAlDia(version: string | null, requerida: string = VERSION_EXTENSION_USO): boolean {
  if (!version || !/^[0-9.]{1,20}$/.test(version)) return false;
  const a = version.split(".").map(Number);
  const b = requerida.split(".").map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return true;
}

export const esPlataformaExterna = (v: unknown): v is PlataformaExterna => PLATAFORMAS_EXTERNAS.some((p) => p.id === v);

const PARTE = /^[a-z_-]{1,30}$/;

/** La sección, solo con palabras: lo que traiga un número o caracteres raros se descarta, y como mucho dos partes. */
export function limpiarSeccion(v: unknown): string {
  if (typeof v !== "string") return "";
  return v
    .toLowerCase()
    .split("/")
    .filter((p) => PARTE.test(p))
    .slice(0, 2)
    .join("/");
}

export type LatidoExterno = { tipo: "minuto"; plataforma: PlataformaExterna; seccion: string; estricto: boolean; version: string | null } | { tipo: "senal"; version: string | null };

/** Lo que llegó a la ruta, ya revisado. `null` si no sirve. */
export function revisarLatidoExterno(cuerpo: unknown): LatidoExterno | null {
  if (typeof cuerpo !== "object" || cuerpo === null) return null;
  const c = cuerpo as Record<string, unknown>;
  const version = typeof c.version === "string" && /^[0-9.]{1,20}$/.test(c.version) ? c.version : null;
  if (c.plataforma === undefined || c.plataforma === null) return { tipo: "senal", version };
  if (!esPlataformaExterna(c.plataforma)) return null;
  return { tipo: "minuto", plataforma: c.plataforma, seccion: limpiarSeccion(c.seccion), estricto: c.estricto === true, version };
}
