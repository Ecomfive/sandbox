import { PAIS_DE_DROP } from "@/lib/plataformas";

// Atención al cliente con el «Manual de gestión de pedidos en Shopify — Nueva estructura ATC» (21 nov 2026) y la reunión con Beatriz (23 nov 2026;
// pedido de Hernán, 24 nov: «el trabajo de los asesores se va a llevar desde el sistema para modificar en Shopify»). Las reglas del manual, sin base ni
// Shopify, para que el sistema no deje cometer los errores que cuestan dinero (anular sin motivo, borrar la zona al anular, dos motivos, inventar
// etiquetas, liberar sin confirmar). Con prueba en `gestion-atc.test.ts`.
//
// Un pedido lleva siempre su zona y, solo si se anula, UN motivo. Mientras tenga «por confirmar datos» o «novedad», despacho no lo prepara.

/** Las etiquetas de control del manual (escritas exactamente así en Shopify). */
export const ETIQUETA_POR_CONFIRMAR = "por confirmar datos";
export const ETIQUETA_NOVEDAD = "novedad";
/**
 * «Cancelar pedido» (1 dic 2026, pedido de Jhokser): por ahora solo pone esta etiqueta y el motivo; el pedido **no se cancela en Shopify** (no se podría
 * deshacer). Se revierte quitándolas.
 */
export const ETIQUETA_ANULADO = "ANULADO";
/** Cómo queda confirmado un pedido (3 dic 2026, pedido de Jhokser): todo en mayúscula, distinta de la «Confirmada» que pone el bot de iComfly. */
export const ETIQUETA_CONFIRMADO = "CONFIRMADO";
/** Cómo queda cancelado, escrita como ya la usa cada tienda: Oferfy sin barra; Kenku, Nuvo y las demás con ella. */
export const etiquetaAnulado = (tienda: string | null | undefined) => (/oferfy/i.test(tienda ?? "") ? "ANULADO VERIFICADO" : "ANULADO/VERIFICADO");
export const ETIQUETA_ACREDITADO = "acreditado";
/**
 * Lo pidió Beatriz (28 nov 2026): «Pagado» en Shopify no dice que el dinero esté en el banco. Un pedido que pasa a pagado lleva «no acreditado» hasta que Finanzas lo acredita (entonces se cambia por
 * «acreditado»). Desde el 1 dic 2026 el sistema ya no pasa nada a «Pagado» solo: la etiqueta la pone una asesora al reportar un pago, sin tocar el estado del pago en Shopify.
 */
export const ETIQUETA_NO_ACREDITADO = "no acreditado";

/**
 * Desde cuándo el sistema marca «Entregado» en Shopify solo (pedido de Hernán, 28 nov 2026): cada marca dispara el WhatsApp «Entregado a destino» de
 * iComfly, y a pedidos ya viejos ese mensaje despierta reclamos. Antes de esta fecha no se marca nada solo. Desde el 1 dic 2026, además, solo con el
 * pago confirmado (`cerradoPorFinanzas`): un pedido entregado sin pago confirmado queda solo en el sistema.
 */
export const ENTREGADO_AUTOMATICO_DESDE = "2026-12-01T05:00:00Z";
/** Solo se marcan solas las entregas de los últimos días: una entrega que se registra tarde (SISCORE leído días después) se marca a mano. */
export const DIAS_ENTREGADO_AUTOMATICO = 2;

/** Desde qué momento de entrega se marca «Entregado» solo: los últimos días, nunca antes de `ENTREGADO_AUTOMATICO_DESDE`. */
export function desdeEntregadoAutomatico(ahora: Date): string {
  const hace = new Date(ahora.getTime() - DIAS_ENTREGADO_AUTOMATICO * 86_400_000).toISOString();
  return hace > ENTREGADO_AUTOMATICO_DESDE ? hace : ENTREGADO_AUTOMATICO_DESDE;
}

/** Al confirmar el pago de un pedido ya entregado, hasta cuántos días después de la entrega se marca «Entregado» en Shopify (el mensaje al cliente no sale tarde). */
export const DIAS_ENTREGADO_AL_CONFIRMAR = 7;

/** ¿La entrega es reciente como para marcarla en Shopify al confirmar el pago? Sin fecha de entrega, no. */
export function entregaReciente(entregadaEn: string | null, ahora: Date): boolean {
  const en = Date.parse(entregadaEn ?? "");
  return Number.isFinite(en) && ahora.getTime() - en <= DIAS_ENTREGADO_AL_CONFIRMAR * 86_400_000;
}

/**
 * ¿El «Marcar entregado» de una asesora también se escribe en Shopify? Solo en Costa Rica (29 dic 2026, pedido de Jhokser, mientras se consulta la regla): allá no hay Monday ni Servientrega y la entrega la
 * hace Drop, así que no se espera a un registro de ellos ni al pago. En los demás países sigue valiendo la regla del 1 dic 2026: solo el sistema, hasta que el pago esté confirmado.
 */
export const entregadoManualEscribeEnShopify = (codigoPais: string | null | undefined): boolean => codigoPais === PAIS_DE_DROP;

/** Cómo empieza la línea de una entrega que marcó una persona en el sistema: solo esas se deshacen desde la ficha. */
export const ENTREGA_MANUAL = "Marcado como entregado en el sistema";

/** ¿La entrega del pedido la marcó una persona? Mira el evento más reciente que lo pasó a entregado (los eventos vienen del más nuevo al más viejo). */
export function entregaManual(eventos: readonly { tipo: string; fase_despues: string | null; detalle: string | null }[]): boolean {
  const e = eventos.find((x) => x.tipo === "fase" && x.fase_despues === "entregada");
  return !!e?.detalle?.startsWith(ENTREGA_MANUAL);
}

/** Cómo empieza la línea que deja un pedido en espera por un pago por adelantado sin acreditar (27 dic 2026). */
export const ADELANTADO_EN_ESPERA = "Pagado por adelantado, en espera";

/** Cómo empieza la línea cuando se levantó la espera de Shopify desde el sistema. */
export const ESPERA_LEVANTADA = "Levantó la espera en Shopify";

