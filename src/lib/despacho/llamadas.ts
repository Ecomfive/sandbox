import { formatoFecha } from "@/lib/dia-panama";
import { plata } from "./panel-repartidor";

// Panel del repartidor › llamadas al cliente (4 dic 2026, prototipo aprobado: pantallas 7 a 10 de https://claude.ai/artifact/TyFwhvTgvLJjsN6cM5GyEc).
// Hernán: «es importante llamar al cliente porque así sabe o recuerda que pidió algo». El delivery llama con un guion en pantalla y marca qué dijo el
// cliente; con eso la ruta se ordena sola: primero los que lo esperan (por la hora que dieron y juntando la misma zona), luego los que hay que volver a
// llamar y los que todavía no llamó. Aquí solo va la lógica (sin base ni pantalla), para probarla aparte.

export type ResultadoLlamada = "espera" | "no_contesto" | "otro_dia" | "no_pidio";
export type Franja = "manana" | "mediodia" | "tarde" | "hora";

export const RESULTADOS: readonly ResultadoLlamada[] = ["espera", "no_contesto", "otro_dia", "no_pidio"];
/** Las horas de hoy. «En la mañana» y no «Mañana» (31 dic 2026, María José): «Me espera · mañana» se leía como el día siguiente. Para otro día está «Otro día». */
export const FRANJAS: readonly { id: Exclude<Franja, "hora">; texto: string; minutos: number }[] = [
  { id: "manana", texto: "En la mañana", minutos: 9 * 60 },
  { id: "mediodia", texto: "Al mediodía", minutos: 12 * 60 },
  { id: "tarde", texto: "En la tarde", minutos: 15 * 60 },
];

/** Cuánto espera un «No contestó» para volver a salir en la lista de llamadas. */
export const VOLVER_A_LLAMAR_MIN = 30;

/** La última llamada de un pedido en el día (y cuántas van). */
export interface LlamadaPedido {
  resultado: ResultadoLlamada;
  franja: Franja | null;
  hora: string | null;
  /** «No contestó»: cuándo vuelve a salir para llamar (ISO). */
  volverA: string | null;
  /** Cuándo se marcó (ISO). */
  en: string;
  veces: number;
}

export const esResultado = (v: unknown): v is ResultadoLlamada => typeof v === "string" && (RESULTADOS as readonly string[]).includes(v);
export const esFranja = (v: unknown): v is Franja => v === "hora" || FRANJAS.some((f) => f.id === v);
export const esHora = (v: unknown): v is string => typeof v === "string" && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v);

/** La hora de Panamá de un instante, «9:15» o «14:30». */
export function horaPanama(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return formatoFecha(d, "es-PA", { timeZone: "America/Panama", hour: "numeric", minute: "2-digit", hour12: false }).replace(/^0(?=\d:)/, "");
}

const textoFranja = (ll: Pick<LlamadaPedido, "franja" | "hora">) =>
  ll.franja === "hora" && ll.hora ? `a las ${ll.hora}` : (FRANJAS.find((f) => f.id === ll.franja)?.texto.toLowerCase() ?? "");

/** Cómo quedó la llamada, en corto: «Me espera en la tarde», «No contestó · 9:45», «Pide otro día», «No lo pidió». */
export function textoLlamada(ll: LlamadaPedido | null): string {
  if (!ll) return "Falta llamar";
  if (ll.resultado === "espera") return ["Me espera", textoFranja(ll)].filter(Boolean).join(" ");
  if (ll.resultado === "no_contesto") return ll.volverA ? `No contestó · ${horaPanama(ll.volverA)}` : "No contestó";
  if (ll.resultado === "otro_dia") return "Pide otro día";
  return "No lo pidió";
}

