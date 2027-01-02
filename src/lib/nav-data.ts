import { GESTION_IDS, gestionesDePais, type PlataformaId } from "./plataformas";

/** Los tres frentes del negocio: cada área del menú se reparte entre ellos. */
export type FrenteId = "proveeduria" | "tienda" | "fulfillment";

export const FRENTES: { id: FrenteId; titulo: string }[] = [
  { id: "proveeduria", titulo: "Proveeduría" },
  { id: "tienda", titulo: "Gestión de tienda" },
  { id: "fulfillment", titulo: "Fulfillment" },
];

export interface NavItem {
  label: string;
  href?: string;
  /** Otras rutas que también son esta página (la entrada única de «Gestión de IDs» cubre las tres plataformas): el menú la marca activa en cualquiera de ellas. */
  rutas?: string[];
  /** Solo se ofrece cuando la plataforma Dropi tiene datos en el país elegido. */
  dropi?: boolean;
  /** Países donde esta página **no** se ofrece (16 dic 2026: Envíos Delivery es de Panamá y confundía a quien cambiaba a Costa Rica, donde el despacho es Drop). */
  sinPaises?: string[];
  /** El frente al que pertenece. Sin frente la página va «afuera» de los tres (es de toda la empresa). */
  frente?: FrenteId;
  /** Cómo se ve el nombre en el menú lateral cuando no cabe en una línea: cada texto va en su propia línea. El nombre completo
   * (`label`) sigue en las migas, el buscador y los favoritos. */
  lineasMenu?: [string, string];
  /** Un grupo con título dentro del frente (Testing Lab: Fuentes, Selección, Producción, Resultados) o, en un área sin
   * frentes, dentro del área (Finanzas: Dirección, Tesorería…). Los grupos salen en el orden en que aparecen sus páginas;
   * las páginas sin grupo van primero, sin título. */
  grupo?: string;
}

/** Un área del menú (un botón del riel) con las páginas que se abren desde ella. */
export interface NavSection {
  title: string;
  /** El título del panel, si es más descriptivo que el del riel («Marketing y ventas» para «Marketing»). */
  panel?: string;
  /** El panel muestra los tres frentes (Proveeduría, Gestión de tienda y Fulfillment); el que no tiene páginas dice «Próximamente». */
  frentes?: boolean;
  /** Solo estos frentes, en vez de los tres (Testing Lab es solo de Proveeduría). */
  soloFrentes?: FrenteId[];
  /** Se queda en el riel aunque todavía no tenga páginas (Marketing): sus frentes dicen «Próximamente». */
  mostrarVacia?: boolean;
  /** No sale en el riel ni en el panel (tiene su propio acceso, como «Avisos»), pero cuenta para migas, buscador y favoritos. */
  oculta?: boolean;
  items: NavItem[];
}

/**
 * Las áreas del menú, agrupadas por el trabajo que se hace en ellas (y no por la plataforma de donde vienen los datos:
 * el país y la plataforma son el contexto de la barra de arriba). Cada área se reparte en tres frentes: Proveeduría (lo
 * de Ecomfive hoy), Gestión de tienda (Mi Reto Digital, cuando se importe) y Fulfillment. Una página con `dropi` solo
 * aparece si Dropi tiene datos en el país elegido, igual que antes con el grupo «Dropi».
 *
 * Bodegas, ubicaciones, inventario y producto (catálogo y fichas) son de **Fulfillment**: el producto entra por el WMS y sale
 * o bien por Proveeduría (dropshippers) o bien por Fulfillment hacia tiendas, sean de un tercero a quien solo se le presta el
 * servicio (Clicksy) o propias (Kenku, Nuvo, Wao Ofertas y Ofertfy). Están en Operación y no en Marketing: aquí los productos
 * se importan y se compran (bajo dropshipping, en cambio, el catálogo sí es parte de vender).
 */
