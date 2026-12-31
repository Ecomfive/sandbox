// Qué se puede dar o quitar en Usuarios y roles: los módulos agrupados por área (para la matriz de un rol) y, de los módulos que
// ya lo permiten, qué pestañas, acciones, campos y datos se pueden afinar. Lógica pura, sin base ni React.

export type Nivel = "n" | "r" | "w";

export interface ModuloAcceso {
  clave: string;
  etiqueta: string;
}

export interface AreaAcceso {
  id: string;
  nombre: string;
  /** El color de su punto en la matriz (solo decora: el nombre va al lado). */
  color: string;
  modulos: ModuloAcceso[];
}

/** Los módulos como se reparten en el menú, con el nombre corto que se ve en la matriz. Las claves son las de `src/lib/modulos.ts`. */
export const AREAS_ACCESO: AreaAcceso[] = [
  {
    id: "desempeno",
    nombre: "Desempeño",
    color: "#5f43d1",
    modulos: [
      { clave: "dashboard", etiqueta: "Hoy" },
      { clave: "ventas-dropi", etiqueta: "Ventas Proveeduría" },
      { clave: "tienda-dashboard", etiqueta: "Dashboard de tienda" },
      { clave: "tienda-tablero", etiqueta: "Tablero de tiendas" },
      { clave: "notificaciones", etiqueta: "Centro de notificaciones" },
    ],
  },
  {
    id: "testing-lab",
    nombre: "Marketing y ventas · Testing Lab",
    color: "#c22f6a",
    modulos: [
      { clave: "anuncios-meta", etiqueta: "Anuncios Meta" },
      { clave: "generador-videos", etiqueta: "Generador de videos" },
      { clave: "drop-killer", etiqueta: "Drop Killer" },
      { clave: "tu-winner", etiqueta: "Tu Winner" },
      { clave: "scraping-proveedores", etiqueta: "Scraping de proveedores" },
      { clave: "instagram", etiqueta: "Instagram" },
      { clave: "sugerencias-clientes", etiqueta: "Sugerencias de clientes" },
      { clave: "seleccion-productos", etiqueta: "Selección de productos" },
      { clave: "creacion-ofertas", etiqueta: "Creación de ofertas" },
      { clave: "generador-landings", etiqueta: "Generador de landings" },
      { clave: "productos-test", etiqueta: "Test productos" },
      { clave: "filtro-productos", etiqueta: "Filtro de productos" },
    ],
  },
  {
    id: "clientes",
    nombre: "Clientes",
    color: "#0e7490",
    modulos: [
      { clave: "crm-dropshippers", etiqueta: "CRM Dropshippers" },
      { clave: "crm-comercial", etiqueta: "CRM: área comercial" },
      { clave: "crm-direccion", etiqueta: "CRM: dirección (CEO)" },
    ],
  },
  {
    id: "investigacion",
    nombre: "Investigación",
    color: "#9b2fa8",
    modulos: [
      { clave: "inteligencia-competitiva", etiqueta: "Inteligencia competitiva" },
      { clave: "analisis-competencia", etiqueta: "Análisis de competencia" },
    ],
  },
  {
    id: "operaciones",
    nombre: "Operaciones",
    color: "#b45309",
    modulos: [
      { clave: "pedidos-dropi", etiqueta: "Reportería Dropi" },
      { clave: "pedidos-dropi-resumen", etiqueta: "Resumen mensual de Dropi" },
      { clave: "pedidos-dropi-costos", etiqueta: "Costos del mes de Dropi" },
      { clave: "alertas", etiqueta: "Alertas de inventario" },
      { clave: "inventario", etiqueta: "Inventario" },
      { clave: "encargado-inventario", etiqueta: "A cargo del inventario (todas las bodegas, transferir y recibir)" },
      { clave: "salida-manual", etiqueta: "Salida a mano donde va con remisión" },
      { clave: "anular-remision", etiqueta: "Anular una remisión en camino sin autorización" },
      { clave: "corregir-remision", etiqueta: "Corregir lo recibido en una remisión sin autorización" },
      { clave: "wms-bodegas", etiqueta: "Bodegas" },
      { clave: "wms-ubicaciones", etiqueta: "Ubicaciones" },
      { clave: "clientes-fulfillment", etiqueta: "Clientes de fulfillment" },
      { clave: "compras", etiqueta: "Compras" },
      { clave: "llegadas", etiqueta: "Llegadas a puerto" },
      { clave: "compras-por-pais", etiqueta: "Gestión por país (Compras)" },
      { clave: "producto", etiqueta: "Producto" },
      { clave: "unir-productos", etiqueta: "Unir productos duplicados" },
      { clave: "wms-productos", etiqueta: "Ficha producto Shopify" },
      { clave: "wms-productos-dropi", etiqueta: "Ficha producto Dropi" },
      { clave: "publicaciones-dropi", etiqueta: "Gestión de IDs Dropi" },
      { clave: "deliverys", etiqueta: "Deliverys" },
      { clave: "publicaciones-drop", etiqueta: "Gestión de IDs Drop" },
      { clave: "publicaciones-effi", etiqueta: "Gestión de IDs Effi" },
      { clave: "publicaciones-dunamixfy", etiqueta: "Gestión de IDs Dunamixfy" },
      { clave: "publicaciones-droplatam", etiqueta: "Gestión de IDs Droplatam" },
      { clave: "prepublicacion", etiqueta: "Prepublicación" },
      { clave: "uso-sistema", etiqueta: "Uso del sistema (IDs Dropi)" },
      { clave: "tienda-pedidos", etiqueta: "Pedidos de tienda" },
      { clave: "tienda-asesores", etiqueta: "Asesores de tienda (rendimiento)" },
      { clave: "tienda-jornada", etiqueta: "Jornada de asesores (horarios y horas)" },
      { clave: "tienda-reporteria", etiqueta: "Reportería de pedidos" },
      { clave: "tienda-reporteria-autorizar", etiqueta: "Reportería: autorizar cambios de pedidos cerrados" },
      { clave: "tienda-reporteria-acreditar", etiqueta: "Reportería: acreditar pagos" },
      { clave: "tienda-confirmacion", etiqueta: "Confirmación de tienda" },
      { clave: "tienda-logistica", etiqueta: "Logística de tienda" },
      { clave: "despacho-ciudad", etiqueta: "Envíos Delivery" },
      // 29 dic 2026 (pedido de María José: la auxiliar de despacho no ve el efectivo ni lo que se le paga a los deliverys): Cierres y Control de envíos van aparte.
      { clave: "despacho-ciudad-control", etiqueta: "Envíos Delivery: cierres, pago semanal y fallidos" },
      // 31 dic 2026 (pedido de María José): las cuentas de los deliverys las lleva Despacho sin ser administrador; las cuentas donde cobra la app, aparte.
      { clave: "despacho-ciudad-cuentas", etiqueta: "Envíos Delivery: cuentas de repartidores y mensajes de WhatsApp" },
      { clave: "despacho-ciudad-cobro", etiqueta: "Envíos Delivery: cobro en la app (banco, Yappy, QR y MiPOS)" },
      // Respaldo de Conciliación para los pagos por adelantado de los deliverys (31 dic 2026): confirma sin acreditar y recibe el aviso si Carmen no responde.
      { clave: "cobros-adelanto-delivery", etiqueta: "Pagos por adelantado de los deliverys: confirmar (respaldo)" },
      { clave: "despacho", etiqueta: "Despacho (pistoleo y guías)" },
      { clave: "despacho-devoluciones", etiqueta: "Devoluciones" },
      { clave: "despacho-devoluciones-asesores", etiqueta: "Devoluciones: estado y observaciones de asesores" },
      { clave: "despacho-cambios", etiqueta: "Cambios y reembolsos" },
      { clave: "despacho-cambios-cuentas", etiqueta: "Cambios y reembolsos: datos para reembolsar" },
      { clave: "tienda-cuanto-hay", etiqueta: "Mercancía existente: preguntar" },
      { clave: "despacho-cuanto-hay", etiqueta: "Mercancía existente: responder" },
      { clave: "despacho-pedir-inventario", etiqueta: "Solicitud de inventario" },
      { clave: "inventario-pedidos-despacho", etiqueta: "Comunicación despacho (inventario)" },
      { clave: "tienda-productos", etiqueta: "Productos de Shopify" },
      { clave: "tienda-tiendas", etiqueta: "Tiendas Shopify" },
    ],
  },
  {
    id: "finanzas",
    nombre: "Finanzas",
    color: "#15803d",
    modulos: [
      { clave: "retiros", etiqueta: "Conciliación de Retiros" },
      { clave: "conciliaciones", etiqueta: "Conciliación" },
      { clave: "extractos", etiqueta: "Extractos bancarios" },
      { clave: "productos", etiqueta: "Productos y márgenes" },
      // Portal AF4 360° (Finanzas consolidada)
      { clave: "panel-financiero", etiqueta: "Panel financiero" },
      { clave: "estado-resultados", etiqueta: "Estado de resultados" },
      { clave: "rentabilidad", etiqueta: "Rentabilidad por tienda" },
      { clave: "presupuesto", etiqueta: "Presupuesto y escenarios" },
      { clave: "planificacion", etiqueta: "Planificación" },
      { clave: "utilidades", etiqueta: "Distribución de utilidades" },
      { clave: "capital-riesgo", etiqueta: "Capital y riesgo" },
      { clave: "tesoreria", etiqueta: "Tesorería" },
      { clave: "flujo-caja", etiqueta: "Flujo de caja" },
      { clave: "proyeccion-caja", etiqueta: "Proyección de caja" },
      { clave: "conciliacion-bancaria", etiqueta: "Conciliación bancaria" },
      { clave: "cobros-tiendas", etiqueta: "Conciliación bancaria: cobros de tiendas" },
      { clave: "bancos-control", etiqueta: "Conciliación bancaria: control de accesos y avisos" },
      { clave: "cuentas-por-cobrar", etiqueta: "Cuentas por cobrar" },
      { clave: "cuentas-por-pagar", etiqueta: "Cuentas por pagar" },
      { clave: "cierre-mes", etiqueta: "Cierre de mes" },
      { clave: "libro-movimientos", etiqueta: "Libro de movimientos" },
      { clave: "balance-general", etiqueta: "Balance general" },
      { clave: "costos-mercancia", etiqueta: "Costos de producto" },
      { clave: "bienes-de-uso", etiqueta: "Bienes de uso" },
      { clave: "facturas-equipo", etiqueta: "Facturas del equipo (conectar su correo y ver lo suyo)" },
      { clave: "revisar-facturas", etiqueta: "Revisar las facturas del equipo y pasarlas al libro" },
      { clave: "ventas-tiendas", etiqueta: "Ventas por tienda" },
      { clave: "clientes-marketing", etiqueta: "Clientes y marketing" },
      { clave: "nomina", etiqueta: "Nómina (datos sensibles)" },
    ],
  },
  {
    id: "equipo",
    nombre: "Equipo y sistema",
    color: "#1d4ed8",
    modulos: [
      { clave: "puestos", etiqueta: "Puestos y organigrama" },
      { clave: "tareas", etiqueta: "Tareas del equipo" },
      { clave: "rendimiento", etiqueta: "Rendimiento del equipo" },
      { clave: "usuarios", etiqueta: "Usuarios y roles" },
      { clave: "configuracion", etiqueta: "Configuración del sistema" },
    ],
  },
];

