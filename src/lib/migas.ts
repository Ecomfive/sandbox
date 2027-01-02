import type { NavSection } from "./nav-data";

export interface Miga {
  etiqueta: string;
  /** Sin href = ubicación que no es una página (el área) o la página actual. */
  href?: string;
}

export interface Migas {
  migas: Miga[];
  /** Página del menú que se puede marcar como favorita desde las migas (solo la página actual si es un módulo). */
  favoritoHref: string | null;
  /** Módulo (y su nombre) al que pertenece la página: de él salen los permisos que muestra "Accesos". */
  moduloHref: string | null;
  moduloEtiqueta: string | null;
}

const SIN_MIGAS: Migas = { migas: [], favoritoHref: null, moduloHref: null, moduloEtiqueta: null };

/** Páginas que no están en el menú lateral pero tienen su propio título. */
const TITULOS_APARTE: Record<string, string> = {
  "/": "Hoy",
  "/notificaciones": "Centro de notificaciones",
  "/configuracion": "Configuración del sistema",
  "/conciliaciones": "Conciliación banco vs. plataforma",
  "/sin-acceso": "Sin acceso",
  "/mi-puesto": "Mi puesto",
  "/actualizaciones": "Actualizaciones del sistema",
  "/actualizar-datos": "Actualizar datos",
};

/** Las secciones del Centro de ayuda (`/ayuda`), en el orden en que se buscan. */
const SUBPAGINAS_AYUDA: [string, string][] = [
  ["/ayuda/glosario", "Glosario"],
  ["/ayuda/guias", "Guías"],
  ["/ayuda/universidad", "Universidad"],
  ["/ayuda/manuales", "Manuales de proceso"],
];

