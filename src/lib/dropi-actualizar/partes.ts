// «Actualizar Dropi» (pedido de Hernán, 26 oct 2026; migración 0154): qué se trae de Dropi, con qué cuenta y con qué lector de la
// extensión «Ecomfive · Dropi». Un lector corre DENTRO de la pestaña de Dropi (con su sesión, que no sale de ahí), lee y sube
// archivos JSON a direcciones firmadas del sistema; después el servidor procesa cada parte. Primera etapa: Panamá con la cuenta de
// proveedor ECOMFIVE (pedidos, cartera, retiros, stock y ventas). **Costa Rica** (28 oct 2026, pedido de Hernán): lo mismo con la
// cuenta de proveedor de app.dropi.cr; los lectores son los mismos (leen el país del dominio de la pestaña). **México** (30 oct
// 2026, pedido de Hernán): lo mismo con la cuenta de proveedor de app.dropi.mx. El catálogo de México (scraping) no va en el panel.
// **Competencia** (1 dic 2026, pedido de Hernán: el stock de la competencia de Panamá llevaba desde el 7 nov sin leerse): todo el catálogo de Dropi
// de cada país, con la misma sesión de proveedor (Dropi ya no le responde 401), para Análisis de competencia. Se guarda con `guardarCompetencia`.
// Sin base ni red.

/**
 * Quién actualiza Dropi, Drop, Dunamixfy y Droplatam: quien edita Gestión de IDs Dropi (11 dic 2026, Hernán: «que la persona encargada de ese panel se encargue de
 * actualizar el sistema en la mañana… así no tengo que hacerlo yo»; antes, del 26 oct, solo él mientras se probaba). Cada quien, solo las cuentas de sus países
 * (`paisesDropiDe`).
 */
export const puedeActualizarDropi = (u: { modulos: readonly string[]; modulosSoloLectura: readonly string[] }) =>
  u.modulos.includes("publicaciones-dropi") && !u.modulosSoloLectura.includes("publicaciones-dropi");

/** De qué país es cada cuenta: Drop y Dunamixfy son de Costa Rica; Droplatam, de México. */
export const paisDeSitio = (s: Sitio): CodigoPaisDropi => (s === "drop" || s === "duna" ? "cr" : s === "dl" ? "mx" : s);

/** Los países de Dropi que la persona puede actualizar (sus países permitidos; null = todos). */
export const paisesDropiDe = (paisesPermitidos: readonly string[] | null): CodigoPaisDropi[] =>
  (["pa", "cr", "mx"] as const).filter((p) => paisesPermitidos === null || paisesPermitidos.includes(p.toUpperCase()));

export type CodigoPaisDropi = "pa" | "cr" | "mx";

/**
 * Dónde lee un lector: la pestaña de Dropi de un país o, desde el 7 nov 2026 (pedido de Hernán: «el botón de actualizar así como en Panamá» para Costa Rica),
 * la de Drop (app.soydrop.com) con la cuenta de proveedor de Costa Rica.
 */
export type Sitio = CodigoPaisDropi | "drop" | "duna" | "dl";

