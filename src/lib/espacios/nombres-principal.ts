// Las tiendas, la gente y los lugares del Espacio 1 que nombran los textos fijos del programa (la ayuda, los cursos, los avisos de cambios). Un espacio nuevo nace sin
// información del Espacio 1: tampoco debe leer con qué tiendas trabaja ni quién trabaja ahí. Lógica pura: también la usa la prueba de los dos espacios.
// «Dropi», «Droplatam», «Effi» y «Drop» son plataformas de cualquiera y «Ecomfive» es la marca del programa: esas se quedan.
const NOMBRES =
  "Oferta VE|Kenku|Nuvo|Nubo|Ofert?fy|Offerfy|ClickS[iy]|Cobrevida|Calzados O|Oceans|Ortoped\\S*|Amena|Mar[ií]a Jos[eé]|Majo|Alcides|Dinora|Yanixia|Beatriz|Wilmer|Francis|Yiletsi|Jhokser|Hern[aá]n|Jorge|Andreina|Nicole|[ÁA]ngeles|Ricardo|Deimibel|July Calle|An[ií]bal P[eé]rez|Andr[eé]s [ÁA]lvarez|Yoselyn|Gilberto|Chin|Mi Reto Digital|Plaza 100|Oficina Anc[oó]n|Wao Ofertas";

// `\b` no entiende las tildes: los bordes van a mano. Sin borde por «-», «/» y «_», que son direcciones y claves del programa («/compras/tablero-chin»).
const crear = (banderas: string) => new RegExp(`(?<![\\p{L}\\p{N}_/-])(?:${NOMBRES})(?![\\p{L}\\p{N}_-])`, `u${banderas}`);
const UNO = crear("i");

/** Si el texto nombra algo del Espacio 1. */
export const nombraAlPrincipal = (texto: string): boolean => UNO.test(texto);

/** Todas las veces que lo nombra, con dónde (para la prueba). */
export const vecesQueNombra = (texto: string): { nombre: string; donde: number }[] => [...texto.matchAll(crear("gi"))].map((m) => ({ nombre: m[0], donde: m.index }));

/** El texto sin las frases que nombran algo del Espacio 1 (puede quedar vacío). */
export function sinNombresDelPrincipal(texto: string): string {
  if (!nombraAlPrincipal(texto)) return texto;
  return texto
    .split(/(?<=[.!?…]["»)]?)\s+/)
    .filter((frase) => !nombraAlPrincipal(frase))
    .join(" ")
    .trim();
}
