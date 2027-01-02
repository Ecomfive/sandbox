export interface Pestana {
  etiqueta: string;
  href: string;
  /** Las pestañas seguidas con el mismo grupo van juntas, separadas de las demás (como los grupos del menú). */
  grupo?: string;
}

/**
 * Pestañas de los módulos que tienen subpáginas (la franja de "vistas" de ClickUp). El nombre de cada
 * una es el título de su página. La primera es la página del módulo; las demás cuelgan de ella.
 */
export const PESTANAS_POR_MODULO: Record<string, Pestana[]> = {
  // Desempeño › Proveeduría (1 ene 2027, pedido de Hernán; prototipo aprobado): cada pestaña responde una pregunta. El tablero de antes es Ventas › Detalle por producto.
  "/ventas-dropi": [
    { etiqueta: "Resumen", href: "/ventas-dropi" },
    { etiqueta: "Ventas", href: "/ventas-dropi/ventas" },
    { etiqueta: "Inventario", href: "/ventas-dropi/inventario" },
    { etiqueta: "Dropshippers", href: "/ventas-dropi/dropshippers" },
    { etiqueta: "Dinero", href: "/ventas-dropi/dinero" },
  ],
  // Gestión de tienda › Confirmación (16 nov 2026): la cola de confirmación y la confirmación con IA (analiza la dirección de lo confirmado; sus direcciones de ejemplo, palabras de zona e instrucciones son secciones de esa misma pestaña).
  // Gestión de tienda (17 nov 2026, pedido de Hernán: «que no esté todo repartido»): cada entrada del menú junta en pestañas lo que antes eran
  // módulos sueltos; cada pestaña sigue con su permiso (`PESTANAS_CON_MODULO` en nav-data) y se esconde a quien no lo tiene.
  "/tienda-pedidos": [
    { etiqueta: "Pedidos", href: "/tienda-pedidos" },
    { etiqueta: "Confirmación", href: "/tienda-pedidos/confirmacion" },
    { etiqueta: "Confirmación con IA", href: "/tienda-pedidos/confirmacion/ia" },
    { etiqueta: "Logística", href: "/tienda-pedidos/logistica" },
    { etiqueta: "Llamadas", href: "/tienda-pedidos/llamadas" },
  ],
  // Comunicación despacho (19 nov 2026, pedido de Hernán): lo que se le pide a despacho. Mismos nombres que «Inventario despacho» (25 nov 2026); «Mercancía existente» vino de Pedidos de tienda.
  "/inventario-pedidos-despacho": [
    { etiqueta: "Solicitud de inventario", href: "/inventario-pedidos-despacho" },
    { etiqueta: "Mercancía existente", href: "/inventario-pedidos-despacho/cuanto-hay" },
    { etiqueta: "Retiros de bodega", href: "/inventario-pedidos-despacho/retiros" },
    { etiqueta: "Archivos de solicitudes", href: "/inventario-pedidos-despacho/archivo" },
  ],
  // Envíos Delivery: la gestión de los repartos; el día de hoy y, al lado, devoluciones, cambios y reembolsos.
  "/despacho-ciudad": [
    { etiqueta: "Hoy", href: "/despacho-ciudad" },
    // Reprogramados (29 dic 2026, migración 1251): lo que volvió con fecha nueva o fuera de ruta, por fecha; sale a ruta sin pistolear.
    { etiqueta: "Reprogramados", href: "/despacho-ciudad/reprogramados" },
    // Fallidos (30 dic 2026): revisar que tengan sus fotos; se aprueban en Control de envíos.
    { etiqueta: "Fallidos", href: "/despacho-ciudad/fallidos" },
    { etiqueta: "Devoluciones", href: "/despacho-ciudad/devoluciones" },
    { etiqueta: "Cambios y reembolsos", href: "/despacho-ciudad/cambios" },
    // Cierres y Control de envíos (25 nov 2026, migración 0366): validar los depósitos de cada día y lo que se le paga a cada delivery en la semana.
    { etiqueta: "Cierres", href: "/despacho-ciudad/cierres" },
    { etiqueta: "Control de envíos", href: "/despacho-ciudad/control" },
    // Cuentas (31 dic 2026): antes solo estaba en «Más»; la abre quien tenga su permiso.
    { etiqueta: "Cuentas", href: "/despacho-ciudad/repartidores" },
  ],
  // Inventario despacho (25 nov 2026): el stock de despacho, aparte de los envíos.
  "/inventario-despacho": [
    { etiqueta: "Mercancía existente", href: "/inventario-despacho" },
    { etiqueta: "Solicitud de inventario", href: "/inventario-despacho/solicitudes" },
    { etiqueta: "Retiros de bodega", href: "/inventario-despacho/retiros" },
    { etiqueta: "Archivos de solicitudes", href: "/inventario-despacho/archivo" },
  ],
  // Pedidos Dropi › Resumen (20 nov 2026, pedido de María José): la pestaña RESUMEN de su sheet «ECOMFIVE DROPI 2026», un mes por columna.
  "/pedidos-dropi": [
    { etiqueta: "Pedidos", href: "/pedidos-dropi" },
    { etiqueta: "Resumen", href: "/pedidos-dropi/resumen" },
    { etiqueta: "Seguimiento", href: "/pedidos-dropi/seguimiento" },
    { etiqueta: "Cierre de mes", href: "/pedidos-dropi/cierre" },
    { etiqueta: "Costos del mes", href: "/pedidos-dropi/costos" },
  ],
  "/tienda-tiendas": [
    { etiqueta: "Tiendas", href: "/tienda-tiendas" },
    { etiqueta: "Productos", href: "/tienda-tiendas/productos" },
  ],
  "/publicaciones-effi": [
    { etiqueta: "Publicaciones", href: "/publicaciones-effi" },
    { etiqueta: "Por publicar", href: "/publicaciones-effi/por-publicar" },
  ],
  "/publicaciones-dunamixfy": [
    { etiqueta: "Publicaciones", href: "/publicaciones-dunamixfy" },
    { etiqueta: "Por publicar", href: "/publicaciones-dunamixfy/por-publicar" },
  ],
  "/publicaciones-droplatam": [
    { etiqueta: "Publicaciones", href: "/publicaciones-droplatam" },
    { etiqueta: "Por publicar", href: "/publicaciones-droplatam/por-publicar" },
  ],
  "/publicaciones-drop": [
    { etiqueta: "Publicaciones", href: "/publicaciones-drop" },
    { etiqueta: "Por publicar", href: "/publicaciones-drop/por-publicar" },
    { etiqueta: "Recomendaciones", href: "/publicaciones-drop/recomendaciones" },
    { etiqueta: "Tareas", href: "/publicaciones-drop/tareas" },
    { etiqueta: "Reglas", href: "/publicaciones-drop/reglas" },
  ],
  "/publicaciones-dropi": [
    { etiqueta: "Publicaciones", href: "/publicaciones-dropi" },
    { etiqueta: "Por publicar", href: "/publicaciones-dropi/por-publicar" },
    { etiqueta: "Recomendaciones", href: "/publicaciones-dropi/recomendaciones" },
    { etiqueta: "Tareas", href: "/publicaciones-dropi/tareas" },
    { etiqueta: "Reglas", href: "/publicaciones-dropi/reglas" },
    { etiqueta: "Consumo de IA", href: "/publicaciones-dropi/consumo" },
    { etiqueta: "Uso del sistema", href: "/publicaciones-dropi/uso-sistema" },
  ],
  // Equipo › Tareas (9 nov 2026, pedido de Hernán): el tablero del equipo y «Mis tareas por módulo», las tareas abiertas de cada persona en cada módulo.
  "/tareas": [
    { etiqueta: "Tablero del equipo", href: "/tareas" },
    { etiqueta: "Mis tareas por módulo", href: "/tareas/por-modulo" },
  ],
  "/retiros": [
    { etiqueta: "Retiros", href: "/retiros" },
    { etiqueta: "Cuentas destino", href: "/retiros/cuentas" },
  ],
  "/usuarios": [
    { etiqueta: "Personas", href: "/usuarios" },
    { etiqueta: "Roles", href: "/usuarios/roles" },
    { etiqueta: "Historial de auditoría", href: "/usuarios/auditoria" },
  ],
  "/puestos": [
    { etiqueta: "Puestos", href: "/puestos" },
    { etiqueta: "Organigrama", href: "/puestos/organigrama" },
  ],
  "/estado-resultados": [
    { etiqueta: "Estado de resultados", href: "/estado-resultados" },
    { etiqueta: "Precio de transferencia", href: "/estado-resultados/precio-transferencia" },
    { etiqueta: "Ajustes", href: "/estado-resultados/ajustes" },
    { etiqueta: "Tipos de cambio", href: "/estado-resultados/tipos-cambio" },
  ],
  "/rentabilidad": [
    // Resumen, unidad económica, inventario y compras, capital y palancas.
    { etiqueta: "Rentabilidad", href: "/rentabilidad" },
    { etiqueta: "Productos", href: "/rentabilidad/productos", grupo: "Unidad económica" },
    { etiqueta: "Pedidos", href: "/rentabilidad/pedidos", grupo: "Unidad económica" },
    { etiqueta: "Zonas y repartidores", href: "/rentabilidad/zonas", grupo: "Unidad económica" },
    { etiqueta: "Marketing", href: "/rentabilidad/marketing", grupo: "Unidad económica" },
    { etiqueta: "Equilibrio", href: "/rentabilidad/equilibrio", grupo: "Unidad económica" },
    { etiqueta: "Inventario", href: "/rentabilidad/inventario", grupo: "Inventario y compras" },
    { etiqueta: "Reorden", href: "/rentabilidad/reorden", grupo: "Inventario y compras" },
    { etiqueta: "Compras y costos", href: "/rentabilidad/compras", grupo: "Inventario y compras" },
    { etiqueta: "Plan de compras", href: "/rentabilidad/plan-compras", grupo: "Inventario y compras" },
    { etiqueta: "Capital de trabajo", href: "/rentabilidad/capital-trabajo", grupo: "Capital y valor" },
    { etiqueta: "Palancas de valor", href: "/rentabilidad/palancas", grupo: "Capital y valor" },
  ],
  "/cierre-mes": [
    { etiqueta: "Meses", href: "/cierre-mes" },
    { etiqueta: "Asientos de ajuste", href: "/cierre-mes/ajustes" },
    { etiqueta: "Gastos prepagados", href: "/cierre-mes/prepagos" },
    { etiqueta: "Calendario fiscal", href: "/cierre-mes/calendario-fiscal" },
    { etiqueta: "QuickBooks", href: "/cierre-mes/quickbooks" },
    { etiqueta: "Configuración", href: "/cierre-mes/configuracion" },
  ],
  "/panel-financiero": [
    { etiqueta: "Panel", href: "/panel-financiero" },
    { etiqueta: "Hoy", href: "/panel-financiero/hoy" },
    { etiqueta: "Tiendas y proveeduría", href: "/panel-financiero/canales" },
    { etiqueta: "Comité", href: "/panel-financiero/comite" },
    { etiqueta: "Informe mensual", href: "/panel-financiero/informe" },
    { etiqueta: "Paquete bancario", href: "/panel-financiero/paquete-bancario" },
    { etiqueta: "Envíos", href: "/panel-financiero/envios" },
    { etiqueta: "Versiones", href: "/panel-financiero/versiones" },
    { etiqueta: "Valoración", href: "/panel-financiero/valoracion" },
    { etiqueta: "Tareas programadas", href: "/panel-financiero/tareas" },
    { etiqueta: "Respaldos", href: "/panel-financiero/respaldos" },
    { etiqueta: "Estado del sistema", href: "/panel-financiero/estado-sistema" },
  ],
  "/conciliacion-bancaria": [
    { etiqueta: "Conciliación", href: "/conciliacion-bancaria" },
    { etiqueta: "Cobros de tiendas", href: "/conciliacion-bancaria/cobros-tiendas" },
    { etiqueta: "Resumen de ingresos", href: "/conciliacion-bancaria/resumen-ingresos" },
    { etiqueta: "Importar", href: "/conciliacion-bancaria/importar" },
    { etiqueta: "Control", href: "/conciliacion-bancaria/control" },
  ],
  "/deliverys": [
    { etiqueta: "Semana", href: "/deliverys" },
    { etiqueta: "Entregas", href: "/deliverys/entregas" },
    { etiqueta: "Cierres", href: "/deliverys/cierres" },
    { etiqueta: "Repartidores", href: "/deliverys/repartidores" },
    { etiqueta: "Monday", href: "/deliverys/monday" },
    { etiqueta: "Importar Excel", href: "/deliverys/importar" },
  ],
  "/clientes-marketing": [
    { etiqueta: "Resumen", href: "/clientes-marketing" },
    { etiqueta: "Cohortes", href: "/clientes-marketing/cohortes" },
    { etiqueta: "Marketing", href: "/clientes-marketing/marketing" },
  ],
  "/ventas-tiendas": [
    { etiqueta: "Resumen", href: "/ventas-tiendas" },
    { etiqueta: "Órdenes", href: "/ventas-tiendas/ordenes" },
    { etiqueta: "Pipeline", href: "/ventas-tiendas/pipeline" },
    { etiqueta: "Cuadre", href: "/ventas-tiendas/cuadre" },
    { etiqueta: "Importar Excel", href: "/ventas-tiendas/importar" },
  ],
  "/nomina": [
    { etiqueta: "Nómina", href: "/nomina" },
    { etiqueta: "Conciliación con el libro", href: "/nomina/conciliacion" },
    { etiqueta: "Importar Excel", href: "/nomina/importar" },
  ],
  "/cuentas-por-cobrar": [
    { etiqueta: "Cuentas por cobrar", href: "/cuentas-por-cobrar" },
    { etiqueta: "Importar Excel", href: "/cuentas-por-cobrar/importar" },
  ],
  "/cuentas-por-pagar": [
    { etiqueta: "Cuentas por pagar", href: "/cuentas-por-pagar" },
    { etiqueta: "Importar Excel", href: "/cuentas-por-pagar/importar" },
  ],
  "/capital-riesgo": [
    { etiqueta: "Riesgos", href: "/capital-riesgo" },
    { etiqueta: "Proyectos", href: "/capital-riesgo/proyectos" },
    { etiqueta: "Asignación de capital", href: "/capital-riesgo/asignacion" },
  ],
  "/tesoreria": [
    { etiqueta: "Posición", href: "/tesoreria" },
    { etiqueta: "Saldos bancarios", href: "/tesoreria/saldos" },
    { etiqueta: "Pagos", href: "/tesoreria/pagos" },
    { etiqueta: "Repartidores", href: "/tesoreria/repartidores" },
    { etiqueta: "Costos de cobro", href: "/tesoreria/comisiones" },
    { etiqueta: "Deuda", href: "/tesoreria/deuda" },
    { etiqueta: "Préstamos del grupo", href: "/tesoreria/grupo" },
    { etiqueta: "Financiamientos", href: "/tesoreria/grupo/financiamientos" },
    { etiqueta: "Entre países", href: "/tesoreria/grupo/entre-paises" },
    { etiqueta: "Entre tiendas", href: "/tesoreria/grupo/entre-tiendas" },
    { etiqueta: "Optimizar deuda", href: "/tesoreria/optimizar" },
    { etiqueta: "Refinanciamiento", href: "/tesoreria/refinanciamiento" },
    { etiqueta: "Covenants", href: "/tesoreria/covenants" },
    { etiqueta: "Capital para crecer", href: "/tesoreria/crecimiento" },
    { etiqueta: "Ajustes", href: "/tesoreria/ajustes" },
  ],
  "/planificacion": [
    { etiqueta: "Pronóstico", href: "/planificacion" },
    { etiqueta: "Motores", href: "/planificacion/motores" },
    { etiqueta: "Plan anual", href: "/planificacion/plan-anual" },
    { etiqueta: "18 meses", href: "/planificacion/18-meses" },
    { etiqueta: "Escenarios", href: "/planificacion/escenarios" },
    { etiqueta: "Metas", href: "/planificacion/metas" },
  ],
  "/proyeccion-caja": [
    { etiqueta: "Proyección", href: "/proyeccion-caja" },
    { etiqueta: "Precisión", href: "/proyeccion-caja/precision" },
  ],
  "/balance-general": [
    { etiqueta: "Balance", href: "/balance-general" },
    { etiqueta: "Partidas", href: "/balance-general/partidas" },
  ],
  "/flujo-caja": [
    { etiqueta: "Flujo", href: "/flujo-caja" },
    { etiqueta: "Saldos iniciales", href: "/flujo-caja/saldos" },
  ],
  "/utilidades": [
    { etiqueta: "Distribución", href: "/utilidades" },
    { etiqueta: "Participaciones", href: "/utilidades/participaciones" },
    { etiqueta: "Retiros", href: "/utilidades/retiros" },
  ],
  "/bienes-de-uso": [
    { etiqueta: "Bienes", href: "/bienes-de-uso" },
    { etiqueta: "Importar Excel", href: "/bienes-de-uso/importar" },
  ],
  "/costos-mercancia": [
    { etiqueta: "Costos de producto", href: "/costos-mercancia" },
    { etiqueta: "Mermas y reclamos", href: "/costos-mercancia/mermas" },
    { etiqueta: "Histórico (Excel)", href: "/costos-mercancia/lotes" },
  ],
  // Facturas del equipo (16 dic 2026, migración 1033): lo de cada quien, la bandeja de María José y las suscripciones.
  "/facturas-equipo": [
    { etiqueta: "Mis facturas", href: "/facturas-equipo" },
    { etiqueta: "Bandeja de revisión", href: "/facturas-equipo/bandeja" },
    { etiqueta: "Suscripciones", href: "/facturas-equipo/suscripciones" },
    { etiqueta: "Equipo", href: "/facturas-equipo/equipo" },
  ],
  "/libro-movimientos": [
    { etiqueta: "Movimientos", href: "/libro-movimientos" },
    { etiqueta: "Por clasificar", href: "/libro-movimientos/pendientes" },
    { etiqueta: "Reglas", href: "/libro-movimientos/reglas" },
    { etiqueta: "Recurrentes", href: "/libro-movimientos/recurrentes" },
    { etiqueta: "Revisar", href: "/libro-movimientos/revisar" },
    { etiqueta: "Proveedores", href: "/libro-movimientos/proveedores" },
    { etiqueta: "Salud de datos", href: "/libro-movimientos/salud" },
    { etiqueta: "Borrados", href: "/libro-movimientos/borrados" },
    { etiqueta: "Importar Excel", href: "/libro-movimientos/importar" },
  ],
  "/extractos": [
    { etiqueta: "Cargar extracto", href: "/extractos" },
    { etiqueta: "Diccionario de patrones bancarios", href: "/extractos/patrones" },
  ],
  "/crm-dropshippers": [
    { etiqueta: "Dropshippers", href: "/crm-dropshippers" },
    { etiqueta: "Bandeja de WhatsApp", href: "/crm-dropshippers/bandeja" },
    { etiqueta: "Tareas", href: "/crm-dropshippers/tareas" },
    { etiqueta: "Plantillas", href: "/crm-dropshippers/plantillas" },
    { etiqueta: "Borrados", href: "/crm-dropshippers/borrados" },
    { etiqueta: "Casos", href: "/crm-dropshippers/casos" },
    { etiqueta: "Motivos", href: "/crm-dropshippers/motivos" },
    { etiqueta: "Ranking", href: "/crm-dropshippers/ranking" },
    { etiqueta: "Vínculos", href: "/crm-dropshippers/vinculos" },
  ],
  "/inventario": [
    { etiqueta: "Stock", href: "/inventario" },
    { etiqueta: "Levantamiento", href: "/inventario/levantamiento" },
    { etiqueta: "Recepción", href: "/inventario/recepcion" },
    { etiqueta: "Cuadro", href: "/inventario/cuadro" },
    { etiqueta: "Novedades", href: "/inventario/novedades" },
    { etiqueta: "Traslados", href: "/inventario/traslados" },
    { etiqueta: "Remisiones", href: "/inventario/remisiones" },
    { etiqueta: "Vencimientos", href: "/inventario/vencimientos" },
    { etiqueta: "Defectuosos", href: "/inventario/defectuosos" },
    { etiqueta: "Salidas por venta", href: "/inventario/salidas-venta" },
    { etiqueta: "En tránsito", href: "/inventario/en-transito" },
    { etiqueta: "Pistoleo", href: "/inventario/pistoleo" },
  ],
  "/productos-test": [
    { etiqueta: "Productos", href: "/productos-test/productos" },
    { etiqueta: "Por lanzar", href: "/productos-test/por-lanzar" },
    { etiqueta: "En curso", href: "/productos-test/en-curso" },
    { etiqueta: "Informe", href: "/productos-test/informe" },
    { etiqueta: "Dashboard", href: "/productos-test/dashboard" },
  ],
  "/ayuda": [
    { etiqueta: "Inicio", href: "/ayuda" },
    { etiqueta: "Glosario", href: "/ayuda/glosario" },
    { etiqueta: "Guías", href: "/ayuda/guias" },
    { etiqueta: "Universidad", href: "/ayuda/universidad" },
    { etiqueta: "Manuales de proceso", href: "/ayuda/manuales" },
  ],
  // Generador de videos (27 dic 2026, boceto aprobado): los videos de cada producto y lo que se le ha enseñado.
  "/generador-videos": [
    { etiqueta: "Videos", href: "/generador-videos" },
    { etiqueta: "Lo que sabe", href: "/generador-videos/lo-que-sabe" },
  ],
  "/analisis-competencia": [
    { etiqueta: "Competidores", href: "/analisis-competencia" },
    { etiqueta: "Resumen", href: "/analisis-competencia/resumen" },
  ],
  // Tu Winner (2 nov 2026, boceto aprobado): los ganadores, lo que se repite en varios canales, el seguimiento y cómo se lee.
  "/tu-winner": [
    { etiqueta: "Ganadores", href: "/tu-winner" },
    { etiqueta: "Se repite en varios canales", href: "/tu-winner/canales" },
    { etiqueta: "Seguimiento", href: "/tu-winner/seguimiento" },
    { etiqueta: "Cómo se actualiza", href: "/tu-winner/como" },
  ],
  // Anuncios Meta (18 nov 2026, pedido de Alcides): el resumen, las campañas, qué funciona, los videos, el equipo y las cuentas.
  "/anuncios-meta": [
    { etiqueta: "Resumen", href: "/anuncios-meta" },
    { etiqueta: "Hallazgos", href: "/anuncios-meta/hallazgos" },
    { etiqueta: "Campañas", href: "/anuncios-meta/campanas" },
    { etiqueta: "Productos", href: "/anuncios-meta/productos" },
    { etiqueta: "Videos", href: "/anuncios-meta/videos" },
    { etiqueta: "Qué funciona", href: "/anuncios-meta/que-funciona" },
    { etiqueta: "Equipo", href: "/anuncios-meta/equipo" },
    { etiqueta: "Cuentas", href: "/anuncios-meta/cuentas" },
  ],
  // Compras primero y luego el Tablero de Shen Zhen (pedido de Hernán, 22 oct 2026).
  "/compras": [
    { etiqueta: "Compras", href: "/compras/lista" },
    { etiqueta: "Tablero de Shen Zhen", href: "/compras/tablero-chin" },
    { etiqueta: "Llegadas", href: "/compras/llegadas" },
    { etiqueta: "Pagos asignados", href: "/compras/pagos-asignados" },
    { etiqueta: "Dashboard", href: "/compras/dashboard" },
    { etiqueta: "Informe", href: "/compras/informe" },
    { etiqueta: "Planificación", href: "/compras/planificacion" },
    { etiqueta: "Reponer", href: "/compras/reponer" },
    { etiqueta: "Agente", href: "/compras/agente" },
    { etiqueta: "Sin stock", href: "/compras/sin-stock" },
    { etiqueta: "Gestión por país", href: "/compras/por-pais" },
    { etiqueta: "Tiempos y fallas", href: "/compras/tiempos" },
    { etiqueta: "Envíos", href: "/compras/envios" },
  ],
  // Reportería de pedidos (22 dic 2026): siempre una tienda y un mes, que siguen al cambiar de pestaña.
  "/tienda-reporteria": [
    { etiqueta: "Pedidos", href: "/tienda-reporteria" },
    { etiqueta: "Envíos", href: "/tienda-reporteria/envios" },
    { etiqueta: "Cobros y acreditación", href: "/tienda-reporteria/cobros" },
    { etiqueta: "Resumen y cierre", href: "/tienda-reporteria/resumen" },
    { etiqueta: "Costos del mes", href: "/tienda-reporteria/costos" },
    { etiqueta: "Cargas y control", href: "/tienda-reporteria/control" },
  ],
};