/** ¿Ya se levantó la espera del pedido en Shopify? Mira los eventos del más nuevo al más viejo. */
export function esperaLevantada(eventos: readonly { tipo: string; detalle: string | null }[]): boolean {
  for (const x of eventos) {
    if (x.tipo === "levantar_espera" || x.detalle?.startsWith(ESPERA_LEVANTADA)) return true;
    if (x.tipo === "novedad" || x.tipo === "deshacer_confirmar") return false;
  }
  return false;
}

/**
 * ¿Ya se levantó la espera en Shopify? Con las notas del pedido (de la más vieja a la más nueva), que es donde queda la línea de cada acción (10 dic 2026,
 * Dalys Navarro: «Espera levantada» se veía al pulsar y desaparecía al recargar, porque la línea es una nota y no un evento). Cuenta «Levantar espera» y
 * «Marcar confirmado» (los dos levantan la espera); una novedad, deshacer la confirmación o cancelar la vuelven a poner en pendiente.
 */
export function esperaLevantadaEnNotas(notas: readonly { texto: string }[]): boolean {
  for (let i = notas.length - 1; i >= 0; i--) {
    const t = notas[i].texto;
    if (t.startsWith(ESPERA_LEVANTADA) || t.startsWith("Confirmado con el cliente")) return true;
    if (t.startsWith(ADELANTADO_EN_ESPERA) || t.startsWith("Novedad:") || t.startsWith("Se deshizo la confirmación") || t.startsWith("Cancelado en Shopify")) return false;
  }
  return false;
}

/**
 * ¿Pago reportado y sin acreditar? Es la etiqueta «no acreditado»: la pone el sistema al pasar a «Pagado» con la prueba de la entrega, o una asesora con
 * «Marcar pagado» (1 dic 2026: la suya no cambia el estado en Shopify).
 */
export const pagoSinAcreditar = (etiquetas: string[]) => etiquetas.some((e) => e.trim().toLowerCase() === ETIQUETA_NO_ACREDITADO);

/** Las etiquetas al marcar pagado: pone «no acreditado» si todavía no está acreditado. */
export function etiquetasAlPagar(etiquetas: string[]): { agregar: string[]; quitar: string[] } {
  const tiene = (x: string) => etiquetas.some((e) => e.trim().toLowerCase() === x);
  return tiene(ETIQUETA_ACREDITADO) || tiene(ETIQUETA_NO_ACREDITADO) ? { agregar: [], quitar: [] } : { agregar: [ETIQUETA_NO_ACREDITADO], quitar: [] };
}

/** Las etiquetas al acreditar: «acreditado» y fuera «no acreditado». */
export function etiquetasAlAcreditar(etiquetas: string[]): { agregar: string[]; quitar: string[] } {
  const tiene = (x: string) => etiquetas.some((e) => e.trim().toLowerCase() === x);
  return { agregar: tiene(ETIQUETA_ACREDITADO) ? [] : [ETIQUETA_ACREDITADO], quitar: etiquetas.filter((e) => e.trim().toLowerCase() === ETIQUETA_NO_ACREDITADO) };
}

/**
 * ¿El pedido está cerrado (acreditado por Finanzas)? Desde el manual ATC, «Pagado» en Shopify no alcanza: lo pone el pago registrado en la entrega. Un
 * pedido con «no acreditado» sigue abierto aunque Shopify diga pagado.
 */
export function cerradoPorFinanzas(etiquetas: string[], estadoPago: string | null): boolean {
  const tiene = (x: string) => etiquetas.some((e) => e.trim().toLowerCase() === x);
  if (tiene(ETIQUETA_ACREDITADO)) return true;
  if (tiene(ETIQUETA_NO_ACREDITADO)) return false;
  return /^paid$/i.test(estadoPago ?? "");
}

/**
 * ¿Ya se puede marcar «Entregado» en Shopify? (26 dic 2026, pedido de Jhokser.) Con el pago confirmado por Finanzas (`cerradoPorFinanzas`) o con un **pago por adelantado**
 * que ya está «Pagado» en Shopify con «no acreditado» (los que se marcaron el 26 dic 2026, antes de que marcarlo dejara de tocar Shopify): lo que faltaba era la entrega.
 */
export function pagoParaEntregar(etiquetas: string[], estadoPago: string | null, pagoAdelantado: boolean): boolean {
  if (cerradoPorFinanzas(etiquetas, estadoPago)) return true;
  return pagoAdelantado && /^paid$/i.test(estadoPago ?? "");
}

/** Las zonas de cada país: Panamá, del manual; Costa Rica, las de Nuvo CR (las mismas de la confirmación con IA). */
export const ZONAS_ATC: Record<string, { etiqueta: string; nombre: string; envio: string }[]> = {
  PA: [
    { etiqueta: "CIUDAD", nombre: "Ciudad", envio: "Reparto local" },
    { etiqueta: "INTERIOR/SERVIENTREGA", nombre: "Interior", envio: "Servientrega (a domicilio o retiro en agencia)" },
  ],
  CR: [
    { etiqueta: "CIUDAD-GAM", nombre: "Ciudad (GAM)", envio: "Reparto local" },
    { etiqueta: "INTERIOR-ZONAS-ALEJADAS", nombre: "Zonas alejadas", envio: "Transportadora" },
  ],
};

export interface MotivoAnulacion {
  etiqueta: string;
  /** Cuándo se usa, en palabras del manual. */
  cuando: string;
  /** El paso del árbol de preguntas del manual: se baja por las preguntas y se detiene en el primer sí. */
  pregunta: string;
  /** Solo la usa supervisión (la coordinadora), no la asesora. */
  supervision?: boolean;
}

/**
 * Los 12 motivos del manual, en el orden del árbol, más MOT-TIENDA-NO-GESTIONA (solo supervisión). Desde el 12 dic 2026 el equipo puede sumar otros
 * (los crea desde la ficha del pedido o los pone en Shopify): ver `motivosCon` en motivos-extra.ts.
 */