const AREAS: NavSection[] = [
  {
    title: "Desempeño",
    frentes: true,
    items: [
      { label: "Hoy", href: "/", frente: "proveeduria" },
      { label: "Proveeduría", href: "/ventas-dropi", frente: "proveeduria" },
      { label: "Dashboard de tienda", href: "/tienda-dashboard", frente: "tienda" },
    ],
  },
  // El recorrido de un producto antes de comprarse, en orden: de dónde sale (Fuentes), qué se elige (Selección), cómo se
  // prepara su oferta (Producción) y cómo le fue (Resultados). Solo es de Proveeduría.
  {
    title: "Testing Lab",
    frentes: true,
    soloFrentes: ["proveeduria"],
    items: [
      { label: "Drop Killer", href: "/drop-killer", frente: "proveeduria", grupo: "Fuentes" },
      { label: "Tu Winner", href: "/tu-winner", frente: "proveeduria", grupo: "Fuentes" },
      { label: "Scraping de proveedores", href: "/scraping-proveedores", frente: "proveeduria", grupo: "Fuentes" },
      { label: "Instagram", href: "/instagram", frente: "proveeduria", grupo: "Fuentes" },
      { label: "Sugerencias de clientes", href: "/sugerencias-clientes", frente: "proveeduria", grupo: "Fuentes" },
      { label: "Selección de productos", href: "/seleccion-productos", frente: "proveeduria", grupo: "Selección" },
      { label: "Creación de ofertas", href: "/creacion-ofertas", frente: "proveeduria", grupo: "Producción" },
      { label: "Generador de landings", href: "/generador-landings", frente: "proveeduria", grupo: "Producción" },
      { label: "Test productos", href: "/productos-test", frente: "proveeduria", grupo: "Resultados" },
      { label: "Filtro de productos", href: "/filtro-productos", frente: "proveeduria", grupo: "Resultados" },
    ],
  },
  // Marketing: lo que se hace en las cuentas publicitarias de Meta (las de las tiendas) y los videos que se montan ahí. El Generador de videos pasó de Testing
  // Lab a Marketing el 28 dic 2026 (Hernán): los tests siguen con los videos de TikTok y Ads Library.
  {
    title: "Marketing",
    panel: "Marketing y ventas",
    frentes: true,
    mostrarVacia: true,
    items: [
      { label: "Anuncios Meta", href: "/anuncios-meta", frente: "tienda" },
      { label: "Generador de videos", href: "/generador-videos", frente: "tienda" },
    ],
  },
  {
    title: "Clientes",
    frentes: true,
    items: [
      { label: "CRM Dropshippers", href: "/crm-dropshippers", dropi: true, frente: "proveeduria" },
      { label: "Bandeja de WhatsApp", href: "/crm-dropshippers/bandeja", frente: "proveeduria" },
    ],
  },
  {
    title: "Investigación",
    frentes: true,
    items: [
      { label: "Inteligencia competitiva", href: "/inteligencia-competitiva", dropi: true, frente: "proveeduria" },
      { label: "Análisis de competencia", href: "/analisis-competencia", frente: "proveeduria" },
    ],
  },
  {
    title: "Operación",
    panel: "Operaciones",
    // 22 dic 2026 (pedido del equipo): el menú de Operación se reparte en cinco grupos por el trabajo que se hace, en vez de los tres frentes
    // (Fulfillment juntaba compras, bodega y productos; Gestión de tienda, pedidos, reportería e inventario). Las páginas conservan su `frente`
    // (lo usan otras reglas), pero aquí se dibujan por `grupo`, como Finanzas. Cada entrada con pestañas sigue igual (`PESTANAS_POR_MODULO`):
    // Pedidos de tienda (Confirmación, Con IA, Logística, Cuánto hay), Envíos Delivery (Devoluciones, Cambios y reembolsos), Inventario despacho
    // (Mercancía existente, Solicitud de inventario, Archivos de solicitudes) y Tiendas Shopify (Productos); cada pestaña con su propio permiso.
    items: [
      { label: "Producto", href: "/producto", frente: "fulfillment", grupo: "Productos y canales" },
      // Gestión de IDs: en el menú lateral las cinco se juntan en una sola entrada (`colapsarGestionDeIds`), que se queda en este grupo.
      { label: "Gestión de IDs Dropi", href: "/publicaciones-dropi", frente: "proveeduria", grupo: "Productos y canales" },
      { label: "Gestión de IDs Drop", href: "/publicaciones-drop", frente: "proveeduria", grupo: "Productos y canales" },
      { label: "Gestión de IDs Effi", href: "/publicaciones-effi", frente: "proveeduria", grupo: "Productos y canales" },
      { label: "Gestión de IDs Dunamixfy", href: "/publicaciones-dunamixfy", frente: "proveeduria", grupo: "Productos y canales" },
      { label: "Gestión de IDs Droplatam", href: "/publicaciones-droplatam", frente: "proveeduria", grupo: "Productos y canales" },
      // Prepublicación (30 dic 2026, pedido de Hernán): lo de Compras que todavía no está publicado; Gestión de IDs es lo ya publicado.
      { label: "Prepublicación", href: "/prepublicacion", frente: "proveeduria", grupo: "Productos y canales" },
      { label: "Tiendas Shopify", href: "/tienda-tiendas", frente: "tienda", grupo: "Productos y canales" },
      { label: "Compras", href: "/compras", frente: "fulfillment", grupo: "Compras e importación" },
      // Llegadas a puerto (20 nov 2026, pedido de Logística: «solo me aparecen en avisos y las perdería de vista»): la lista que abre «Ver lista» del aviso.
      { label: "Llegadas a puerto", href: "/llegadas", frente: "fulfillment", grupo: "Compras e importación" },
      { label: "Inventario", href: "/inventario", dropi: true, frente: "fulfillment", grupo: "Bodega e inventario" },
      // Inventario despacho (25 nov 2026, pedido del equipo: «no es lo mismo que los envíos»): lo del stock de despacho, aparte.
      { label: "Inventario despacho", href: "/inventario-despacho", frente: "tienda", grupo: "Bodega e inventario" },
      { label: "Comunicación despacho", href: "/inventario-pedidos-despacho", frente: "fulfillment", grupo: "Bodega e inventario" },
      { label: "Alertas de inventario", href: "/alertas", dropi: true, frente: "fulfillment", grupo: "Bodega e inventario" },
      { label: "Bodegas", href: "/wms-bodegas", frente: "fulfillment", grupo: "Bodega e inventario" },
      { label: "Ubicaciones", href: "/wms-ubicaciones", frente: "fulfillment", grupo: "Bodega e inventario" },
      // Clientes de fulfillment (24 dic 2026, pedido de María José y Hernán): ClickSi y los que vengan; no son tiendas nuestras.
      { label: "Cuentas de clientes", href: "/clientes-fulfillment", frente: "fulfillment", grupo: "Clientes de fulfillment" },
      { label: "Pedidos de tienda", href: "/tienda-pedidos", frente: "tienda", grupo: "Pedidos y despacho" },
      { label: "Envíos Delivery", href: "/despacho-ciudad", frente: "tienda", sinPaises: ["CR"], grupo: "Pedidos y despacho" },
      // Despacho (22 dic 2026, punto 13 del pedido de Reportería de pedidos): pistoleo y guías de Servientrega; alimenta la Reportería, pero aparte.
      { label: "Despacho", href: "/despacho", frente: "tienda", sinPaises: ["CR"], grupo: "Pedidos y despacho" },
      { label: "Reportería de pedidos", href: "/tienda-reporteria", frente: "tienda", grupo: "Reportería y cierres" },
      // «Reportería Dropi» (antes «Pedidos Dropi», 22 dic 2026): la misma pantalla y el mismo módulo `pedidos-dropi`.
      { label: "Reportería Dropi", href: "/pedidos-dropi", dropi: true, frente: "proveeduria", grupo: "Reportería y cierres" },
    ],
  },
  // Finanzas es el Portal AF4 360°: es de toda la empresa (consolida las tiendas de los tres frentes), así que no se reparte
  // en frentes sino en grupos por función, en el orden en que se trabaja: dirigir, mover la caja, cerrar los números y
  // vender. Lo de la wallet de Dropi (proveeduría) va al final, en su grupo.
  {
    title: "Finanzas",
    panel: "Portal AF4 360°",
    items: [
      { label: "Panel financiero", href: "/panel-financiero", grupo: "Dirección" },
      { label: "Estado de resultados", href: "/estado-resultados", grupo: "Dirección" },
      { label: "Rentabilidad por tienda", href: "/rentabilidad", grupo: "Dirección" },
      { label: "Presupuesto", href: "/presupuesto", grupo: "Dirección" },
      { label: "Planificación", href: "/planificacion", grupo: "Dirección" },
      { label: "Distribución de utilidades", href: "/utilidades", grupo: "Dirección" },
      { label: "Capital y riesgo", href: "/capital-riesgo", grupo: "Dirección" },
      { label: "Tesorería", href: "/tesoreria", grupo: "Tesorería" },
      { label: "Flujo de caja", href: "/flujo-caja", grupo: "Tesorería" },
      { label: "Proyección de caja", href: "/proyeccion-caja", grupo: "Tesorería" },
      { label: "Conciliación bancaria", href: "/conciliacion-bancaria", grupo: "Tesorería" },
      { label: "Cuentas por cobrar", href: "/cuentas-por-cobrar", grupo: "Tesorería" },
      { label: "Cuentas por pagar", href: "/cuentas-por-pagar", grupo: "Tesorería" },
      { label: "Cierre de mes", href: "/cierre-mes", grupo: "Contabilidad y cierre" },
      { label: "Libro de movimientos", href: "/libro-movimientos", grupo: "Contabilidad y cierre" },
      { label: "Balance general", href: "/balance-general", grupo: "Contabilidad y cierre" },
      { label: "Costos de producto", href: "/costos-mercancia", grupo: "Contabilidad y cierre" },
      { label: "Bienes de uso", href: "/bienes-de-uso", grupo: "Contabilidad y cierre" },
      { label: "Facturas del equipo", href: "/facturas-equipo", grupo: "Contabilidad y cierre" },
      { label: "Ventas por tienda", href: "/ventas-tiendas", grupo: "Comercial" },
      { label: "Clientes y marketing", href: "/clientes-marketing", grupo: "Comercial" },
      { label: "Conciliación de Retiros", href: "/retiros", dropi: true, grupo: "Proveeduría Dropi" },
      { label: "Extractos bancarios", href: "/extractos", dropi: true, grupo: "Proveeduría Dropi" },
      { label: "Productos y márgenes", href: "/productos", dropi: true, grupo: "Proveeduría Dropi" },
    ],
  },
  {
    title: "Equipo",
    panel: "Recursos humanos",
    frentes: true,
    // Usuarios y roles y Puestos son de toda la empresa: quedan afuera de los tres frentes.
    items: [
      { label: "Usuarios y roles", href: "/usuarios" },
      { label: "Puestos", href: "/puestos" },
      { label: "Tareas", href: "/tareas" },
      { label: "Rendimiento", href: "/rendimiento" },
      { label: "Nómina", href: "/nomina" },
    ],
  },
  // Las fichas de producto de Shopify y de Dropi ya no están en el menú (se llega a ellas desde Producto); la página y su
  // permiso siguen vivos, y esta área oculta mantiene sus migas, el buscador y los favoritos.
  {
    title: "Fichas de canal",
    oculta: true,
    items: [
      { label: "Ficha producto Shopify", href: "/wms-productos" },
      { label: "Ficha producto Dropi", href: "/wms-productos-dropi" },
    ],
  },
  // Su acceso es el botón «Avisos» de abajo del riel (con el contador de pendientes).
  {
    title: "Avisos",
    oculta: true,
    items: [{ label: "Centro de notificaciones", href: "/notificaciones" }],
  },
];