/** Las cuentas de Dropi: cada país es un dominio distinto (app.dropi.pa, app.dropi.cr, app.dropi.mx), así que las sesiones conviven. Y la de Drop. */
export const CUENTAS: Record<Sitio, { nombre: string; cuenta: string; tipoUsuario: string | null; tienda: string | null; origen: string }> = {
  pa: { nombre: "Panamá", cuenta: "cuenta de proveedor ECOMFIVE", tipoUsuario: "SUPPLIER", tienda: "ECOMFIVE", origen: "https://app.dropi.pa" },
  // La de proveedor de Costa Rica (el nombre de su tienda no se exige: basta que sea de proveedor).
  cr: { nombre: "Costa Rica", cuenta: "cuenta de proveedor", tipoUsuario: "SUPPLIER", tienda: null, origen: "https://app.dropi.cr" },
  // La de proveedor de México (30 oct 2026), como la de Costa Rica.
  mx: { nombre: "México", cuenta: "cuenta de proveedor", tipoUsuario: "SUPPLIER", tienda: null, origen: "https://app.dropi.mx" },
  // Drop no guarda la sesión en la página (va en una cookie que no se puede leer): la extensión ve si «Mis productos» de proveedor abre («VENDOR») o si
  // Drop la manda al catálogo de dropshipper («DROPSHIPPER»). No dice cuándo vence.
  drop: { nombre: "Drop", cuenta: "cuenta de proveedor de Costa Rica", tipoUsuario: "VENDOR", tienda: null, origen: "https://app.soydrop.com" },
  // Dunamixfy (9 nov 2026): la sesión también es una cookie; la extensión pregunta el rol a /api/me («SUPPLIER» = la de proveedor). No dice cuándo vence.
  duna: { nombre: "Dunamixfy", cuenta: "cuenta de proveedor de Costa Rica", tipoUsuario: "SUPPLIER", tienda: null, origen: "https://dunamixfy.cr" },
  // Droplatam (4 dic 2026): la marca blanca de Dropi México (mx.droplatam.com.br), con la cuenta de proveedor ECOMFIVE (otra que la de app.dropi.mx). La sesión es la
  // de Dropi (DROPI_token en la página), así que se ve igual que la de un país de Dropi.
  dl: { nombre: "Droplatam", cuenta: "cuenta de proveedor ECOMFIVE de Droplatam", tipoUsuario: "SUPPLIER", tienda: "ECOMFIVE", origen: "https://mx.droplatam.com.br" },
};

/** Cómo se nombra un sitio en los avisos: «Dropi Costa Rica» o «Drop». */
export const nombreSitio = (s: Sitio) => (s === "drop" || s === "duna" || s === "dl" ? CUENTAS[s].nombre : `Dropi ${CUENTAS[s].nombre}`);
/** La plataforma de un sitio, sin el país: «Dropi», «Drop» o «Dunamixfy». */
export const plataformaDeSitio = (s: Sitio) => (s === "drop" || s === "duna" || s === "dl" ? CUENTAS[s].nombre : "Dropi");

/**
 * «Descubrir proveedores» (Scraping) lee el catálogo de México con una cuenta de **dropshipper** (una de proveedor no ve el catálogo).
 * Es el mismo dominio que la de proveedor, así que en un mismo Chrome está una u otra.
 */
export const CUENTA_CATALOGO_MX = { nombre: "México", cuenta: "cuenta de dropshipper", tipoUsuario: null, tienda: null, origen: "https://app.dropi.mx" };

export type ClaveLector =
  | "proveedor"
  | "ventas"
  | "competencia"
  | "proveedor_cr"
  | "ventas_cr"
  | "competencia_cr"
  | "drop_cr"
  | "dunamixfy_cr"
  | "effi_cr"
  | "proveedor_mx"
  | "ventas_mx"
  | "competencia_mx"
  | "catalogo_mx"
  | "droplatam_mx"
  | "droplatam_ventas_mx"
  | "droplatam_competencia_mx";

/**
 * Los lectores de la extensión (copias de scripts/dropi-diario-navegador.js y scripts/ventas-dropi-navegador.js, que siguen
 * usando las tareas programadas): la función que arranca, la variable de la página donde deja el avance y los archivos que sube.
 * Los de Costa Rica son los mismos archivos corridos en la pestaña de app.dropi.cr.
 */