export const MOTIVOS_ANULACION: MotivoAnulacion[] = [
  { etiqueta: "MOT-CLIENTE-DUPLICA", pregunta: "¿El pedido ya existe?", cuando: "El cliente lo cargó dos veces" },
  { etiqueta: "MOT-TIENDA-REEMPLAZA", pregunta: "¿El pedido ya existe?", cuando: "Lo reemitimos corregido" },
  { etiqueta: "MOT-TIENDA-SIN-STOCK", pregunta: "¿No había inventario?", cuando: "No había inventario" },
  { etiqueta: "MOT-CLIENTE-BLOQUEADO", pregunta: "¿El cliente está en lista negra?", cuando: "Cliente en lista negra" },
  { etiqueta: "MOT-TRANSP-SIN-COBERTURA", pregunta: "¿El courier salió y no logró entregar?", cuando: "El courier no cubre o no entra a la zona" },
  { etiqueta: "MOT-TRANSP-NO-ENTREGA", pregunta: "¿El courier salió y no logró entregar?", cuando: "El courier no pudo entregar por otra causa (ni siquiera pudo llegar)" },
  { etiqueta: "MOT-CLIENTE-DATOS-ERRADOS", pregunta: "¿El teléfono o la dirección están mal?", cuando: "Teléfono o dirección mal o incompletos (el número no existe)" },
  { etiqueta: "MOT-CLIENTE-NO-CONTESTA", pregunta: "¿Nunca respondió?", cuando: "Nunca respondió" },
  { etiqueta: "MOT-CLIENTE-SIN-DINERO", pregunta: "Habló y dijo que no", cuando: "Lo quiere pero no tiene el efectivo (se reprograma, no se pierde)" },
  { etiqueta: "MOT-CLIENTE-RECHAZA-PRECIO", pregunta: "Habló y dijo que no", cuando: "Está caro o lo vio más barato" },
  { etiqueta: "MOT-CLIENTE-RECHAZA-PRODUCTO", pregunta: "Habló y dijo que no", cuando: "No era el producto que esperaba" },
  { etiqueta: "MOT-CLIENTE-SE-ARREPIENTE", pregunta: "Habló y dijo que no", cuando: "Ya no lo quiere, sin razón (también si el courier llegó y no recibió)" },
  { etiqueta: "MOT-TIENDA-NO-GESTIONA", pregunta: "Supervisión", cuando: "Nadie lo atendió a tiempo", supervision: true },
];

const clave = (t: string) => t.toLocaleLowerCase("es").replace(/\s+/g, " ").trim();
const ES_MOTIVO = /^mot-/i;
const ES_CONFIRMADA = /^confirmad[ao]$/i;
const ZONA_CUALQUIERA = /^(ciudad|interior)([-/].*)?$/i;

/** Las del dinero («acreditado» y «no acreditado») no se quitan al confirmar ni al cancelar: dicen si el pago ya llegó y las lee Finanzas. */
const esDePago = (e: string) => clave(e) === clave(ETIQUETA_ACREDITADO) || clave(e) === clave(ETIQUETA_NO_ACREDITADO);

/**
 * Deja el pedido solo con esas etiquetas (3 dic 2026, pedido de Jhokser): quita todas las demás —las de las apps y las del bot incluidas— y pone las que
 * falten, escritas exactamente así («Confirmado» se cambia por «CONFIRMADO»). Las del dinero se quedan.
 */
export function dejarSolo(actuales: string[], quedan: string[], conservar: (etiqueta: string) => boolean = () => false): { agregar: string[]; quitar: string[] } {
  const exactas = new Set(quedan);
  return {
    agregar: quedan.filter((q) => !actuales.some((e) => e.trim() === q)),
    quitar: actuales.filter((e) => !exactas.has(e.trim()) && !esDePago(e) && !conservar(e)),
  };
}

/**
 * «CONFIRMADO POR LLAMADA» (23 dic 2026, pedido de Jhokser; así se llama en Shopify, comprobado en los pedidos de Oferfy): la etiqueta que las asesoras ponen cuando confirmaron el pedido por teléfono. Si el pedido ya la traía antes de confirmarlo,
 * confirmar no la quita (no se agrega sola). Se reconoce por «confirmado/confirmada» y «llamada» en cualquier orden o forma («CONFIRMADO POR LLAMADA», «Confirmado en llamada»).
 */
export function esConfirmadoEnLlamada(etiqueta: string): boolean {
  const t = etiqueta.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  return /\bconfirmad[oa]\b/.test(t) && /\bllamad/.test(t);
}

/** Finanzas: quien edita Ventas por tienda o la Reportería de pedidos. */
export const MODULOS_FINANZAS = ["ventas-tiendas", "tienda-reporteria-acreditar"];

/**
 * Las que quien no es de Finanzas no cambia a mano (3 dic 2026, pedido de Jhokser: «acreditado» solo lo pone Finanzas): «acreditado» ni se pone ni se
 * quita, y «no acreditado» no se quita de un pedido que Shopify ya da por pagado, porque sin ella el pago cuenta como acreditado, ni de uno pagado por adelantado.
 */
export function etiquetasFijas(finanzas: boolean, estadoPago: string | null, adelantado = false): string[] {
  if (finanzas) return [];
  return [ETIQUETA_ACREDITADO, ...(adelantado || /^paid$/i.test(estadoPago ?? "") ? [ETIQUETA_NO_ACREDITADO] : [])];
}

/** El motivo por el que un cambio a mano no se puede hacer, o null si se puede. */
export function cambioDeDineroBloqueado(agregar: string[], quitar: string[], finanzas: boolean, estadoPago: string | null, adelantado = false): string | null {
  const fijas = new Set(etiquetasFijas(finanzas, estadoPago, adelantado).map(clave));
  if ([...agregar, ...quitar].some((e) => clave(e) === clave(ETIQUETA_ACREDITADO) && fijas.has(clave(e)))) return "«acreditado» solo lo pone o lo quita Finanzas.";
  if (quitar.some((e) => fijas.has(clave(e)))) return adelantado ? "Este pedido está pagado por adelantado: «no acreditado» solo lo quita Conciliación." : "Este pedido ya está pagado en Shopify: «no acreditado» solo lo quita Finanzas.";
  return null;
}