/** Subpáginas fijas de un módulo (no dinámicas): cuelgan de su módulo y llevan este nombre. */
const SUBPAGINAS: Record<string, string> = {
  // Desempeño › Proveeduría (1 ene 2027).
  "/ventas-dropi/ventas": "Ventas",
  "/ventas-dropi/ventas/detalle": "Detalle por producto",
  "/ventas-dropi/inventario": "Inventario",
  "/ventas-dropi/dropshippers": "Dropshippers",
  "/ventas-dropi/dinero": "Dinero",
  // Gestión de tienda (17 nov 2026): lo que antes eran módulos sueltos ahora son pestañas de Pedidos, Envíos Delivery y Tiendas Shopify.
  "/tienda-pedidos/confirmacion": "Confirmación",
  "/tienda-pedidos/confirmacion/ia": "Confirmación con IA",
  "/tienda-pedidos/confirmacion/por-atender": "Por atender",
  "/tienda-pedidos/logistica": "Logística",
  "/tienda-pedidos/llamadas": "Llamadas",
  "/tienda-pedidos/asesores": "Asesores",
  "/tienda-pedidos/jornada": "Jornada de asesores",
  "/inventario-pedidos-despacho/cuanto-hay": "Mercancía existente",
  "/despacho-ciudad/reprogramados": "Reprogramados",
  "/despacho-ciudad/fallidos": "Fallidos",
  "/despacho-ciudad/devoluciones": "Devoluciones",
  "/despacho-ciudad/cambios": "Cambios y reembolsos",
  "/inventario-despacho/solicitudes": "Solicitud de inventario",
  "/inventario-despacho/archivo": "Archivos de solicitudes",
  "/inventario-pedidos-despacho/archivo": "Archivos de solicitudes",
  "/tienda-tiendas/productos": "Productos de Shopify",
  "/pedidos-dropi/resumen": "Resumen",
  "/pedidos-dropi/seguimiento": "Seguimiento de guías",
  "/pedidos-dropi/cierre": "Cierre de mes",
  "/pedidos-dropi/costos": "Costos del mes",
  "/retiros/cuentas": "Cuentas destino",
  "/compras/por-pais": "Gestión por país",
  "/usuarios/auditoria": "Historial de auditoría",
  "/usuarios/roles": "Roles",
  "/puestos/organigrama": "Organigrama",
  "/tareas/por-modulo": "Mis tareas por módulo",
  "/publicaciones-drop/recomendaciones": "Recomendaciones",
  "/publicaciones-drop/tareas": "Tareas",
  "/publicaciones-dropi/por-publicar": "Por publicar",
  "/publicaciones-drop/por-publicar": "Por publicar",
  "/publicaciones-effi/por-publicar": "Por publicar",
  "/publicaciones-dunamixfy/por-publicar": "Por publicar",
  "/publicaciones-droplatam/por-publicar": "Por publicar",
  "/publicaciones-drop/reglas": "Reglas",
  "/publicaciones-dropi/recomendaciones": "Recomendaciones",
  "/publicaciones-dropi/tareas": "Tareas",
  "/publicaciones-dropi/reglas": "Reglas",
  "/publicaciones-dropi/consumo": "Consumo de IA",
  "/extractos/patrones": "Diccionario de patrones bancarios",
  "/libro-movimientos/importar": "Importar Excel",
  "/costos-mercancia/lotes": "Histórico (Excel)",
  "/bienes-de-uso/importar": "Importar Excel",
  "/flujo-caja/saldos": "Saldos iniciales",
  "/balance-general/partidas": "Partidas",
  "/proyeccion-caja/precision": "Precisión",
  "/planificacion/motores": "Motores",
  "/planificacion/plan-anual": "Plan anual",
  "/planificacion/18-meses": "Pronóstico de 18 meses",
  "/planificacion/escenarios": "Escenarios",
  "/planificacion/metas": "Metas por tienda",
  "/tesoreria/saldos": "Saldos bancarios",
  "/tesoreria/pagos": "Pagos",
  "/tesoreria/repartidores": "Repartidores",
  "/tesoreria/comisiones": "Costos de cobro",
  "/tesoreria/deuda": "Deuda",
  "/tesoreria/grupo": "Préstamos del grupo",
  "/tesoreria/grupo/financiamientos": "Financiamientos",
  "/tesoreria/grupo/entre-paises": "Entre países",
  "/tesoreria/grupo/entre-tiendas": "Entre tiendas",
  "/tesoreria/optimizar": "Optimizar deuda",
  "/tesoreria/refinanciamiento": "Refinanciamiento",
  "/tesoreria/covenants": "Covenants",
  "/tesoreria/crecimiento": "Capital para crecer",
  "/tesoreria/ajustes": "Ajustes",
  "/cuentas-por-cobrar/importar": "Importar Excel",
  "/nomina/conciliacion": "Conciliación con el libro",
  "/ventas-tiendas/ordenes": "Órdenes",
  "/ventas-tiendas/pipeline": "Pipeline",
  "/clientes-marketing/cohortes": "Cohortes",
  "/clientes-marketing/marketing": "Marketing",
  "/deliverys/entregas": "Entregas",
  "/conciliacion-bancaria/cobros-tiendas": "Cobros de tiendas",
  "/conciliacion-bancaria/resumen-ingresos": "Resumen de ingresos",
  "/panel-financiero/informe": "Informe mensual",
  "/panel-financiero/comite": "Comité de dirección",
  "/cierre-mes/ajustes": "Asientos de ajuste",
  "/cierre-mes/prepagos": "Gastos prepagados",
  "/cierre-mes/calendario-fiscal": "Calendario fiscal",
  "/cierre-mes/configuracion": "Configuración",
  "/cierre-mes/quickbooks": "QuickBooks",
  "/deliverys/monday": "Monday",
  "/panel-financiero/valoracion": "Valoración",
  "/importar": "Importar",
  "/estado-resultados/precio-transferencia": "Precio de transferencia",
  "/estado-resultados/ajustes": "Ajustes",
  "/estado-resultados/tipos-cambio": "Tipos de cambio",
  "/rentabilidad/capital-trabajo": "Capital de trabajo",
  "/rentabilidad/palancas": "Palancas de valor",
  "/rentabilidad/inventario": "Inventario valorizado",
  "/rentabilidad/inventario/conteo": "Importar conteo",
  "/rentabilidad/productos": "Rentabilidad por producto",
  "/rentabilidad/pedidos": "Rentabilidad por pedido",
  "/rentabilidad/zonas": "Zonas y repartidores",
  "/rentabilidad/marketing": "Marketing por campaña",
  "/rentabilidad/equilibrio": "Punto de equilibrio",
  "/rentabilidad/reorden": "Punto de reorden",
  "/rentabilidad/compras": "Compras y costos",
  "/rentabilidad/plan-compras": "Plan de compras",
  "/capital-riesgo/proyectos": "Proyectos",
  "/capital-riesgo/asignacion": "Asignación de capital",
  "/panel-financiero/tareas": "Tareas programadas",
  "/panel-financiero/hoy": "Hoy",
  "/panel-financiero/envios": "Envíos",
  "/panel-financiero/versiones": "Versiones",
  "/panel-financiero/respaldos": "Respaldos",
  "/panel-financiero/paquete-bancario": "Paquete bancario",
  "/panel-financiero/estado-sistema": "Estado del sistema",
  "/conciliacion-bancaria/importar": "Importar",
  "/conciliacion-bancaria/control": "Control",
  "/deliverys/cierres": "Cierres",
  "/deliverys/repartidores": "Repartidores",
  "/deliverys/importar": "Importar Excel",
  "/ventas-tiendas/cuadre": "Cuadre",
  "/ventas-tiendas/importar": "Importar Excel",
  "/nomina/importar": "Importar Excel",
  "/cuentas-por-pagar/importar": "Importar Excel",
  "/utilidades/participaciones": "Participaciones",
  "/utilidades/retiros": "Retiros",
  "/libro-movimientos/pendientes": "Por clasificar",
  "/libro-movimientos/reglas": "Reglas",
  "/libro-movimientos/recurrentes": "Recurrentes",
  "/libro-movimientos/revisar": "Revisar",
  "/libro-movimientos/proveedores": "Proveedores",
  "/libro-movimientos/salud": "Salud de datos",
  "/libro-movimientos/borrados": "Borrados",
  "/importar/historial": "Historial de importaciones",
  "/compras/dashboard": "Dashboard",
  "/compras/informe": "Informe",
  "/compras/lista": "Compras",
  "/compras/tablero-chin": "Tablero de Shen Zhen",
  "/compras/tiempos": "Tiempos y fallas",
  "/compras/envios": "Envíos",
  "/compras/planificacion": "Planificación",
  "/compras/reponer": "Reponer",
  "/compras/agente": "Agente de Compras",
  "/anuncios-meta/campanas": "Campañas",
  "/anuncios-meta/que-funciona": "Qué funciona",
  "/anuncios-meta/productos": "Productos",
  "/anuncios-meta/videos": "Videos",
  "/anuncios-meta/equipo": "Equipo",
  "/facturas-equipo/bandeja": "Bandeja de revisión",
  "/facturas-equipo/suscripciones": "Suscripciones",
  "/facturas-equipo/equipo": "Equipo",
  "/anuncios-meta/cuentas": "Cuentas",
  "/tu-winner/canales": "Se repite en varios canales",
  "/tu-winner/seguimiento": "Seguimiento",
  "/tu-winner/como": "Cómo se actualiza",
  "/compras/sin-stock": "Sin stock",
  "/crm-dropshippers/directorio": "Dropshippers",
  "/crm-dropshippers/casos": "Casos",
  "/crm-dropshippers/bandeja": "Bandeja de WhatsApp",
  "/crm-dropshippers/tareas": "Tareas",
  "/crm-dropshippers/plantillas": "Plantillas",
  "/crm-dropshippers/borrados": "Borrados",
  "/crm-dropshippers/motivos": "Motivos",
  "/crm-dropshippers/ranking": "Ranking",
  "/crm-dropshippers/kpis": "KPIs de atención",
  "/crm-dropshippers/direccion": "Dirección",
  "/inventario/pistoleo": "Pistoleo",
  "/inventario/vencimientos": "Vencimientos",
  "/inventario/defectuosos": "Defectuosos",
  "/inventario/salidas-venta": "Salidas por venta",
  "/inventario/en-transito": "En tránsito",
  "/inventario/levantamiento": "Levantamiento",
  "/inventario/recepcion": "Recepción",
  "/inventario/cuadro": "Cuadro",
  "/inventario/novedades": "Novedades",
  "/inventario/traslados": "Traslados",
  "/inventario/remisiones": "Remisiones",
  "/crm-dropshippers/vinculos": "Vínculos",
  "/productos-test/productos": "Productos",
  "/productos-test/por-lanzar": "Por lanzar",
  "/productos-test/en-curso": "En curso",
  "/analisis-competencia/resumen": "Resumen",
  "/instagram/biblioteca": "Biblioteca de anuncios",
  "/instagram/compartir": "Compartido desde el celular",
};

