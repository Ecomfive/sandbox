// Portal AF4 360° › Panel › Estado del sistema (mejora 8). Lógica pura: qué variables de entorno necesita el portal (se
// informa solo si están, nunca su valor), qué tabla prueba que cada migración se corrió, cuándo una tarea programada está
// atrasada y a qué sección del manual de operación lleva cada problema. Prueba en `estado-sistema.test.ts`.

import { estadoSecretoPropio, LARGO_MINIMO_SECRETO, type EstadoSecretoPropio } from "@/lib/seguridad/secretos-propios";
import type { DefTareaProgramada } from "@/lib/tareas/definiciones";
import { estadoClavesWebhook360, LARGO_MINIMO_CLAVE_PROPIA_360 } from "@/lib/whatsapp/webhook-360";

/** La clave de la guía «Operación y contingencia» del Centro de ayuda (`/ayuda/guias/<clave>`). */
export const CLAVE_GUIA_OPERACION = "operacion-contingencia";

/** Las secciones del manual a las que enlaza la página (por título, para no depender del orden). */
export const SECCION_MANUAL = {
  rutina: "Rutina diaria, semanal y mensual",
  importar: "Importar un Excel y qué hacer si falla o duplica",
  tareas: "Si una tarea programada falla",
  conexiones: "Si una conexión externa falla",
  quickbooks: "QuickBooks Online",
  monday: "Monday.com",
  reabrir: "Reabrir un mes cerrado",
  respaldos: "Respaldos y cómo recuperar",
  accesos: "Accesos y segundo administrador",
  migraciones: "Migraciones sin correr",
  escalar: "A quién escalar",
} as const;

/** El enlace a una sección del manual: `#seccion-N` según su orden en la guía (sin ella, la guía). */
export function enlaceManual(secciones: { titulo: string }[], titulo: string): string {
  const i = secciones.findIndex((s) => s.titulo === titulo);
  return `/ayuda/guias/${CLAVE_GUIA_OPERACION}${i >= 0 ? `#seccion-${i}` : ""}`;
}

export interface VariableEntorno {
  nombre: string;
  para: string;
  obligatoria: boolean;
  seccion: keyof typeof SECCION_MANUAL;
}

/** Las variables de servidor que usa el portal financiero. */
export const VARIABLES_ENTORNO: VariableEntorno[] = [
  { nombre: "NEXT_PUBLIC_SUPABASE_URL", para: "Base de datos", obligatoria: true, seccion: "conexiones" },
  { nombre: "NEXT_PUBLIC_SUPABASE_ANON_KEY", para: "Inicio de sesión", obligatoria: true, seccion: "conexiones" },
  { nombre: "SUPABASE_SERVICE_ROLE_KEY", para: "Lectura y escritura del servidor", obligatoria: true, seccion: "conexiones" },
  { nombre: "CRON_SECRET", para: "Tareas programadas", obligatoria: true, seccion: "tareas" },
  { nombre: "RECIBO_EMPRESA_NOMBRE", para: "Recibos y paquete bancario", obligatoria: false, seccion: "conexiones" },
  { nombre: "RECIBO_EMPRESA_RUC", para: "Recibos y paquete bancario", obligatoria: false, seccion: "conexiones" },
  { nombre: "PORTAL_URL", para: "Enlaces de los correos", obligatoria: false, seccion: "conexiones" },
  { nombre: "RESEND_API_KEY", para: "Correo del informe mensual y avisos", obligatoria: false, seccion: "conexiones" },
  { nombre: "RESEND_FROM", para: "Remitente de los correos", obligatoria: false, seccion: "conexiones" },
  { nombre: "ANTHROPIC_API_KEY", para: "Explicación del informe y «Leer factura»", obligatoria: false, seccion: "conexiones" },
  { nombre: "WHATSAPP_API_URL", para: "Resumen semanal por WhatsApp", obligatoria: false, seccion: "conexiones" },
  { nombre: "WHATSAPP_API_TOKEN", para: "Resumen semanal por WhatsApp", obligatoria: false, seccion: "conexiones" },
  { nombre: "WHATSAPP_INSTANCIA", para: "Resumen semanal por WhatsApp", obligatoria: false, seccion: "conexiones" },
  { nombre: "SHOPIFY_TIENDAS", para: "Órdenes de Shopify", obligatoria: false, seccion: "conexiones" },
  { nombre: "QBO_CLIENT_ID", para: "QuickBooks Online", obligatoria: false, seccion: "quickbooks" },
  { nombre: "QBO_CLIENT_SECRET", para: "QuickBooks Online", obligatoria: false, seccion: "quickbooks" },
  { nombre: "QBO_REDIRECT_URI", para: "QuickBooks Online (retorno de la autorización)", obligatoria: false, seccion: "quickbooks" },
  { nombre: "QBO_ENTORNO", para: "QuickBooks Online (sandbox o production)", obligatoria: false, seccion: "quickbooks" },
  { nombre: "QBO_TOKEN_KEY", para: "Cifrado de los tokens de QuickBooks", obligatoria: false, seccion: "quickbooks" },
  { nombre: "MONDAY_API_TOKEN", para: "Despachos de Monday.com", obligatoria: false, seccion: "monday" },
];

/** Si cada variable está configurada (no vacía). Nunca devuelve el valor. */
export function estadoVariables(env: Record<string, string | undefined>, lista = VARIABLES_ENTORNO): (VariableEntorno & { configurada: boolean })[] {
  return lista.map((v) => ({ ...v, configurada: typeof env[v.nombre] === "string" && env[v.nombre]!.trim().length > 0 }));
}

/**
 * Los secretos que antes salían de la clave de servicio de Supabase (auditoría de seguridad, 18 nov 2026). Mientras falten, cada función sigue con la
 * clave de servicio y aquí quedan como pendientes: rotarla rompería todas a la vez. `alPonerla` dice qué pasa con lo ya guardado o entregado;
 * `cortaSeUsa`, si una ya puesta pero corta se usa igual (la de clientes, para no cambiar sus llaves) o se ignora.
 */
export const SECRETOS_PROPIOS: { nombre: string; para: string; alPonerla: string; cortaSeUsa: boolean }[] = [
  {
    nombre: "USO_EXTERNO_LLAVE_SECRETO",
    para: "Llaves de la extensión «Ecomfive · Uso»",
    alPonerla: "Las llaves que ya tienen las extensiones siguen valiendo hasta que vencen (7 días); cada vez que alguien abre el sistema recibe una nueva.",
    cortaSeUsa: false,
  },
  {
    nombre: "ICOMFLY_TOKEN_KEY",
    para: "Cifrado de los tokens de iComfly y de su autorización",
    alPonerla: "Los tokens guardados se siguen leyendo y se vuelven a cifrar con la clave nueva la próxima vez que se usan.",
    cortaSeUsa: false,
  },
  {
    nombre: "CLIENTES_LLAVE_SECRETO",
    para: "Llaves de clientes (Clientes y marketing)",
    alPonerla: "El siguiente «Recalcular clientes» rehace todos los clientes con llaves nuevas (cambia su id; los totales salen iguales). Ponla una vez y no la cambies.",
    cortaSeUsa: true,
  },
];

/** Cómo está cada secreto propio (nunca su valor) y el texto para Estado del sistema. */
export function estadoSecretosPropios(env: Record<string, string | undefined>, lista = SECRETOS_PROPIOS): ((typeof SECRETOS_PROPIOS)[number] & { estado: EstadoSecretoPropio; detalle: string })[] {
  return lista.map((s) => {
    const estado = estadoSecretoPropio(env[s.nombre]);
    const detalle =
      estado === "propio"
        ? `${s.para} · con su propio secreto`
        : estado === "corto"
          ? `${s.para} · pendiente: tiene menos de ${LARGO_MINIMO_SECRETO} caracteres (${s.cortaSeUsa ? "se usa igual" : "no se usa: sigue la clave de servicio de Supabase"}); cámbiala por una larga al azar. ${s.alPonerla}`
          : `${s.para} · pendiente: sin ella se usa la clave de servicio de Supabase. ${s.alPonerla}`;
    return { ...s, estado, detalle };
  });
}