/** Las de la gestión de un país y una tienda: siempre se ofrecen primero al agregar etiquetas a mano. */
export function etiquetasDeGestion(codigoPais: string, tienda: string): string[] {
  return [ETIQUETA_CONFIRMADO, ...(ZONAS_ATC[codigoPais] ?? ZONAS_ATC.PA).map((z) => z.etiqueta), etiquetaAnulado(tienda)];
}

/** Las etiquetas de gestión de antes del manual: en gestión («Pendiente», «Modificar…», «No contesta»…) y de anulación («ANULADO…», «Cancelado»). */
const DEL_SISTEMA_ANTERIOR = /^(pendiente|modificar\b.*|no contesta.*|esperando.*|llamar.*|volver a llamar.*|anulad[oa](?![a-z]).*|cancelad[oa])$/i;

/** Desde cuándo se trabaja con el manual (24 nov 2026, Kenku): lo anulado o entregado antes no tiene motivo MOT-… ni «acreditado». */
export const INICIO_ATC = "2026-11-24T05:00:00Z";

/** La zona del pedido según el manual (la etiqueta tal cual), o null. */
export function zonaAtc(etiquetas: string[]): string | null {
  return etiquetas.find((e) => ZONA_CUALQUIERA.test(e.trim())) ?? null;
}

/** El motivo de anulación del pedido (MOT-…), o null. */
export function motivoAtc(etiquetas: string[]): string | null {
  return etiquetas.find((e) => ES_MOTIVO.test(e.trim())) ?? null;
}

const tiene = (etiquetas: string[], t: string) => etiquetas.some((e) => clave(e) === clave(t));
export const porConfirmar = (etiquetas: string[]) => tiene(etiquetas, ETIQUETA_POR_CONFIRMAR);
export const conNovedad = (etiquetas: string[]) => tiene(etiquetas, ETIQUETA_NOVEDAD);

/**
 * ¿Un pedido nuevo entra «En espera»? (26 nov 2026, manual ATC: «al entrar, el pedido queda En espera y con por confirmar datos».) Sí, si nadie lo
 * gestionó todavía: sin zona, sin motivo de anulación y sin novedad. La «confirmada» que pone el bot no cuenta: la asesora confirma igual.
 */
export const entraEnEspera = (etiquetas: string[]) => !zonaAtc(etiquetas) && !motivoAtc(etiquetas) && !conNovedad(etiquetas);

/** Para reintentar la espera de un pedido que falló al entrar: sin gestionar y sin ninguna confirmación (ni la del bot) ni cancelación. */
export const sigueSinConfirmar = (etiquetas: string[]) => entraEnEspera(etiquetas) && !anuladoPorEtiqueta(etiquetas) && !etiquetas.some((e) => /^(confirmad[ao]|cancelad[oa])$/i.test(e.trim()));

/** Lo mínimo y lo máximo de una dirección que se escribe a mano en la ficha (26 nov 2026). */
export function leerDireccion(direccion: unknown, corregimiento: unknown): { direccion: string; corregimiento: string } | { error: string } {
  const limpiar = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
  const d = limpiar(direccion, 255);
  const c = limpiar(corregimiento, 120);
  if (d.length < 5) return { error: "Escribe la dirección exacta (al menos 5 letras)." };
  return { direccion: d, corregimiento: c };
}

/**
 * ¿La asesora ya confirmó el pedido? Con la zona y sin «por confirmar datos» ni «novedad» (el manual), o con «Confirmada» (como se trabajaba antes del
 * 24 nov 2026, y lo que pone el bot).
 */
export function confirmadoAtc(etiquetas: string[]): boolean {
  if (porConfirmar(etiquetas) || conNovedad(etiquetas)) return false;
  return !!zonaAtc(etiquetas) || etiquetas.some((e) => ES_CONFIRMADA.test(e.trim()));
}

/**
 * ¿Al cambiar las etiquetas a mano hay que levantar también la espera de Shopify? (16 dic 2026: las asesoras de Kenku quitaban «por confirmar datos» y dejaban CONFIRMADO con el editor
 * de etiquetas; el pedido salía «Confirmado» en verde pero seguía «En espera» en Shopify.) Sí cuando el pedido **pasa a** confirmado (antes no lo estaba y ahora sí: zona, sin «por
 * confirmar datos» ni novedad) y no está anulado, entregado ni cancelado. Lo que ya estaba confirmado no se toca: ahí manda «Levantar espera».
 */
export function debeLevantarEsperaAlEtiquetar(antes: string[], despues: string[], estadoEntrega: string | null | undefined): boolean {
  if (estadoEntrega === "entregada" || estadoEntrega === "cancelada") return false;
  if (motivoAtc(despues)) return false;
  return !confirmadoAtc(antes) && confirmadoAtc(despues);
}

/** Lo que se le dice a la asesora cuando el pedido ya está preparado: primero despacho o Servientrega, después ella (17 dic 2026, pedido de Jhokser). */
export const MENSAJE_CANCELAR_PREPARADO =
  "El pedido ya está preparado: avisa primero a despacho o a Servientrega para que lo detengan. Cuando lo confirmen, quita el «Preparado» y después lo cancelas con «Cancelar pedido».";

/**
 * ¿Un cambio de etiquetas a mano **cancela** el pedido sin cancelarlo? (17 dic 2026, Kenku #2813: la asesora puso «ANULADO/VERIFICADO» y el motivo con el editor de etiquetas; el pedido
 * no se canceló en Shopify ni en el sistema, despacho lo preparó y el cliente recibió el correo de envío.) Las etiquetas de anulado y de motivo (`MOT-…`, menos la de supervisión) solo las
 * pone «Cancelar pedido», que además cancela en Shopify y devuelve el stock. Devuelve el aviso en palabras, o null si el cambio es válido (no agrega esas etiquetas, o el pedido ya está
 * cancelado).
 */