/** Las páginas repartidas en sus grupos, en el orden en que aparece el primero de cada uno; las sin grupo van primero. */
export function agruparPaginas(items: NavItem[]): { grupo: string | null; items: NavItem[] }[] {
  const grupos: { grupo: string | null; items: NavItem[] }[] = [];
  const sinGrupo = items.filter((i) => !i.grupo);
  if (sinGrupo.length) grupos.push({ grupo: null, items: sinGrupo });
  for (const item of items) {
    if (!item.grupo) continue;
    const g = grupos.find((x) => x.grupo === item.grupo);
    if (g) g.items.push(item);
    else grupos.push({ grupo: item.grupo, items: [item] });
  }
  return grupos;
}

/** Lo que todavía no se puede abrir: va aparte, en «Próximamente», para no ocupar lugar en el menú. */
export const PRONTO_NAV: string[] = ["Contrataciones"];

/** Las áreas del menú para un país: sin las páginas de Dropi si Dropi no tiene datos allí, y sin áreas vacías. */
export function construirAreas(plataformasPais: { nombre: string; tieneDatos: boolean }[], codigoPais?: string): NavSection[] {
  const hayDropi = plataformasPais.some((p) => p.nombre === "Dropi" && p.tieneDatos);
  return AREAS.map((area) => ({ ...area, items: area.items.filter((item) => (!item.dropi || hayDropi) && !(codigoPais && item.sinPaises?.includes(codigoPais))) })).filter(
    (area) => area.items.length > 0 || area.mostrarVacia
  );
}