/** A qué minuto del día espera el cliente (para ordenar): la franja o la hora exacta; sin dato, al final de los que esperan. */
function minutoEspera(ll: LlamadaPedido): number {
  if (ll.franja === "hora" && ll.hora && esHora(ll.hora)) {
    const [h, m] = ll.hora.split(":").map(Number);
    return h * 60 + m;
  }
  return FRANJAS.find((f) => f.id === ll.franja)?.minutos ?? 24 * 60;
}

export type GrupoRuta = "espera" | "volver" | "sin_llamar" | "fuera";

/** En qué parte de la ruta va un pedido según su última llamada. */
export function grupoRuta(ll: LlamadaPedido | null): GrupoRuta {
  if (!ll) return "sin_llamar";
  if (ll.resultado === "espera") return "espera";
  if (ll.resultado === "no_contesto") return "volver";
  return "fuera";
}

const ORDEN_GRUPO: Record<GrupoRuta, number> = { espera: 0, volver: 1, sin_llamar: 2, fuera: 3 };

const zonaNormal = (t: string | null | undefined) =>
  (t ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * La ruta en orden: primero los que esperan (por la hora que dieron; en la misma franja, los de la misma zona juntos), luego los que no contestaron,
 * los que falta llamar y al final los que pidieron otro día o no lo pidieron. Si no, se respeta el orden en que vienen (el de Envíos Delivery).
 */
export function ordenarRuta<T extends { llamada: LlamadaPedido | null; corregimiento: string | null }>(pedidos: T[]): T[] {
  const primeraVez = new Map<string, number>();
  pedidos.forEach((p, i) => {
    const z = zonaNormal(p.corregimiento);
    if (!primeraVez.has(z)) primeraVez.set(z, i);
  });
  return pedidos
    .map((p, i) => ({ p, i }))
    .sort((a, b) => {
      const ga = grupoRuta(a.p.llamada);
      const gb = grupoRuta(b.p.llamada);
      if (ga !== gb) return ORDEN_GRUPO[ga] - ORDEN_GRUPO[gb];
      if (ga === "espera") {
        const m = minutoEspera(a.p.llamada!) - minutoEspera(b.p.llamada!);
        if (m) return m;
        const z = (primeraVez.get(zonaNormal(a.p.corregimiento)) ?? a.i) - (primeraVez.get(zonaNormal(b.p.corregimiento)) ?? b.i);
        if (z) return z;
      }
      if (ga === "volver") {
        const va = a.p.llamada?.volverA ?? "";
        const vb = b.p.llamada?.volverA ?? "";
        if (va !== vb) return va < vb ? -1 : 1;
      }
      return a.i - b.i;
    })
    .map((x) => x.p);
}

/** A quién llamar ahora: el primero que falta llamar; si ya llamó a todos, el «No contestó» al que ya le toca de nuevo. */
export function siguienteALlamar<T extends { llamada: LlamadaPedido | null }>(pedidos: T[], ahora: Date): T | null {
  const sinLlamar = pedidos.find((p) => !p.llamada);
  if (sinLlamar) return sinLlamar;
  const toca = pedidos
    .filter((p) => p.llamada?.resultado === "no_contesto" && (!p.llamada.volverA || new Date(p.llamada.volverA) <= ahora))
    .sort((a, b) => (a.llamada!.volverA ?? "").localeCompare(b.llamada!.volverA ?? ""));
  return toca[0] ?? null;
}

/** El nombre del producto para decirlo en voz alta: sin la cantidad, sin símbolos ni la frase de venta. «Turkesterone - Cápsulas de…» → «Turkesterone». */
export function productoCorto(nombre: string): string {
  const limpio = nombre
    .replace(/^\s*\d+\s*[×x]\s*/i, "")
    .replace(/[™®©]/g, "")
    .trim();
  const corte = limpio.split(/\s[-–—|]\s|\s*\|\s*|\s*\(|\s*¡|!|,|\s[-–—]\s?/)[0]?.trim() || limpio;
  if (corte.length <= 40) return corte;
  const palabras = corte.slice(0, 41).split(/\s+/);
  palabras.pop();
  return palabras.join(" ") || corte.slice(0, 40);
}

/** El primer nombre del cliente con mayúscula inicial («MARÍA JOSÉ PÉREZ» → «María»). */
export function primerNombre(nombre: string | null | undefined): string {
  const p = (nombre ?? "").trim().split(/\s+/)[0] ?? "";
  return p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : "";
}

/** Lo que lleva, para decirlo: «Turkesterone», «2 Polvo Teeth Restoration», «Cojín Organizador y 2 Fiber Gummies». */
export function loQueLleva(lineas: { nombre: string; cantidad: number }[]): string {
  const partes = lineas.map((l) => `${l.cantidad > 1 ? `${l.cantidad} ` : ""}${productoCorto(l.nombre)}`).filter(Boolean);
  if (!partes.length) return "su pedido";
  if (partes.length === 1) return partes[0];
  return `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`;
}

interface DatosGuion {
  cliente: string | null | undefined;
  delivery: string;
  tienda: string;
  lineas: { nombre: string; cantidad: number }[];
  cobrar: number | null;
}

const cobro = (n: number | null) => (n && n > 0 ? `Son ${plata(n)} al recibir.` : "Ya está pagado.");

/** El guion de la llamada (pantalla 8 del prototipo). */
export function guionLlamada(d: DatosGuion): string {
  const nombre = primerNombre(d.cliente);
  return `Hola${nombre ? `, ${nombre}` : ""}. Le habla ${d.delivery}, el delivery de ${d.tienda}. Hoy le llevo su ${loQueLleva(d.lineas)}. ${cobro(d.cobrar)} ¿A qué hora le queda bien recibirlo?`;
}

/** WhatsApp cuando no contestó: el cliente sabe quién lo llamó y para qué. */
export function mensajeNoContesto(d: DatosGuion & { numero: string }): string {
  const nombre = primerNombre(d.cliente);
  return `Hola${nombre ? ` ${nombre}` : ""}, le escribe ${d.delivery}, el delivery de ${d.tienda}. Hoy le llevo su pedido #${d.numero} (${loQueLleva(d.lineas)}). ${cobro(d.cobrar)} Lo llamé y no pude comunicarme: ¿a qué hora le queda bien recibirlo?`;
}

/** WhatsApp «Voy en camino». */
export function mensajeEnCamino(d: DatosGuion & { numero: string }): string {
  const nombre = primerNombre(d.cliente);
  return `Hola${nombre ? ` ${nombre}` : ""}, soy ${d.delivery}, el delivery de ${d.tienda}. Voy en camino con su pedido #${d.numero}; llego en unos minutos. ${cobro(d.cobrar)}`;
}

export const conTexto = (wa: string, texto: string) => `${wa}?text=${encodeURIComponent(texto)}`;

/** Paradas por enlace de Google Maps: el destino más 9 puntos intermedios. */
export const MAX_PARADAS = 10;

/**
 * La ruta en Google Maps con las paradas en orden (en el celular abre la app de Maps). Solo las que tienen dirección o corregimiento; si son más de
 * diez, van las primeras diez.
 */
export function enlaceRuta(paradas: { direccion: string | null; corregimiento: string | null }[]): { url: string; paradas: number; quedan: number } | null {
  const lugares = paradas.map((p) => [p.direccion, p.corregimiento].map((x) => (x ?? "").trim()).filter(Boolean)).filter((x) => x.length).map((x) => [...x, "Panamá"].join(", "));
  if (!lugares.length) return null;
  const usadas = lugares.slice(0, MAX_PARADAS);
  const destino = usadas[usadas.length - 1];
  const puntos = usadas.slice(0, -1);
  const url = `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${encodeURIComponent(destino)}${puntos.length ? `&waypoints=${encodeURIComponent(puntos.join("|"))}` : ""}`;
  return { url, paradas: usadas.length, quedan: lugares.length - usadas.length };
}