interface ModuloDeNav {
  href: string;
  label: string;
  seccion: string;
}

function modulosDeNav(areas: NavSection[]): ModuloDeNav[] {
  const lista: ModuloDeNav[] = [];
  for (const area of areas) {
    for (const item of area.items) {
      if (item.href) lista.push({ href: item.href, label: item.label, seccion: area.title });
    }
  }
  return lista;
}

/**
 * El nombre de la página principal de un módulo cuando no es el mismo del menú (19 nov 2026, pedido de Hernán): el menú dice «Comunicación despacho» y
 * arriba se lee «Comunicación despacho › Solicitud de inventario».
 */
const PAGINA_PRINCIPAL: Record<string, string> = {
  "/inventario-pedidos-despacho": "Solicitud de inventario",
  "/inventario-despacho": "Mercancía existente",
};

function rutaDeModulo(modulo: ModuloDeNav, conEnlace: boolean): Miga[] {
  return [{ etiqueta: modulo.seccion }, { etiqueta: modulo.label, ...(conEnlace ? { href: modulo.href } : {}) }];
}

/**
 * Migas de pan de la ruta actual a partir del menú: Área › Módulo (› subpágina).
 * `etiquetaDetalle` es el nombre de un registro concreto (p. ej. "Retiro #0009") que pone la propia
 * página de detalle; sin él la última miga dice "Detalle".
 */