export interface PaisNav {
  codigo: string;
  nombre: string;
  pronto?: boolean;
}

export const PAISES_NAV: PaisNav[] = [
  { codigo: "CR", nombre: "Costa Rica" },
  { codigo: "PA", nombre: "Panamá" },
  // México abierto el 29 oct 2026 (Hernán): sus datos de Dropi ya están cargados.
  { codigo: "MX", nombre: "México" },
  // Honduras abierto el 31 oct 2026 (Alcides): empiezan las compras para Honduras.
  { codigo: "HN", nombre: "Honduras" },
  // Venezuela abierto el 31 oct 2026 (Alcides).
  { codigo: "VE", nombre: "Venezuela" },
];

export const PAIS_COOKIE = "pais_actual";
export const PAIS_DEFAULT = "CR";

/**
 * La primera página del menú que una persona puede abrir (en el orden del menú), para llevarla ahí cuando entra a una que no es
 * suya: no se le dice «sin acceso», simplemente cae en lo suyo. `excluirModulo` evita volver al módulo que acaba de rechazarla
 * (por ejemplo, cuando su rol le oculta todas las pestañas). `null` = no tiene ningún módulo.
 */
export function paginaInicialDe(modulos: readonly string[], excluirModulo?: string): string | null {
  for (const area of AREAS) {
    for (const item of area.items) {
      if (!item.href) continue;
      const modulo = moduloDeHref(item.href);
      if (modulo !== excluirModulo && modulos.includes(modulo)) return item.href;
      // Una entrada con pestañas: la primera pestaña suya (si no es del módulo que la rechazó).
      const pestana = (PESTANAS_CON_MODULO[item.href] ?? []).find((p) => p.modulo !== excluirModulo && modulos.includes(p.modulo));
      if (pestana) return pestana.href;
    }
  }
  return null;
}