/** Pestañas del módulo (vacío si no tiene subpáginas: entonces no se dibuja la franja). */
/**
 * Lo elegido en la dirección que se conserva al cambiar de pestaña dentro de un módulo (7 dic 2026): en Anuncios Meta, la cuenta publicitaria y el periodo; en Proveeduría, el país y el mes. Cambiar de sección no vuelve a «Todas».
 */
const SIGUEN_ENTRE_PESTANAS: Record<string, readonly string[]> = { "/anuncios-meta": ["cuenta", "periodo"], "/tienda-reporteria": ["tienda", "mes"], "/ventas-dropi": ["pais", "mes"] };

export const parametrosQueSiguen = (moduloHref: string | null | undefined): readonly string[] => SIGUEN_ENTRE_PESTANAS[moduloHref ?? ""] ?? [];

/** El enlace de una pestaña con lo que sigue de la dirección actual. */
export function hrefDePestana(href: string, moduloHref: string | null | undefined, actual: URLSearchParams): string {
  const p = new URLSearchParams();
  for (const clave of parametrosQueSiguen(moduloHref)) {
    const valor = actual.get(clave);
    if (valor) p.set(clave, valor);
  }
  const t = p.toString();
  return t ? `${href}?${t}` : href;
}

export function pestanasDe(moduloHref: string | null): Pestana[] {
  return (moduloHref && PESTANAS_POR_MODULO[moduloHref]) || [];
}