export function construirMigas(
  pathname: string,
  areas: NavSection[],
  etiquetaDetalle?: string | null
): Migas {
  const ruta = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;

  // El Centro de ayuda no es un módulo del menú ni lleva permiso: lo abre cualquiera (lo que muestra sale de sus módulos).
  if (ruta === "/ayuda" || ruta.startsWith("/ayuda/")) {
    const sub = SUBPAGINAS_AYUDA.find(([prefijo]) => ruta === prefijo || ruta.startsWith(`${prefijo}/`));
    const migas: Miga[] = ruta === "/ayuda" ? [{ etiqueta: "Centro de ayuda" }] : [{ etiqueta: "Centro de ayuda", href: "/ayuda" }];
    if (sub) migas.push(ruta === sub[0] ? { etiqueta: sub[1] } : { etiqueta: sub[1], href: sub[0] }, ...(ruta === sub[0] ? [] : [{ etiqueta: etiquetaDetalle ?? "Detalle" }]));
    return { migas, favoritoHref: null, moduloHref: "/ayuda", moduloEtiqueta: "Centro de ayuda" };
  }

  // La lista de llegadas a puerto es una entrada del menú (Fulfillment, 20 nov 2026). Una llegada sola (el aviso de En Bodega) no: la abre quien recibe el aviso o tiene Compras.
  if (ruta.startsWith("/llegadas/")) return { migas: [{ etiqueta: "Compras" }, { etiqueta: "Llegada de compras" }], favoritoHref: null, moduloHref: null, moduloEtiqueta: null };

  const titulo = TITULOS_APARTE[ruta];
  if (titulo) {
    // "Sin acceso" no es un módulo: no hay permisos que mostrar.
    // "Mi puesto" lo abre cualquiera con sesión: tampoco es un módulo.
    const esModulo = ruta !== "/sin-acceso" && ruta !== "/mi-puesto" && ruta !== "/actualizaciones" && ruta !== "/actualizar-datos";
    return {
      migas: [{ etiqueta: titulo }],
      favoritoHref: null,
      moduloHref: esModulo ? ruta : null,
      moduloEtiqueta: esModulo ? titulo : null,
    };
  }

  const modulos = modulosDeNav(areas);

  const exacto = modulos.find((m) => m.href === ruta);
  if (exacto) {
    const pagina = PAGINA_PRINCIPAL[exacto.href];
    return {
      migas: pagina ? [...rutaDeModulo(exacto, true), { etiqueta: pagina }] : rutaDeModulo(exacto, false),
      favoritoHref: exacto.href,
      moduloHref: exacto.href,
      moduloEtiqueta: exacto.label,
    };
  }

  // Ruta más larga primero, para que un módulo con prefijo común no se lleve la subpágina de otro.
  const padre = modulos
    .filter((m) => ruta.startsWith(`${m.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];
  if (padre) {
    const etiqueta = SUBPAGINAS[ruta] ?? etiquetaDetalle ?? "Detalle";
    return {
      migas: [...rutaDeModulo(padre, true), { etiqueta }],
      favoritoHref: null,
      moduloHref: padre.href,
      moduloEtiqueta: padre.label,
    };
  }

  return SIN_MIGAS;
}