/** Todos los módulos de la matriz, en el orden en que se ven. */
export const MODULOS_ACCESO: ModuloAcceso[] = AREAS_ACCESO.flatMap((a) => a.modulos);

export const etiquetaDeModulo = (clave: string): string => MODULOS_ACCESO.find((m) => m.clave === clave)?.etiqueta ?? clave;

/** Los módulos con datos sensibles (nómina, bancos, retiros, márgenes) y los que dan poder de administración: llevan su marca en la matriz. */
export const MODULOS_SENSIBLES: ReadonlySet<string> = new Set(["bancos-control", "cobros-tiendas", "retiros", "conciliaciones", "extractos", "productos", "usuarios", "configuracion", "rendimiento", "unir-productos", "encargado-inventario", "salida-manual", "anular-remision", "corregir-remision", "nomina", "utilidades", "tesoreria", "conciliacion-bancaria", "libro-movimientos", "revisar-facturas"]);

// ---------------------------------------------------------------------------------------------------------------------
// Lo que se puede afinar dentro de un módulo
// ---------------------------------------------------------------------------------------------------------------------

export interface PestanaCatalogo {
  clave: string;
  etiqueta: string;
  /** La página de esa pestaña, para esconderla de la franja de pestañas y de la paleta de búsqueda. */
  href: string;
}