/** La pestaña de la ruta actual: la de href más largo que la contiene (un detalle cuenta en la pestaña de su módulo). */
export function pestanaActiva(pestanas: Pestana[], ruta: string): string | null {
  const limpia = ruta.length > 1 ? ruta.replace(/\/+$/, "") : ruta;
  const candidatas = pestanas.filter((p) => limpia === p.href || limpia.startsWith(`${p.href}/`));
  return candidatas.sort((a, b) => b.href.length - a.href.length)[0]?.href ?? null;
}

export interface GrupoPestanas {
  /** El nombre del grupo, o el de la pestaña si va sola. */
  etiqueta: string;
  /** A dónde lleva la pestaña del grupo: su primera página. */
  href: string;
  pestanas: Pestana[];
}

/**
 * Las pestañas juntadas por `grupo` (en el orden en que aparecen): una franja de grupos y, debajo, las páginas del grupo
 * elegido. Sin grupos, null (la franja de siempre).
 */
export function gruposDePestanas(pestanas: Pestana[]): GrupoPestanas[] | null {
  if (!pestanas.some((p) => p.grupo)) return null;
  const grupos: GrupoPestanas[] = [];
  for (const p of pestanas) {
    const ultimo = grupos[grupos.length - 1];
    if (p.grupo && ultimo && ultimo.etiqueta === p.grupo && ultimo.pestanas[0].grupo === p.grupo) ultimo.pestanas.push(p);
    else grupos.push({ etiqueta: p.grupo ?? p.etiqueta, href: p.href, pestanas: [p] });
  }
  return grupos;
}
