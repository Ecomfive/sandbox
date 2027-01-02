// De qué espacio es la PÁGINA que hace un pedido (2 ene 2027, revisión de seguridad). El espacio elegido vive en una cookie, que es una sola para todo el navegador: con Ecomfive
// abierto en una pestaña, cambiar de espacio en otra hacía que lo guardado en la primera cayera en el segundo. Cada página manda el suyo en una cabecera y, si no es el elegido,
// no se atiende: lo rechazan el middleware (con un mensaje claro) y, contra el espacio real de la persona, `actual.ts`. La cabecera nunca ELIGE el espacio: solo puede frenar.
import { ES_UUID } from "@/lib/espacios/constantes";

export const CABECERA_PAGINA = "x-espacio-pagina";
export const OTRO_ESPACIO = "Esta pestaña es de otro espacio de trabajo: no se guardó nada. Recarga la página para seguir.";

/** La página es de un espacio y el elegido es otro. Sin cabecera (abrir una dirección, una descarga, otra plataforma) no hay nada que comparar. */
export function paginaDeOtroEspacio(dePagina: string | null | undefined, elegido: string | null | undefined): boolean {
  return !!dePagina && !!elegido && dePagina.toLowerCase() !== elegido.toLowerCase();
}

/** Lo que contesta el middleware, o null si sigue. Solo compara con la cookie; sin una cookie válida lo decide `actual.ts`, que sí sabe en qué espacios está la persona. */
export function rechazoPorPestana(cabeceras: Headers, cookie: string | undefined): Response | null {
  if (!cookie || !ES_UUID.test(cookie) || !paginaDeOtroEspacio(cabeceras.get(CABECERA_PAGINA), cookie)) return null;
  // «text/plain» a secas: así Next le pasa el mensaje a la pantalla; y al abrir un enlace, un 409 hace que recargue entera, ya en el espacio de ahora.
  return new Response(OTRO_ESPACIO, { status: 409, headers: { "content-type": "text/plain", "cache-control": "no-store" } });
}

/** Los argumentos de `fetch` con la cabecera puesta, solo si el pedido va a nuestro propio servidor. */
export function conEspacioDePagina(entrada: RequestInfo | URL, init: RequestInit | undefined, espacio: string | null, pagina: string): [RequestInfo | URL, RequestInit | undefined] {
  if (!espacio) return [entrada, init];
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada), pagina);
  if (url.origin !== new URL(pagina).origin) return [entrada, init];
  const cabeceras = new Headers(init?.headers ?? (entrada instanceof Request ? entrada.headers : undefined));
  cabeceras.set(CABECERA_PAGINA, espacio);
  return [entrada, { ...init, headers: cabeceras }];
}