/**
 * La palabra propia del webhook de cada número de 360dialog (auditoría de seguridad, 7 dic 2026): mientras falte, sus avisos siguen entrando por la
 * dirección compartida (`D360_WEBHOOK_CLAVE`) y aquí queda pendiente. Mismo formato que `estadoSecretosPropios` (nunca el valor).
 */
export function estadoSecretosWebhook360(env: Record<string, string | undefined>): ((typeof SECRETOS_PROPIOS)[number] & { estado: EstadoSecretoPropio; detalle: string })[] {
  const para = "Webhook de 360dialog de ese número";
  const alPonerla = "Después de ponerla, pulsa «Conectar el webhook de 360dialog» en la bandeja del CRM: hasta entonces ese número no recibe mensajes.";
  return estadoClavesWebhook360(env).map((c) => ({
    nombre: c.nombre,
    para,
    alPonerla,
    cortaSeUsa: false,
    estado: c.estado,
    detalle:
      c.estado === "propio"
        ? `${para} · con su propia palabra`
        : c.estado === "corto"
          ? `${para} · pendiente: tiene menos de ${LARGO_MINIMO_CLAVE_PROPIA_360} caracteres y no se usa (sigue la palabra compartida D360_WEBHOOK_CLAVE). ${alPonerla}`
          : `${para} · pendiente: sin ella sus avisos entran por la palabra compartida (D360_WEBHOOK_CLAVE). ${alPonerla}`,
  }));
}

/**
 * Cómo se comprueba que una migración se corrió: su tabla o vista, una columna que agrega, una función, un tipo nuevo en
 * un `check` o un permiso que da. Sin la 0954 (`fin_estado_migraciones`) solo se pueden comprobar tablas, vistas y
 * columnas (con una lectura); lo demás queda «sin comprobar».
 */
export type PruebaMigracion =
  | { tipo: "tabla" | "vista"; nombre: string }
  | { tipo: "columna"; nombre: string; columna: string }
  | { tipo: "funcion"; nombre: string }
  | { tipo: "check"; nombre: string; valor: string }
  | { tipo: "permiso"; nombre: string };