export const LECTORES: Record<ClaveLector, { pais: CodigoPaisDropi; sitio?: Sitio; archivo: string; funcion: string; estado: string; archivos: string[] }> = {
  proveedor: { pais: "pa", archivo: "lectores/dropi-diario.js", funcion: "dropiDiario", estado: "__dropiDiario", archivos: ["pedidos", "cartera", "retiros", "stock"] },
  ventas: { pais: "pa", archivo: "lectores/ventas-dropi.js", funcion: "ventasDropi", estado: "__ventasDropi", archivos: ["resumen", "movimientos"] },
  // La competencia (1 dic 2026, extensión 0.8.5): todo el catálogo de Dropi del país con la sesión de proveedor.
  competencia: { pais: "pa", archivo: "lectores/competencia.js", funcion: "leerCompetencia", estado: "__competencia", archivos: ["competencia"] },
  competencia_cr: { pais: "cr", archivo: "lectores/competencia.js", funcion: "leerCompetencia", estado: "__competencia", archivos: ["competencia"] },
  competencia_mx: { pais: "mx", archivo: "lectores/competencia.js", funcion: "leerCompetencia", estado: "__competencia", archivos: ["competencia"] },
  proveedor_cr: { pais: "cr", archivo: "lectores/dropi-diario.js", funcion: "dropiDiario", estado: "__dropiDiario", archivos: ["pedidos", "cartera", "retiros", "stock"] },
  ventas_cr: { pais: "cr", archivo: "lectores/ventas-dropi.js", funcion: "ventasDropi", estado: "__ventasDropi", archivos: ["resumen", "movimientos"] },
  // Drop (7 nov 2026): «Mis productos» (precio, stock) y los pedidos (las ventas del cuadro), en la pestaña de app.soydrop.com con la cuenta de proveedor.
  drop_cr: { pais: "cr", sitio: "drop", archivo: "lectores/drop.js", funcion: "leerDropProveedor", estado: "__leerDrop", archivos: ["drop", "dropventas"] },
  // Dunamixfy (9 nov 2026): los productos (precio, stock) y los pedidos (ventas y dropshippers), en la pestaña de dunamixfy.cr con la cuenta de proveedor.
  dunamixfy_cr: { pais: "cr", sitio: "duna", archivo: "lectores/dunamixfy.js", funcion: "leerDunamixfy", estado: "__leerDunamixfy", archivos: ["dunamixfy", "dunamixfyventas"] },
  // Effi (7 nov 2026): no usa la extensión, el servidor lo lee por la API (sin archivo ni pestaña).
  effi_cr: { pais: "cr", archivo: "", funcion: "", estado: "", archivos: [] },
  proveedor_mx: { pais: "mx", archivo: "lectores/dropi-diario.js", funcion: "dropiDiario", estado: "__dropiDiario", archivos: ["pedidos", "cartera", "retiros", "stock"] },
  ventas_mx: { pais: "mx", archivo: "lectores/ventas-dropi.js", funcion: "ventasDropi", estado: "__ventasDropi", archivos: ["resumen", "movimientos"] },
  // «Descubrir proveedores» (Scraping de proveedores): todo el catálogo de México, con la sesión de dropshipper.
  catalogo_mx: { pais: "mx", archivo: "lectores/catalogo.js", funcion: "leerCatalogo", estado: "__catalogo", archivos: ["catalogo"] },
  // Droplatam (4 dic 2026, extensión 0.9.0): los mismos lectores de Dropi (pedidos, cartera, retiros, productos; y el historial de existencias) en la pestaña de
  // mx.droplatam.com.br, con la cuenta de proveedor ECOMFIVE de allá.
  droplatam_mx: { pais: "mx", sitio: "dl", archivo: "lectores/dropi-diario.js", funcion: "dropiDiario", estado: "__dropiDiario", archivos: ["pedidos", "cartera", "retiros", "stock"] },
  droplatam_ventas_mx: { pais: "mx", sitio: "dl", archivo: "lectores/ventas-dropi.js", funcion: "ventasDropi", estado: "__ventasDropi", archivos: ["resumen", "movimientos"] },
  // La competencia de Droplatam (27 dic 2026, extensión 0.16.1): todo su catálogo con la sesión de proveedor de allá (no es el de Dropi México), con tablas propias.
  droplatam_competencia_mx: { pais: "mx", sitio: "dl", archivo: "lectores/competencia.js", funcion: "leerCompetencia", estado: "__competencia", archivos: ["competencia"] },
};

/**
 * Con qué nombre queda en Storage un archivo que sube un lector: los de Panamá como siempre («pedidos») y los de otro país con su
 * código pegado («pedidoscr»), para que una actualización de los dos países no pise un archivo con el otro.
 */