export interface AccionCatalogo {
  clave: string;
  etiqueta: string;
  /** Solo la puede usar quien edita el módulo (con solo lectura, aunque esté permitida, no se ofrece). */
  requiereEdicion: boolean;
}

export interface CampoCatalogo {
  clave: string;
  etiqueta: string;
  /** Falso en un dato que calcula el sistema: solo se puede ver u ocultar, nunca editar. */
  editable: boolean;
  /** Falso en un dato sin el cual el módulo no funciona (la etapa agrupa y manda lo atrasado): se puede ver o editar, no ocultar. */
  ocultable: boolean;
}

export interface GrupoCampos {
  nombre: string;
  /** Datos de dinero u otros que conviene cuidar: el grupo lleva su marca. */
  sensible: boolean;
  campos: CampoCatalogo[];
}

export interface AlcanceCatalogo {
  titulo: string;
  /** La primera opción es la que no limita nada. */
  opciones: { valor: string; etiqueta: string }[];
}

export interface CatalogoModulo {
  modulo: string;
  etiqueta: string;
  pestanas: PestanaCatalogo[];
  acciones: AccionCatalogo[];
  grupos: GrupoCampos[];
  alcance?: AlcanceCatalogo;
  /**
   * Pestañas que calculan sus cifras con ciertos campos: si esos campos se ocultan y la pestaña sigue visible, sus números saldrían
   * en cero. La pantalla de afinar lo avisa y ofrece ocultar esas pestañas.
   */
  cifrasPorPestana?: { pestanas: string[]; campos: string[] };
}