export function bloqueoDeCancelarConEtiquetas(agregadas: string[], estadoEntrega: string | null | undefined): string | null {
  if (estadoEntrega === "cancelada") return null;
  const cancela = agregadas.some((e) => {
    const t = e.trim().toUpperCase();
    return /^ANULADO\b/.test(t) || (/^MOT-/.test(t) && t !== "MOT-TIENDA-NO-GESTIONA");
  });
  if (!cancela) return null;
  if (estadoEntrega === "en_transito") return MENSAJE_CANCELAR_PREPARADO;
  return "Las etiquetas de anulado y de motivo no se ponen a mano: para cancelar un pedido usa «Cancelar pedido». Así también se cancela en Shopify y vuelve el stock.";
}

export type AccionAtc = "confirmar" | "novedad" | "anular";

/** Lo que una acción agrega y quita en Shopify (con la zona con que queda el pedido, si aplica), o el error en palabras del manual. */
export type PlanAtc = { agregar: string[]; quitar: string[]; zona?: string } | { error: string };

/**
 * Cada botón de la ficha, como lo pide el manual:
 *  - confirmar: el pedido queda solo con «CONFIRMADO» y la zona elegida (todo lo demás se quita);
 *  - novedad: quita la zona y «por confirmar datos»; pone «novedad» (la espera no se puede volver a poner);
 *  - anular: queda solo con la zona (si no tiene, la elegida), «ANULADO/VERIFICADO» y UN motivo.
 */
export function planAtc(accion: AccionAtc, actuales: string[], datos: { zona?: string | null; motivo?: string | null; codigoPais: string; tienda?: string; supervision?: boolean; motivos?: MotivoAnulacion[] }): PlanAtc {
  const zonas = (ZONAS_ATC[datos.codigoPais] ?? ZONAS_ATC.PA).map((z) => z.etiqueta);
  const zonaActual = zonaAtc(actuales);
  if (accion === "confirmar") {
    const zona = zonas.find((z) => clave(z) === clave(datos.zona ?? ""));
    if (!zona) return { error: "Elige la zona del pedido: sin zona, despacho no lo prepara." };
    if (motivoAtc(actuales)) return { error: "El pedido tiene un motivo de anulación: está anulado." };
    // Una «confirmado en llamada» que el pedido ya traía se conserva (23 dic 2026).
    return { zona, ...dejarSolo(actuales, [ETIQUETA_CONFIRMADO, zona], esConfirmadoEnLlamada) };
  }
  if (accion === "novedad") {
    if (motivoAtc(actuales)) return { error: "El pedido tiene un motivo de anulación: está anulado." };
    // Lo que usaba el equipo antes del manual («Pendiente», «Modificar…», «Cancelado»…) también se quita.
    return { agregar: [ETIQUETA_NOVEDAD], quitar: actuales.filter((e) => DEL_SISTEMA_ANTERIOR.test(e.trim()) || clave(e) === clave(ETIQUETA_POR_CONFIRMAR) || ZONA_CUALQUIERA.test(e.trim()) || ES_CONFIRMADA.test(e.trim())) };
  }
  // Los del manual y, desde el 12 dic 2026, los que el equipo creó o puso en Shopify (`motivosCon`, motivos-extra.ts): el servidor los pasa ya mezclados.
  const motivo = (datos.motivos ?? MOTIVOS_ANULACION).find((m) => clave(m.etiqueta) === clave(datos.motivo ?? ""));
  if (!motivo) return { error: "Elige un motivo: anular sin motivo es una pérdida que nadie puede explicar." };
  if (motivo.supervision && !datos.supervision) return { error: "MOT-TIENDA-NO-GESTIONA solo lo pone la coordinadora." };
  const zona = zonaActual ?? zonas.find((z) => clave(z) === clave(datos.zona ?? ""));
  if (!zona) return { error: "Elige la zona: al anular la zona se deja (sin ella el pedido sale del cálculo de costos y del flete)." };
  return { zona, ...dejarSolo(actuales, [zona.trim(), etiquetaAnulado(datos.tienda), motivo.etiqueta]) };
}

/**
 * «Levantar la espera» (2 dic 2026, pedido de Jhokser: con la IA poniendo la etiqueta de zona, despacho no toma el pedido hasta que una asesora revise que
 * la etiqueta está bien): confirma el pedido **con la zona que ya tiene** y, aparte, se levanta la espera en Shopify. El pedido queda solo con «CONFIRMADO»
 * y su zona (3 dic 2026). Sin zona no hay nada que dar por bueno: ahí se usa «Confirmar» y se elige.
 */
export function planLevantarEspera(actuales: string[], codigoPais: string): { zona: string; agregar: string[]; quitar: string[] } | { error: string } {
  if (anuladoPorEtiqueta(actuales)) return { error: "El pedido está cancelado." };
  if (conNovedad(actuales)) return { error: "El pedido está en novedad: el cliente pidió esperar. Confírmalo con «Marcar confirmado» cuando esté listo." };
  const zona = zonaAtc(actuales);
  if (!zona) return { error: "Todavía no tiene etiqueta de zona (CIUDAD o INTERIOR): usa «Marcar confirmado» y elige la zona." };
  const plan = planAtc("confirmar", actuales, { zona, codigoPais });
  if ("error" in plan) return plan;
  return { zona: plan.zona ?? zona, agregar: plan.agregar, quitar: plan.quitar };
}

/** ¿El pedido está cancelado por etiqueta? «ANULADO» (con o sin la coletilla de antes) o un motivo MOT-…. */
export const anuladoPorEtiqueta = (etiquetas: string[]) => etiquetas.some((e) => ES_MOTIVO.test(e.trim()) || /^anulad[oa](?![a-z])/i.test(e.trim()));

/**
 * Deshacer una cancelación: se quitan «ANULADO» y el motivo, y vuelve lo que aquella acción había quitado (`quitadas`, del historial del pedido). Si no
 * quedó en el historial, el pedido vuelve a «por confirmar datos».
 */