export const archivoSubido = (lector: ClaveLector, archivo: string) =>
  LECTORES[lector].sitio === "dl" ? `${archivo}dl` : LECTORES[lector].pais === "pa" ? archivo : `${archivo}${LECTORES[lector].pais}`;

/** Dónde lee un lector (la pestaña de su país en Dropi, o Drop). */
export const sitioDe = (l: ClaveLector): Sitio => LECTORES[l].sitio ?? LECTORES[l].pais;
/** El lector no usa la extensión: el servidor lee solo (Effi, por su API). */
export const sinExtension = (l: ClaveLector) => !LECTORES[l].archivo;

export type TipoParte =
  | "pedidos"
  | "cartera"
  | "retiros"
  | "stock"
  | "ventas"
  | "competencia"
  | "drop_productos"
  | "drop_ventas"
  | "dunamixfy_productos"
  | "dunamixfy_ventas"
  | "effi"
  | "droplatam_pedidos"
  | "droplatam_cartera"
  | "droplatam_retiros"
  | "droplatam_productos"
  | "droplatam_ventas"
  | "droplatam_competencia";
export type ClaveParte =
  | TipoParte
  | "pedidos_cr"
  | "cartera_cr"
  | "retiros_cr"
  | "stock_cr"
  | "ventas_cr"
  | "competencia_cr"
  | "drop_productos_cr"
  | "drop_ventas_cr"
  | "dunamixfy_productos_cr"
  | "dunamixfy_ventas_cr"
  | "effi_cr"
  | "pedidos_mx"
  | "cartera_mx"
  | "retiros_mx"
  | "stock_mx"
  | "ventas_mx"
  | "competencia_mx"
  | "droplatam_pedidos_mx"
  | "droplatam_cartera_mx"
  | "droplatam_retiros_mx"
  | "droplatam_productos_mx"
  | "droplatam_ventas_mx"
  | "droplatam_competencia_mx";

export interface Parte {
  clave: ClaveParte;
  /** Qué es (lo mismo en cada país): decide cómo se guarda. */
  tipo: TipoParte;
  etiqueta: string;
  pais: CodigoPaisDropi;
  /** Dónde se ve en el sistema. */
  donde: string;
  ruta: string;
  lector: ClaveLector;
}