/** Compras es el primer módulo que lo aplica de punta a punta (pestañas, acciones, campos y alcance). */
export const CATALOGO_COMPRAS: CatalogoModulo = {
  modulo: "compras",
  etiqueta: "Compras",
  pestanas: [
    { clave: "lista", etiqueta: "Compras", href: "/compras/lista" },
    { clave: "tablero-chin", etiqueta: "Tablero de Shen Zhen", href: "/compras/tablero-chin" },
    { clave: "llegadas", etiqueta: "Llegadas", href: "/compras/llegadas" },
    { clave: "pagos-asignados", etiqueta: "Pagos asignados", href: "/compras/pagos-asignados" },
    { clave: "informe", etiqueta: "Informe", href: "/compras/informe" },
    { clave: "dashboard", etiqueta: "Dashboard", href: "/compras/dashboard" },
    { clave: "tiempos", etiqueta: "Tiempos y fallas", href: "/compras/tiempos" },
    { clave: "planificacion", etiqueta: "Planificación", href: "/compras/planificacion" },
    { clave: "envios", etiqueta: "Envíos", href: "/compras/envios" },
    { clave: "sin-stock", etiqueta: "Sin stock", href: "/compras/sin-stock" },
  ],
  acciones: [
    { clave: "crear", etiqueta: "Crear compra", requiereEdicion: true },
    { clave: "lote", etiqueta: "Cambiar varias a la vez", requiereEdicion: true },
    { clave: "anular", etiqueta: "Anular y restaurar", requiereEdicion: true },
    { clave: "descargar", etiqueta: "Descargar la lista", requiereEdicion: false },
    { clave: "cotizacion", etiqueta: "Copiar cotización", requiereEdicion: false },
    { clave: "comentar", etiqueta: "Comentar y adjuntar archivos", requiereEdicion: true },
  ],
  grupos: [
    {
      nombre: "Dinero",
      sensible: true,
      campos: [
        { clave: "monto", etiqueta: "Monto total", editable: true, ocultable: true },
        { clave: "pago1", etiqueta: "Primer pago", editable: true, ocultable: true },
        { clave: "pago2", etiqueta: "Segundo pago", editable: true, ocultable: true },
        { clave: "pagado", etiqueta: "Pagado a proveedor", editable: true, ocultable: true },
        { clave: "unitario", etiqueta: "Valor unitario", editable: false, ocultable: true },
      ],
    },
    {
      nombre: "Proveedor y envío",
      sensible: false,
      campos: [
        { clave: "proveedor", etiqueta: "Proveedor", editable: true, ocultable: true },
        { clave: "agente", etiqueta: "Agente de envío", editable: true, ocultable: true },
        { clave: "via", etiqueta: "Vía de envío", editable: true, ocultable: true },
        { clave: "tienda", etiqueta: "Destino", editable: true, ocultable: true },
      ],
    },
    {
      nombre: "Gestión",
      sensible: false,
      campos: [
        { clave: "etapa", etiqueta: "Etapa", editable: true, ocultable: false },
        { clave: "estado", etiqueta: "Estado", editable: true, ocultable: false },
        { clave: "etiquetas", etiqueta: "Etiquetas", editable: true, ocultable: true },
        { clave: "limite", etiqueta: "Fecha límite", editable: true, ocultable: true },
      ],
    },
  ],
  cifrasPorPestana: { pestanas: ["informe", "dashboard", "planificacion", "tiempos"], campos: ["monto", "pago1", "pago2", "pagado"] },
  alcance: {
    titulo: "Qué compras ve",
    opciones: [
      { valor: "todas", etiqueta: "Todas las compras" },
      { valor: "asignadas", etiqueta: "Solo las que tiene asignadas" },
      { valor: "creadas", etiqueta: "Solo las que creó" },
    ],
  },
};

