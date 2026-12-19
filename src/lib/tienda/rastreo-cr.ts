// Costa Rica (19 dic 2026, pedido de Hernán): el estado de los envíos de Drop tarda en llegar a iComfly porque cada transportadora lo carga a mano. El sistema lo lee de la página de
// rastreo de la transportadora (Wyn, Moovin, Puerta a Puerta) con la extensión «Ecomfive · Dropi» del Chrome de quien lo pide: Wyn rechaza las consultas que no vienen de un navegador
// y Puerta a Puerta solo arma la respuesta en la página, por eso no lo hace el servidor. Aquí lo puro, con prueba: qué transportadora es, con qué se busca y cómo se entiende lo que
// devuelve cada una (estado, situación y movimientos con su fecha). Nada de datos de contacto del cliente: la extensión ya los quita y aquí no se guardan.

export type EmpresaRastreo = "wyn" | "moovin" | "pap";
export type SituacionRastreo = "entregado" | "devuelto" | "cancelado" | "devolucion" | "novedad" | "reparto" | "transito" | "creado";

// «Devuelto» y «Cancelado» (19 dic 2026) solo se muestran y quedan en el historial: no cierran el pedido (Hernán: «mejor no dejes devuelto como cerrado por ahora»).
// Lo único que cambia la fase sigue siendo «Entregado».

export interface EventoRastreo {
  /** ISO con la hora de Costa Rica, o null si la página no la da. */
  fecha: string | null;
  titulo: string;
  detalle: string | null;
}

export interface Rastreo {
  empresa: EmpresaRastreo;
  guia: string;
  /** Lo que dice la transportadora, en palabras. */
  estado: string;
  situacion: SituacionRastreo;
  /** Del más viejo al más nuevo. */
  eventos: EventoRastreo[];
}

export const NOMBRE_EMPRESA: Record<EmpresaRastreo, string> = { wyn: "Wyn", moovin: "Moovin", pap: "Puerta a Puerta" };

export const TEXTO_SITUACION: Record<SituacionRastreo, string> = {
  entregado: "Entregado",
  devuelto: "Devuelto",
  cancelado: "Cancelado",
  devolucion: "En devolución",
  novedad: "Con novedad",
  reparto: "En reparto",
  transito: "En tránsito",
  creado: "Guía creada",
};

/** La transportadora de un pedido por el nombre que guarda Drop y, si no lo dice («Other»), por la forma de la guía (MLCR… es de Wyn, EPAP… de Puerta a Puerta, solo números de Moovin). */
export function empresaDeEnvio(transportista: string | null | undefined, guia: string | null | undefined): EmpresaRastreo | null {
  const t = (transportista ?? "").toLowerCase();
  if (/wyn/.test(t)) return "wyn";
  if (/moovin|moovi/.test(t)) return "moovin";
  if (/puerta/.test(t)) return "pap";
  const g = (guia ?? "").trim().toUpperCase();
  if (/^MLCR/.test(g)) return "wyn";
  if (/^EPAP/.test(g)) return "pap";
  if (/^\d{5,10}$/.test(g)) return "moovin";
  return null;
}

/** Una guía que se puede mandar a la página de rastreo (letras, números y guiones). */
export function guiaValida(guia: unknown): string | null {
  const g = typeof guia === "string" ? guia.trim().toUpperCase() : "";
  return /^[A-Z0-9-]{4,40}$/.test(g) ? g : null;
}