/** Clave de módulo (permisos) correspondiente a un href de navegación. */
export function moduloDeHref(href: string): string {
  return href === "/" ? "dashboard" : (MODULO_DE_ENTRADA[href] ?? href.slice(1));
}

/** Entradas del menú cuyo nombre de ruta no es un módulo: «Inventario despacho» junta pestañas de dos permisos y su página principal pide el de «Mercancía existente». */
const MODULO_DE_ENTRADA: Record<string, string> = { "/inventario-despacho": "despacho-cuanto-hay" };

/**
 * Las entradas del menú que juntan varios módulos en pestañas (17 nov 2026): cada pestaña con el módulo que pide, en el orden de las pestañas.
 * La entrada sale en el menú si la persona tiene cualquiera de ellos, y la lleva a la primera pestaña que puede abrir.
 */
export const PESTANAS_CON_MODULO: Record<string, { href: string; modulo: string }[]> = {
  // El único tablero de tiendas (1 ene 2027): también lo abre quien solo tiene el permiso de comparar (el antiguo «Tablero de tiendas»).
  "/tienda-dashboard": [
    { href: "/tienda-dashboard", modulo: "tienda-dashboard" },
    { href: "/tienda-dashboard", modulo: "tienda-tablero" },
  ],
  // Cobros de tiendas (26 dic 2026): quien solo concilia las tiendas no ve las demás cuentas ni las importa.
  "/conciliacion-bancaria": [
    { href: "/conciliacion-bancaria", modulo: "conciliacion-bancaria" },
    { href: "/conciliacion-bancaria/cobros-tiendas", modulo: "cobros-tiendas" },
    { href: "/conciliacion-bancaria/resumen-ingresos", modulo: "cobros-tiendas" },
    { href: "/conciliacion-bancaria/importar", modulo: "conciliacion-bancaria" },
    { href: "/conciliacion-bancaria/control", modulo: "bancos-control" },
  ],
  // Facturas del equipo (16 dic 2026): la bandeja de revisión es solo de quien revisa (María José).
  "/facturas-equipo": [
    { href: "/facturas-equipo", modulo: "facturas-equipo" },
    { href: "/facturas-equipo/bandeja", modulo: "revisar-facturas" },
    { href: "/facturas-equipo/suscripciones", modulo: "facturas-equipo" },
    { href: "/facturas-equipo/equipo", modulo: "revisar-facturas" },
  ],
  "/pedidos-dropi": [
    { href: "/pedidos-dropi", modulo: "pedidos-dropi" },
    { href: "/pedidos-dropi/resumen", modulo: "pedidos-dropi-resumen" },
    { href: "/pedidos-dropi/seguimiento", modulo: "pedidos-dropi" },
    { href: "/pedidos-dropi/cierre", modulo: "pedidos-dropi-resumen" },
    { href: "/pedidos-dropi/costos", modulo: "pedidos-dropi-costos" },
  ],
  "/tienda-pedidos": [
    { href: "/tienda-pedidos", modulo: "tienda-pedidos" },
    { href: "/tienda-pedidos/confirmacion", modulo: "tienda-confirmacion" },
    { href: "/tienda-pedidos/confirmacion/ia", modulo: "tienda-confirmacion" },
    { href: "/tienda-pedidos/logistica", modulo: "tienda-logistica" },
    { href: "/tienda-pedidos/llamadas", modulo: "tienda-pedidos" },
  ],
  "/inventario-pedidos-despacho": [
    { href: "/inventario-pedidos-despacho", modulo: "inventario-pedidos-despacho" },
    { href: "/inventario-pedidos-despacho/cuanto-hay", modulo: "tienda-cuanto-hay" },
    { href: "/inventario-pedidos-despacho/retiros", modulo: "inventario-pedidos-despacho" },
    { href: "/inventario-pedidos-despacho/archivo", modulo: "inventario-pedidos-despacho" },
  ],
  "/despacho-ciudad": [
    { href: "/despacho-ciudad", modulo: "despacho-ciudad" },
    { href: "/despacho-ciudad/reprogramados", modulo: "despacho-ciudad" },
    { href: "/despacho-ciudad/fallidos", modulo: "despacho-ciudad" },
    { href: "/despacho-ciudad/devoluciones", modulo: "despacho-devoluciones" },
    { href: "/despacho-ciudad/cambios", modulo: "despacho-cambios" },
    { href: "/despacho-ciudad/cierres", modulo: "despacho-ciudad-control" },
    { href: "/despacho-ciudad/control", modulo: "despacho-ciudad-control" },
    { href: "/despacho-ciudad/repartidores", modulo: "despacho-ciudad-cuentas" },
  ],
  "/inventario-despacho": [
    { href: "/inventario-despacho", modulo: "despacho-cuanto-hay" },
    { href: "/inventario-despacho/solicitudes", modulo: "despacho-pedir-inventario" },
    { href: "/inventario-despacho/retiros", modulo: "despacho-pedir-inventario" },
    { href: "/inventario-despacho/archivo", modulo: "despacho-pedir-inventario" },
  ],
  // Quien solo concilia abre Cobros y acreditación; las demás pestañas son del equipo de seguimiento (22 dic 2026).
  "/tienda-reporteria": [
    { href: "/tienda-reporteria", modulo: "tienda-reporteria" },
    { href: "/tienda-reporteria/envios", modulo: "tienda-reporteria" },
    { href: "/tienda-reporteria/cobros", modulo: "tienda-reporteria" },
    { href: "/tienda-reporteria/resumen", modulo: "tienda-reporteria" },
    { href: "/tienda-reporteria/costos", modulo: "tienda-reporteria" },
    { href: "/tienda-reporteria/control", modulo: "tienda-reporteria" },
    { href: "/tienda-reporteria/cobros", modulo: "tienda-reporteria-acreditar" },
    { href: "/tienda-reporteria/control", modulo: "tienda-reporteria-acreditar" },
  ],
  "/tienda-tiendas": [
    { href: "/tienda-tiendas", modulo: "tienda-tiendas" },
    { href: "/tienda-tiendas/productos", modulo: "tienda-productos" },
  ],
};