export function planDeshacerAnular(actuales: string[], anterior: { agregadas: string[]; quitadas: string[] } | null): PlanAtc {
  const quitar = actuales.filter((e) => ES_MOTIVO.test(e.trim()) || /^anulad[oa](?![a-z])/i.test(e.trim()) || (anterior?.agregadas ?? []).some((a) => clave(a) === clave(e)));
  if (!actuales.some((e) => ES_MOTIVO.test(e.trim()) || /^anulad[oa](?![a-z])/i.test(e.trim()))) return { error: "El pedido no está cancelado." };
  const vuelven = anterior ? anterior.quitadas.filter((e) => !ES_MOTIVO.test(e.trim()) && !/^anulad[oa](?![a-z])/i.test(e.trim())) : [ETIQUETA_POR_CONFIRMAR];
  return { agregar: vuelven.filter((e) => !tiene(actuales, e)), quitar };
}

/** Deshacer una confirmación: se quita la zona (y «Confirmada») y el pedido vuelve a «por confirmar datos». */
export function planDeshacerConfirmar(actuales: string[]): PlanAtc {
  if (anuladoPorEtiqueta(actuales)) return { error: "El pedido está cancelado." };
  const quitar = actuales.filter((e) => ZONA_CUALQUIERA.test(e.trim()) || ES_CONFIRMADA.test(e.trim()));
  if (!quitar.length) return { error: "El pedido no está confirmado." };
  return { agregar: porConfirmar(actuales) ? [] : [ETIQUETA_POR_CONFIRMAR], quitar };
}

/** La línea de la cronología del pedido (Notas del equipo) que deja cada botón: el manual pide decir siempre por qué. */
export function lineaCronologia(accion: AccionAtc, datos: { zona?: string | null; motivo?: string | null; nota?: string | null }): string {
  const por = datos.nota?.trim() ? ` — ${datos.nota.trim()}` : "";
  if (accion === "confirmar") return `Confirmado con el cliente · zona ${datos.zona}${por}`;
  if (accion === "novedad") return `Novedad: el cliente pidió esperar${por}`;
  return `Cancelado en Shopify · ${datos.motivo}${por}`;
}

// ── Las vistas del manual (en lugar de las pestañas del Sheet) y las que pidieron en la reunión.

export interface PedidoAtc {
  estado: "nuevo" | "confirmado" | "en_camino" | "entregado" | "cancelado" | "devuelto";
  etiquetas?: string[];
  /** ISO de cuando entró el pedido. */
  creado: string;
  /** La guía de SISCORE que no entró sola en Shopify (o cuyo aviso al cliente no salió): el motivo. Sin el campo, nada. */
  guiaSinCargar?: string | null;
  /** La novedad de Servientrega sin gestionar de su guía (1 dic 2026, migración 0382): lo que dice Servientrega. Sin el campo, nada. */
  novedadServientrega?: string | null;
  /** Pagado por adelantado y sin acreditar (27 dic 2026): espera a Conciliación y no se despacha. */
  esperaPago?: boolean;
}

export interface VistaAtc {
  id: string;
  etiqueta: string;
  detalle: string;
  incluye: (p: PedidoAtc, ahora: number) => boolean;
}

const sinGestion = (et: string[]) => !zonaAtc(et) && !motivoAtc(et) && !porConfirmar(et) && !conNovedad(et) && !et.some((e) => ES_CONFIRMADA.test(e.trim()));

export const VISTAS_ATC: VistaAtc[] = [
  { id: "por-confirmar", etiqueta: "Por confirmar", detalle: "con «por confirmar datos» o sin zona: contactar al cliente", incluye: (p) => p.estado === "nuevo" && !conNovedad(p.etiquetas ?? []) },
  {
    id: "48h",
    etiqueta: "Más de 48 h sin confirmar",
    detalle: "llamar o anular",
    incluye: (p, ahora) => p.estado === "nuevo" && !conNovedad(p.etiquetas ?? []) && ahora - new Date(p.creado).getTime() > 48 * 3_600_000,
  },
  { id: "novedades", etiqueta: "Novedades", detalle: "el cliente pidió esperar", incluye: (p) => conNovedad(p.etiquetas ?? []) && !["cancelado", "entregado", "devuelto"].includes(p.estado) },
  { id: "listos", etiqueta: "Listos para despacho", detalle: "con zona y sin preparar", incluye: (p) => p.estado === "confirmado" && !p.esperaPago },
  { id: "adelantados", etiqueta: "Por adelantado, en espera", detalle: "falta que Conciliación vea el dinero en el banco", incluye: (p) => !!p.esperaPago && !["cancelado", "entregado", "devuelto"].includes(p.estado) },
  { id: "en-ruta", etiqueta: "En ruta", detalle: "preparados y sin entregar", incluye: (p) => p.estado === "en_camino" },
  // Estas dos cuentan desde que se trabaja con el manual: lo de antes nunca tuvo «acreditado» ni motivo MOT-….
  {
    id: "sin-pagar",
    etiqueta: "Entregados sin acreditar",
    detalle: "Finanzas: falta «acreditado» (pedidos desde el 24 nov 2026)",
    incluye: (p) => p.estado === "entregado" && p.creado >= INICIO_ATC && !tiene(p.etiquetas ?? [], ETIQUETA_ACREDITADO),
  },
  {
    id: "anulados-sin-motivo",
    etiqueta: "Anulados sin motivo",
    detalle: "falta el motivo o la zona (pedidos desde el 24 nov 2026)",
    incluye: (p) => (p.estado === "cancelado" || p.estado === "devuelto") && p.creado >= INICIO_ATC && (!motivoAtc(p.etiquetas ?? []) || !zonaAtc(p.etiquetas ?? [])),
  },
  {
    id: "novedad-servientrega",
    etiqueta: "Novedad Servientrega",
    detalle: "Servientrega no pudo entregar (teléfono apagado, no hay quien reciba…): hablar con el cliente y marcarla «Ya la gestioné»",
    incluye: (p) => !!p.novedadServientrega && !["cancelado", "entregado", "devuelto"].includes(p.estado),
  },
  { id: "guia-sin-cargar", etiqueta: "Guía sin cargar", detalle: "Servientrega generó la guía y no entró sola en Shopify (o el aviso al cliente no salió): el motivo está en la ficha", incluye: (p) => !!p.guiaSinCargar },
  { id: "sin-etiqueta", etiqueta: "Sin etiqueta", detalle: "ni zona, ni control, ni motivo", incluye: (p) => !["cancelado", "entregado", "devuelto"].includes(p.estado) && sinGestion(p.etiquetas ?? []) },
];