export const PARTES: Parte[] = [
  { clave: "pedidos", tipo: "pedidos", etiqueta: "Pedidos y estados (30 días)", pais: "pa", donde: "Pedidos Dropi · CRM", ruta: "/pedidos-dropi", lector: "proveedor" },
  { clave: "cartera", tipo: "cartera", etiqueta: "Cartera (7 días)", pais: "pa", donde: "Pedidos Dropi (cartera)", ruta: "/pedidos-dropi", lector: "proveedor" },
  { clave: "retiros", tipo: "retiros", etiqueta: "Retiros y saldo", pais: "pa", donde: "Conciliación de Retiros", ruta: "/retiros", lector: "proveedor" },
  { clave: "stock", tipo: "stock", etiqueta: "Stock por bodega", pais: "pa", donde: "Gestión de IDs Dropi", ruta: "/publicaciones-dropi", lector: "proveedor" },
  { clave: "ventas", tipo: "ventas", etiqueta: "Ventas (historial de existencias)", pais: "pa", donde: "Ventas Proveeduría · Reponer", ruta: "/ventas-dropi", lector: "ventas" },
  { clave: "competencia", tipo: "competencia", etiqueta: "Competencia (catálogo de Dropi)", pais: "pa", donde: "Análisis de competencia", ruta: "/analisis-competencia", lector: "competencia" },
  { clave: "pedidos_cr", tipo: "pedidos", etiqueta: "Pedidos y estados (30 días)", pais: "cr", donde: "Pedidos Dropi · CRM", ruta: "/pedidos-dropi", lector: "proveedor_cr" },
  { clave: "cartera_cr", tipo: "cartera", etiqueta: "Cartera (7 días)", pais: "cr", donde: "Pedidos Dropi (cartera)", ruta: "/pedidos-dropi", lector: "proveedor_cr" },
  { clave: "retiros_cr", tipo: "retiros", etiqueta: "Retiros y saldo", pais: "cr", donde: "Conciliación de Retiros", ruta: "/retiros", lector: "proveedor_cr" },
  { clave: "stock_cr", tipo: "stock", etiqueta: "Stock por bodega", pais: "cr", donde: "Gestión de IDs Dropi", ruta: "/publicaciones-dropi", lector: "proveedor_cr" },
  { clave: "ventas_cr", tipo: "ventas", etiqueta: "Ventas (historial de existencias)", pais: "cr", donde: "Ventas Proveeduría · Reponer", ruta: "/ventas-dropi", lector: "ventas_cr" },
  { clave: "competencia_cr", tipo: "competencia", etiqueta: "Competencia (catálogo de Dropi)", pais: "cr", donde: "Análisis de competencia", ruta: "/analisis-competencia", lector: "competencia_cr" },
  { clave: "drop_productos_cr", tipo: "drop_productos", etiqueta: "Drop: productos, precio y stock", pais: "cr", donde: "Gestión de IDs Drop · Inventario", ruta: "/publicaciones-drop", lector: "drop_cr" },
  { clave: "drop_ventas_cr", tipo: "drop_ventas", etiqueta: "Drop: ventas por día", pais: "cr", donde: "Inventario › Cuadro", ruta: "/inventario/cuadro", lector: "drop_cr" },
  { clave: "dunamixfy_productos_cr", tipo: "dunamixfy_productos", etiqueta: "Dunamixfy: productos, precio y stock", pais: "cr", donde: "Gestión de IDs Dunamixfy · Inventario", ruta: "/publicaciones-dunamixfy", lector: "dunamixfy_cr" },
  { clave: "dunamixfy_ventas_cr", tipo: "dunamixfy_ventas", etiqueta: "Dunamixfy: ventas y dropshippers", pais: "cr", donde: "Ventas Proveeduría · Inventario › Cuadro", ruta: "/inventario/cuadro", lector: "dunamixfy_cr" },
  { clave: "effi_cr", tipo: "effi", etiqueta: "Effi: stock, precios y ventas", pais: "cr", donde: "Gestión de IDs Effi · Competencia · Cuadro", ruta: "/publicaciones-effi", lector: "effi_cr" },
  { clave: "pedidos_mx", tipo: "pedidos", etiqueta: "Pedidos y estados (30 días)", pais: "mx", donde: "Pedidos Dropi · CRM", ruta: "/pedidos-dropi", lector: "proveedor_mx" },
  { clave: "cartera_mx", tipo: "cartera", etiqueta: "Cartera (7 días)", pais: "mx", donde: "Pedidos Dropi (cartera)", ruta: "/pedidos-dropi", lector: "proveedor_mx" },
  { clave: "retiros_mx", tipo: "retiros", etiqueta: "Retiros y saldo", pais: "mx", donde: "Conciliación de Retiros", ruta: "/retiros", lector: "proveedor_mx" },
  { clave: "stock_mx", tipo: "stock", etiqueta: "Stock por bodega", pais: "mx", donde: "Gestión de IDs Dropi", ruta: "/publicaciones-dropi", lector: "proveedor_mx" },
  { clave: "ventas_mx", tipo: "ventas", etiqueta: "Ventas (historial de existencias)", pais: "mx", donde: "Ventas Proveeduría · Reponer", ruta: "/ventas-dropi", lector: "ventas_mx" },
  { clave: "competencia_mx", tipo: "competencia", etiqueta: "Competencia (catálogo de Dropi)", pais: "mx", donde: "Análisis de competencia · Proveedores referentes", ruta: "/analisis-competencia", lector: "competencia_mx" },
  // Droplatam (4 dic 2026): primero los productos (las ventas solo cuentan los de la cuenta), después pedidos, cartera y retiros.
  { clave: "droplatam_productos_mx", tipo: "droplatam_productos", etiqueta: "Droplatam: productos, precio, stock y privatizaciones", pais: "mx", donde: "Gestión de IDs Droplatam · Inventario", ruta: "/publicaciones-droplatam", lector: "droplatam_mx" },
  { clave: "droplatam_pedidos_mx", tipo: "droplatam_pedidos", etiqueta: "Droplatam: pedidos y estados (30 días)", pais: "mx", donde: "CRM", ruta: "/publicaciones-droplatam", lector: "droplatam_mx" },
  { clave: "droplatam_cartera_mx", tipo: "droplatam_cartera", etiqueta: "Droplatam: cartera (7 días)", pais: "mx", donde: "Finanzas", ruta: "/publicaciones-droplatam", lector: "droplatam_mx" },
  { clave: "droplatam_retiros_mx", tipo: "droplatam_retiros", etiqueta: "Droplatam: retiros y saldo", pais: "mx", donde: "Conciliación de Retiros", ruta: "/retiros", lector: "droplatam_mx" },
  { clave: "droplatam_ventas_mx", tipo: "droplatam_ventas", etiqueta: "Droplatam: ventas y dropshippers", pais: "mx", donde: "Gestión de IDs Droplatam · Ventas Proveeduría", ruta: "/publicaciones-droplatam", lector: "droplatam_ventas_mx" },
  { clave: "droplatam_competencia_mx", tipo: "droplatam_competencia", etiqueta: "Droplatam: competencia (catálogo de Droplatam)", pais: "mx", donde: "Análisis de competencia · Se vende en", ruta: "/analisis-competencia", lector: "droplatam_competencia_mx" },
];