/**
 * CRM Dropshippers (pedido de Hernán del 28 oct 2026, rehecho sobre main el 16 nov 2026 en lugar del PR #345): con un solo número de
 * WhatsApp para todo el equipo, cada persona ve la bandeja según su rol y, encima, lo afinado. Las áreas (Atención, Comercial, Dirección)
 * siguen saliendo de los módulos `crm-dropshippers`, `crm-comercial` y `crm-direccion` (`src/lib/crm/areas.ts`); aquí se afina dentro de
 * ellas: qué pestañas ve, qué puede hacer en un chat y qué chats ve. El teléfono no va aquí: ya está oculto para todos menos administración
 * (`telefono-oculto.ts`). Lo aplican las acciones de la bandeja en el servidor (`src/lib/crm/permisos-bandeja.ts`) y la bandeja en pantalla.
 */
export const CATALOGO_CRM: CatalogoModulo = {
  modulo: "crm-dropshippers",
  etiqueta: "CRM Dropshippers",
  pestanas: [
    { clave: "bandeja", etiqueta: "Bandeja de WhatsApp", href: "/crm-dropshippers/bandeja" },
    { clave: "tareas", etiqueta: "Tareas", href: "/crm-dropshippers/tareas" },
    { clave: "plantillas", etiqueta: "Plantillas", href: "/crm-dropshippers/plantillas" },
    { clave: "borrados", etiqueta: "Borrados", href: "/crm-dropshippers/borrados" },
    { clave: "casos", etiqueta: "Casos", href: "/crm-dropshippers/casos" },
    { clave: "motivos", etiqueta: "Motivos", href: "/crm-dropshippers/motivos" },
    { clave: "ranking", etiqueta: "Ranking", href: "/crm-dropshippers/ranking" },
    { clave: "vinculos", etiqueta: "Vínculos", href: "/crm-dropshippers/vinculos" },
  ],
  acciones: [
    { clave: "responder", etiqueta: "Responder por WhatsApp (texto, plantillas, stickers y reacciones)", requiereEdicion: true },
    { clave: "archivos", etiqueta: "Mandar fotos, videos y documentos", requiereEdicion: true },
    { clave: "notas", etiqueta: "Dejar notas privadas en el chat", requiereEdicion: true },
    { clave: "pasar-area", etiqueta: "Pasar un chat a otra área", requiereEdicion: true },
    { clave: "tomar", etiqueta: "Tomar, soltar e intervenir chats", requiereEdicion: true },
    { clave: "resolver", etiqueta: "Marcar resuelto, archivar y reabrir", requiereEdicion: true },
  ],
  grupos: [],
  alcance: {
    titulo: "Qué chats de WhatsApp ve",
    opciones: [
      { valor: "todas", etiqueta: "Todos los chats de sus áreas" },
      { valor: "mias-y-libres", etiqueta: "Los que tiene a cargo y los que nadie tomó" },
    ],
  },
};