/** Moovin pide el apellido de quien recibe: la última palabra del nombre (los nombres de Costa Rica llevan dos apellidos y Moovin acepta el primero, que suele ir en medio). */
export function apellidosParaMoovin(nombre: string | null | undefined): string[] {
  const partes = (nombre ?? "")
    .normalize("NFC")
    .replace(/[^\p{L}\s'-]/gu, " ")
    .split(/\s+/)
    .filter((p) => p.length >= 2);
  if (partes.length < 2) return partes.slice(0, 1);
  // Con 3 o más palabras: el primer apellido (la penúltima o la segunda) y el último; con 2, el último.
  const candidatos = partes.length >= 4 ? [partes[partes.length - 2], partes[partes.length - 1], partes[1]] : partes.length === 3 ? [partes[1], partes[2]] : [partes[1]];
  return [...new Set(candidatos)];
}

// ── Lo que devuelve cada página ─────────────────────────────────────────────────────────────────────────────────────

type Obj = Record<string, unknown>;
const esObjeto = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const txt = (v: unknown, max = 200): string | null => {
  const t = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : typeof v === "number" ? String(v) : "";
  return t ? t.slice(0, max) : null;
};
const SIN_TILDES = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Fecha y hora de Costa Rica (UTC−6, sin horario de verano) a ISO. */
function isoCostaRica(dia: string, hora: string | null): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return null;
  const h = hora && /^\d{1,2}:\d{2}$/.test(hora) ? hora.padStart(5, "0") : "12:00";
  return `${dia}T${h}:00-06:00`;
}

/** Un instante (ISO con zona) a la hora de Costa Rica, para que la pantalla muestre la hora de allá. */
function aCostaRica(iso: string): string | null {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return `${new Date(t - 6 * 3_600_000).toISOString().slice(0, 19)}-06:00`;
}

/** La situación por el texto de un estado o un movimiento (en español o los códigos de cada transportadora). */
export function situacionDeTexto(texto: string): SituacionRastreo | null {
  const t = SIN_TILDES(texto).toUpperCase();
  // Primero el final de una devolución («Devolución entregada», «Devuelto al remitente»): lleva «entregad» y no es una entrega al cliente.
  if (/DEVUELT|DEVOLUCION (ENTREGADA|COMPLETADA|FINALIZADA)|(ENTREGAD[OA]|RETORNAD[OA]) AL? (REMITENTE|COMERCIO|ORIGEN|VENDEDOR)|RETURNED|RETURN(ED)?_?(TO_?SENDER|COMPLETE)|RETORNAD/.test(t)) return "devuelto";
  if (/CANCELAD|CANCELL?ED|ANULAD/.test(t)) return "cancelado";
  if (/NO ENTREG|NOT.?DELIVER|FALLID|FAILED|INTENTO|AUSENTE|RECHAZ|NOVEDAD|INCIDEN|EXCEPTION|PROBLEMA|REPROGRAM|DIRECCION INCORRECTA/.test(t)) return /DEVOL|RETURN|RETORN/.test(t) ? "devolucion" : "novedad";
  if (/DEVOL|RETURN|RETORN/.test(t)) return "devolucion";
  if (/ENTREGAD|DELIVERED|DELIVERY_?COMPLETE|COMPLETED/.test(t)) return "entregado";
  if (/REPARTO|ULTIMA MILLA|EN RUTA DE ENTREGA|OUT.?FOR.?DELIVERY|INROUTEDELIVERY|ONDELIVERY|EN CAMINO A TU DIRECCION|EN CAMINO A ENTREGA|EN MANOS DEL CARTERO|SUCURSAL DE ENTREGA|DISTRIBUCION/.test(t)) return "reparto";
  // Lo que todavía no salió (Moovin: «Recolección programada» = INROUTEPICKUP, «Por preparar»): guía creada, no en tránsito.
  if (/INROUTEPICKUP|^PICKUP$|^PREPARE$|POR PREPARAR|RECOLECCION (PROGRAMADA|SOLICITADA)|ORDEN CREADA|ETIQUETA IMPRESA/.test(t)) return "creado";
  if (/TRANSIT|ALMACEN|WAREHOUSE|BODEGA|RECOLECTAD|RETIRADO|PICKED|LLEGADA|CENTRO|SUCURSAL|HUB|EN RUTA|INROUTE|RECIBID|ADMITID/.test(t)) return "transito";
  if (/CREAD|CREATED|ETIQUETA|PREPAR|SOLICITAD|PICKUP|ORDEN|GENERAD/.test(t)) return "creado";
  return null;
}

/** Wyn: la respuesta de su `/api/tracking` (`data`: status, statusStepName, events con date y time de Costa Rica). */
export function leerWyn(guia: string, datos: unknown): Rastreo | null {
  const d = esObjeto(datos) && esObjeto(datos.data) ? datos.data : esObjeto(datos) ? datos : null;
  if (!d) return null;
  const lista = Array.isArray(d.events) ? d.events : [];
  const eventos: EventoRastreo[] = lista
    .filter(esObjeto)
    .map((e) => ({ fecha: isoCostaRica(String(e.date ?? ""), txt(e.time)), titulo: txt(e.status) ?? txt(e.description) ?? "Movimiento", detalle: txt(e.description) }))
    .map((e) => (e.detalle === e.titulo ? { ...e, detalle: null } : e))
    .sort((a, b) => String(a.fecha ?? "").localeCompare(String(b.fecha ?? "")));
  const status = txt(d.status) ?? "";
  const paso = txt(d.statusStepName);
  const ultimo = txt(d.lastEventDescription);
  const situacion = situacionDeTexto(paso ?? "") ?? situacionDeTexto(status) ?? (eventos.length ? situacionDeTexto(`${eventos[eventos.length - 1].titulo} ${eventos[eventos.length - 1].detalle ?? ""}`) : null) ?? "creado";
  return { empresa: "wyn", guia, estado: paso ?? ultimo ?? TEXTO_SITUACION[situacion], situacion, eventos };
}

/** Moovin: lo que devuelve su página de rastreo (`status` y `listStatus` con date ISO, status, title, description). */
export function leerMoovin(guia: string, datos: unknown): Rastreo | null {
  const d = esObjeto(datos) && esObjeto(datos.data) ? datos.data : esObjeto(datos) ? datos : null;
  if (!d || !Array.isArray(d.listStatus)) return null;
  const conCodigo = d.listStatus
    .filter(esObjeto)
    .map((e) => ({ fecha: typeof e.date === "string" ? aCostaRica(e.date) : null, titulo: txt(e.title) ?? txt(e.status) ?? "Movimiento", detalle: txt(e.description), codigo: txt(e.status) ?? "" }))
    .sort((a, b) => String(a.fecha ?? "").localeCompare(String(b.fecha ?? "")));
  const ultimo = conCodigo[conCodigo.length - 1];
  const status = txt(d.status) ?? "";
  const situacion = situacionDeTexto(status) ?? (ultimo ? situacionDeTexto(`${ultimo.codigo} ${ultimo.titulo}`) : null) ?? "creado";
  return { empresa: "moovin", guia, estado: ultimo?.titulo ?? TEXTO_SITUACION[situacion], situacion, eventos: conCodigo.map((e) => ({ fecha: e.fecha, titulo: e.titulo, detalle: e.detalle })) };
}

const MESES: Record<string, string> = { enero: "01", febrero: "02", marzo: "03", abril: "04", mayo: "05", junio: "06", julio: "07", agosto: "08", septiembre: "09", setiembre: "09", octubre: "10", noviembre: "11", diciembre: "12" };

/** «19 de diciembre de 2026 a 8:52 a. m.» → ISO de Costa Rica. */
export function fechaPuertaAPuerta(texto: string): string | null {
  const m = SIN_TILDES(texto.toLowerCase()).match(/(\d{1,2}) de ([a-z]+) de (\d{4})(?:\s+a\s+(\d{1,2}):(\d{2})\s*([ap])\.?\s*m\.?)?/);
  if (!m || !MESES[m[2]]) return null;
  let hora: string | null = null;
  if (m[4]) {
    let h = Number(m[4]) % 12;
    if (m[6] === "p") h += 12;
    hora = `${String(h).padStart(2, "0")}:${m[5]}`;
  }
  return isoCostaRica(`${m[3]}-${MESES[m[2]]}-${m[1].padStart(2, "0")}`, hora);
}

/** Puerta a Puerta: las líneas «Estado - fecha» del historial de su página (la extensión manda las líneas de texto). */
export function leerPuertaAPuerta(guia: string, datos: unknown): Rastreo | null {
  const lineas = esObjeto(datos) && Array.isArray(datos.lineas) ? datos.lineas.filter((l): l is string => typeof l === "string") : [];
  const eventos: EventoRastreo[] = [];
  for (const l of lineas) {
    const i = l.lastIndexOf(" - ");
    if (i <= 0) continue;
    const fecha = fechaPuertaAPuerta(l.slice(i + 3));
    if (!fecha) continue;
    eventos.push({ fecha, titulo: l.slice(0, i).trim().slice(0, 200), detalle: null });
  }
  if (!eventos.length) return null;
  eventos.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  const ultimo = eventos[eventos.length - 1];
  const situacion = situacionDeTexto(ultimo.titulo) ?? "transito";
  return { empresa: "pap", guia, estado: ultimo.titulo, situacion, eventos };
}

export function leerRastreo(empresa: EmpresaRastreo, guia: string, datos: unknown): Rastreo | null {
  return empresa === "wyn" ? leerWyn(guia, datos) : empresa === "moovin" ? leerMoovin(guia, datos) : leerPuertaAPuerta(guia, datos);
}

/** Los movimientos que no estaban la vez anterior (por fecha y título). */
export function eventosNuevos(antes: readonly EventoRastreo[], ahora: readonly EventoRastreo[]): EventoRastreo[] {
  const vistos = new Set(antes.map((e) => `${e.fecha ?? ""}|${e.titulo}`));
  return ahora.filter((e) => !vistos.has(`${e.fecha ?? ""}|${e.titulo}`));
}

/** Los movimientos guardados (jsonb), con tolerancia. */
export function eventosGuardados(v: unknown): EventoRastreo[] {
  if (!Array.isArray(v)) return [];
  return v.filter(esObjeto).map((e) => ({ fecha: txt(e.fecha, 40), titulo: txt(e.titulo) ?? "Movimiento", detalle: txt(e.detalle) }));
}

/** Cuándo volver a intentar un pedido que no se pudo leer: 30 min, 1 h, 2 h… hasta 12 h. */
export function esperaTrasFallo(fallos: number): number {
  return Math.min(12 * 60, 30 * 2 ** Math.max(0, fallos - 1)) * 60_000;
}