/** ¿Puede abrir esta entrada del menú? Su módulo o, si junta pestañas, cualquiera de los de sus pestañas. */
export function puedeAbrirPagina(modulos: readonly string[], href: string): boolean {
  if (modulos.includes(moduloDeHref(href))) return true;
  return (PESTANAS_CON_MODULO[href] ?? []).some((p) => modulos.includes(p.modulo));
}

/** La primera pestaña de esa entrada que la persona puede abrir (null si ninguna). */
export function primeraPestanaPermitida(modulos: readonly string[], href: string): string | null {
  return (PESTANAS_CON_MODULO[href] ?? []).find((p) => modulos.includes(p.modulo))?.href ?? null;
}

/** Las pestañas que la persona no puede abrir porque no tiene su módulo: se esconden de la franja. */
export function pestanasSinModulo(modulos: readonly string[]): string[] {
  const todas = Object.values(PESTANAS_CON_MODULO).flat();
  // Una pestaña puede abrirse con más de un módulo: se esconde solo si no tiene ninguno.
  const abre = new Set(todas.filter((p) => modulos.includes(p.modulo)).map((p) => p.href));
  return [...new Set(todas.map((p) => p.href))].filter((h) => !abre.has(h));
}

/**
 * El área que contiene la ruta actual (para que el menú abra la que corresponde al entrar por una URL directa o
 * recargar). Cuenta una subpágina o un detalle: `/retiros/cuentas` y `/retiros/12` son del área de `/retiros`; si dos
 * páginas coinciden, gana la de ruta más larga.
 */