/** Todas las migraciones del portal (0900 en adelante, una por archivo de `supabase/migrations/`). */
export const MIGRACIONES_CLAVE: { migracion: string; que: string; prueba: PruebaMigracion }[] = [
  { migracion: "0900", que: "Vistas del Portal AF4", prueba: { tipo: "vista", nombre: "af4_pyl_mensual" } },
  { migracion: "0901", que: "Libro de movimientos", prueba: { tipo: "tabla", nombre: "fin_movimientos" } },
  { migracion: "0902", que: "Permiso del libro", prueba: { tipo: "permiso", nombre: "libro-movimientos" } },
  { migracion: "0903", que: "Clasificación", prueba: { tipo: "tabla", nombre: "fin_reglas" } },
  { migracion: "0904", que: "Flujo de caja y utilidades", prueba: { tipo: "tabla", nombre: "fin_socios" } },
  { migracion: "0905", que: "Cuentas por cobrar y por pagar", prueba: { tipo: "tabla", nombre: "fin_cartera" } },
  { migracion: "0906", que: "Nómina", prueba: { tipo: "tabla", nombre: "nom_personas" } },
  { migracion: "0907", que: "Bienes de uso", prueba: { tipo: "tabla", nombre: "fin_bienes_uso" } },
  { migracion: "0908", que: "Costos de mercancía", prueba: { tipo: "tabla", nombre: "fin_costos_lotes" } },
  { migracion: "0909", que: "Ventas por tienda", prueba: { tipo: "tabla", nombre: "ven_ordenes" } },
  { migracion: "0910", que: "Conciliación bancaria", prueba: { tipo: "tabla", nombre: "conc_extractos" } },
  { migracion: "0911", que: "Deliverys", prueba: { tipo: "tabla", nombre: "del_repartidores" } },
  { migracion: "0912", que: "Permiso del panel financiero", prueba: { tipo: "permiso", nombre: "panel-financiero" } },
  { migracion: "0913", que: "Presupuesto", prueba: { tipo: "tabla", nombre: "fin_presupuestos" } },
  { migracion: "0914", que: "Cierre de mes", prueba: { tipo: "tabla", nombre: "fin_cierres" } },
  { migracion: "0915", que: "Rentabilidad", prueba: { tipo: "funcion", nombre: "fin_capital_trabajo_al" } },
  { migracion: "0916", que: "Conciliación v2", prueba: { tipo: "columna", nombre: "conc_pares", columna: "del_semana" } },
  { migracion: "0917", que: "Interruptores del libro", prueba: { tipo: "columna", nombre: "fin_movimientos", columna: "reemplazado_en" } },
  { migracion: "0918", que: "Proyección de caja", prueba: { tipo: "tabla", nombre: "fin_proyeccion_ajustes" } },
  { migracion: "0919", que: "Valoración y tipos de presupuesto", prueba: { tipo: "funcion", nombre: "fin_presupuesto_tipo_de_seccion" } },
  { migracion: "0920", que: "Clientes y marketing", prueba: { tipo: "tabla", nombre: "cli_clientes" } },
  { migracion: "0921", que: "Tareas programadas", prueba: { tipo: "tabla", nombre: "fin_tareas_ejecuciones" } },
  { migracion: "0923", que: "Entidades y multimoneda", prueba: { tipo: "tabla", nombre: "fin_entidades" } },
  { migracion: "0924", que: "Fotos de la proyección", prueba: { tipo: "columna", nombre: "fin_proyeccion_fotos", columna: "saldo_minimo" } },
  { migracion: "0925", que: "Historial de importaciones", prueba: { tipo: "tabla", nombre: "fin_importaciones" } },
  { migracion: "0927", que: "Control del cierre", prueba: { tipo: "tabla", nombre: "fin_cierre_reaperturas" } },
  { migracion: "0928", que: "Calendario fiscal", prueba: { tipo: "tabla", nombre: "fin_obligaciones_fiscales" } },
  { migracion: "0929", que: "Estados financieros y notas", prueba: { tipo: "tabla", nombre: "fin_notas_mes" } },
  { migracion: "0930", que: "Balance general", prueba: { tipo: "tabla", nombre: "fin_balance_partidas" } },
  { migracion: "0931", que: "Tesorería", prueba: { tipo: "tabla", nombre: "fin_saldos_bancarios" } },
  { migracion: "0932", que: "Deuda", prueba: { tipo: "tabla", nombre: "fin_prestamos" } },
  { migracion: "0933", que: "Unidad económica", prueba: { tipo: "tabla", nombre: "mkt_meta_reglas" } },
  { migracion: "0934", que: "Funciones de unidad económica", prueba: { tipo: "funcion", nombre: "fin_ue_lineas" } },
  { migracion: "0935", que: "Compras y costos", prueba: { tipo: "tabla", nombre: "fin_compras_gastos" } },
  { migracion: "0937", que: "Reportes, envíos y respaldos", prueba: { tipo: "tabla", nombre: "fin_respaldos" } },
  { migracion: "0938", que: "Dropi al portal", prueba: { tipo: "tabla", nombre: "fin_dropi_mensual" } },
  { migracion: "0939", que: "Alertas de tesorería", prueba: { tipo: "check", nombre: "fin_alertas_tipo_check", valor: "tesoreria_pagos" } },
  { migracion: "0940", que: "Paquete bancario", prueba: { tipo: "tabla", nombre: "fin_paquetes_bancarios" } },
  { migracion: "0942", que: "Comité de dirección", prueba: { tipo: "tabla", nombre: "fin_comite_acta" } },
  { migracion: "0943", que: "Alerta de techo de pauta", prueba: { tipo: "check", nombre: "fin_alertas_tipo_check", valor: "pauta_techo" } },
  { migracion: "0944", que: "Planificación", prueba: { tipo: "tabla", nombre: "fin_plan_versiones" } },
  { migracion: "0945", que: "Funciones de planificación", prueba: { tipo: "funcion", nombre: "fin_plan_historia" } },
  { migracion: "0946", que: "Optimizar deuda, refinanciamiento y covenants", prueba: { tipo: "tabla", nombre: "fin_covenants" } },
  { migracion: "0947", que: "Alerta de covenants", prueba: { tipo: "check", nombre: "fin_alertas_tipo_check", valor: "tesoreria_covenant" } },
  { migracion: "0948", que: "Plan de compras y matriz de riesgos", prueba: { tipo: "tabla", nombre: "fin_riesgos" } },
  { migracion: "0949", que: "Evaluación de proyectos", prueba: { tipo: "tabla", nombre: "fin_proyectos" } },
  { migracion: "0950", que: "QuickBooks Online", prueba: { tipo: "tabla", nombre: "qbo_conexion" } },
  { migracion: "0951", que: "Monday.com", prueba: { tipo: "tabla", nombre: "mon_config" } },
  { migracion: "0952", que: "Precio de transferencia", prueba: { tipo: "tabla", nombre: "fin_precio_transferencia_reglas" } },
  { migracion: "0953", que: "Deshacer en todos los importadores", prueba: { tipo: "columna", nombre: "ven_ordenes", columna: "importacion_id" } },
  { migracion: "0954", que: "Plan de compras con el pronóstico y estado de las migraciones", prueba: { tipo: "funcion", nombre: "fin_estado_migraciones" } },
  { migracion: "0955", que: "Entidad México (MXN)", prueba: { tipo: "tabla", nombre: "fin_entidades" } },
  { migracion: "0956", que: "Ciclo de la orden de Shopify, plata contra entrega y conexión de tiendas", prueba: { tipo: "funcion", nombre: "ven_registrar_remesa" } },
  { migracion: "0957", que: "Pipeline de Shopify: contactos, notas, cobertura, remesas anulables, incidencias y cierre de mes", prueba: { tipo: "funcion", nombre: "ven_anular_remesa" } },
  { migracion: "0958", que: "WhatsApp de los pedidos de Shopify (Chatmaid)", prueba: { tipo: "tabla", nombre: "ven_whatsapp_mensajes" } },
  { migracion: "0959", que: "Webhooks de Shopify y salud de la conexión de cada tienda", prueba: { tipo: "tabla", nombre: "ven_shopify_webhooks" } },
  { migracion: "0960", que: "Comprobantes de entrega y de cobro de las órdenes de Shopify", prueba: { tipo: "tabla", nombre: "ven_orden_comprobantes" } },
  { migracion: "0961", que: "Enlace propio de cada mensajero para su web app", prueba: { tipo: "tabla", nombre: "ven_mensajero_enlaces" } },
  { migracion: "0962", que: "Tiendas al portal financiero: ventas por mes y efectivo contra entrega por cobrar", prueba: { tipo: "tabla", nombre: "fin_tiendas_mensual" } },
  { migracion: "0963", que: "La remesa contra entrega llega al libro de movimientos y al banco", prueba: { tipo: "funcion", nombre: "ven_remesa_al_libro" } },
  { migracion: "0964", que: "El EERR por canal se alimenta con las órdenes de Shopify", prueba: { tipo: "funcion", nombre: "fin_ingresos_desde_ordenes" } },
  { migracion: "0965", que: "Clientes de fulfillment (Clicksi): sus órdenes no son ventas nuestras", prueba: { tipo: "columna", nombre: "fin_unidades", columna: "cliente_fulfillment" } },
  { migracion: "0966", que: "Clicksi: tarifa de fulfillment por cobrar y su efectivo por remitir", prueba: { tipo: "funcion", nombre: "fin_sincronizar_fulfillment" } },
  { migracion: "0967", que: "El costo de las órdenes de Shopify entra al EERR por canal", prueba: { tipo: "funcion", nombre: "fin_costos_desde_ordenes" } },
  { migracion: "0968", que: "Etiquetas y franja horaria de las órdenes de tienda", prueba: { tipo: "columna", nombre: "ven_ordenes", columna: "franja" } },
  { migracion: "0969", que: "Tiempo de carga de cada página", prueba: { tipo: "tabla", nombre: "app_metricas" } },
  { migracion: "0970", que: "Envíos Delivery y Devoluciones: Monday dentro del sistema", prueba: { tipo: "tabla", nombre: "despacho_actividad" } },
  { migracion: "0971", que: "Envíos Delivery: archivar y restaurar una fila", prueba: { tipo: "columna", nombre: "mon_despachos", columna: "archivado_en" } },
  { migracion: "0972", que: "Cambios y reembolsos: el tablero de Monday dentro del sistema", prueba: { tipo: "tabla", nombre: "postventa_actividad" } },
  { migracion: "0980", que: "Alertas de desvío contra el presupuesto y de gastos fuera de lo normal", prueba: { tipo: "check", nombre: "fin_alertas_tipo_check", valor: "gasto_anomalo" } },
  { migracion: "0981", que: "Movimientos recurrentes del libro (plantillas que se registran solas cada mes)", prueba: { tipo: "tabla", nombre: "fin_recurrentes" } },
  { migracion: "0982", que: "Verificación de los respaldos financieros (que se puedan restaurar)", prueba: { tipo: "columna", nombre: "fin_respaldos", columna: "verificacion" } },
  { migracion: "0983", que: "Préstamos del grupo (entre países, socios y financistas)", prueba: { tipo: "tabla", nombre: "fin_grupo_movimientos" } },
  { migracion: "0984", que: "Libro: tiendas que asumen un gasto, lo pagó otra empresa y bien de uso desde el movimiento", prueba: { tipo: "tabla", nombre: "fin_movimiento_reparto" } },
  { migracion: "0985", que: "Costo de financiamiento por OC (tasa de los financistas) y paquetes extraviados en el libro", prueba: { tipo: "columna", nombre: "fin_grupo_partes", columna: "tasa_ciclo" } },
  { migracion: "0986", que: "Nota interna, plantillas de reparto, reglas que concilian solas, redondeo bancario y aviso de cuentas sin conciliar", prueba: { tipo: "columna", nombre: "fin_movimientos", columna: "nota_interna" } },
  { migracion: "0987", que: "Costo vigente por último lote o promedio de 12 meses, costos desde Compras y alerta de costo que sube", prueba: { tipo: "columna", nombre: "fin_costo_vigente", columna: "costo_promedio_12m" } },
  { migracion: "0988", que: "Ventas por tienda: ventas por día, por día de la semana y hora, y unidades por pedido", prueba: { tipo: "funcion", nombre: "ven_ventas_diarias" } },
  { migracion: "0989", que: "Préstamos del grupo: aportes, interés entre empresas, conciliación, y caja mínima por empresa", prueba: { tipo: "tabla", nombre: "fin_grupo_confirmaciones" } },
  { migracion: "0990", que: "Inventario contable: provisión por obsoleto, consignación y ajustes de conteo con aprobación", prueba: { tipo: "tabla", nombre: "fin_ajustes_inventario" } },
  { migracion: "0991", que: "Dropi: la ganancia acreditada se lee de la descripción de la billetera (salía en $0)", prueba: { tipo: "funcion", nombre: "fin_dropi_es_ganancia" } },
  { migracion: "0992", que: "Costos de producto: hoja única de Panamá por compra, costos asociados y costo por fecha del pedido", prueba: { tipo: "funcion", nombre: "fin_costo_hoja_en" } },
  // 0993 solo cambia el cuerpo de una función que existe desde la 0237 (y da un permiso propio): esta prueba no distingue si se corrió;
  // está para que la lista tenga todos los archivos. Su propia consulta final dice si quedó.
  { migracion: "0993", que: "Inventario: corregir lo recibido en una remisión sin autorización (permiso propio corregir-remision)", prueba: { tipo: "funcion", nombre: "wms_resolver_correccion_remision" } },
  { migracion: "0994", que: "Confirmación con IA encendida por tienda (solo Kenku por ahora)", prueba: { tipo: "columna", nombre: "tiendas", columna: "ia_confirma" } },
  { migracion: "0995", que: "Costos de producto: comisiones fuera del costo, financiamiento a mano, productos quitados y precios a Kenku y ClickSi", prueba: { tipo: "tabla", nombre: "fin_precios_tienda" } },
  { migracion: "0996", que: "Financiamientos por país (país del financiamiento y que paga), cuentas entre países y CxC/CxP por segmento y país", prueba: { tipo: "columna", nombre: "fin_grupo_movimientos", columna: "pais_paga" } },
  { migracion: "0997", que: "El libro de movimientos vuelve a leer la tienda (la tabla de reparto ya no confunde a la base)", prueba: { tipo: "funcion", nombre: "fin_movimiento_reparto_unidad_valida" } },
  { migracion: "0998", que: "No se puede borrar una tienda que tiene movimientos del libro repartidos", prueba: { tipo: "funcion", nombre: "fin_unidades_sin_repartos" } },
  { migracion: "0999", que: "CRM: la IA crea las tareas pendientes de un chat de WhatsApp", prueba: { tipo: "columna", nombre: "whatsapp_conversaciones", columna: "tareas_ia_en" } },
  { migracion: "1000", que: "Effi: las bodegas de los dropshippers con su stock y sus ventas de 30 días (Verificar con dropshipper)", prueba: { tipo: "columna", nombre: "effi_publicaciones", columna: "ventas_dropshippers_en" } },
  { migracion: "1001", que: "Libro: registro de cada movimiento que se borra (quién, cuándo y desde dónde)", prueba: { tipo: "tabla", nombre: "fin_movimientos_borrados" } },
  { migracion: "1002", que: "Financiamientos: pagos por lote (PAG-0001, comprobante y comentario) y préstamos entre países sin interés", prueba: { tipo: "tabla", nombre: "fin_financiamiento_pagos" } },
  { migracion: "1003", que: "Panel del repartidor: las llamadas al cliente y su resultado (me espera, no contestó, otro día)", prueba: { tipo: "tabla", nombre: "despacho_llamadas" } },
  { migracion: "1004", que: "Droplatam (México): plataforma aparte con sus productos, privatizaciones, dropshippers y ventas", prueba: { tipo: "tabla", nombre: "droplatam_publicaciones" } },
  { migracion: "1005", que: "Compras: quién paga cada pago y Pagos asignados a Finanzas", prueba: { tipo: "tabla", nombre: "compras_pagos_finanzas" } },
  { migracion: "1006", que: "Chat de tienda: la reacción con emoji queda guardada en el mensaje", prueba: { tipo: "columna", nombre: "tienda_chat_mensajes", columna: "reaccion" } },
  { migracion: "1007", que: "Compras: «Quién paga» es Finanzas PA (María José), MX (Andreina) o CR (Yanixia)", prueba: { tipo: "check", nombre: "wms_compras_pago1_quien_check", valor: "finanzas_mx" } },
  { migracion: "1008", que: "Finanzas: Droplatam aparte de Dropi México (una fila por mes, país y plataforma)", prueba: { tipo: "columna", nombre: "fin_dropi_mensual", columna: "plataforma" } },
  { migracion: "1009", que: "Compras: el pago de Finanzas guarda su comprobante y las órdenes que cubre", prueba: { tipo: "columna", nombre: "compras_pagos_finanzas", columna: "comprobante_id" } },
  { migracion: "1010", que: "Compras: «Quién paga» suma Finanzas VE, NI y HN y vuelven las demás formas de pago", prueba: { tipo: "check", nombre: "wms_compras_pago1_quien_check", valor: "prestamo_pais" } },
  { migracion: "1011", que: "Conciliación bancaria: un depósito de Dropi se vincula con su retiro cerrado", prueba: { tipo: "columna", nombre: "conc_pares", columna: "retiro_id" } },
  { migracion: "1012", que: "Conciliación bancaria: un pago de Compras › Pagos asignados se concilia y se desglosa en el libro", prueba: { tipo: "columna", nombre: "conc_pares", columna: "pago_financiamiento_id" } },
  { migracion: "1013", que: "Cambios y reembolsos: lo creado en el sistema se manda al tablero de Monday", prueba: { tipo: "columna", nombre: "mon_postventa", columna: "monday_id" } },
  { migracion: "1014", que: "Cambios y reembolsos: lo cambiado en Monday vuelve al sistema, y los asesores pueden crearlos", prueba: { tipo: "columna", nombre: "mon_postventa", columna: "monday_valores" } },
  { migracion: "1015", que: "Comunicación despacho: Novedades de los pedidos (lo que llegó distinto) y su gestión", prueba: { tipo: "columna", nombre: "despacho_pedidos_inventario_items", columna: "novedad_huella" } },
  { migracion: "1016", que: "Compras: la factura de cada compra como archivo, enlazada a su línea del libro", prueba: { tipo: "columna", nombre: "wms_compras", columna: "factura_ruta" } },
  { migracion: "1017", que: "Comunicación despacho: Retiros de bodega (la orden de retiro en PDF o imagen, para despacho)", prueba: { tipo: "columna", nombre: "despacho_retiros_bodega", columna: "archivo_ruta" } },
  { migracion: "1018", que: "Confirmación con IA de Costa Rica afinada con los pedidos reales (solo datos: instrucciones, ejemplos y palabras de zona)", prueba: { tipo: "tabla", nombre: "confirmacion_ia_ejemplos" } },
  { migracion: "1019", que: "Test productos: los tests en curso se leen solos de Meta y el cupo del mes (tests y gasto)", prueba: { tipo: "tabla", nombre: "testing_topes" } },
  { migracion: "1020", que: "Tu Winner: Colombia, Ecuador y Guatemala", prueba: { tipo: "check", nombre: "tuwinner_productos_pais_check", valor: "GT" } },
  { migracion: "1021", que: "Compras: Destino (antes Tienda) y Etiquetas en catálogo", prueba: { tipo: "columna", nombre: "wms_compras_tiendas", columna: "paises" } },
  { migracion: "1022", que: "Selección: banco de videos por producto (Ads Library y TikTok) y señales de Ads Library", prueba: { tipo: "tabla", nombre: "testing_videos" } },
  { migracion: "1023", que: "Pedidos de tienda: jornada de asesores (horarios, horas extra anotadas y reglas)", prueba: { tipo: "tabla", nombre: "jornada_asesores" } },
  { migracion: "1024", que: "Jornada de asesores: los asesores (de los permisos) y los horarios de arranque", prueba: { tipo: "tabla", nombre: "jornada_horarios" } },
  { migracion: "1025", que: "Jornada de asesores: horario de la coordinadora logística de Nuvo", prueba: { tipo: "tabla", nombre: "jornada_horarios" } },
  { migracion: "1026", que: "Jornada de asesores: horario nuevo desde una fecha (el anterior rige antes)", prueba: { tipo: "columna", nombre: "jornada_asesores", columna: "cambio_desde" } },
  { migracion: "1027", que: "Rendimiento para quien supervisa la jornada de los asesores (solo ve a los asesores)", prueba: { tipo: "tabla", nombre: "jornada_asesores" } },
  { migracion: "1028", que: "Conciliación: el pago de una tarjeta se concilia con su débito del banco", prueba: { tipo: "columna", nombre: "conc_pares", columna: "linea_par_id" } },
  { migracion: "1029", que: "Libro › Quién lo pagó: la tienda que pagó y la tienda dueña del gasto en Préstamos del grupo", prueba: { tipo: "columna", nombre: "fin_grupo_movimientos", columna: "acreedor_unidad_id" } },
  { migracion: "1030", que: "Selección: revisión con IA de cada video del test (país, precio, oferta, contacto, otra tienda)", prueba: { tipo: "columna", nombre: "testing_videos", columna: "revision" } },
  { migracion: "1031", que: "Selección recibe productos de la competencia que no tenemos (código CO-)", prueba: { tipo: "columna", nombre: "wms_seleccion_productos", columna: "competencia_clave" } },
  { migracion: "1032", que: "Costos de producto: aprobar o no el costo calculado de cada compra", prueba: { tipo: "columna", nombre: "fin_costos_lotes", columna: "aprobacion" } },
  { migracion: "1033", que: "Facturas del equipo: correos conectados, facturas leídas y suscripciones con su día de cobro", prueba: { tipo: "tabla", nombre: "fac_facturas" } },
  { migracion: "1034", que: "Facturas del equipo: más de un correo por persona", prueba: { tipo: "columna", nombre: "fac_gmail", columna: "id" } },
  { migracion: "1035", que: "Recepción, dañados y mermas: registro de diferencias de bodega, mermas y reclamos", prueba: { tipo: "tabla", nombre: "wms_diferencias" } },
  { migracion: "1036", que: "Tesorería › Entre tiendas: cuentas entre tiendas de una misma empresa, compensación y transferencia", prueba: { tipo: "columna", nombre: "fin_tiendas_cuentas", columna: "id" } },
  { migracion: "1037", que: "Producto › «Dónde se vende»: palabra clave, anunciantes, decisión y primer pedido por país", prueba: { tipo: "tabla", nombre: "producto_mercado" } },
  { migracion: "1038", que: "Configuración › «Días festivos»: aviso anual por correo con calendario", prueba: { tipo: "tabla", nombre: "festivos_envios" } },
  { migracion: "1039", que: "Días festivos: suma Costa Rica", prueba: { tipo: "check", nombre: "perfiles_festivos_pais_check", valor: "CR" } },
  { migracion: "1040", que: "Chat del pedido: números de pedido descartados por conversación", prueba: { tipo: "columna", nombre: "tienda_chat_conversaciones", columna: "pedidos_descartados" } },
  { migracion: "1041", que: "Producto › «Ya se compra como»: winners que ya se compran con otra ficha", prueba: { tipo: "tabla", nombre: "producto_comprado_como" } },
  { migracion: "1042", que: "Producto › «Dónde se vende»: la decisión por país es «pedir» o «no pedir»", prueba: { tipo: "check", nombre: "producto_mercado_decision_check", valor: "pedir" } },
  { migracion: "1043", que: "Filtro de productos › «Pasar a Compras»: la fila guarda la compra que se creó desde ella", prueba: { tipo: "columna", nombre: "wms_filtro_productos", columna: "compra_id" } },
  { migracion: "1044", que: "Agente de Compras: configuración, ejecuciones, acciones y alertas del agente", prueba: { tipo: "tabla", nombre: "agente_alertas" } },
  { migracion: "1045", que: "Seguridad: la función de la jornada de asesores (jornada_tramos) deja de estar abierta a la clave pública", prueba: { tipo: "funcion", nombre: "jornada_tramos" } },
  { migracion: "1046", que: "Filtro de productos: el estado del registro «Enviado a Cotización»", prueba: { tipo: "check", nombre: "wms_filtro_productos_estado_registro_check", valor: "enviado_cotizacion" } },
  { migracion: "1047", que: "Costa Rica: el rastreo de las guías en la página de la transportadora (Wyn, Moovin, Puerta a Puerta) y la actualización automática", prueba: { tipo: "tabla", nombre: "ven_rastreos" } },
  { migracion: "1048", que: "Pedidos Dropi: cada producto de cada orden con su ID de Dropi (costo de producto por orden y pestaña Costos del mes)", prueba: { tipo: "tabla", nombre: "dropi_orden_lineas" } },
  { migracion: "1049", que: "Pedidos Dropi: la transportadora de cada orden y lo que se anota de la devolución (llegada a despacho y observación)", prueba: { tipo: "tabla", nombre: "dropi_orden_seguimiento" } },
  { migracion: "1050", que: "Pedidos Dropi: las tablas de líneas y de seguimiento sin permiso público (solo el servidor)", prueba: { tipo: "tabla", nombre: "dropi_orden_seguimiento" } },
  { migracion: "1051", que: "Pedidos Dropi: Seguimiento de guías y dinero (alertas por guía, siniestros con su reclamo y cierre)", prueba: { tipo: "funcion", nombre: "dropi_seguimiento_guias" } },
  { migracion: "1052", que: "Pedidos Dropi: Cierre de mes (marca de cierre por orden, cierres guardados y movimientos tardíos)", prueba: { tipo: "tabla", nombre: "dropi_cierres" } },
  { migracion: "1053", que: "Costa Rica: los cambios de dirección que faltan pasar a Drop («Actualizar en Drop»)", prueba: { tipo: "tabla", nombre: "ven_cambios_drop" } },
  { migracion: "1054", que: "Pedidos Dropi: el cierre de un mes solo marca las órdenes de ese mes (corrige la regla de la 1052)", prueba: { tipo: "funcion", nombre: "dropi_fecha_entra_al_cierre" } },
  { migracion: "1055", que: "Costa Rica: «Actualizar en Drop» no pisa una dirección que alguien cambió en Drop (la dirección de antes y el conflicto)", prueba: { tipo: "columna", nombre: "ven_cambios_drop", columna: "conflicto" } },
  { migracion: "1056", que: "Llamadas: el registro de las llamadas a clientes con Zadarma (quién llamó, cuánto duró)", prueba: { tipo: "tabla", nombre: "ven_llamadas" } },
  { migracion: "1057", que: "Equipo › Puestos: el país de cada puesto (vacío = equipo central)", prueba: { tipo: "columna", nombre: "puestos", columna: "pais" } },
  { migracion: "1058", que: "Gestión de IDs › Por publicar: productos «En espera» (no se publican en Dropi por ahora)", prueba: { tipo: "tabla", nombre: "por_publicar_espera" } },
  { migracion: "1059", que: "Rendimiento y Jornada: cada minuto guarda los segundos desde el último uso y la hora exacta del aviso (uso estricto)", prueba: { tipo: "columna", nombre: "actividad_minutos", columna: "uso_hace_seg" } },
  { migracion: "1060", que: "Pedidos Dropi: alertas ajustadas (sin «varios pagos», las devoluciones de la B280 no esperan llegada, nueva «sin guía»)", prueba: { tipo: "funcion", nombre: "dropi_seguimiento_guias" } },
  { migracion: "1061", que: "Gestión de IDs Dropi: unidades por publicación (un pack de 2 cuesta 2 veces) y las publicaciones con ventas que faltaban, vinculadas", prueba: { tipo: "columna", nombre: "dropi_publicaciones", columna: "unidades_publicacion" } },
  { migracion: "1062", que: "Gestión de IDs Dropi: la publicación 8405 pasa a la variante #26 de Banda de Ejercicio con Pedales, donde está el costo", prueba: { tipo: "tabla", nombre: "dropi_publicaciones" } },
  { migracion: "1063", que: "WMS: salidas por venta (tienda → bodega, en sombra o activo)", prueba: { tipo: "tabla", nombre: "wms_tienda_bodega" } },
  { migracion: "1064", que: "Financiamientos: el comprobante del pago al proveedor y las órdenes que pagó juntas", prueba: { tipo: "tabla", nombre: "fin_financiamiento_desembolso_ordenes" } },
  { migracion: "1065", que: "Pedidos Dropi: detalle de cada orden (cantidad real, pago esperado, flete) y la alerta «pago distinto del esperado»", prueba: { tipo: "tabla", nombre: "dropi_orden_montos" } },
  { migracion: "1066", que: "Pedidos Dropi: el detalle de cada orden se lee solo de las ENTREGADAS", prueba: { tipo: "tabla", nombre: "dropi_orden_montos" } },
  { migracion: "1067", que: "Reportería de pedidos más rápida: los costos de las líneas en una sola pasada", prueba: { tipo: "funcion", nombre: "ven_reporteria_costos" } },
  { migracion: "1068", que: "SKU y código de barras automáticos en Shopify, con deshacer", prueba: { tipo: "tabla", nombre: "tienda_sku_cambios" } },
  { migracion: "1069", que: "Salidas por venta: el conteo del 7 dic en Kenku y, en sombra, Nuvo y Oferfy (solo cambia datos)", prueba: { tipo: "tabla", nombre: "wms_tienda_bodega" } },
  { migracion: "1070", que: "Avisos de SKU en Shopify: salen en pantalla, en cualquier módulo", prueba: { tipo: "check", nombre: "notificaciones_usuario_tipo_check", valor: "sku_shopify" } },
  { migracion: "1071", que: "Solicitud de inventario: la bodega de salida elegida queda guardada", prueba: { tipo: "columna", nombre: "despacho_pedidos_inventario_items", columna: "salida_elegida" } },
  { migracion: "1072", que: "Pérdidas de inventario al libro: más orígenes, retenido, y qué dañadas ya se enviaron a Finanzas", prueba: { tipo: "columna", nombre: "wms_stock", columna: "danado_registrado" } },
  { migracion: "1073", que: "Recepción: corregir lo recibido de un producto (con su historial y aviso a María José y Francis)", prueba: { tipo: "tabla", nombre: "wms_recepcion_correcciones" } },
  { migracion: "1074", que: "Pedidos Dropi: nombres por ID, costo desde las variantes, vínculos de septiembre y devoluciones según Dropi", prueba: { tipo: "tabla", nombre: "respaldo_dropi_vinculos_1074" } },
  { migracion: "1075", que: "Despacho: pistoleo de lo que sale y vuelve, y guías de Servientrega", prueba: { tipo: "tabla", nombre: "despacho_pistoleo" } },
  { migracion: "1078", que: "Eliminar una cuenta conservando su historial (quién hizo cada cosa)", prueba: { tipo: "columna", nombre: "perfiles", columna: "eliminado_en" } },
  { migracion: "1076", que: "Chat del pedido: un chat quitado vuelve a salir si el cliente escribe, y la ficha guarda todos los números del pedido", prueba: { tipo: "columna", nombre: "tienda_chat_conversaciones", columna: "descartados_en" } },
  { migracion: "1077", que: "Reportería de pedidos por ciclo: acceso, acreditación, observaciones, autorizaciones, cierre del mes y archivos de Servientrega", prueba: { tipo: "tabla", nombre: "rep_observaciones" } },
  { migracion: "1079", que: "Novedades de Solicitud de inventario: capturas y fotos de lo que se hizo (se pegan con Ctrl+V)", prueba: { tipo: "columna", nombre: "despacho_pedidos_inventario_items", columna: "novedad_adjuntos" } },
  { migracion: "1211", que: "Reportería: quién autoriza cambiar un pedido cerrado, y los roles de seguimiento y de conciliación", prueba: { tipo: "permiso", nombre: "tienda-reporteria-autorizar" } },
  { migracion: "1100", que: "Producto › «Se vende en»: resumen por producto y país de lo que la competencia ya vende", prueba: { tipo: "tabla", nombre: "producto_competencia" } },
  { migracion: "1200", que: "Espacios de trabajo: la lista de espacios y quién está en cada uno", prueba: { tipo: "tabla", nombre: "workspaces" } },
  { migracion: "1201", que: "Espacios de trabajo: cada dato dice de qué espacio es (parte 1 de 6)", prueba: { tipo: "columna", nombre: "actividad_minutos", columna: "workspace_id" } },
  { migracion: "1202", que: "Espacios de trabajo: cada dato dice de qué espacio es (parte 2 de 6)", prueba: { tipo: "columna", nombre: "dropi_productos_proveedor", columna: "workspace_id" } },
  { migracion: "1203", que: "Espacios de trabajo: cada dato dice de qué espacio es (parte 3 de 6)", prueba: { tipo: "columna", nombre: "fin_comite_acta", columna: "workspace_id" } },
  { migracion: "1204", que: "Espacios de trabajo: cada dato dice de qué espacio es (parte 4 de 6)", prueba: { tipo: "columna", nombre: "ia_consumo_config", columna: "workspace_id" } },
  { migracion: "1205", que: "Espacios de trabajo: cada dato dice de qué espacio es (parte 5 de 6)", prueba: { tipo: "columna", nombre: "qbo_pyg_mensual", columna: "workspace_id" } },
  { migracion: "1206", que: "Espacios de trabajo: cada dato dice de qué espacio es (parte 6 de 6)", prueba: { tipo: "columna", nombre: "ven_orden_notas", columna: "workspace_id" } },
  // La 1207 no deja nada que se pueda preguntar desde aquí; la 1208 no se deja correr sin ella.
  { migracion: "1207", que: "Espacios de trabajo: los códigos únicos lo son dentro de cada espacio", prueba: { tipo: "funcion", nombre: "espacio_diagnostico" } },
  { migracion: "1208", que: "Espacios de trabajo: la base no deja ver ni tocar lo de otro espacio", prueba: { tipo: "funcion", nombre: "espacio_diagnostico" } },
  { migracion: "1209", que: "Espacios de trabajo: cada espacio nuevo guarda sus propias conexiones y enciende sus tareas automáticas", prueba: { tipo: "tabla", nombre: "espacio_conexiones" } },
  { migracion: "1210", que: "Defectuosos: reembolso sin retiro (no mueve stock, llega a Mermas y marca la reportería)", prueba: { tipo: "columna", nombre: "wms_diferencias", columna: "postventa_item_id" } },
  { migracion: "1212", que: "Pedidos Dropi: la devolución llegó cuando Dropi la tiene «Dev Confirmada por Bodega», y la alerta «Devolución por confirmar»", prueba: { tipo: "columna", nombre: "ordenes", columna: "devolucion_confirmada" } },
  { migracion: "1213", que: "Por lanzar: «Crear en Meta (en pausa)» guarda lo que ya creó, para continuar sin duplicar", prueba: { tipo: "columna", nombre: "wms_productos_test", columna: "meta_lanzamiento" } },
  { migracion: "1214", que: "Costos de producto: historial del precio de venta a Kenku y ClickSi (cada precio con su fecha de vigencia)", prueba: { tipo: "columna", nombre: "fin_precios_tienda", columna: "vigente_desde" } },
  { migracion: "1215", que: "Dar de baja todo el stock: cada variante y bodega queda anotada en el registro de Defectuosos, todo o nada", prueba: { tipo: "funcion", nombre: "wms_baja_total" } },
  { migracion: "1216", que: "Banco de videos de Selección: el gancho de cada video, para recomendar los que venden en su tipo de producto", prueba: { tipo: "columna", nombre: "testing_videos", columna: "gancho_tipo" } },
  { migracion: "1217", que: "WMS por producto: la marca de «contado» en cada bodega (aunque coincida con el sistema) y el último conteo, para las etiquetas «Stock actualizado» y «WMS»", prueba: { tipo: "funcion", nombre: "wms_ultimo_conteo" } },
  // La 1218 reemplaza una función que ya existía: aquí solo se ve que la función está, no que sea la nueva (eso lo dice la revisión al final de su SQL; comprobado el 24 dic 2026).
  { migracion: "1218", que: "CRM: después de cada lectura de Dropi se escriben solo los pedidos nuevos o que cambiaron", prueba: { tipo: "funcion", nombre: "crm_sincronizar_ordenes" } },
  { migracion: "1219", que: "Tu Winner: lo que dice la etiqueta de la foto de cada ganador, para reconocer los nombres en clave", prueba: { tipo: "columna", nombre: "tuwinner_productos", columna: "foto_leida" } },
  { migracion: "1220", que: "Selección: «Buscar 10 videos», la búsqueda de cada producto en Ads Library y TikTok y lo que falta por revisar", prueba: { tipo: "columna", nombre: "wms_seleccion_productos", columna: "videos_busqueda" } },
  { migracion: "1221", que: "Oferta desde el costo en Alibaba y landing desde los videos elegidos", prueba: { tipo: "columna", nombre: "landings", columna: "guion" } },
  { migracion: "1222", que: "Cuentas por cobrar: el efectivo contra entrega de las tiendas de Costa Rica entra convertido a dólares", prueba: { tipo: "funcion", nombre: "fin_tasa_hoy" } },
  { migracion: "1223", que: "Ventas por tienda: lo de Costa Rica suma en dólares en ventas, márgenes, planificación y tesorería", prueba: { tipo: "vista", nombre: "ven_ordenes_usd" } },
  { migracion: "1224", que: "Costo de las ventas rápido: Planificación, Rentabilidad y Ventas por tienda ya no se cortan por tiempo", prueba: { tipo: "vista", nombre: "ven_lineas_costo_todas" } },
  { migracion: "1225", que: "Llegadas a puerto: la fecha en que Despacho recibió la mercancía, que se pide al archivar", prueba: { tipo: "columna", nombre: "compras_llegada_items", columna: "recepcionado_el" } },
  { migracion: "1226", que: "Entre países y Préstamos del grupo: comprobantes (imagen o PDF) en cada movimiento", prueba: { tipo: "columna", nombre: "fin_grupo_movimientos", columna: "comprobantes" } },
  { migracion: "1227", que: "Oferta VE: la tienda de Venezuela, su unidad y la entidad Venezuela en Finanzas", prueba: { tipo: "tabla", nombre: "fin_entidades" } },
  { migracion: "1229", que: "Confirmación con IA de Venezuela: configuración, instrucciones y ejemplos de Oferta VE", prueba: { tipo: "tabla", nombre: "confirmacion_ia_config" } },
  { migracion: "1228", que: "Salidas por venta: la «sombra» vuelve a anotar desde el 7 dic (solo cambia datos, no descuenta)", prueba: { tipo: "tabla", nombre: "wms_tienda_bodega" } },
  { migracion: "1230", que: "Conciliación bancaria: cobros de tiendas (líneas, comprobantes y pedidos cobrados)", prueba: { tipo: "tabla", nombre: "cob_lineas" } },
  { migracion: "1231", que: "Espacios de trabajo: los códigos de los comprobantes y de los reembolsos sin retiro son únicos dentro de cada espacio", prueba: { tipo: "tabla", nombre: "cob_comprobantes_espacio_clave_key" } },
  // Solo recalcula estadísticas: no crea nada que comprobar. Se mira la función de la 1208, que tiene que estar antes.
  { migracion: "1232", que: "Espacios de trabajo: la base recalcula sus estadísticas para que las lecturas pesadas no se corten (no cambia datos)", prueba: { tipo: "funcion", nombre: "espacio_diagnostico" } },
  { migracion: "1233", que: "Espacios de trabajo: las búsquedas por código vuelven a tener su índice y el costo de muchas ventas busca los códigos de una vez", prueba: { tipo: "funcion", nombre: "fin_productos_de_skus" } },
  { migracion: "1234", que: "Competencia de Droplatam: su catálogo con la cuenta de proveedor, aparte del de Dropi México (para «Se vende en» y Análisis de competencia)", prueba: { tipo: "tabla", nombre: "droplatam_competencia_productos" } },
  { migracion: "1235", que: "Marketing: Generador de videos (ideas, videos hechos por Claude y lo que se le enseña)", prueba: { tipo: "tabla", nombre: "gv_videos" } },
  // Cambia una vista que ya existía: no crea nada que comprobar. Se mira la función de la 1233, que tiene que estar antes.
  { migracion: "1236", que: "Clientes y marketing vuelve a abrir: el costo de todos los pedidos se busca de una vez (no cambia ningún costo)", prueba: { tipo: "funcion", nombre: "fin_productos_de_skus" } },
  { migracion: "1237", que: "Generador de videos: hacerlos también en la computadora de quien los pide, con su plan de Claude", prueba: { tipo: "tabla", nombre: "gv_computadoras" } },
  { migracion: "1238", que: "Monday: se lee el tablero de Jonathan Jimenez, repartidor nuevo (sus entregas no llegaban al sistema)", prueba: { tipo: "tabla", nombre: "mon_tableros_extra" } },
  { migracion: "1239", que: "Retiros de bodega: varios archivos en el mismo retiro", prueba: { tipo: "tabla", nombre: "despacho_retiros_bodega_archivos" } },
  { migracion: "1240", que: "Jornada de asesores: la tienda de cada asesor con fechas (se mueve sola cuando cambian sus permisos)", prueba: { tipo: "tabla", nombre: "jornada_tiendas" } },
  { migracion: "1241", que: "Estado del sistema: los checks armados con una lista ya no salen en falso como «sin correr»", prueba: { tipo: "funcion", nombre: "fin_check_permite" } },
  { migracion: "1242", que: "Respaldo de los chats de iComfly (todos los chats, también los no leídos más antiguos)", prueba: { tipo: "tabla", nombre: "tienda_chats_icomfly" } },
  { migracion: "1243", que: "Solicitud de inventario: «Productos nuevos» que inventario le manda a despacho", prueba: { tipo: "columna", nombre: "despacho_pedidos_inventario", columna: "tipo" } },
  { migracion: "1244", que: "App de los deliverys: «Cómo pagar» (QR y cuentas por tienda) y MiPOS por repartidor", prueba: { tipo: "tabla", nombre: "despacho_como_pagar" } },
  { migracion: "1245", que: "Deliverys: tarifa fuera de ruta y aprobación de fallidos en Control de envíos", prueba: { tipo: "columna", nombre: "mon_despachos", columna: "fallido_revision" } },
  { migracion: "1246", que: "Inventario: lo que sale de una talla se resta de su talla también donde se contó por talla", prueba: { tipo: "funcion", nombre: "wms_reparto_bodega_por_variante" } },
  { migracion: "1247", que: "Las variantes llevan el N.º de su producto principal", prueba: { tipo: "columna", nombre: "skus_maestros", columna: "numero_propio" } },
  { migracion: "1260", que: "Confirmación con IA de Venezuela afinada con el historial de Oferta VE (solo datos: instrucciones y ejemplos)", prueba: { tipo: "tabla", nombre: "confirmacion_ia_ejemplos" } },
  { migracion: "1248", que: "Guías de Servientrega con dos pedidos en la factura: el estado llega a los dos", prueba: { tipo: "columna", nombre: "tienda_guias", columna: "otras_ordenes" } },
  { migracion: "1249", que: "Cambios y reembolsos: plantilla única, Despacho valida y Finanzas paga (7 estados)", prueba: { tipo: "columna", nombre: "mon_postventa", columna: "etapa" } },
  { migracion: "1250", que: "Despacho: «Servientrega recogió» marca las guías que se llevaron", prueba: { tipo: "columna", nombre: "despacho_pistoleo", columna: "recogido_en" } },
  { migracion: "1251", que: "Envíos Delivery: Reprogramados y «Recibido en bodega»", prueba: { tipo: "columna", nombre: "mon_despachos", columna: "recibido_bodega_en" } },
  { migracion: "1252", que: "Envíos Delivery: entregas en parte (Entregado, por revisar)", prueba: { tipo: "columna", nombre: "mon_despachos", columna: "entrega_parcial" } },
  { migracion: "1253", que: "Envíos Delivery: falta un paquete y recibir el producto de un cambio", prueba: { tipo: "columna", nombre: "mon_despachos", columna: "retiro_recibido" } },
  { migracion: "1255", que: "App de los deliverys: foto al recoger y avisos con «Entendido»", prueba: { tipo: "columna", nombre: "despacho_avisos", columna: "visto_en" } },
  { migracion: "1256", que: "WMS: el reemplazo de un paquete perdido también se descuenta", prueba: { tipo: "tabla", nombre: "wms_reemplazos" } },
  { migracion: "1257", que: "Envíos Delivery: Cierres y Control de envíos con permiso propio", prueba: { tipo: "permiso", nombre: "despacho-ciudad-control" } },
  { migracion: "1258", que: "Tu Winner: «Ya lo compramos», lo marcado a mano como ya comprado", prueba: { tipo: "columna", nombre: "tuwinner_productos", columna: "comprado_marcado" } },
  { migracion: "1259", que: "Envíos Delivery: el cliente dice otro precio (lo aprueba atención al cliente)", prueba: { tipo: "columna", nombre: "mon_despachos", columna: "precio_estado" } },
  { migracion: "1262", que: "Aviso en pantalla cuando la IA de iComfly se queda sin créditos", prueba: { tipo: "check", nombre: "notificaciones_usuario_tipo_check", valor: "ia_icomfly" } },
  { migracion: "1263", que: "Prepublicación: precio, fotos y datos de lo que viene de Compras antes de publicarlo", prueba: { tipo: "tabla", nombre: "prepublicaciones" } },
  { migracion: "1264", que: "Cobros de tiendas: desconciliar una sola transacción de Yappy o MiPOS", prueba: { tipo: "columna", nombre: "conc_fuentes_cobro", columna: "no_cruzar" } },
  { migracion: "1265", que: "Bancos: registro de accesos, avisos y archivos por correo", prueba: { tipo: "columna", nombre: "conc_correo_archivos", columna: "huella" } },
  { migracion: "1266", que: "Tablero de Shen Zhen: foto real y especificaciones del producto antes de enviar", prueba: { tipo: "columna", nombre: "proveedor_pedidos", columna: "contenido_cantidad" } },
  { migracion: "1267", que: "Control de envíos: comprobantes del pago semanal del delivery", prueba: { tipo: "columna", nombre: "despacho_semanas", columna: "comprobantes_pago" } },
  { migracion: "1268", que: "Mensajes del chat que no salieron: se reintentan solos hasta 24 horas y se ven marcados en el pedido", prueba: { tipo: "tabla", nombre: "tienda_chat_salida" } },
  { migracion: "1269", que: "Chat de pedidos: desde dónde se marca un chat como leído, y reintento solo de archivos y plantillas que no salieron", prueba: { tipo: "columna", nombre: "tienda_chat_salida", columna: "tipo" } },
  { migracion: "1270", que: "Oferta VE: sus ventas en bolívares suman en dólares con la tasa del Banco Central", prueba: { tipo: "columna", nombre: "fin_unidades", columna: "moneda_ventas" } },
  { migracion: "1271", que: "Envíos Delivery: Cuentas con permiso propio, todas las fichas de Deimibel y un repartidor que ya no está", prueba: { tipo: "permiso", nombre: "despacho-ciudad-cuentas" } },
  { migracion: "1278", que: "Tablero de Shen Zhen: notas del producto (con la foto real, para pasar a Cotizado)", prueba: { tipo: "columna", nombre: "proveedor_pedidos", columna: "notas_producto" } },
  { migracion: "1276", que: "App del delivery: el cliente pagó por adelantado (apagado hasta encenderlo)", prueba: { tipo: "columna", nombre: "mon_despachos", columna: "adelanto_estado" } },
  { migracion: "1277", que: "Cobros de tiendas: varios pagos por pedido, propinas y guías cobradas dos veces", prueba: { tipo: "columna", nombre: "cob_pedidos", columna: "propina" } },
  { migracion: "1281", que: "Espacios de trabajo: lo que no dice su espacio solo ve Ecomfive, con las reglas puestas", prueba: { tipo: "funcion", nombre: "espacio_sin_cabecera" } },
  { migracion: "1280", que: "Desempeño › Proveeduría: metas de unidades por país", prueba: { tipo: "columna", nombre: "desempeno_metas", columna: "netas" } },
  { migracion: "1279", que: "Dropi en Finanzas: la actualización diaria ya no se corta por tiempo y el efectivo de transportistas va en dólares", prueba: { tipo: "columna", nombre: "del_transportistas_vistos", columna: "monedas" } },
  { migracion: "1284", que: "Envíos Delivery › Devoluciones: orden de llegada (cuándo llegó cada fila)", prueba: { tipo: "columna", nombre: "mon_despachos", columna: "llegada_en" } },
  { migracion: "1283", que: "Rendimiento y Jornada: quiénes están conectados en iComfly, por persona (presencia)", prueba: { tipo: "tabla", nombre: "icomfly_presencia" } },
  { migracion: "1282", que: "Pedidos de tienda: el precio de cada producto y el subtotal se ven como en Shopify (precio de lista de cada línea)", prueba: { tipo: "columna", nombre: "ven_orden_lineas", columna: "precio_lista" } },
  { migracion: "1261", que: "Selección: «¿Lo tenemos?» y la lista de vendidos sin registro", prueba: { tipo: "tabla", nombre: "testing_ya_vendidos" } },
];

