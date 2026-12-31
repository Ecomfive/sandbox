// App del delivery › WhatsApp de contacto por tienda (30 dic 2026, pedido de María José): el botón abre el chat del cliente con el mensaje ya escrito, y
// lo manda el delivery. Nada se envía solo. Cada tienda tiene su plantilla, que se cambia en Envíos Delivery › Cuentas de repartidores; sin plantilla
// propia sale la de siempre. Reglas puras; prueba en `mensajes-contacto.test.ts`.

import { loQueLleva, primerNombre } from "./llamadas";
import { plata } from "./panel-repartidor";

/** Las tiendas del Espacio 1. En otro espacio son las suyas (`listasDelEspacio().tiendas`). */
export const TIENDAS_MENSAJE: readonly string[] = ["Kenku", "Oferfy", "Nuvo", "ClickSi"];
export type PlantillasContacto = Partial<Record<string, string>>;
export const LARGO_PLANTILLA = 600;

/** Dónde se guardan (`ven_config`). */
export const CLAVE_PLANTILLAS = "app_delivery_mensajes";

/** Lo que se cambia solo al abrir el chat. */
export const DATOS_MENSAJE = [
  { marca: "{cliente}", que: "primer nombre del cliente" },
  { marca: "{delivery}", que: "nombre del delivery" },
  { marca: "{tienda}", que: "la tienda" },
  { marca: "{pedido}", que: "número del pedido" },
  { marca: "{producto}", que: "lo que lleva" },
  { marca: "{cobro}", que: "«Son $20.00 al recibir.» o «Ya está pagado.»" },
] as const;

export const PLANTILLA_BASE = "Hola {cliente}, soy {delivery}, el delivery de {tienda}. Hoy le llevo su pedido #{pedido} ({producto}). {cobro} ¿A qué hora le queda bien recibirlo?";

export const tiendaDeMensaje = (tienda: string | null | undefined, tiendas: readonly string[] = TIENDAS_MENSAJE): string | null => tiendas.find((t) => t.toUpperCase() === (tienda ?? "").trim().toUpperCase()) ?? null;

/** Limpia lo que escribió la persona: conserva los saltos de línea, sin espacios de más. */
export const limpiarPlantilla = (v: unknown): string =>
  String(v ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, LARGO_PLANTILLA);

/** Las marcas que no existen («{nombre}»): el cliente las vería tal cual. */
export const marcasDesconocidas = (texto: string): string[] => [...new Set(texto.match(/\{[^{}\n]*\}/g) ?? [])].filter((m) => !DATOS_MENSAJE.some((d) => d.marca === m));

export function leerPlantillas(valor: unknown, tiendas: readonly string[] = TIENDAS_MENSAJE): PlantillasContacto {
  const v = valor && typeof valor === "object" ? (valor as Record<string, unknown>) : {};
  const salida: PlantillasContacto = {};
  for (const t of tiendas) {
    const texto = typeof v[t] === "string" ? limpiarPlantilla(v[t]) : "";
    if (texto) salida[t] = texto;
  }
  return salida;
}

export interface DatosMensaje {
  cliente: string | null | undefined;
  delivery: string;
  tienda: string;
  numero: string;
  lineas: { nombre: string; cantidad: number }[];
  cobrar: number | null;
  /** Pago sin confirmar: no se le dice cuánto paga. */
  sinCobro?: boolean;
}

/** El mensaje listo. Sin nombre del cliente, «Hola {cliente},» queda «Hola,». */
export function mensajeContacto(plantillas: PlantillasContacto, d: DatosMensaje): string {
  const tienda = tiendaDeMensaje(d.tienda, Object.keys(plantillas));
  const datos: Record<string, string> = {
    "{cliente}": primerNombre(d.cliente),
    "{delivery}": d.delivery,
    "{tienda}": d.tienda,
    "{pedido}": d.numero.replace(/^#/, ""),
    "{producto}": loQueLleva(d.lineas),
    "{cobro}": d.sinCobro ? "" : d.cobrar && d.cobrar > 0 ? `Son ${plata(d.cobrar)} al recibir.` : "Ya está pagado.",
  };
  return ((tienda && plantillas[tienda]) || PLANTILLA_BASE)
    .replace(/\{[a-z]+\}/g, (m) => datos[m] ?? m)
    .replace(/[^\S\n]+([,.;:!?])/g, "$1")
    .replace(/[^\S\n]{2,}/g, " ")
    .trim();
}