export function encontrarSeccionActiva(pathname: string, areas: NavSection[]): string | null {
  const ruta = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  let mejor: { titulo: string; largo: number } | null = null;
  for (const area of areas) {
    for (const item of area.items) {
      if (!item.href) continue;
      for (const h of [item.href, ...(item.rutas ?? [])]) {
        const coincide = h === ruta || (h !== "/" && ruta.startsWith(`${h}/`));
        if (coincide && (!mejor || h.length > mejor.largo)) mejor = { titulo: area.title, largo: h.length };
      }
    }
  }
  return mejor?.titulo ?? null;
}


/**
 * El menú con **una sola entrada «Gestión de IDs»** (6 nov 2026, pedido de Hernán): las de Dropi, Drop y Effi se juntan en una que lleva a la gestión de la plataforma elegida (la de la
 * barra de arriba) si la persona puede abrirla, o a la primera que pueda; el cambio entre ellas se hace con el selector de logos que sale arriba de cada gestión. Las migas, el buscador
 * y los favoritos siguen viendo las tres páginas: esto solo es para el menú lateral.
 */
export function colapsarGestionDeIds(areas: NavSection[], opciones: { plataforma: PlataformaId; codigoPais: string; modulos: readonly string[] | null }): NavSection[] {
  const rutas = Object.values(GESTION_IDS).map((g) => g.ruta);
  const disponibles = gestionesDePais(opciones.codigoPais, opciones.modulos);
  const elegida = disponibles.find((p) => p.id === opciones.plataforma) ?? disponibles[0];
  const href = GESTION_IDS[elegida?.id ?? "dropi"].ruta;
  return areas.map((area) => {
    const primero = area.items.findIndex((i) => i.href && rutas.includes(i.href));
    if (primero === -1) return area;
    const base = area.items[primero];
    const juntos: NavItem = { label: "Gestión de IDs", href, rutas, frente: base.frente, grupo: base.grupo };
    const items = area.items.filter((i) => !(i.href && rutas.includes(i.href)));
    items.splice(primero, 0, juntos);
    return { ...area, items };
  });
}