/** Los costos de las tiendas (30 dic 2026): ocultos en Reportería o en Pedidos, no salen en ninguna pantalla de Gestión de tienda (`costos-tienda.ts`). */
const COSTOS_TIENDA: GrupoCampos[] = [{ nombre: "Dinero", sensible: true, campos: [{ clave: "costos", etiqueta: "Costos y márgenes (en toda Gestión de tienda)", editable: false, ocultable: true }] }];
export const CATALOGO_REPORTERIA: CatalogoModulo = { modulo: "tienda-reporteria", etiqueta: "Reportería de pedidos", pestanas: [], acciones: [], grupos: COSTOS_TIENDA };
export const CATALOGO_PEDIDOS_TIENDA: CatalogoModulo = { modulo: "tienda-pedidos", etiqueta: "Pedidos de tienda", pestanas: [], acciones: [], grupos: COSTOS_TIENDA };

/** Despacho (30 dic 2026, pedido de María José: la auxiliar toca «Servientrega recogió» como respaldo, sin la asignación ni las guías). Lo exige el servidor. */
export const CATALOGO_DESPACHO: CatalogoModulo = {
  modulo: "despacho",
  etiqueta: "Despacho (pistoleo y guías)",
  pestanas: [],
  acciones: [
    { clave: "asignacion-servientrega", etiqueta: "Pistolear lo que sale con Servientrega", requiereEdicion: true },
    { clave: "guias-servientrega", etiqueta: "Ver, copiar y descargar las guías de Servientrega", requiereEdicion: false },
    { clave: "servientrega-recogio", etiqueta: "Marcar «Servientrega recogió»", requiereEdicion: true },
  ],
  grupos: [],
};

const CATALOGOS: Record<string, CatalogoModulo> = {
  compras: CATALOGO_COMPRAS,
  "crm-dropshippers": CATALOGO_CRM,
  "tienda-reporteria": CATALOGO_REPORTERIA,
  "tienda-pedidos": CATALOGO_PEDIDOS_TIENDA,
  despacho: CATALOGO_DESPACHO,
};

/** El catálogo de lo afinable de un módulo, o `undefined` si ese módulo todavía solo se da o se quita completo. */
export const catalogoDe = (modulo: string): CatalogoModulo | undefined => CATALOGOS[modulo];

/** Las claves de los módulos que ya se pueden afinar. */
export const MODULOS_AFINABLES: string[] = Object.keys(CATALOGOS);