/** Lo que se muestra de una prueba («Falta …»). */
export function describirPrueba(p: PruebaMigracion): string {
  if (p.tipo === "columna") return `${p.nombre}.${p.columna}`;
  if (p.tipo === "check") return `«${p.valor}» en ${p.nombre}`;
  if (p.tipo === "permiso") return `permiso ${p.nombre}`;
  if (p.tipo === "funcion") return `${p.nombre}()`;
  return p.nombre;
}

/** Lo que se le manda a `fin_estado_migraciones` (jsonb): una fila por migración. */
export const pruebasParaSql = (lista = MIGRACIONES_CLAVE) =>
  lista.map((m) => ({ migracion: m.migracion, tipo: m.prueba.tipo, nombre: m.prueba.nombre, extra: "columna" in m.prueba ? m.prueba.columna : "valor" in m.prueba ? m.prueba.valor : null }));

export type EstadoTarea = "ok" | "error" | "atrasada" | "corriendo" | "nunca";

/** Horas que pueden pasar entre dos ejecuciones antes de decir que una tarea está atrasada (con margen). */
export function horasEsperadas(t: Pick<DefTareaProgramada, "dias" | "diaMes">): number {
  if (t.diaMes) return 32 * 24;
  if (t.dias.length) return Math.ceil((7 / t.dias.length) * 24) + 12;
  return 26;
}

/** El estado de una tarea según su última ejecución y la hora de ahora. */
export function estadoTarea(
  t: Pick<DefTareaProgramada, "dias" | "diaMes">,
  ultima: { inicio: string; fin: string | null; ok: boolean | null } | null,
  ahora: Date,
): EstadoTarea {
  if (!ultima) return "nunca";
  const horas = (ahora.getTime() - Date.parse(ultima.inicio)) / 3_600_000;
  if (!ultima.fin) return horas > 2 ? "error" : "corriendo";
  if (ultima.ok === false) return "error";
  return horas > horasEsperadas(t) ? "atrasada" : "ok";
}

/** Días desde un instante (redondeado hacia abajo); null sin fecha. */
export function diasDesde(iso: string | null | undefined, ahora: Date): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : Math.max(0, Math.floor((ahora.getTime() - t) / 86_400_000));
}

/** La última fila por clave (las filas vienen de la más nueva a la más vieja). */
export function ultimaPor<T>(filas: T[], clave: (f: T) => string): Map<string, T> {
  const m = new Map<string, T>();
  for (const f of filas) if (!m.has(clave(f))) m.set(clave(f), f);
  return m;
}