/** La hora actual para las vistas («más de 48 h»): se lee una vez al abrir la lista. */
export const ahoraMs = () => Date.now();

// ── El resto del recorrido (24 nov 2026): guía y rastreo (asesora), entregado (coordinadora o asesora) y acreditado + pagado (Finanzas).

export type PasoAtc = "levantar_espera" | "guia" | "preparado" | "deshacer_preparado" | "entregado" | "deshacer_entregado" | "acreditar" | "reportar_pago" | "deshacer_reportar_pago" | "pago_adelantado" | "deshacer_pago_adelantado" | "deshacer_confirmar" | "deshacer_anular";

/** Las transportadoras de la guía. El manual: Servientrega para INTERIOR; si el enlace público no trae la guía, se registra la página de Servientrega. */
export const TRANSPORTADORAS = [{ nombre: "Servientrega", rastreo: "https://servientrega.com.pa/Tracking/?guia=" }] as const;

/** El enlace público de rastreo de la guía: la página que abre servientrega.com.pa al buscarla en «Rastrea tu envío». */
export function enlaceRastreo(numero: string): string {
  return TRANSPORTADORAS[0].rastreo + encodeURIComponent(numero);
}

/** La guía escrita por la asesora, lista para Shopify, o el error. El enlace se arma solo con el número (nadie lo copia). */
export function leerGuia(datos: { numero?: unknown }): { numero: string; url: string; empresa: string } | { error: string } {
  const numero = String(datos.numero ?? "").replace(/\s+/g, "").trim();
  if (!/^[A-Za-z0-9-]{5,40}$/.test(numero)) return { error: "Escribe el número de guía (sin espacios)." };
  return { numero, url: enlaceRastreo(numero), empresa: TRANSPORTADORAS[0].nombre };
}

/**
 * El WhatsApp con la guía para el cliente que no dejó correo (Shopify no tiene a quién mandar el seguimiento). Va por iComfly, en el número de la tienda.
 * Solo el primer nombre del cliente; el enlace es el de rastreo de Servientrega.
 */