/**
 * Si una carga de ventas o de stock salió de una actualización hecha con «Actualizar» (16 dic 2026: Datos decía «Automática» a las 9:53 p. m.
 * y fue María Ángeles): esa parte de una corrida terminó a menos de 10 minutos de la carga. Si no, la carga es de una tarea programada.
 */
export const VENTANA_CARGA_DE_CORRIDA_MS = 10 * 60_000;
export function cargaDeUnaCorrida(fecha: string, clave: ClaveParte, corridas: readonly { partes: Partial<Record<ClaveParte, { fin?: string }>> }[]): boolean {
  const t = Date.parse(fecha);
  if (Number.isNaN(t)) return false;
  return corridas.some((c) => {
    const fin = c.partes[clave]?.fin;
    const f = fin ? Date.parse(fin) : NaN;
    return !Number.isNaN(f) && Math.abs(t - f) <= VENTANA_CARGA_DE_CORRIDA_MS;
  });
}

/**
 * Actualización automática (16 dic 2026, Hernán: «si la sesión está abierta, automatiza la actualización»; extensión 0.10.0). La extensión de quien tenga
 * Dropi Panamá abierto con la sesión de ECOMFIVE (Solmaira, María Ángeles, Hernán…) abre «Actualizar Dropi» en una pestaña de fondo con `?auto=pa` y corre lo
 * mismo que el botón. El servidor decide si toca: de 7 a. m. a 10 p. m. de Panamá y cada 3 horas desde la última de Panamá (a mano o automática), así dos
 * Chrome no la corren dos veces.
 */
export const AUTO_DROPI = { pais: "pa" as CodigoPaisDropi, cadaHoras: 3, desdeHora: 7, hastaHora: 22 };
const HORA_MS = 3_600_000;
/** Margen para que una revisión de la extensión unos minutos antes de cumplirse las 3 horas no la deje para la siguiente vuelta. */
const MARGEN_AUTO_MS = 10 * 60_000;
/** La hora de Panamá (UTC−5 todo el año, sin horario de verano). */
const horaPanama = (t: number) => new Date(t - 5 * HORA_MS).getUTCHours();
/** Las 7:00 de Panamá del día de `t` (en hora de Panamá), como instante. */
const inicioDiaPanama = (t: number) => {
  const d = new Date(t - 5 * HORA_MS);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), AUTO_DROPI.desdeHora) + 5 * HORA_MS;
};