export function mensajeGuiaWhatsapp(d: { cliente?: string | null; pedido: string; tienda: string; guia: string; url: string }): string {
  const nombre = primerNombre(d.cliente);
  const saludo = nombre ? `Hola ${nombre}` : "Hola";
  const pedido = d.pedido.replace(/^#/, "").trim();
  return `${saludo} 👋 Tu pedido #${pedido} de ${d.tienda} ya va en camino con Servientrega.\nNúmero de guía: ${d.guia}\nPuedes seguirlo aquí: ${d.url}`;
}

/**
 * Las plantillas aprobadas de la tienda para la guía (Kenku, en iComfly; validadas el 24 nov 2026). Sirven fuera de las 24 h, cuando WhatsApp no deja
 * mandar texto libre. Contra entrega: guia_transporte_utilidad_ ({{1}} guía, {{2}} nombre, {{3}} productos, {{4}} valor a pagar, {{5}} transportadora).
 * Ya pagado: guia_transporte_pago_directo ({{1}} nombre, {{2}} guía, {{3}} productos, {{4}} transportadora). Ninguna trae el enlace: va junto a la
 * transportadora.
 */
export const PLANTILLAS_GUIA = { contraEntrega: "guia_transporte_utilidad_", pagado: "guia_transporte_pago_directo" } as const;

/** La plantilla de la guía y sus valores, en orden. Sin texto vacío (WhatsApp rechaza variables vacías). */
export function plantillaGuia(d: {
  pagado: boolean;
  cliente?: string | null;
  guia: string;
  url: string;
  productos: { producto: string | null; cantidad: number | null }[];
  total: number | null;
}): { nombre: string; valores: string[] } {
  const nombre = primerNombre(d.cliente) || "cliente";
  const lista = d.productos.filter((p) => p.producto?.trim()).map((p) => `${Math.max(1, Math.round(Number(p.cantidad) || 1))}x ${p.producto!.trim()}`);
  const productos = (lista.length > 3 ? [...lista.slice(0, 3), `y ${lista.length - 3} más`] : lista).join(", ").slice(0, 300) || "pedido";
  const transportadora = `Servientrega. Síguelo aquí: ${d.url}`;
  if (d.pagado) return { nombre: PLANTILLAS_GUIA.pagado, valores: [nombre, d.guia, productos, transportadora] };
  const valor = d.total != null && Number.isFinite(Number(d.total)) ? `$${Number(d.total).toFixed(2)}` : "el valor de tu pedido";
  return { nombre: PLANTILLAS_GUIA.contraEntrega, valores: [d.guia, nombre, productos, valor, transportadora] };
}

function primerNombre(cliente: string | null | undefined): string {
  const n = (cliente ?? "").trim().split(/\s+/)[0] ?? "";
  return /^[\p{L}'-]{2,30}$/u.test(n) ? `${n[0].toLocaleUpperCase("es")}${n.slice(1).toLocaleLowerCase("es")}` : "";
}

/**
 * La línea de la cronología cuando las etiquetas se pusieron pero Shopify **no** levantó la espera (16 dic 2026: antes se anotaba «Levantó la espera…» igual y el botón salía
 * en verde aunque el pedido siguiera «En espera»). No empieza como las que cuentan por espera levantada, así el botón sigue pidiendo levantarla.
 */
export function lineaSinEsperaLevantada(lineaBase: string, motivo: string): string {
  return `Etiquetas puestas, pero Shopify NO levantó la espera: ${motivo.trim().replace(/\.$/, "")}. (${lineaBase})`;
}

/** La línea de la cronología de cada paso. */
export function lineaPaso(paso: PasoAtc, datos: { guia?: string; nota?: string | null; aviso?: string | null; zona?: string | null; sinPagado?: boolean }): string {
  const por = datos.nota?.trim() ? ` — ${datos.nota.trim()}` : "";
  if (paso === "levantar_espera") return `Levantó la espera en Shopify: revisó que la zona${datos.zona ? ` (${datos.zona})` : ""} está bien y despacho ya puede prepararlo${por}`;
  if (paso === "guia") return `Guía cargada en Shopify: ${datos.guia} (Servientrega), ${datos.aviso ?? "con correo de seguimiento al cliente"}${por}`;
  if (paso === "reportar_pago") return `Pago reportado por atención al cliente (excepción): queda «no acreditado» (en Shopify el pago no cambia) hasta que Finanzas lo confirme${por}`;
  if (paso === "deshacer_reportar_pago") return `Se quitó el pago reportado («no acreditado»)${por}`;
  if (paso === "pago_adelantado") return `${ADELANTADO_EN_ESPERA}: con comprobante y «no acreditado». Despacho no lo prepara hasta que Conciliación vea el dinero en el banco${por}`;
  if (paso === "deshacer_pago_adelantado") return `Se quitó «Pagado por adelantado»: el pedido se vuelve a cobrar al entregar${por}`;
  if (paso === "preparado") return `Marcado como preparado en Shopify${por}`;
  if (paso === "deshacer_preparado") return `Se quitó el «Preparado» en Shopify${por}`;
  if (paso === "deshacer_confirmar") return `Se deshizo la confirmación: vuelve a «por confirmar datos»${por}`;
  if (paso === "deshacer_anular") return `Se deshizo la cancelación${por}`;
  if (paso === "entregado") return `${ENTREGA_MANUAL}${por}`;
  if (paso === "deshacer_entregado") return `Se quitó el «Entregado»${por}`;
  if (datos.sinPagado) return `Finanzas confirmó el pago: queda «acreditado» en Shopify; el «Pagado» se marca en Cobros de tiendas${por}`;
  return `Finanzas confirmó el pago: marcado como pagado («acreditado») en Shopify${por}`;
}

/** Las metas del puesto (base de la bonificación mensual), del manual. */
export const METAS_PUESTO = [
  { id: "confirmacion", nombre: "Tasa de confirmación efectiva", meta: 85, unidad: "%" },
  { id: "entrega", nombre: "Tasa de entrega efectiva", meta: 70, unidad: "%" },
  { id: "ticket", nombre: "Ticket promedio", meta: 40, unidad: "USD" },
  { id: "unidades", nombre: "Unidades por pedido", meta: 2, unidad: "u." },
] as const;

/** Cada meta con su valor del periodo y si se cumple (null = sin datos). */
export function cumplimientoMetas(v: { confirmacion: number | null; entrega: number | null; ticket: number | null; unidades: number | null }) {
  return METAS_PUESTO.map((m) => {
    const valor = v[m.id];
    return { ...m, valor, cumple: valor === null ? null : valor >= m.meta };
  });
}

// ── Las guías de SISCORE entran solas en Shopify (24 nov 2026, pedido de Hernán): lo que no entra va a «Guía sin cargar» para una asesora.

/** Solo las guías emitidas desde este día: las de antes son de pedidos que ya salieron (o se entregaron) sin este paso. */
export const INICIO_GUIAS_SOLAS = "2026-11-24";

/** Desde qué emisión se buscan guías por cargar: los últimos 10 días (lo de antes ya no se reintenta), nunca antes del inicio. */
export function desdeGuiasSolas(hoy: string): string {
  const d = new Date(`${hoy}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 10);
  const hace10 = d.toISOString().slice(0, 10);
  return hace10 > INICIO_GUIAS_SOLAS ? hace10 : INICIO_GUIAS_SOLAS;
}

export const MOTIVOS_GUIA_SIN_CARGAR = {
  noPreparado: "no está preparado en Shopify: despacho lo prepara y la guía entra sola en la próxima lectura de SISCORE (o con «Cargar guía»)",
  anuladoShopify: "el pedido está anulado en Shopify y Servientrega generó la guía: revisar con despacho",
  anuladoSistema: "el pedido está anulado y Servientrega generó la guía: revisar con despacho",
  entregadaSinPreparar: "Servientrega ya lo entregó, pero el pedido no está preparado en Shopify: prepararlo en Shopify (la guía y «Entregado» entran solos después)",
} as const;

/**
 * Lo que se sabe sin preguntarle a Shopify: si el pedido está anulado (a «Guía sin cargar») o si ya tiene esa misma guía (no se toca). null = hay que
 * cargarla.
 */
export function guiaSolaSinShopify(o: { etiquetas: string[]; estadoEntrega: string | null; guia: string | null }, guia: string): { estado: "ya_tenia" | "pendiente"; motivo: string | null } | null {
  if (o.estadoEntrega === "cancelada" || o.etiquetas.some((e) => /^mot-/i.test(e.trim()))) return { estado: "pendiente", motivo: MOTIVOS_GUIA_SIN_CARGAR.anuladoSistema };
  if ((o.guia ?? "").trim() === guia) return { estado: "ya_tenia", motivo: null };
  return null;
}

/**
 * iComfly frena los mensajes seguidos («Vas muy rápido… Espera ~7s antes del siguiente mensaje»): cuántos milisegundos esperar antes de reintentar, o
 * null si el error es otro. Con las guías solas (24 nov 2026) salieron 3 avisos de Oferfy sin enviar por esto.
 */
export function esperaDeIcomfly(error: string | null | undefined): number | null {
  const e = error ?? "";
  if (!/muy r[aá]pido|l[ií]mite de seguridad/i.test(e)) return null;
  const s = Number(e.match(/espera\s*~?\s*(\d+)\s*s/i)?.[1] ?? 8);
  return (Math.min(Math.max(s, 1), 30) + 1) * 1000;
}