/** Si ya toca la automática y, si no, cuándo es la próxima (ISO). `ultima`: el inicio de la última actualización de Panamá, o null. */
export function tocaAutomatica(ahora: number, ultima: string | null): { toca: boolean; proxima: string } {
  const h = horaPanama(ahora);
  const desdeUltima = ultima ? Date.parse(ultima) + AUTO_DROPI.cadaHoras * HORA_MS : -Infinity;
  const hoy7 = inicioDiaPanama(ahora);
  if (h < AUTO_DROPI.desdeHora) return { toca: false, proxima: new Date(Math.max(hoy7, desdeUltima)).toISOString() };
  if (h >= AUTO_DROPI.hastaHora) return { toca: false, proxima: new Date(Math.max(hoy7 + 24 * HORA_MS, desdeUltima)).toISOString() };
  if (ahora + MARGEN_AUTO_MS >= desdeUltima) return { toca: true, proxima: new Date(ahora + AUTO_DROPI.cadaHoras * HORA_MS).toISOString() };
  return { toca: false, proxima: new Date(desdeUltima).toISOString() };
}

export const esParte = (x: unknown): x is ClaveParte => typeof x === "string" && PARTES.some((p) => p.clave === x);
export const parte = (clave: ClaveParte): Parte => PARTES.find((p) => p.clave === clave)!;

/** Los grupos que se pueden elegir en «Elegir qué actualizar»: cada lector lee varias partes de una vez. */
export const GRUPOS: { lector: ClaveLector; etiqueta: string; detalle: string }[] = [
  { lector: "proveedor", etiqueta: "Pedidos, cartera, retiros y stock", detalle: "Panamá · 2 a 5 minutos" },
  { lector: "ventas", etiqueta: "Ventas", detalle: "Panamá · 3 a 6 minutos" },
  { lector: "competencia", etiqueta: "Competencia", detalle: "Panamá · todo el catálogo de Dropi · menos de 1 minuto" },
  { lector: "proveedor_cr", etiqueta: "Pedidos, cartera, retiros y stock", detalle: "Costa Rica · la primera vez tarda más" },
  { lector: "ventas_cr", etiqueta: "Ventas", detalle: "Costa Rica" },
  { lector: "competencia_cr", etiqueta: "Competencia", detalle: "Costa Rica · todo el catálogo de Dropi" },
  { lector: "drop_cr", etiqueta: "Drop: productos, stock y ventas", detalle: "Costa Rica · cuenta de proveedor de Drop" },
  { lector: "dunamixfy_cr", etiqueta: "Dunamixfy: productos, stock y ventas", detalle: "Costa Rica · cuenta de proveedor de Dunamixfy" },
  { lector: "effi_cr", etiqueta: "Effi: stock, precios y ventas", detalle: "Costa Rica · por la API, sin sesión" },
  { lector: "proveedor_mx", etiqueta: "Pedidos, cartera, retiros y stock", detalle: "México" },
  { lector: "ventas_mx", etiqueta: "Ventas", detalle: "México" },
  { lector: "competencia_mx", etiqueta: "Competencia", detalle: "México · todo el catálogo de Dropi · unos 3 minutos" },
  { lector: "droplatam_mx", etiqueta: "Droplatam: productos, pedidos, cartera y retiros", detalle: "México · cuenta de proveedor de Droplatam" },
  { lector: "droplatam_ventas_mx", etiqueta: "Droplatam: ventas", detalle: "México · historial de existencias de Droplatam" },
  { lector: "droplatam_competencia_mx", etiqueta: "Droplatam: competencia", detalle: "México · todo el catálogo de Droplatam, con su sesión de proveedor" },
];

/** Los lectores de cada país, en el orden en que corren. */
export const LECTORES_PAIS: Record<CodigoPaisDropi, ClaveLector[]> = {
  pa: ["proveedor", "ventas", "competencia"],
  cr: ["proveedor_cr", "ventas_cr", "competencia_cr", "drop_cr", "dunamixfy_cr", "effi_cr"],
  mx: ["proveedor_mx", "ventas_mx", "competencia_mx", "droplatam_mx", "droplatam_ventas_mx", "droplatam_competencia_mx"],
};

/** La versión de la extensión que pide cada lector nuevo (con una anterior, la extensión no lo conoce: se avisa en vez de fallar). */
export const VERSION_LECTOR: Partial<Record<ClaveLector, string>> = { competencia: "0.8.5", competencia_cr: "0.8.5", competencia_mx: "0.8.5", droplatam_mx: "0.9.0", droplatam_ventas_mx: "0.9.0", droplatam_competencia_mx: "0.16.1" };

/** Los lectores que hacen falta para esas partes, en orden (Panamá primero). */
export const lectoresDe = (partes: ClaveParte[]): ClaveLector[] =>
  [...LECTORES_PAIS.pa, ...LECTORES_PAIS.cr, ...LECTORES_PAIS.mx].filter((l) => PARTES.some((p) => p.lector === l && partes.includes(p.clave)));

/**
 * Desde cuándo traer los pedidos y la cartera de un país en su primera lectura y con «Traer historial». Costa Rica: desde el 1 de abril de
 * 2026 (29 oct 2026, Hernán: todo lo que hay en Dropi desde que se empezó; la primera venta fue el 17 de abril). Antes era el 1 de
 * septiembre. México: desde el 1 de julio de 2024 (30 oct 2026, Hernán: «en la primera corrida quiero todo el historial»; su primera venta
 * en el historial de existencias de Dropi es del 4 de julio de 2024). Después, cada actualización trae los días de siempre (30 de pedidos, 7
 * de cartera); los retiros y las ventas siempre llegan completos. Panamá (19 dic 2026, para costear y cerrar septiembre): desde el 1 de
 * septiembre de 2026, solo con «Traer historial completo»: de los pedidos anteriores al 10 sep no se guardó el detalle de sus productos.
 */
export const PRIMERA_LECTURA_DESDE: Partial<Record<CodigoPaisDropi, string>> = { pa: "2026-09-01", cr: "2026-04-01", mx: "2024-07-01" };

/** Hasta cuántos días atrás se le puede pedir a un lector (la extensión acepta lo mismo): México trae desde julio de 2024. */
export const MAX_DIAS_LECTURA = 1000;

/** Cuántos días pedirle al lector la primera vez de un país (`null` = los de siempre). */
export function diasPrimeraLectura(pais: CodigoPaisDropi, hoy = new Date()): { pedidos: number; cartera: number } | null {
  const desde = PRIMERA_LECTURA_DESDE[pais];
  if (!desde) return null;
  const dias = Math.ceil((hoy.getTime() - Date.parse(`${desde}T00:00:00Z`)) / 86400000);
  return dias > 30 ? { pedidos: Math.min(dias, MAX_DIAS_LECTURA), cartera: Math.min(dias, MAX_DIAS_LECTURA) } : null;
}

type SesionVista = { hay: boolean; tipoUsuario: string | null; tienda: string | null; vence: string | null };
type EstadoSesion = "ok" | "sin_sesion" | "otra_cuenta" | "vencida";

/** Si la sesión que ve la extensión en la pestaña de un país es la que hace falta (la de proveedor de «Actualizar datos»). */
export function sesionValida(pais: Sitio, s: SesionVista | null, ahora = Date.now()): EstadoSesion {
  return sesionDeCuenta(CUENTAS[pais], s, ahora);
}

/** La sesión de dropshipper de México que pide «Descubrir proveedores» (`CUENTA_CATALOGO_MX`). */
export const sesionCatalogoMx = (s: SesionVista | null, ahora = Date.now()): EstadoSesion => sesionDeCuenta(CUENTA_CATALOGO_MX, s, ahora);

function sesionDeCuenta(c: { tipoUsuario: string | null; tienda: string | null }, s: SesionVista | null, ahora: number): EstadoSesion {
  if (!s || !s.hay) return "sin_sesion";
  if (c.tipoUsuario ? s.tipoUsuario !== c.tipoUsuario : s.tipoUsuario === "SUPPLIER") return "otra_cuenta";
  if (c.tienda && s.tienda !== c.tienda) return "otra_cuenta";
  if (s.vence && new Date(s.vence).getTime() <= ahora + 60_000) return "vencida";
  return "ok";
}
