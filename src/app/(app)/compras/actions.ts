"use server";

import { revalidatePath } from "next/cache";
import { QUIEN_PAGA } from "@/lib/compras/pagos-finanzas";
import { after } from "next/server";
import { leerAlAbrir, soloLoTocado } from "@/lib/compras/cambios-ficha";
import { activarTareasDeLlegada } from "@/lib/crm/tareas-servidor";
import { errorFaltaParaCotizar, faltaDeFicha, leerNotas, pideFichaAlCotizar, textoFalta } from "@/lib/proveedor/especificaciones";
import { rutaPropia, rutaEnCarpeta } from "@/lib/seguridad/ruta-almacen";
import { createServiceClient } from "@/lib/supabase/server";
import { hoyPanama } from "@/lib/af4/fecha";
import { sincronizarCostosCompras } from "@/lib/finanzas/sincronizar-costos-compras";
import { ETAPAS_HOJA } from "@/lib/finanzas/hoja-costos";
import { descontinuadoEn } from "@/lib/producto/descontinuado-pais";
import { registrarAuditoria, registrarAuditoriaLote } from "@/lib/auditoria";
import { MENSAJE_ACCION_BLOQUEADA, requireModulo, requireModuloEscritura, getUsuarioActual } from "@/lib/auth";
import { EMOJIS_REACCION } from "@/lib/compras/reacciones";
import { detectarAdjunto, MAX_ADJUNTOS_COMENTARIO, MAX_BYTES_ADJUNTO, nombreSeguro } from "@/lib/compras/adjuntos";
import { avisarLlegada } from "@/lib/compras/llegadas-servidor";
import { aprobarFiltrosDeCompras } from "@/lib/compras/aprobar-filtro";
import { llegadaDeEtapa } from "@/lib/compras/llegadas-avisos";
import { cierreAlCambiarEtapa, combinarLista, MAX_COMPRAS_LOTE, type ModoLote } from "@/lib/compras/lote";
import { mencionadosValidos, notificarMenciones } from "@/lib/menciones";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { estimarPlanificacion, nuevaPlanificacion, type Estimacion, type TiemposTransito } from "@/lib/compras/planificacion";
import { cargarTiempos, claveTransito } from "@/lib/compras/tiempos-datos";
import { descargarPublico } from "@/lib/seguridad/url-externa";
import { detectarImagen } from "@/lib/seguridad/imagen";
import { agenteDeLista, ESTADOS_COMPRA, ETAPAS_COMPRA, numeroOC, proveedorDeLista, VIAS_ENVIO } from "./def-compras";
import { CAMPOS_EDITABLES, campoEditable, normalizarValor, textoDeValor, type ValorCampo } from "./def-edicion-compras";
import { accionPermitidaEnCompras, campoEditable as campoEditableParaRol, campoOculto, celdaEditable, cambioVisibleEnActividad, comentarioSinMonto, ES_ALCANCE_LIMITADO, restriccionesDe, sinColumnasBloqueadas, textoSinMonto, type RestriccionesCompras } from "./permisos-compras";
import { fotoDeProducto, fotosPorNombre } from "@/lib/compras/foto-producto";
import { sinAccesoACompras, sinAccesoALinea, SIN_ACCESO_PAIS } from "./acceso-compras";
import { leerMetricasDescripcion, metricasDeTest, precioUnidad, textoLogistica, type Cotizacion, type TestParaCotizacion } from "@/lib/compras/cotizacion";

const ETAPAS_VALIDAS: Set<string> = new Set(ETAPAS_COMPRA.map((e) => e.valor));
const ESTADOS_VALIDOS: Set<string> = new Set(ESTADOS_COMPRA.map((e) => e.valor));
const VIAS_VALIDAS: Set<string> = new Set(VIAS_ENVIO.map((v) => v.valor));
const ES_ID = (v: string) => /^[0-9a-fA-F-]{8,64}$/.test(v);

// --- Países permitidos (migración 0087) -----------------------------------------------------------------------------
// Quien tiene países limitados solo ve y cambia las compras de esos países (y las de Importadora si la tiene). La lista
// ya llega filtrada (`cargarCompras`), pero cada acción lo vuelve a comprobar: el servidor no se fía de lo que pide la página.
// (El acceso por compra vive en ./acceso-compras: lo comparten «Pagos a Shen Zhen» y el Tablero de Shen Zhen.)

// --- Lo afinado en Usuarios y roles (pestañas, acciones, campos y alcance de Compras) ---------------------------------------
// La pantalla ya esconde lo que la persona no puede ver o hacer, pero cada acción lo vuelve a comprobar aquí: es la barrera real.
const SIN_PERMISO_DATO = "Tu rol no puede cambiar este dato.";

/** Lo que tiene limitado la persona dentro de Compras. */
async function restriccionesActuales(): Promise<RestriccionesCompras> {
  return restriccionesDe((await getUsuarioActual())?.afinado.compras);
}

/** El error si la acción está bloqueada para la persona (por ejemplo «anular»); null si la puede usar. */
async function accionBloqueadaEnCompras(accion: string): Promise<string | null> {
  return accionPermitidaEnCompras(await restriccionesActuales(), accion) ? null : MENSAJE_ACCION_BLOQUEADA;
}


/** «a, b ,c» → ["a", "b", "c"] (sin vacíos ni repetidos). */
const listaDeTexto = (texto: string | null): string[] => [...new Set((texto ?? "").split(",").map((x) => x.trim()).filter(Boolean))];

// La foto del producto vive en el mismo bucket público que Filtros y las fichas de producto Shopify/Dropi.
const BUCKET_FOTOS = "wms-productos";
const PREFIJO_URL_PUBLICA = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${BUCKET_FOTOS}/`;

/** Da permiso (URL firmada) para subir la foto directo desde el navegador, sin pasar el archivo por la acción. */
export async function prepararSubidaFotoCompra(nombreArchivo: string): Promise<{ ruta: string; token: string } | { error: string }> {
  await requireModuloEscritura("compras");
  if (typeof nombreArchivo !== "string" || !nombreArchivo.trim()) return { error: "El archivo no tiene nombre." };

  const ruta = `compras/${crypto.randomUUID()}/${Date.now()}-${nombreArchivo.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-120)}`;
  const { data, error } = await createServiceClient().storage.from(BUCKET_FOTOS).createSignedUploadUrl(ruta);
  if (error || !data) return { error: error?.message ?? "No se pudo preparar la subida." };
  return { ruta, token: data.token };
}

/**
 * La foto real de una compra desde una imagen de internet (arrastrada a la ficha): el servidor la descarga —solo de sitios
 * públicos, hasta 5 MB y revisando que sea de verdad una imagen— y la sube como `prepararSubidaFotoCompra`. Devuelve su ruta.
 */
export async function subirFotoCompraDesdeUrl(direccion: string): Promise<{ ruta: string } | { error: string }> {
  await requireModuloEscritura("compras");
  const descarga = await descargarPublico(String(direccion ?? "").trim(), 5 * 1024 * 1024);
  if ("error" in descarga) return descarga;
  const imagen = detectarImagen(descarga.bytes.slice(0, 64));
  if (!imagen) return { error: "Eso no es una imagen JPG, PNG, WebP o GIF." };
  const ruta = `compras/${crypto.randomUUID()}/${Date.now()}-web.${imagen.extension}`;
  const { error } = await createServiceClient().storage.from(BUCKET_FOTOS).upload(ruta, descarga.bytes, { contentType: imagen.tipo });
  if (error) return { error: "No se pudo guardar la imagen." };
  return { ruta };
}

/** Borra del bucket una foto que ya no queda referenciada (se reemplazó o se quitó). Nunca lanza. */
async function borrarFotoSiEsNuestra(url: string | null) {
  // Solo una foto de la carpeta de este módulo (compras/<uuid>/…): nunca la de un producto u otra ficha del mismo bucket.
  const ruta = rutaPropia(url, PREFIJO_URL_PUBLICA, "compras");
  if (!ruta) return;
  // Se llama después de guardar o borrar la fila: si otra fila todavía usa la foto (alguien copió su dirección en otra
  // ficha), no se borra. Si la consulta falla, tampoco.
  const supabase = createServiceClient();
  const { count, error } = await supabase.from("wms_compras").select("id", { count: "exact", head: true }).eq("foto_url", url);
  if (error || (count ?? 0) > 0) return;
  // Tampoco si está entre las fotos que se prepararon en Prepublicación.
  const preparadas = await supabase.from("prepublicaciones").select("id", { count: "exact", head: true }).contains("fotos", JSON.stringify([ruta]));
  if (preparadas.error || (preparadas.count ?? 0) > 0) return;
  await supabase.storage.from(BUCKET_FOTOS).remove([ruta]);
}

const numeroOptativo = (formData: FormData, campo: string): number | null => {
  const texto = formData.get(campo) as string | null;
  return texto && texto !== "" ? Number(texto) : null;
};

const textoOptativo = (formData: FormData, campo: string): string | null => {
  const texto = (formData.get(campo) as string | null)?.trim();
  return texto ? texto : null;
};

const fechaOptativa = (formData: FormData, campo: string): string | null => (formData.get(campo) as string) || null;
/** Un valor de «Quién lo paga» que está en la lista; cualquier otro, sin asignar. */
const quienPagaDeLista = (v: string | null): string | null => (v && QUIEN_PAGA.some((q) => q.valor === v) ? v : null);

/** Los campos comunes a crear y actualizar (todo lo que no sea el nombre, la etapa o el país). */
function leerCambios(formData: FormData) {
  return {
    foto_url: textoOptativo(formData, "foto_url"),
    // De la lista (`PROVEEDORES_COMPRA`); una compra vieja con otro proveedor lo conserva tal cual.
    proveedor: proveedorDeLista(textoOptativo(formData, "proveedor")),
    agente_envio: agenteDeLista(textoOptativo(formData, "agente_envio")),
    venta_importacion: formData.get("venta_importacion") === "si",
    // Una o varias tiendas por orden, como etiquetas (24 nov 2026).
    tiendas: listaDeTexto(textoOptativo(formData, "tiendas")),
    qty_total: numeroOptativo(formData, "qty_total"),
    monto_total: numeroOptativo(formData, "monto_total"),
    primer_pago: numeroOptativo(formData, "primer_pago"),
    segundo_pago: numeroOptativo(formData, "segundo_pago"),
    pagado_a_proveedor: numeroOptativo(formData, "pagado_a_proveedor"),
    // Quién paga cada pago (migración 1005): solo viaja si la ficha lo mostró (sin la migración no se manda y no se toca).
    ...(formData.has("pago1_quien") ? { pago1_quien: quienPagaDeLista(textoOptativo(formData, "pago1_quien")) } : {}),
    ...(formData.has("pago2_quien") ? { pago2_quien: quienPagaDeLista(textoOptativo(formData, "pago2_quien")) } : {}),
    factura: formData.get("factura") === "on",
    financiamiento: formData.get("financiamiento") === "on",
    fecha_limite: fechaOptativa(formData, "fecha_limite"),
    fecha_llegada: fechaOptativa(formData, "fecha_llegada"),
    fecha_llegada_puerto: fechaOptativa(formData, "fecha_llegada_puerto"),
    fecha_pago_1: fechaOptativa(formData, "fecha_pago_1"),
    fecha_pago_2: fechaOptativa(formData, "fecha_pago_2"),
    fecha_envio: fechaOptativa(formData, "fecha_envio"),
    // Una sola vía de envío (se guarda como lista por las compras de antes que llevaban dos).
    via_envio: formData.getAll("via_envio").map(String).filter((v) => VIAS_VALIDAS.has(v)).slice(0, 1),
    etiquetas: listaDeTexto(textoOptativo(formData, "etiquetas")),
    url_producto: textoOptativo(formData, "url_producto"),
    descripcion: textoOptativo(formData, "descripcion"),
    // La nota para Shen Zhen solo viaja en la ficha de una compra de Shen Zhen: si no viene, no se toca.
    ...(formData.has("nota_proveedor") ? { nota_proveedor: textoOptativo(formData, "nota_proveedor")?.slice(0, 600) ?? null } : {}),
  };
}

/**
 * Tipo y país de la compra: una de país lleva su país (por código); una de Importadora nunca lleva país (es un servicio a
 * un cliente, no una compra nuestra) y guarda a dónde se entrega en `paises_destino`.
 */
async function leerTipoYPais(formData: FormData): Promise<{ tipo: string; pais_id: string | null; paises_destino: string[] } | { error: string }> {
  const tipo = formData.get("tipo") === "importacion" ? "importacion" : "pais";
  const permitidos = (await getUsuarioActual())?.paisesPermitidos ?? null;
  if (tipo === "importacion") {
    if (!puedeVerPais(permitidos, null)) return { error: SIN_ACCESO_PAIS };
    return { tipo, pais_id: null, paises_destino: listaDeTexto(textoOptativo(formData, "paises_destino")) };
  }
  const codigo = String(formData.get("pais") ?? "");
  if (!codigo) return { error: "Elige el país de la compra." };
  if (!puedeVerPais(permitidos, codigo)) return { error: SIN_ACCESO_PAIS };
  const { data } = await createServiceClient().from("paises").select("id").eq("codigo", codigo).maybeSingle();
  if (!data) return { error: "País no válido." };
  return { tipo, pais_id: data.id as string, paises_destino: [] };
}

// --- Planificación automática (`src/lib/compras/planificacion.ts`) ---------------------------------------------------
// No se escribe: es el mes de la llegada estimada (fecha de envío + lo que tardaron los envíos anteriores de su país por su
// vía). Se calcula al crear la compra y cada vez que cambia su fecha de envío, su vía, su país o su tipo.

// `claveTransito` y `cargarTiempos` viven en src/lib/compras/tiempos-datos.ts (también los usa el portal del proveedor).

/** La planificación que tendría una compra con estos datos (para verla en la ficha antes de guardar). */
export async function estimarPlanificacionCompra(tipo: string, pais: string, vias: string[], fechaEnvio: string): Promise<Estimacion | null> {
  await requireModulo("compras");
  let paisId: string | null = null;
  if (tipo !== "importacion") {
    const { data } = await createServiceClient().from("paises").select("id").eq("codigo", String(pais ?? "")).maybeSingle();
    if (!data) return null;
    paisId = data.id as string;
  }
  const validas = (Array.isArray(vias) ? vias : []).map(String).filter((v) => VIAS_VALIDAS.has(v));
  return estimarPlanificacion(await cargarTiempos(), claveTransito(tipo, paisId), validas, /^\d{4}-\d{2}-\d{2}$/.test(String(fechaEnvio)) ? String(fechaEnvio) : null);
}

/** Si el cambio de una celda o de un lote mueve la planificación (la fecha de envío o la vía). */
const MUEVE_PLANIFICACION = new Set(["fechaEnvio", "viaEnvio"]);
type DatosEnvio = { tipo: string; pais_id: string | null; via_envio: string[] | null; fecha_envio: string | null; planificacion: string | null };
/** La planificación de una compra después de cambiarle la fecha de envío o la vía (una celda o un lote). */
function planificacionTrasCambio(tiempos: TiemposTransito, actual: DatosEnvio, columna: string, valor: unknown): string | null {
  const despues = { ...actual, [columna]: valor } as DatosEnvio;
  return nuevaPlanificacion(
    tiempos,
    { fechaEnvio: actual.fecha_envio, planificacion: actual.planificacion },
    { clave: claveTransito(despues.tipo, despues.pais_id), vias: despues.via_envio ?? [], fechaEnvio: despues.fecha_envio },
  );
}

/**
 * El código de una compra nueva: el siguiente del correlativo de su país, o de Importadora («ECOM01-0450»). Sin prefijo
 * configurado para ese país (Configuración › Países) la compra se crea sin código.
 */
async function siguienteCodigo(tipo: string, paisId: string | null): Promise<string | null> {
  const supabase = createServiceClient();
  let clave = "importacion";
  if (tipo === "pais") {
    const { data } = await supabase.from("paises").select("codigo").eq("id", paisId).maybeSingle();
    if (!data) return null;
    clave = data.codigo as string;
  }
  const { data } = await supabase.rpc("wms_siguiente_codigo_compra", { p_clave: clave });
  return (data as string | null) ?? null;
}

/** Un cambio de un dato de una compra para su Actividad: el campo y los valores ya en palabras («—» si no había). */
interface CambioActividad {
  campo: string;
  antes: string | null;
  despues: string | null;
}

/**
 * Anota en la Actividad de una compra cualquier cambio (que no sea etapa ni estado, que van con `anotarEventos`), con quién
 * lo hizo y la hora, como la actividad de ClickUp. Lo usan la ficha, las celdas de la lista y el bloque «Productos».
 */
async function anotarCambios(compraId: string, cambios: CambioActividad[]) {
  const reales = cambios.filter((c) => c.antes !== c.despues);
  if (reales.length === 0) return;
  const usuario = await getUsuarioActual();
  const autor = usuario?.nombre || usuario?.email || null;
  const ahora = Date.now();
  // Varios cambios del mismo guardado llevan milisegundos distintos (la base no repite campo + valor + hora).
  await createServiceClient()
    .from("wms_compra_eventos")
    .insert(reales.map((c, i) => ({ compra_id: compraId, campo: c.campo, valor_antes: c.antes, valor_despues: c.despues, ocurrido_en: new Date(ahora + i).toISOString(), autor, origen: "sistema" })));
}

const dinero = (n: number) => n.toLocaleString("es-PA", { style: "currency", currency: "USD", currencyDisplay: "narrowSymbol", minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** «1.040 u. · $1.270,00» (sin costo, solo las unidades). */
const textoLinea = (cantidad: number, costo: number | null) =>
  `${cantidad.toLocaleString("es-PA")} u.${costo !== null ? ` · ${dinero(Math.round(cantidad * costo * 100) / 100)}` : ""}`;

/** Otros datos de la ficha (fuera de las celdas de la lista) que también quedan en la Actividad. */
const OTROS_CAMPOS: { campo: string; columna: string }[] = [
  { campo: "nombre", columna: "nombre" },
  { campo: "descripcion", columna: "descripcion" },
  { campo: "urlProducto", columna: "url_producto" },
  { campo: "notaProveedor", columna: "nota_proveedor" },
  { campo: "planificacion", columna: "planificacion" },
  { campo: "foto", columna: "foto_url" },
  { campo: "paisesDestino", columna: "paises_destino" },
];
/** Una lista en orden fijo, para que el mismo contenido en otro orden (vías de envío, etiquetas) no cuente como cambio. */
const ordenada = (v: unknown) => (Array.isArray(v) ? [...v].map(String).sort() : v);
const textoSimple = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : Array.isArray(v) ? (v.length ? v.join(", ") : "—") : String(v));

/** Anota los cambios de etapa y de estado con su hora: de ahí salen los tiempos por etapa del tablero de compras. */
async function anotarEventos(compraId: string, antes: { etapa: string; estado: string } | null, despues: { etapa: string; estado: string }) {
  const usuario = await getUsuarioActual();
  const autor = usuario?.nombre || usuario?.email || null;
  const filas = (["etapa", "estado"] as const)
    .filter((campo) => !antes || antes[campo] !== despues[campo])
    .map((campo) => ({ compra_id: compraId, campo, valor_antes: antes ? antes[campo] : null, valor_despues: despues[campo], autor, origen: "sistema" }));
  if (filas.length) await createServiceClient().from("wms_compra_eventos").insert(filas);
}

/**
 * Pasar compras a «06 - Llegada a Puerto» o «07 - En Bodega» avisa a quien le toca (migración 0304): se hace después de responder, con todas las compras del cambio como una
 * sola llegada. Otra etapa no hace nada.
 */
async function avisarCambioDeEtapa(etapa: string, compraIds: string[]) {
  if (compraIds.length === 0) return;
  // Una compra que llega a En Producción (o más allá) aprueba su fila de Filtro de productos (22 dic 2026).
  await aprobarFiltrosDeCompras(createServiceClient(), etapa, compraIds);
  // La hoja de Costos de producto (0992) toma sola las compras de Panamá que pasan a En Bodega o Completado, y suelta las
  // que salen de ahí. Después de responder: un fallo aquí nunca deshace el cambio de etapa.
  after(() => sincronizarCostosCompras(createServiceClient(), hoyPanama()).catch(() => undefined));
  if (!llegadaDeEtapa(etapa)) return;
  const usuario = await getUsuarioActual();
  const autor = { id: usuario?.id ?? null, nombre: usuario?.nombre || usuario?.email || null };
  after(() => avisarLlegada(createServiceClient(), { etapa, compraIds, autor }));
}

/**
 * Una compra de la hoja de Costos de producto (En Bodega o Completado) que se corrige en Compras (unidades, monto, sus
 * productos, la fecha de llegada) vuelve a leerse en la hoja, después de responder: antes solo se leía al cambiar la etapa,
 * con «Traer compras» o en la tarea diaria, y la hoja seguía con el dato viejo (16 dic 2026, pedido de María José).
 */
function refrescarHojaCostos(compraIds: string[]) {
  if (!compraIds.length) return;
  after(async () => {
    const supabase = createServiceClient();
    const { data } = await supabase.from("wms_compras").select("etapa").in("id", compraIds.slice(0, 300));
    if (!(data ?? []).some((c) => ETAPAS_HOJA.has(String(c.etapa)))) return;
    await sincronizarCostosCompras(supabase, hoyPanama()).catch(() => undefined);
  });
}

/** Devuelve el error como valor, no lo lanza: en producción Next.js oculta el mensaje de una excepción de una acción. */
export async function crearCompra(formData: FormData): Promise<{ error?: string; codigo?: string | null; id?: string }> {
  const creador = await requireModuloEscritura("compras");
  const bloqueada = await accionBloqueadaEnCompras("crear");
  if (bloqueada) return { error: bloqueada };
  const limites = restriccionesDe(creador.afinado.compras);
  // El nombre es opcional (venía de ClickUp; una compra con productos se titula por su N.º OC). Sin nombre, toma su código.
  const nombreEscrito = String(formData.get("nombre") ?? "").trim();
  const etapa = (formData.get("etapa") as string) || "cotizar";
  const estado = (formData.get("estado") as string) || "backlog";

  if (!ETAPAS_VALIDAS.has(etapa)) return { error: "Elige una etapa válida." };
  if (!ESTADOS_VALIDOS.has(estado)) return { error: "Elige un estado válido." };

  const tipoYPais = await leerTipoYPais(formData);
  if ("error" in tipoYPais) return tipoYPais;

  // Los productos que se eligieron al crearla (mismo bloque «Productos» que la ficha). Se revisan todos antes de crear nada.
  let lineas: { sku: string; cantidad: number; costo: number | null }[] = [];
  try {
    const crudo = JSON.parse(String(formData.get("productos") || "[]")) as unknown;
    lineas = Array.isArray(crudo) ? crudo.map((l) => ({ sku: String(l?.sku ?? ""), cantidad: Number(l?.cantidad), costo: l?.costo === null || l?.costo === undefined ? null : Number(l.costo) })) : [];
  } catch {
    return { error: "Los productos de la compra no son válidos." };
  }
  if (!campoEditableParaRol(limites, "monto")) lineas = lineas.map((l) => ({ ...l, costo: null }));
  if (lineas.length > 0 && tipoYPais.tipo !== "pais") return { error: "Solo las compras de un país llevan productos del inventario." };
  if (new Set(lineas.map((l) => l.sku)).size !== lineas.length) return { error: "Hay un producto repetido en la compra." };
  for (const l of lineas) {
    if (!ES_ID(l.sku)) return { error: "Hay un producto que no es válido." };
    if (!ES_CANTIDAD(l.cantidad)) return { error: "Las cantidades deben ser números enteros mayores que cero." };
    if (!ES_COSTO(l.costo)) return { error: "Hay un costo unitario que no es válido." };
    const sku = await productoComprable(l.sku, tipoYPais.pais_id);
    if ("error" in sku) return sku;
  }

  const supabase = createServiceClient();
  const codigo = await siguienteCodigo(tipoYPais.tipo, tipoYPais.pais_id);
  const nombre = nombreEscrito || codigo || "Orden de compra";
  // Lo que la persona no puede cambiar no entra (un campo oculto no viaja en el formulario).
  const datos = sinColumnasBloqueadas(leerCambios(formData), limites);
  const planificacion = datos.fecha_envio
    ? nuevaPlanificacion(await cargarTiempos(), null, { clave: claveTransito(tipoYPais.tipo, tipoYPais.pais_id), vias: datos.via_envio ?? [], fechaEnvio: datos.fecha_envio })
    : null;
  const { data, error } = await supabase
    .from("wms_compras")
    .insert({ ...tipoYPais, nombre, etapa, estado, ...datos, planificacion, codigo, creado_por: creador.id, ...(limites.alcance === "asignadas" ? { asignado_a: creador.id } : {}) })
    .select("id")
    .single();
  if (error) return { error: error.message };
  await anotarEventos(data.id, null, { etapa, estado });

  if (lineas.length > 0) {
    const usuario = await getUsuarioActual();
    const agregadas: CambioActividad[] = [];
    for (const l of lineas) {
      const { error: errorLinea } = await supabase.rpc("wms_agregar_item_compra", { p_compra: data.id, p_sku: l.sku, p_cantidad: l.cantidad, p_costo: l.costo, p_lote: null, p_origen: "sistema", p_usuario: usuario?.id ?? null });
      // Con el id: quien la creó desde Filtro de productos la enlaza igual, y no nace otra al reintentar.
      if (errorLinea) return { error: `La compra se creó, pero un producto no se pudo agregar: ${errorLinea.message}`, codigo, id: data.id as string };
      const { data: sku } = await supabase.from("skus_maestros").select("codigo, nombre").eq("id", l.sku).maybeSingle();
      agregadas.push({ campo: "productoAgregado", antes: null, despues: `${sku?.codigo ?? ""} · ${sku?.nombre ?? ""} · ${textoLinea(l.cantidad, l.costo)}` });
    }
    await sincronizarCantidad(data.id);
    await anotarCambios(data.id, agregadas);
  }

  await registrarAuditoria({ accion: "crear_compra", entidad: "wms_compras", entidadId: data.id, detalle: codigo ? `${codigo} · ${nombre}` : nombre });
  revalidatePath("/compras");
  return { codigo, id: data.id as string };
}

/**
 * Lo que tendrá una compra nueva si se crea ahora (para verlo antes de crearla): el código del país (el siguiente de su
 * correlativo, sin gastarlo) y el N.º OC. Si otra persona crea una antes, al crear se usa el siguiente libre.
 */
export async function vistaPreviaCompra(clave: string): Promise<{ codigo: string | null; numero: number }> {
  await requireModulo("compras");
  const supabase = createServiceClient();
  const [correlativo, ultima] = await Promise.all([
    clave ? supabase.from("wms_compras_correlativo").select("prefijo, ultimo").eq("clave", String(clave)).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("wms_compras").select("numero").order("numero", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const c = correlativo.data as { prefijo: string | null; ultimo: number } | null;
  return {
    codigo: c?.prefijo ? `${c.prefijo}-${String(Number(c.ultimo) + 1).padStart(4, "0")}` : null,
    numero: Number((ultima.data as { numero: number } | null)?.numero ?? 0) + 1,
  };
}

/**
 * Pasar una compra a «Cotizado» desde Por cotizar o Enviado a cotización pide la foto real y las notas del producto (31 dic 2026, pedido de Hernán), igual que en el portal de Shen Zhen. Las notas
 * solo las lleva una compra que está en su portal: a las demás se les pide la foto. Devuelve el aviso con lo que falta, o null. `fotoNueva`: la foto que se está guardando con el mismo cambio.
 */
async function faltaParaCotizado(compras: { id: string; etapa: string }[], etapa: string, fotoNueva?: string | null): Promise<string | null> {
  const ids = compras.filter((c) => pideFichaAlCotizar(c.etapa, etapa)).map((c) => c.id);
  if (!ids.length) return null;
  const supabase = createServiceClient();
  const [{ data: filas, error }, { data: pedidos, error: errorPedidos }] = await Promise.all([
    supabase.from("wms_compras").select("id, numero, foto_url").in("id", ids),
    supabase.from("proveedor_pedidos").select("compra_id, foto_real_ruta, notas_producto").eq("visible", true).in("compra_id", ids),
  ]);
  if (error || errorPedidos) return "No se pudo revisar la foto real y las notas del producto. Inténtalo de nuevo.";
  const porCompra = new Map((pedidos ?? []).map((p) => [p.compra_id as string, p]));
  const faltan = (filas ?? []).flatMap((c) => {
    const p = porCompra.get(c.id as string);
    const foto = (fotoNueva === undefined ? (c.foto_url as string | null) : fotoNueva) ?? (p?.foto_real_ruta as string | null | undefined);
    const falta = faltaDeFicha(foto, p ? leerNotas(p.notas_producto) : "sin portal");
    return falta.length ? [{ numero: numeroOC(Number(c.numero)), falta }] : [];
  });
  if (!faltan.length) return null;
  const pista = faltan.some((f) => f.falta.includes("notas")) ? " Las notas las escribe Shen Zhen en su portal, al cotizar." : "";
  if (compras.length === 1) return `${errorFaltaParaCotizar(faltan[0].falta)}${pista}`;
  const lista = faltan.slice(0, 5).map((f) => `${f.numero} (${textoFalta(f.falta)})`).join("; ");
  return `No se cambió ninguna. Para pasar a Cotizado falta en ${faltan.length === 1 ? "1 compra" : `${faltan.length} compras`}: ${lista}${faltan.length > 5 ? "…" : ""}.${pista}`;
}

/** Edita cualquier dato de una compra ya creada — todo junto, desde su ficha. */
export async function actualizarCompra(formData: FormData): Promise<{ error?: string; aviso?: string }> {
  const usuario = await requireModuloEscritura("compras");
  // Si con esto llega una compra (fecha de llegada o completada), se activan las tareas del CRM que la esperaban (29 oct 2026).
  after(() => activarTareasDeLlegada(createServiceClient()));
  const limites = restriccionesDe(usuario.afinado.compras);
  const id = formData.get("id") as string;
  const nombreEscrito = String(formData.get("nombre") ?? "").trim();
  // La etapa y el estado que llegan solo valen si la persona puede cambiarlos; si no, la compra se queda como estaba.
  const puedeEtapa = campoEditableParaRol(limites, "etapa");
  const puedeEstado = campoEditableParaRol(limites, "estado");
  const etapaDelFormulario = formData.get("etapa") as string;
  const estadoDelFormulario = formData.get("estado") as string;
  if (typeof id !== "string" || !ES_ID(id)) return { error: "Compra no válida." };
  const sinAcceso = await sinAccesoACompras([id]);
  if (sinAcceso) return { error: sinAcceso };

  if (puedeEstado && !ESTADOS_VALIDOS.has(estadoDelFormulario)) return { error: "Elige un estado válido." };

  const supabase = createServiceClient();
  const { data: actualCompleta } = await supabase.from("wms_compras").select("*").eq("id", id).single();
  const actual = actualCompleta as Record<string, unknown> & { foto_url: string | null; etapa: string; estado: string } | null;
  // Cómo estaba la ficha al abrirse (14 dic 2026): lo que la persona no tocó no se escribe, así no pisa lo que otra persona
  // cambió mientras la tenía abierta. Sin esto (una ficha abierta antes de publicar), se guarda todo como antes.
  const alAbrir = actual ? leerAlAbrir(formData.get("_inicial")) : null;
  const tocado = (campo: string) => !alAbrir || String(formData.get(campo) ?? "").trim() !== String(alAbrir.get(campo) ?? "").trim();
  const choques: string[] = [];

  const tocoTipoPais = !alAbrir || ["tipo", "pais", "paises_destino"].some(tocado);
  const tipoYPaisLeido = tocoTipoPais ? await leerTipoYPais(formData) : null;
  if (tipoYPaisLeido && "error" in tipoYPaisLeido) return tipoYPaisLeido;
  const tipoYPais = tipoYPaisLeido ?? {
    tipo: String(actual?.tipo ?? "pais"),
    pais_id: (actual?.pais_id as string | null) ?? null,
    paises_destino: (actual?.paises_destino as string[] | null) ?? [],
  };
  const etapa = puedeEtapa && tocado("etapa") ? etapaDelFormulario : String(actual?.etapa ?? etapaDelFormulario);
  const estado = puedeEstado && tocado("estado") ? estadoDelFormulario : String(actual?.estado ?? estadoDelFormulario);
  if (alAbrir && actual) {
    if (etapa !== actual.etapa && actual.etapa !== alAbrir.get("etapa")) choques.push("etapa");
    if (estado !== actual.estado && actual.estado !== alAbrir.get("estado")) choques.push("estado");
  }
  // Una compra que sigue en una etapa que ya no se elige (la migración 0098 las mueve) puede guardarse sin cambiarla.
  if (!ETAPAS_VALIDAS.has(etapa) && etapa !== actual?.etapa) return { error: "Elige una etapa válida." };
  // Sin nombre se conserva el que tenía (el nombre es opcional: el título sale del N.º OC o del código).
  const nombre = (tocado("nombre") ? nombreEscrito : "") || String(actual?.nombre ?? "") || String(actual?.codigo ?? "") || "Orden de compra";
  // Lo que la persona no puede cambiar (un dato oculto o de solo ver) no se toca: un campo oculto no viaja en el formulario y se guardaría vacío.
  const leidos = sinColumnasBloqueadas(leerCambios(formData), limites);
  let tocados: Partial<typeof leidos> = leidos;
  if (alAbrir && actual) {
    const r = soloLoTocado(leidos, sinColumnasBloqueadas(leerCambios(alAbrir), limites), actual);
    tocados = r.cambios;
    choques.push(...r.choques);
  }
  const sinFicha = actual ? await faltaParaCotizado([{ id, etapa: actual.etapa }], etapa, tocados.foto_url) : null;
  if (sinFicha) return { error: sinFicha };
  const { qty_total, monto_total, ...resto } = tocados;
  // Con productos vinculados, la cantidad y el monto los calcula el bloque «Productos»: el formulario no los pisa.
  const { count: lineas } = await supabase.from("wms_compra_items").select("id", { count: "exact", head: true }).eq("compra_id", id);
  const sinPlanificar = (lineas ?? 0) > 0 ? resto : { ...resto, ...(qty_total !== undefined ? { qty_total } : {}), ...(monto_total !== undefined ? { monto_total } : {}) };
  // Lo que mueve la planificación (la fecha de envío y la vía), con lo que ya tenía si la persona no puede cambiar la vía.
  const fechaEnvioNueva = resto.fecha_envio !== undefined ? resto.fecha_envio : ((actual?.fecha_envio as string | null) ?? null);
  const viasNuevas: string[] = resto.via_envio !== undefined ? resto.via_envio : ((actual?.via_envio as string[] | null) ?? []);
  // La planificación se vuelve a calcular solo si cambió lo que la mueve (si no, guardar otro dato la movería sola cada vez
  // que llega un envío nuevo al historial).
  const mueve =
    !actual ||
    (actual.fecha_envio ?? null) !== fechaEnvioNueva ||
    JSON.stringify(ordenada(actual.via_envio ?? [])) !== JSON.stringify(ordenada(viasNuevas)) ||
    actual.tipo !== tipoYPais.tipo ||
    (actual.pais_id ?? null) !== tipoYPais.pais_id;
  const planificacion = mueve
    ? nuevaPlanificacion(
        await cargarTiempos(),
        actual ? { fechaEnvio: (actual.fecha_envio as string | null) ?? null, planificacion: (actual.planificacion as string | null) ?? null } : null,
        { clave: claveTransito(tipoYPais.tipo, tipoYPais.pais_id), vias: viasNuevas, fechaEnvio: fechaEnvioNueva },
      )
    : ((actual?.planificacion as string | null) ?? null);
  const cambios = { ...sinPlanificar, planificacion };
  // Al cerrar (completado o descartado) se sella la fecha de cierre; al reabrir se quita.
  const cierra = etapa === "completado" || etapa === "descartado";
  const cerrado_en = cierra ? (actual && (actual.etapa === "completado" || actual.etapa === "descartado") ? undefined : new Date().toISOString()) : null;
  const { error } = await supabase
    .from("wms_compras")
    .update({ ...tipoYPais, nombre, etapa, estado, ...cambios, ...(cerrado_en !== undefined ? { cerrado_en } : {}), actualizado_en: new Date().toISOString() })
    .eq("id", id);
  if (error) return { error: error.message };
  if (actual) {
    await anotarEventos(id, { etapa: actual.etapa, estado: actual.estado }, { etapa, estado });
    if (actual.etapa !== etapa) await avisarCambioDeEtapa(etapa, [id]);
    else refrescarHojaCostos([id]);
    // Lo demás que cambió en la ficha, en palabras, para la Actividad.
    const nuevo: Record<string, unknown> = { ...actual, ...tipoYPais, nombre, ...cambios };
    await anotarCambios(id, [
      ...Object.entries(CAMPOS_EDITABLES)
        .filter(([clave]) => clave !== "etapa" && clave !== "estado")
        .map(([clave, def]) => ({ campo: clave, antes: textoDeValor(def, ordenada(actual[def.columna])), despues: textoDeValor(def, ordenada(nuevo[def.columna])) })),
      ...OTROS_CAMPOS.map((c) => ({ campo: c.campo, antes: textoSimple(actual[c.columna]), despues: textoSimple(nuevo[c.columna]) })),
    ]);
  }

  if (actual && cambios.foto_url !== undefined && actual.foto_url !== cambios.foto_url) await borrarFotoSiEsNuestra(actual.foto_url);

  revalidatePath("/compras");
  if (choques.length) {
    const nombres = [...new Set(choques.map(nombreDeColumna))];
    return { aviso: `Mientras tenías la ficha abierta, otra persona también cambió ${nombres.join(", ")}. Quedó lo que pusiste tú.` };
  }
  return {};
}

/** El nombre de un dato de la compra para los avisos (por su columna). */
function nombreDeColumna(columna: string): string {
  const def = Object.values(CAMPOS_EDITABLES).find((d) => d.columna === columna);
  if (def) return `«${def.etiqueta}»`;
  const otros: Record<string, string> = {
    etapa: "la etapa",
    estado: "el estado",
    nombre: "el nombre",
    descripcion: "la descripción",
    url_producto: "la URL del producto",
    nota_proveedor: "la nota para Shen Zhen",
    foto_url: "la foto",
    paises_destino: "los países de destino",
    pago1_quien: "quién paga el 1.er pago",
    pago2_quien: "quién paga el 2.º pago",
  };
  return otros[columna] ?? columna;
}

/**
 * Cambia **un solo dato** de una compra, desde su celda en la lista (la ficha, en cambio, guarda todo junto). Lo que llega se
 * vuelve a validar aquí con las mismas reglas de la celda (`normalizarValor`). Cambiar la etapa hace lo mismo que en la
 * ficha: sella o quita la fecha de cierre y deja el evento con su hora. No llama a `revalidatePath`: la lista ya muestra el
 * cambio y rearmar toda la página de Compras por cada celda la haría lenta. Devuelve el error como valor.
 */
export async function actualizarCampoCompra(
  id: string,
  campo: string,
  bruto: unknown,
): Promise<{ error?: string; cerradoEn?: string | null; planificacion?: string | null }> {
  await requireModuloEscritura("compras");
  after(() => activarTareasDeLlegada(createServiceClient()));
  if (typeof id !== "string" || !ES_ID(id)) return { error: "Compra no válida." };
  const def = campoEditable(String(campo));
  if (!def) return { error: "Ese dato no se edita aquí." };
  if (!celdaEditable(await restriccionesActuales(), String(campo))) return { error: SIN_PERMISO_DATO };
  const normalizado = normalizarValor(def, bruto);
  if ("error" in normalizado) return normalizado;
  const sinAcceso = await sinAccesoACompras([id]);
  if (sinAcceso) return { error: sinAcceso };

  const supabase = createServiceClient();
  const { data } = await supabase.from("wms_compras").select(`${def.columna}, etapa, estado, tipo, pais_id, via_envio, fecha_envio, planificacion`).eq("id", id).maybeSingle();
  const actual = data as unknown as Record<string, unknown> | null;
  if (!actual) return { error: "La compra ya no existe." };
  const sinFicha = campo === "etapa" ? await faltaParaCotizado([{ id, etapa: String(actual.etapa) }], String(normalizado.valor)) : null;
  if (sinFicha) return { error: sinFicha };

  if (def.soloSinProductos) {
    const { count } = await supabase.from("wms_compra_items").select("id", { count: "exact", head: true }).eq("compra_id", id);
    if ((count ?? 0) > 0) return { error: "Con productos vinculados, esto se calcula de ellos." };
  }

  const cambios: Record<string, unknown> = { [def.columna]: normalizado.valor, actualizado_en: new Date().toISOString() };
  let cerradoEn: string | null | undefined;
  if (campo === "etapa") {
    const cierra = normalizado.valor === "completado" || normalizado.valor === "descartado";
    const yaCerrada = actual.etapa === "completado" || actual.etapa === "descartado";
    cerradoEn = cierra ? (yaCerrada ? undefined : new Date().toISOString()) : null;
    if (cerradoEn !== undefined) cambios.cerrado_en = cerradoEn;
  }
  const planificacion = MUEVE_PLANIFICACION.has(campo) ? planificacionTrasCambio(await cargarTiempos(), actual as unknown as DatosEnvio, def.columna, normalizado.valor) : undefined;
  if (planificacion !== undefined) cambios.planificacion = planificacion;

  const { error } = await supabase.from("wms_compras").update(cambios).eq("id", id);
  if (error) return { error: error.message.length < 200 ? error.message : "No se pudo guardar el cambio." };

  if (campo === "etapa" || campo === "estado") {
    await anotarEventos(
      id,
      { etapa: String(actual.etapa), estado: String(actual.estado) },
      { etapa: campo === "etapa" ? String(normalizado.valor) : String(actual.etapa), estado: campo === "estado" ? String(normalizado.valor) : String(actual.estado) },
    );
    if (campo === "etapa" && String(actual.etapa) !== String(normalizado.valor)) await avisarCambioDeEtapa(String(normalizado.valor), [id]);
  }
  if (campo !== "etapa") refrescarHojaCostos([id]);
  if (campo !== "etapa" && campo !== "estado") {
    await anotarCambios(id, [
      { campo, antes: textoDeValor(def, actual[def.columna]), despues: textoDeValor(def, normalizado.valor) },
      ...(planificacion !== undefined ? [{ campo: "planificacion", antes: textoSimple(actual.planificacion), despues: textoSimple(planificacion) }] : []),
    ]);
  }
  await registrarAuditoria({
    accion: "editar_campo_compra",
    entidad: "wms_compras",
    entidadId: id,
    antes: { [def.etiqueta]: textoDeValor(def, actual[def.columna]) },
    despues: { [def.etiqueta]: textoDeValor(def, normalizado.valor) },
  });
  return { ...(cerradoEn === undefined ? {} : { cerradoEn }), ...(planificacion === undefined ? {} : { planificacion }) };
}

/**
 * Cambia **un mismo dato de varias compras a la vez**, desde la barra que sale al marcarlas en la lista (como las acciones en
 * lote de ClickUp: por ejemplo, ponerle a todas las compras de un envío su etiqueta, su fecha límite o su planificación).
 * Valida con las mismas reglas que una celda (`normalizarValor`) y cada compra deja lo mismo que dejaría el cambio hecho
 * una por una: la fecha de cierre al cambiar la etapa, el evento de etapa o estado, su línea en la Actividad y la
 * auditoría. Con las etiquetas, `agregar` y `quitar` respetan las que cada compra ya tenía. La cantidad y el monto de una
 * compra con productos no se tocan (se calculan de ellos): esas se cuentan en `omitidas`. Devuelve el error como valor.
 */
export async function actualizarCampoComprasLote(
  ids: string[],
  campo: string,
  bruto: unknown,
  modo: ModoLote = "poner",
): Promise<{ error?: string; aplicadas?: { id: string; valor: ValorCampo; cerradoEn?: string | null; planificacion?: string | null }[]; omitidas?: number }> {
  await requireModuloEscritura("compras");
  after(() => activarTareasDeLlegada(createServiceClient()));
  const bloqueada = await accionBloqueadaEnCompras("lote");
  if (bloqueada) return { error: bloqueada };
  if (!celdaEditable(await restriccionesActuales(), String(campo))) return { error: SIN_PERMISO_DATO };
  if (!Array.isArray(ids) || ids.length === 0) return { error: "Marca al menos una compra." };
  const unicos = [...new Set(ids.map(String))];
  if (unicos.length > MAX_COMPRAS_LOTE) return { error: `Se pueden cambiar hasta ${MAX_COMPRAS_LOTE} compras a la vez.` };
  if (unicos.some((id) => !ES_ID(id))) return { error: "Hay una compra que no es válida." };
  const sinAcceso = await sinAccesoACompras(unicos);
  if (sinAcceso) return { error: sinAcceso };
  const def = campoEditable(String(campo));
  if (!def) return { error: "Ese dato no se edita aquí." };
  if (modo !== "poner" && (def.tipo !== "lista" || (modo !== "agregar" && modo !== "quitar"))) return { error: "Ese cambio solo sirve para las etiquetas." };
  const normalizado = normalizarValor(def, bruto);
  if ("error" in normalizado) return normalizado;

  const supabase = createServiceClient();
  const { data } = await supabase.from("wms_compras").select(`id, ${def.columna}, etapa, estado, tipo, pais_id, via_envio, fecha_envio, planificacion`).in("id", unicos);
  const actuales = new Map(((data ?? []) as unknown as (Record<string, unknown> & { id: string })[]).map((c) => [c.id, c]));

  // Con productos vinculados, la cantidad y el monto se calculan de ellos: esas compras no se tocan.
  const conProductos = new Set<string>();
  if (def.soloSinProductos) {
    const { data: lineas } = await supabase.from("wms_compra_items").select("compra_id").in("compra_id", unicos);
    for (const l of lineas ?? []) conProductos.add(String(l.compra_id));
  }
  const objetivo = unicos.filter((id) => actuales.has(id) && !conProductos.has(id));
  const omitidas = unicos.length - objetivo.length;
  if (objetivo.length === 0) return { error: def.soloSinProductos && conProductos.size ? "Con productos vinculados, esto se calcula de ellos." : "Las compras ya no existen.", omitidas };

  const sinFicha = campo === "etapa" ? await faltaParaCotizado(objetivo.map((id) => ({ id, etapa: String(actuales.get(id)!.etapa) })), String(normalizado.valor)) : null;
  if (sinFicha) return { error: sinFicha };

  const ahora = new Date().toISOString();
  const nuevoValor = (id: string): ValorCampo => {
    const antes = actuales.get(id)![def.columna];
    return def.tipo === "lista" ? combinarLista(Array.isArray(antes) ? antes.map(String) : [], modo, normalizado.valor as string[]) : normalizado.valor;
  };

  // La fecha de envío o la vía mueven la planificación de cada compra (según su país).
  const tiempos = MUEVE_PLANIFICACION.has(campo) ? await cargarTiempos() : null;
  const planificacionDe = new Map<string, string | null>();
  if (tiempos) for (const id of objetivo) planificacionDe.set(id, planificacionTrasCambio(tiempos, actuales.get(id) as unknown as DatosEnvio, def.columna, nuevoValor(id)));

  // Las que quedan con el mismo valor (y la misma regla de cierre) se guardan juntas, en una sola escritura.
  const grupos = new Map<string, { ids: string[]; cambios: Record<string, unknown> }>();
  const cerradoEnDe = new Map<string, string | null>();
  for (const id of objetivo) {
    const valor = nuevoValor(id);
    const cambios: Record<string, unknown> = { [def.columna]: valor, actualizado_en: ahora };
    let cierre = "";
    if (campo === "etapa") {
      const accion = cierreAlCambiarEtapa(String(actuales.get(id)!.etapa), String(normalizado.valor));
      if (accion === "sellar") cambios.cerrado_en = ahora;
      if (accion === "quitar") cambios.cerrado_en = null;
      cierre = accion;
      if (accion !== "mantener") cerradoEnDe.set(id, accion === "sellar" ? ahora : null);
    }
    if (planificacionDe.has(id)) cambios.planificacion = planificacionDe.get(id) ?? null;
    const clave = `${JSON.stringify(valor)}|${cierre}|${planificacionDe.get(id) ?? ""}`;
    const grupo = grupos.get(clave) ?? { ids: [], cambios };
    grupo.ids.push(id);
    grupos.set(clave, grupo);
  }
  const resultados = await Promise.all([...grupos.values()].map((g) => supabase.from("wms_compras").update(g.cambios).in("id", g.ids)));
  const fallo = resultados.find((r) => r.error);
  if (fallo?.error) {
    // Pudo quedar guardada una parte: se vuelve a leer la lista para que se vea lo que de verdad quedó.
    revalidatePath("/compras/lista");
    return { error: fallo.error.message.length < 200 ? fallo.error.message : "No se pudo guardar el cambio." };
  }

  // Actividad, eventos y auditoría: una línea por compra que de verdad cambió, con una sola escritura cada una.
  const usuario = await getUsuarioActual();
  const autor = usuario?.nombre || usuario?.email || null;
  const base = Date.now();
  const cambiaron = objetivo.filter((id) => JSON.stringify(ordenada(actuales.get(id)![def.columna])) !== JSON.stringify(ordenada(nuevoValor(id))));
  if (cambiaron.length > 0) {
    const filas = cambiaron.map((id, i) => {
      const antes = actuales.get(id)!;
      return {
        compra_id: id,
        campo,
        valor_antes: campo === "etapa" || campo === "estado" ? String(antes[campo]) : textoDeValor(def, antes[def.columna]),
        valor_despues: campo === "etapa" || campo === "estado" ? String(normalizado.valor) : textoDeValor(def, nuevoValor(id)),
        // La base no repite compra + campo + valor + hora: cada compra lleva unos milisegundos distintos.
        ocurrido_en: new Date(base + i).toISOString(),
        autor,
        origen: "sistema",
      };
    });
    // La planificación que se movió con ese cambio, en su propia línea de la Actividad.
    const movidas = cambiaron.filter((id) => planificacionDe.has(id) && (planificacionDe.get(id) ?? null) !== ((actuales.get(id)!.planificacion as string | null) ?? null));
    const filasPlan = movidas.map((id, i) => ({
      compra_id: id,
      campo: "planificacion",
      valor_antes: textoSimple(actuales.get(id)!.planificacion),
      valor_despues: textoSimple(planificacionDe.get(id)),
      ocurrido_en: new Date(base + cambiaron.length + i).toISOString(),
      autor,
      origen: "sistema",
    }));
    await supabase.from("wms_compra_eventos").insert([...filas, ...filasPlan]);
    // Las que pasaron a Llegada a Puerto o a En Bodega (juntas, como una sola llegada) avisan a Logística o a Pagos.
    if (campo === "etapa") await avisarCambioDeEtapa(String(normalizado.valor), cambiaron);
    else refrescarHojaCostos(cambiaron);
    await registrarAuditoriaLote(
      cambiaron.map((id) => ({
        accion: "editar_campo_compra",
        entidad: "wms_compras",
        entidadId: id,
        detalle: `En lote (${cambiaron.length} compras)`,
        antes: { [def.etiqueta]: textoDeValor(def, actuales.get(id)![def.columna]) },
        despues: { [def.etiqueta]: textoDeValor(def, nuevoValor(id)) },
      })),
    );
  }

  return {
    aplicadas: objetivo.map((id) => ({
      id,
      valor: nuevoValor(id),
      ...(cerradoEnDe.has(id) ? { cerradoEn: cerradoEnDe.get(id) ?? null } : {}),
      ...(planificacionDe.has(id) ? { planificacion: planificacionDe.get(id) ?? null } : {}),
    })),
    omitidas,
  };
}

/**
 * Anula una compra (en vez de borrarla; pedido de Hernán, 9 oct 2026): pasa a la etapa **Descartado** con el Estado Completado
 * (como las demás descartadas, se sella su cierre) y queda marcada como anulada con el motivo. Conserva su N.º OC, su código,
 * su actividad y sus productos; deja de contar en la planificación, los envíos y el histórico de compras de los productos.
 * Se puede restaurar a la etapa y el estado que tenía. Devuelve el error como valor.
 */
export async function anularCompra(id: string, motivo: string): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura("compras");
  const bloqueada = await accionBloqueadaEnCompras("anular");
  if (bloqueada) return { error: bloqueada };
  if (!ES_ID(String(id))) return { error: "Compra no válida." };
  const sinAcceso = await sinAccesoACompras([id]);
  if (sinAcceso) return { error: sinAcceso };
  const razon = String(motivo ?? "").trim().replace(/\s+/g, " ").slice(0, 500);
  if (razon.length < 3) return { error: "Escribe por qué se anula la compra." };
  const supabase = createServiceClient();
  const { data: compra } = await supabase.from("wms_compras").select("numero, codigo, nombre, anulada_en, etapa, estado, cerrado_en").eq("id", id).maybeSingle();
  if (!compra) return { error: "La compra ya no existe." };
  if (compra.anulada_en) return { error: "La compra ya está anulada." };
  const autor = usuario.nombre || usuario.email;
  const ahora = new Date().toISOString();
  const { error } = await supabase
    .from("wms_compras")
    .update({
      anulada_en: ahora,
      anulada_por: autor,
      motivo_anulacion: razon,
      etapa: "descartado",
      estado: "completado",
      ...(compra.cerrado_en ? {} : { cerrado_en: ahora }),
      actualizado_en: ahora,
    })
    .eq("id", id);
  if (error) return { error: error.code === "PGRST204" || error.code === "42703" ? "Falta correr la migración 0096 para anular compras." : "No se pudo anular la compra." };
  await anotarEventos(id, { etapa: String(compra.etapa), estado: String(compra.estado) }, { etapa: "descartado", estado: "completado" });
  await supabase.from("wms_compra_eventos").insert({ compra_id: id, campo: "anulacion", valor_antes: null, valor_despues: razon, autor, origen: "sistema" });
  await registrarAuditoria({ accion: "anular_compra", entidad: "wms_compras", entidadId: id, detalle: `${numeroOC(Number(compra.numero))} · ${compra.codigo ?? ""} · ${compra.nombre} — ${razon}` });
  revalidatePath("/compras", "layout");
  return {};
}

/**
 * Restaura una compra anulada: vuelve a la etapa y el estado que tenía antes de anularla (los del último paso a Descartado en
 * su historial) y deja de estar marcada. Queda en su Actividad y en la auditoría.
 */
export async function restaurarCompra(id: string): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura("compras");
  const bloqueada = await accionBloqueadaEnCompras("anular");
  if (bloqueada) return { error: bloqueada };
  if (!ES_ID(String(id))) return { error: "Compra no válida." };
  const sinAcceso = await sinAccesoACompras([id]);
  if (sinAcceso) return { error: sinAcceso };
  const supabase = createServiceClient();
  const { data: compra } = await supabase.from("wms_compras").select("numero, codigo, nombre, anulada_en").eq("id", id).maybeSingle();
  if (!compra) return { error: "La compra ya no existe." };
  if (!compra.anulada_en) return {};
  // La etapa y el estado de antes: los del cambio que la llevó a Descartado y a Completado al anularla.
  const anterior = async (campo: string, valor: string) => {
    const { data } = await supabase
      .from("wms_compra_eventos")
      .select("valor_antes")
      .eq("compra_id", id)
      .eq("campo", campo)
      .eq("valor_despues", valor)
      .order("ocurrido_en", { ascending: false })
      .limit(1)
      .maybeSingle();
    return (data?.valor_antes as string | null) ?? null;
  };
  const etapa = (await anterior("etapa", "descartado")) ?? "cotizar";
  const estado = (await anterior("estado", "completado")) ?? "pendiente";
  const cierra = etapa === "completado" || etapa === "descartado";
  const { error } = await supabase
    .from("wms_compras")
    .update({ anulada_en: null, anulada_por: null, motivo_anulacion: null, etapa, estado, ...(cierra ? {} : { cerrado_en: null }), actualizado_en: new Date().toISOString() })
    .eq("id", id);
  if (error) return { error: "No se pudo restaurar la compra." };
  await anotarEventos(id, { etapa: "descartado", estado: "completado" }, { etapa, estado });
  await supabase.from("wms_compra_eventos").insert({ compra_id: id, campo: "restauracion", valor_antes: null, valor_despues: "Restaurada", autor: usuario.nombre || usuario.email, origen: "sistema" });
  await registrarAuditoria({ accion: "restaurar_compra", entidad: "wms_compras", entidadId: id, detalle: `${numeroOC(Number(compra.numero))} · ${compra.codigo ?? ""} · ${compra.nombre}` });
  revalidatePath("/compras", "layout");
  return {};
}

/** Borra una compra de verdad. Ya no se ofrece en la ficha (se anula); queda para casos puntuales desde el servidor. */
export async function eliminarCompra(formData: FormData) {
  await requireModuloEscritura("compras");
  const id = formData.get("id") as string;
  const nombre = formData.get("nombre") as string;
  if (typeof id !== "string" || !ES_ID(id) || (await sinAccesoACompras([id]))) throw new Error(SIN_ACCESO_PAIS);

  const supabase = createServiceClient();
  const { data: actual } = await supabase.from("wms_compras").select("foto_url").eq("id", id).single();
  const { error } = await supabase.from("wms_compras").delete().eq("id", id);
  if (error) throw new Error(error.message);

  if (actual?.foto_url) await borrarFotoSiEsNuestra(actual.foto_url);

  await registrarAuditoria({ accion: "eliminar_compra", entidad: "wms_compras", entidadId: id, detalle: nombre });
  revalidatePath("/compras");
}

/** Un archivo de la compra: con su enlace firmado de una hora (o el de ClickUp, en los videos). */
export interface AdjuntoCompra {
  id: string;
  nombre: string;
  clase: string;
  url: string | null;
  creadoEn: string;
}

/** Las reacciones de un comentario, por emoji: cuántas, si una es mía y de quiénes. */
export interface ReaccionComentario {
  emoji: string;
  n: number;
  mia: boolean;
  nombres: string[];
}

export interface ActividadCompra {
  /**
   * Cada comentario con los archivos que se adjuntaron en él (la captura de un pago, un comprobante…), a qué comentario responde
   * (si es una respuesta) y sus reacciones.
   */
  comentarios: {
    id: string;
    autor: string | null;
    texto: string;
    creadoEn: string;
    adjuntos: AdjuntoCompra[];
    respuestaA: string | null;
    reacciones: ReaccionComentario[];
    /** Cuándo se editó por última vez (null si nunca). */
    editadoEn: string | null;
    /** Si lo escribió la persona que mira (entonces lo puede editar). */
    mio: boolean;
  }[];
  subtareas: { id: string; nombre: string; estado: string | null; responsable: string | null; creadoEn: string; cerradoEn: string | null }[];
  /** Los archivos sueltos de la compra (los de ClickUp y la foto/documentos): los de un comentario van dentro de él. */
  adjuntos: AdjuntoCompra[];
  eventos: { id: string; campo: string; antes: string | null; despues: string | null; ocurridoEn: string; autor: string | null; origen: string }[];
}

const BUCKET_COMPRAS = "wms-compras";

/**
 * Lo que cuelga de una compra para su ficha: comentarios, subtareas, adjuntos (fotos y documentos con un enlace firmado de
 * una hora; los videos, con su enlace de ClickUp) y el historial de cambios de etapa y estado. Basta poder abrir Compras.
 */
export async function obtenerActividadCompra(id: string): Promise<ActividadCompra | { error: string }> {
  await requireModulo("compras");
  if (!ES_ID(id)) return { error: "Compra no válida." };
  const sinAcceso = await sinAccesoACompras([id]);
  if (sinAcceso) return { error: sinAcceso };
  const supabase = createServiceClient();
  const consultaAdjuntos = (columnas: string) => supabase.from("wms_compra_adjuntos").select(columnas).eq("compra_id", id).order("creado_en");
  const consultaComentarios = (columnas: string) => supabase.from("wms_compra_comentarios").select(columnas).eq("compra_id", id).order("creado_en", { ascending: false }).limit(500);
  const [comentariosCompletos, subtareas, adjuntosConComentario, eventos] = await Promise.all([
    consultaComentarios("id, autor, autor_id, texto, creado_en, respuesta_a, editado_en"),
    supabase.from("wms_compra_subtareas").select("id, nombre, estado, responsable_nombre, creado_en, cerrado_en").eq("compra_id", id).order("creado_en"),
    consultaAdjuntos("id, nombre, clase, ruta, url_clickup, creado_en, comentario_id"),
    supabase.from("wms_compra_eventos").select("id, campo, valor_antes, valor_despues, ocurrido_en, autor, origen").eq("compra_id", id).order("ocurrido_en", { ascending: false }),
  ]);
  // Sin la migración 0085 (la columna `comentario_id`) la actividad sigue cargando, solo que sin archivos dentro de los comentarios.
  const adjuntos = adjuntosConComentario.error ? await consultaAdjuntos("id, nombre, clase, ruta, url_clickup, creado_en") : adjuntosConComentario;
  // Sin la migración 0095 (respuestas y reacciones) los comentarios se cargan igual, todos sueltos.
  // Sin la migración 0097 (`editado_en`) o la 0095 (`autor_id`, `respuesta_a`): lo que haya, sin editar.
  const comentarios = comentariosCompletos.error
    ? await consultaComentarios("id, autor, autor_id, texto, creado_en, respuesta_a").then((r) => (r.error ? consultaComentarios("id, autor, texto, creado_en") : r))
    : comentariosCompletos;
  type FilaComentario = { id: string; autor: string | null; autor_id?: string | null; texto: string; creado_en: string; respuesta_a?: string | null; editado_en?: string | null };
  const filasComentarios = (comentarios.data ?? []) as unknown as FilaComentario[];
  const usuarioActual = await getUsuarioActual();
  const limitesActividad = restriccionesDe(usuarioActual?.afinado.compras);
  const yo = usuarioActual?.id ?? null;
  const miNombre = usuarioActual ? usuarioActual.nombre || usuarioActual.email : null;
  const reacciones = new Map<string, ReaccionComentario[]>();
  if (filasComentarios.length) {
    const { data: filasReacciones } = await supabase
      .from("wms_compra_comentario_reacciones")
      .select("comentario_id, usuario_id, usuario_nombre, emoji, creado_en")
      .in("comentario_id", filasComentarios.map((c) => c.id))
      .order("creado_en");
    for (const r of filasReacciones ?? []) {
      const lista = reacciones.get(r.comentario_id) ?? [];
      let grupo = lista.find((g) => g.emoji === r.emoji);
      if (!grupo) lista.push((grupo = { emoji: r.emoji, n: 0, mia: false, nombres: [] }));
      grupo.n++;
      grupo.mia ||= r.usuario_id === yo;
      grupo.nombres.push(r.usuario_nombre ?? "—");
      reacciones.set(r.comentario_id, lista);
    }
  }
  if (comentarios.error || subtareas.error || adjuntos.error || eventos.error) return { error: "No se pudo cargar la actividad." };

  type FilaAdjunto = { id: string; nombre: string; clase: string; ruta: string | null; url_clickup: string | null; creado_en: string; comentario_id?: string | null };
  const filasAdjuntos = (adjuntos.data ?? []) as unknown as FilaAdjunto[];
  const rutas = filasAdjuntos.map((a) => a.ruta).filter((r): r is string => !!r);
  const firmadas = new Map<string, string>();
  if (rutas.length) {
    const { data } = await supabase.storage.from(BUCKET_COMPRAS).createSignedUrls(rutas, 3600);
    for (const f of data ?? []) if (f.path && f.signedUrl) firmadas.set(f.path, f.signedUrl);
  }
  const aAdjunto = (a: FilaAdjunto): AdjuntoCompra => ({ id: a.id, nombre: a.nombre, clase: a.clase, url: (a.ruta && firmadas.get(a.ruta)) || a.url_clickup || null, creadoEn: a.creado_en });
  const deComentario = new Map<string, AdjuntoCompra[]>();
  for (const a of filasAdjuntos) if (a.comentario_id) deComentario.set(a.comentario_id, [...(deComentario.get(a.comentario_id) ?? []), aAdjunto(a)]);
  // Sin ver el monto, la cotización del proveedor llega sin sus montos (auditoría de seguridad, 18 nov 2026).
  const sinVerMonto = campoOculto(limitesActividad, "monto");
  return {
    comentarios: filasComentarios.map((c) => ({
      id: c.id,
      autor: c.autor,
      texto: sinVerMonto ? comentarioSinMonto(c.texto) : c.texto,
      creadoEn: c.creado_en,
      adjuntos: deComentario.get(c.id) ?? [],
      respuestaA: c.respuesta_a ?? null,
      reacciones: reacciones.get(c.id) ?? [],
      editadoEn: c.editado_en ?? null,
      mio: esAutor(c, yo, miNombre),
    })),
    subtareas: (subtareas.data ?? []).map((t) => ({ id: t.id, nombre: t.nombre, estado: t.estado, responsable: t.responsable_nombre, creadoEn: t.creado_en, cerradoEn: t.cerrado_en })),
    adjuntos: filasAdjuntos.filter((a) => !a.comentario_id).map(aAdjunto),
    // Los cambios de un dato que la persona no ve tampoco se muestran en la actividad.
    eventos: (eventos.data ?? []).filter((e) => cambioVisibleEnActividad(limitesActividad, String(e.campo))).map((e) => ({ id: e.id, campo: e.campo, antes: sinMonto(limitesActividad, e.campo, e.valor_antes), despues: sinMonto(limitesActividad, e.campo, e.valor_despues), ocurridoEn: e.ocurrido_en, autor: e.autor, origen: e.origen })),
  };
}

/** Las líneas de producto y de cotización de la Actividad llevan su monto («1.040 u. · $1.270,00»): sin ver el monto, se queda solo con las unidades. */
function sinMonto(limites: RestriccionesCompras, campo: string, texto: string | null): string | null {
  return campoOculto(limites, "monto") && texto && /^(producto(Agregado|Cambiado|Quitado)|cotizacion)$/.test(campo) ? textoSinMonto(texto) : texto;
}

/**
 * Si una persona escribió un comentario: por su id (desde la migración 0095) o, en los de antes (sin id), por su nombre. Los
 * que vinieron de ClickUp con el nombre de alguien también cuentan como suyos.
 */
function esAutor(c: { autor: string | null; autor_id?: string | null }, yo: string | null, miNombre: string | null): boolean {
  if (!yo) return false;
  if (c.autor_id) return c.autor_id === yo;
  return !!miNombre && !!c.autor && c.autor.trim().toLowerCase() === miNombre.trim().toLowerCase();
}

/**
 * Edita el texto de un comentario: solo quien lo escribió. Queda marcado «(editado)» con la hora. A las personas que se
 * mencionan por primera vez al editar les llega el aviso. También se pueden quitar sus archivos y agregar otros (un comentario
 * no puede quedar sin texto ni archivos). Devuelve el error como valor.
 */
export async function editarComentarioCompra(
  comentarioId: string,
  texto: string,
  menciones: string[] = [],
  /** Los archivos del comentario: `quitar` son ids de archivos suyos que se borran y `agregar` los que se subieron al editar. */
  archivos: { quitar?: string[]; agregar?: AdjuntoSubido[] } = {},
): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura("compras");
  {
    const bloqueada = await accionBloqueadaEnCompras("comentar");
    if (bloqueada) return { error: bloqueada };
  }
  if (!ES_ID(String(comentarioId))) return { error: "Comentario no válido." };
  const supabase = createServiceClient();
  const quitar = Array.isArray(archivos.quitar) ? archivos.quitar.filter((x) => ES_ID(String(x))) : [];
  const agregar = Array.isArray(archivos.agregar) ? archivos.agregar : [];
  const { data: c, error: errorLeer } = await supabase.from("wms_compra_comentarios").select("id, compra_id, autor, autor_id, texto").eq("id", comentarioId).maybeSingle();
  // Sin un comentario válido al que la persona tenga acceso no se borra nada: las rutas recibidas no son de confianza.
  if (errorLeer || !c) return { error: "El comentario ya no existe." };
  const sinAcceso = await sinAccesoACompras([c.compra_id as string]);
  if (sinAcceso) return { error: sinAcceso };
  if (!esAutor(c, usuario.id, usuario.nombre || usuario.email)) {
    await borrarSubidos(c.compra_id as string, agregar.map((a) => a?.ruta));
    return { error: "Solo quien escribió el comentario lo puede editar." };
  }
  const limpio = String(texto ?? "").trim().slice(0, 5000);

  // Los archivos que tiene ahora; solo se quitan los que de verdad son de este comentario.
  const { data: actuales } = await supabase.from("wms_compra_adjuntos").select("id, ruta").eq("comentario_id", comentarioId);
  const filasActuales = (actuales ?? []) as { id: string; ruta: string | null }[];
  const aQuitar = filasActuales.filter((a) => quitar.includes(a.id));
  const quedan = filasActuales.length - aQuitar.length;
  if (limpio === c.texto && aQuitar.length === 0 && agregar.length === 0) return {};
  if (!limpio && quedan + agregar.length === 0) {
    await borrarSubidos(c.compra_id as string, agregar.map((a) => a?.ruta));
    return { error: "El comentario no puede quedar vacío: escribe algo, deja un archivo o elimina el comentario." };
  }
  if (quedan + agregar.length > MAX_ADJUNTOS_COMENTARIO) {
    await borrarSubidos(c.compra_id as string, agregar.map((a) => a?.ruta));
    return { error: `Un comentario lleva hasta ${MAX_ADJUNTOS_COMENTARIO} archivos.` };
  }
  // Los archivos nuevos se revisan por su contenido antes de guardar nada (si alguno falla, se borran todos).
  const revisados = agregar.length ? await revisarAdjuntosSubidos(c.compra_id as string, agregar) : [];
  if ("error" in revisados) return revisados;

  const { error } = await supabase.from("wms_compra_comentarios").update({ texto: limpio, editado_en: new Date().toISOString() }).eq("id", comentarioId);
  if (error) {
    await borrarSubidos(c.compra_id as string, revisados.map((a) => a.ruta));
    return { error: error.code === "PGRST204" || error.code === "42703" ? "Falta correr la migración 0097 para editar comentarios." : "No se pudo guardar el cambio." };
  }
  if (revisados.length) {
    const { error: errorNuevos } = await supabase.from("wms_compra_adjuntos").insert(
      revisados.map((a) => ({
        compra_id: c.compra_id,
        comentario_id: comentarioId,
        nombre: a.nombre,
        extension: a.extension,
        tamano: a.tamano,
        clase: a.clase,
        origen: "sistema",
        ruta: a.ruta,
        subido_por: usuario.nombre || usuario.email,
      })),
    );
    if (errorNuevos) {
      await borrarSubidos(c.compra_id as string, revisados.map((a) => a.ruta));
      return { error: "No se pudieron guardar los archivos nuevos." };
    }
  }
  if (aQuitar.length) {
    await supabase.from("wms_compra_adjuntos").delete().in("id", aQuitar.map((a) => a.id));
    await borrarArchivosGuardados(aQuitar.map((a) => a.ruta).filter((r): r is string => !!r));
  }

  // Solo se avisa a quien se menciona ahora y no estaba mencionado antes.
  const nuevos = (await mencionadosValidos(menciones, limpio, usuario.id)).filter((m) => !String(c.texto ?? "").includes(`@${m.nombre}`));
  if (nuevos.length) {
    const { data: compra } = await supabase.from("wms_compras").select("numero, nombre, paises(codigo)").eq("id", c.compra_id).maybeSingle();
    const pais = (Array.isArray(compra?.paises) ? compra?.paises[0] : compra?.paises) as { codigo: string } | null | undefined;
    const autor = usuario.nombre || usuario.email;
    await notificarMenciones({
      mencionados: nuevos,
      autorId: usuario.id,
      autorNombre: autor,
      titulo: `${autor} te mencionó en la compra ${compra ? numeroOC(Number(compra.numero)) : ""}${compra?.nombre ? ` · ${compra.nombre}` : ""}`,
      texto: limpio,
      href: `/compras/lista?ver=${encodeURIComponent(pais?.codigo ?? "todos")}&abrir=${c.compra_id}&comentario=${comentarioId}`,
    });
  }
  return {};
}

/**
 * Elimina un comentario: solo quien lo escribió. Se van con él sus reacciones y sus archivos (también del almacenamiento).
 * Si tiene respuestas de otras personas no se puede eliminar (se borraría lo que ellas escribieron); las respuestas propias
 * se van con él. Queda en la auditoría con su texto. Devuelve el error como valor.
 */
export async function eliminarComentarioCompra(comentarioId: string): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura("compras");
  {
    const bloqueada = await accionBloqueadaEnCompras("comentar");
    if (bloqueada) return { error: bloqueada };
  }
  if (!ES_ID(String(comentarioId))) return { error: "Comentario no válido." };
  const supabase = createServiceClient();
  const { data: c } = await supabase.from("wms_compra_comentarios").select("id, compra_id, autor, autor_id, texto").eq("id", comentarioId).maybeSingle();
  if (!c) return { error: "El comentario ya no existe." };
  const sinAcceso = await sinAccesoACompras([c.compra_id as string]);
  if (sinAcceso) return { error: sinAcceso };
  const miNombre = usuario.nombre || usuario.email;
  if (!esAutor(c, usuario.id, miNombre)) return { error: "Solo quien escribió el comentario lo puede eliminar." };

  // Sin la migración 0095 no hay respuestas: la consulta falla y se sigue como si no las hubiera.
  const { data: respuestas } = await supabase.from("wms_compra_comentarios").select("id, autor, autor_id").eq("respuesta_a", comentarioId);
  const filasRespuestas = (respuestas ?? []) as { id: string; autor: string | null; autor_id: string | null }[];
  if (filasRespuestas.some((r) => !esAutor(r, usuario.id, miNombre))) {
    return { error: "Tiene respuestas de otras personas, así que no se puede eliminar." };
  }

  // Los archivos de este comentario y de sus respuestas: las filas se van solas con el comentario, el almacenamiento no.
  const ids = [comentarioId, ...filasRespuestas.map((r) => r.id)];
  const { data: archivos } = await supabase.from("wms_compra_adjuntos").select("ruta").in("comentario_id", ids);
  const rutas = ((archivos ?? []) as { ruta: string | null }[]).map((a) => a.ruta).filter((r): r is string => !!r);

  const { error } = await supabase.from("wms_compra_comentarios").delete().eq("id", comentarioId);
  if (error) return { error: "No se pudo eliminar el comentario." };
  if (rutas.length) await borrarArchivosGuardados(rutas);
  await registrarAuditoria({
    accion: "eliminar_comentario_compra",
    entidad: "wms_compras",
    entidadId: c.compra_id as string,
    detalle: `${String(c.texto ?? "").slice(0, 200) || "(solo archivos)"}${rutas.length ? ` · ${rutas.length} archivo${rutas.length === 1 ? "" : "s"}` : ""}`,
  });
  return {};
}

/** Un archivo que ya se subió al almacenamiento para un comentario (ver `prepararSubidaAdjuntoComentario`). */
export interface AdjuntoSubido {
  ruta: string;
  nombre: string;
}

/**
 * Da permiso (URL firmada) para subir un archivo de un comentario directo desde el navegador, sin pasarlo por la acción del
 * servidor (que no admite archivos grandes). Va a una carpeta de esa compra del bucket privado; el archivo se revisa de verdad
 * al comentar (`comentarCompra`). Devuelve el error como valor.
 */
export async function prepararSubidaAdjuntoComentario(compraId: string, nombreArchivo: string): Promise<{ ruta: string; token: string } | { error: string }> {
  await requireModuloEscritura("compras");
  {
    const bloqueada = await accionBloqueadaEnCompras("comentar");
    if (bloqueada) return { error: bloqueada };
  }
  if (typeof compraId !== "string" || !ES_ID(compraId)) return { error: "Compra no válida." };
  if (typeof nombreArchivo !== "string" || !nombreArchivo.trim()) return { error: "El archivo no tiene nombre." };
  const sinAcceso = await sinAccesoACompras([compraId]);
  if (sinAcceso) return { error: sinAcceso };
  const ruta = `comentarios/${compraId}/${crypto.randomUUID()}-${nombreSeguro(nombreArchivo)}`;
  const { data, error } = await createServiceClient().storage.from(BUCKET_COMPRAS).createSignedUploadUrl(ruta);
  if (error || !data) return { error: "No se pudo preparar la subida." };
  return { ruta, token: data.token };
}

/** Borra archivos subidos que ya no se van a usar (se descartaron o no pasaron la revisión). Nunca lanza. */
/**
 * Limpia archivos recién subidos que no llegaron a guardarse (un error, o se quitaron antes de comentar). Las rutas vienen del
 * navegador, así que solo se borran las de la carpeta de ESA compra, sin `..`, y que no sean ya el archivo de un comentario:
 * antes bastaba con que empezaran por «comentarios/» y se podían borrar los adjuntos de otras personas (o de compras de otro
 * país) mandando su ruta, que se ve en los enlaces firmados.
 */
async function borrarSubidos(compraId: string, rutas: (string | null | undefined)[]) {
  const carpeta = `comentarios/${compraId}/`;
  const candidatas = [...new Set(rutas.filter((r): r is string => typeof r === "string" && rutaEnCarpeta(r, carpeta)))];
  if (!candidatas.length) return;
  const supabase = createServiceClient();
  const { data: usadas, error } = await supabase.from("wms_compra_adjuntos").select("ruta").in("ruta", candidatas);
  if (error) return; // sin poder confirmar que están libres, no se borra nada
  const ocupadas = new Set(((usadas ?? []) as { ruta: string | null }[]).map((u) => u.ruta));
  const libres = candidatas.filter((r) => !ocupadas.has(r));
  if (libres.length) await supabase.storage.from(BUCKET_COMPRAS).remove(libres);
}

/** Borra del almacenamiento los archivos de un comentario cuyas rutas salieron de la base (no del navegador). */
async function borrarArchivosGuardados(rutas: string[]) {
  const propias = rutas.filter((r) => rutaEnCarpeta(r, "comentarios/"));
  if (propias.length) await createServiceClient().storage.from(BUCKET_COMPRAS).remove(propias);
}

/** Descarta un archivo que se subió pero se quitó antes de comentar. Solo borra de la carpeta de esa compra. */
export async function descartarAdjuntoSubido(compraId: string, ruta: string): Promise<void> {
  await requireModuloEscritura("compras");
  if (typeof compraId !== "string" || !ES_ID(compraId) || !rutaEnCarpeta(ruta, `comentarios/${compraId}/`)) return;
  if (await sinAccesoACompras([compraId])) return;
  await borrarSubidos(compraId, [ruta]);
}

/**
 * Revisa los archivos de un comentario: que estén en la carpeta de esa compra, que existan, que no pasen del peso y que su
 * contenido sea de verdad una imagen (JPG, PNG, WebP, GIF), un PDF, un Excel, Word o PowerPoint, un CSV o un texto — se mira
 * el contenido, no lo que dice el nombre ni el navegador. Si alguno falla se borran todos y se devuelve el error.
 */
async function revisarAdjuntosSubidos(
  compraId: string,
  archivos: AdjuntoSubido[],
): Promise<{ error: string } | { ruta: string; nombre: string; extension: string; tamano: number; clase: string }[]> {
  const rutas = archivos.map((a) => (a && typeof a.ruta === "string" ? a.ruta : ""));
  const falla = async (error: string) => {
    await borrarSubidos(compraId, rutas);
    return { error };
  };
  if (archivos.length > MAX_ADJUNTOS_COMENTARIO) return falla(`Un comentario lleva hasta ${MAX_ADJUNTOS_COMENTARIO} archivos.`);
  const carpeta = `comentarios/${compraId}/`;
  if (rutas.some((r) => !rutaEnCarpeta(r, carpeta))) return falla("Hay un archivo que no es de esta compra.");
  if (new Set(rutas).size !== rutas.length) return falla("Hay un archivo repetido.");
  // Un archivo que ya es de otro comentario no se puede volver a adjuntar (luego, al quitarlo, se borraría el ajeno).
  const { data: yaUsadas, error: errorUsadas } = await createServiceClient().from("wms_compra_adjuntos").select("ruta").in("ruta", rutas);
  if (errorUsadas) return { error: "No se pudieron revisar los archivos. Inténtalo de nuevo." };
  if ((yaUsadas ?? []).length) return { error: "Uno de los archivos ya es de otro comentario. Vuelve a adjuntarlo." };

  const storage = createServiceClient().storage.from(BUCKET_COMPRAS);
  const resultado: { ruta: string; nombre: string; extension: string; tamano: number; clase: string }[] = [];
  for (const [i, archivo] of archivos.entries()) {
    const ruta = rutas[i];
    const { data, error } = await storage.download(ruta);
    if (error || !data) return falla("No se encontró uno de los archivos. Vuelve a adjuntarlo.");
    if (data.size > MAX_BYTES_ADJUNTO) return falla("Un archivo pesa más de lo permitido.");
    const contenido = new Uint8Array(await data.arrayBuffer());
    const nombreOriginal0 = String(archivo.nombre ?? "").trim().slice(0, 120);
    const tipo = detectarAdjunto(contenido, nombreOriginal0 || ruta);
    if (!tipo) return falla("Se pueden adjuntar imágenes, PDF, Excel, Word, PowerPoint, CSV y texto (se revisa el contenido, no el nombre).");
    // Se vuelve a guardar con el tipo que corresponde a su contenido (no el que mandó el navegador), así un texto se abre
    // siempre como texto y nunca como página web.
    if ((data.type || "").split(";")[0] !== tipo.tipo.split(";")[0]) {
      const { error: errorTipo } = await storage.update(ruta, contenido, { contentType: tipo.tipo, upsert: true });
      if (errorTipo) return falla("No se pudo guardar uno de los archivos.");
    }
    const nombreOriginal = nombreOriginal0 || `archivo.${tipo.extension}`;
    resultado.push({ ruta, nombre: nombreOriginal, extension: tipo.extension, tamano: data.size, clase: tipo.clase });
  }
  return resultado;
}

/**
 * Agrega un comentario a una compra (queda con el nombre de quien lo escribe y la hora), con o sin archivos adjuntos (la captura
 * de un pago, un comprobante…) que se ven debajo de su texto. Las personas etiquetadas con «@»
 * (`menciones`) reciben un aviso «Para ti» que abre esta compra en ese comentario. Devuelve el error como valor.
 */
export async function comentarCompra(
  id: string,
  texto: string,
  menciones: string[] = [],
  adjuntos: AdjuntoSubido[] = [],
  /** El comentario al que responde (de esta misma compra); se le avisa a quien lo escribió. */
  respuestaA: string | null = null,
): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura("compras");
  {
    const bloqueada = await accionBloqueadaEnCompras("comentar");
    if (bloqueada) return { error: bloqueada };
  }
  if (!ES_ID(id)) return { error: "Compra no válida." };
  const sinAcceso = await sinAccesoACompras([id]);
  if (sinAcceso) return { error: sinAcceso };
  const limpio = String(texto ?? "").trim().slice(0, 5000);
  const archivos = Array.isArray(adjuntos) ? adjuntos : [];
  if (!limpio && archivos.length === 0) return { error: "Escribe el comentario o adjunta un archivo." };
  const autor = usuario.nombre || usuario.email;
  const supabase = createServiceClient();

  // Los archivos ya están en el almacenamiento (se subieron directo desde el navegador): antes de comentar se revisa que
  // sean lo que dicen ser (por su firma, no por el nombre) y que sean de esta compra. Si algo no cuadra, se borran todos.
  // Una respuesta va a un comentario de esta compra (a uno que no sea, a su vez, una respuesta: un solo nivel, como ClickUp).
  let padre: { id: string; autor_id: string | null; respuesta_a: string | null } | null = null;
  if (respuestaA !== null) {
    if (!ES_ID(String(respuestaA))) return { error: "El comentario al que respondes no es válido." };
    const { data: p } = await supabase.from("wms_compra_comentarios").select("id, autor_id, respuesta_a").eq("id", respuestaA).eq("compra_id", id).maybeSingle();
    if (!p) return { error: "El comentario al que respondes ya no existe." };
    padre = { id: p.respuesta_a ?? p.id, autor_id: p.autor_id, respuesta_a: p.respuesta_a };
  }

  const revisados = archivos.length ? await revisarAdjuntosSubidos(id, archivos) : [];
  if (revisados && "error" in revisados) return revisados;

  const fila = { compra_id: id, autor, texto: limpio, autor_id: usuario.id, ...(padre ? { respuesta_a: padre.id } : {}) };
  let insercion = await supabase.from("wms_compra_comentarios").insert(fila).select("id").single();
  // Sin la migración 0095 (columnas `autor_id` y `respuesta_a`): se guarda como antes, sin responder.
  if (insercion.error && (insercion.error.code === "PGRST204" || insercion.error.code === "42703")) {
    if (padre) {
      await borrarSubidos(id, archivos.map((a) => a.ruta));
      return { error: "Falta correr la migración 0095 para responder comentarios." };
    }
    insercion = await supabase.from("wms_compra_comentarios").insert({ compra_id: id, autor, texto: limpio }).select("id").single();
  }
  const { data, error } = insercion;
  if (error || !data) {
    await borrarSubidos(id, archivos.map((a) => a.ruta));
    return { error: "No se pudo guardar el comentario." };
  }
  if (revisados && revisados.length) {
    const { error: errorAdjuntos } = await supabase.from("wms_compra_adjuntos").insert(
      revisados.map((a) => ({
        compra_id: id,
        comentario_id: data.id,
        nombre: a.nombre,
        extension: a.extension,
        tamano: a.tamano,
        clase: a.clase,
        origen: "sistema",
        ruta: a.ruta,
        subido_por: autor,
      })),
    );
    if (errorAdjuntos) {
      // Sin la columna `comentario_id` (migración 0085) o por otro error: no queda un comentario a medias.
      await supabase.from("wms_compra_comentarios").delete().eq("id", data.id);
      await borrarSubidos(id, archivos.map((a) => a.ruta));
      // Al insertar, una columna que no existe llega como PGRST204 («Could not find the … column … in the schema cache»);
      // 42703 es lo que devuelve Postgres directo (al leer). Las dos dicen lo mismo: falta correr la migración 0085.
      const faltaLaColumna = errorAdjuntos.code === "42703" || errorAdjuntos.code === "PGRST204" || /comentario_id/i.test(errorAdjuntos.message ?? "");
      return { error: faltaLaColumna ? "Falta correr la migración 0085 para adjuntar archivos a un comentario." : "No se pudieron guardar los archivos." };
    }
  }

  const mencionados = await mencionadosValidos(menciones, limpio, usuario.id);
  // A quien escribió el comentario que se responde también le llega el aviso (si no es uno mismo ni ya está mencionado).
  const respondido = padre?.autor_id && padre.autor_id !== usuario.id && !mencionados.some((m) => m.id === padre!.autor_id) ? padre.autor_id : null;
  if (mencionados.length || respondido) {
    const { data: compra } = await supabase.from("wms_compras").select("numero, nombre, tipo, paises(codigo)").eq("id", id).maybeSingle();
    const pais = (Array.isArray(compra?.paises) ? compra?.paises[0] : compra?.paises) as { codigo: string } | null | undefined;
    const ver = compra?.tipo === "importacion" ? "importacion" : (pais?.codigo ?? "todos");
    const oc = compra ? `OC-${String(compra.numero).padStart(4, "0")}` : "una compra";
    const href = `/compras/lista?ver=${encodeURIComponent(ver)}&abrir=${id}&comentario=${data.id}`;
    const deLaCompra = `la compra ${oc}${compra?.nombre ? ` · ${compra.nombre}` : ""}`;
    await notificarMenciones({ mencionados, autorId: usuario.id, autorNombre: autor, titulo: `${autor} te mencionó en ${deLaCompra}`, texto: limpio, href });
    if (respondido) await notificarMenciones({ mencionados: [{ id: respondido }], autorId: usuario.id, autorNombre: autor, titulo: `${autor} respondió tu comentario en ${deLaCompra}`, texto: limpio, href });
  }
  return {};
}

/** Un producto de una orden de compra, para su ficha. */
export interface ItemCompra {
  id: string;
  skuId: string;
  codigo: string;
  nombre: string;
  cantidadPedida: number;
  costoUnitario: number | null;
  loteNumero: number;
  cantidadRecibida: number | null;
  fechaRecepcion: string | null;
  origen: string;
  /** La foto comercial del producto (la de Producto o la de otro con el mismo nombre). */
  foto: string | null;
  /** El N.º correlativo y el código de barras del producto. */
  numero: number | null;
  barras: string | null;
}

/** Un producto de la ficha que se puede agregar a una compra (los compuestos no: no se compran, salen de sus componentes). */
export interface ProductoComprable {
  id: string;
  codigo: string;
  nombre: string;
  estado: string;
  clase: string;
  /** Si es una variante, su producto padre; un producto con variantes se compra por variante. */
  padreId: string | null;
  opciones: Record<string, string> | null;
  /** El N.º correlativo, el código de barras y la foto, para reconocerlo al buscarlo. */
  numero: number | null;
  barras: string | null;
  foto: string | null;
}

type FilaProductoComprable = { id: string; codigo: string; nombre: string; estado: string; clase: string; padre_id: string | null; opciones: Record<string, string> | null; numero: number | null; foto_url: string | null; codigo_barras: string | null };

/**
 * Todos los productos que se pueden elegir en una compra, paginando: el catálogo ya pasa de 1 000 filas (el tope de cada consulta)
 * y sin paginar el buscador no encontraba los últimos por nombre. `null` si la consulta falla.
 */
async function cargarProductosComprables(supabase: ReturnType<typeof createServiceClient>): Promise<FilaProductoComprable[] | null> {
  try {
    return await traerTodasLasFilas<FilaProductoComprable>((desde, hasta) =>
      supabase.from("skus_maestros").select("id, codigo, nombre, estado, clase, padre_id, opciones, numero, foto_url, codigo_barras").neq("tipo", "combo").order("nombre").order("id").range(desde, hasta),
    );
  } catch {
    return null;
  }
}

const aProductoComprable = (p: FilaProductoComprable) => ({ id: p.id, codigo: p.codigo, nombre: p.nombre, estado: p.estado, clase: p.clase, padreId: p.padre_id, opciones: p.opciones, numero: p.numero ?? null, barras: p.codigo_barras || null, foto: p.foto_url ?? null });

/** Los productos de una compra y los que se le pueden agregar. Basta poder abrir Compras. */
export async function obtenerProductosCompra(compraId: string): Promise<{ items: ItemCompra[]; productos: ProductoComprable[] } | { error: string }> {
  await requireModulo("compras");
  // El costo de cada línea es dinero de la compra: sin ver el monto, tampoco se ve el costo.
  const verCostos = !campoOculto(await restriccionesActuales(), "monto");
  if (!ES_ID(compraId)) return { error: "Compra no válida." };
  const sinAcceso = await sinAccesoACompras([compraId]);
  if (sinAcceso) return { error: sinAcceso };
  const supabase = createServiceClient();
  const [items, productos] = await Promise.all([
    supabase
      .from("wms_compra_items")
      .select("id, sku_maestro_id, cantidad_pedida, costo_unitario, lote_numero, cantidad_recibida, fecha_recepcion, origen, skus_maestros(codigo, nombre, foto_url, numero, codigo_barras)")
      .eq("compra_id", compraId)
      .order("creado_en"),
    cargarProductosComprables(supabase),
  ]);
  if (items.error || !productos) return { error: "No se pudieron cargar los productos." };
  // La foto comercial de cada línea: la de su producto o, si no tiene, la de otro producto con el mismo nombre.
  const porNombre = fotosPorNombre(productos.map((p) => ({ nombre: p.nombre, foto: p.foto_url ?? null })));
  return {
    items: (items.data ?? []).map((i) => {
      const sku = (Array.isArray(i.skus_maestros) ? i.skus_maestros[0] : i.skus_maestros) as { codigo: string; nombre: string; foto_url: string | null; numero: number | null; codigo_barras: string | null } | null;
      return {
        id: i.id,
        numero: sku?.numero ?? null,
        barras: sku?.codigo_barras || null,
        skuId: i.sku_maestro_id,
        codigo: sku?.codigo ?? "",
        nombre: sku?.nombre ?? "",
        cantidadPedida: i.cantidad_pedida,
        costoUnitario: !verCostos || i.costo_unitario === null ? null : Number(i.costo_unitario),
        loteNumero: i.lote_numero,
        cantidadRecibida: i.cantidad_recibida,
        fechaRecepcion: i.fecha_recepcion,
        origen: i.origen,
        foto: sku ? fotoDeProducto({ nombre: sku.nombre, foto: sku.foto_url }, porNombre) : null,
      };
    }),
    productos: productos.map(aProductoComprable),
  };
}

const ES_CANTIDAD = (n: number) => Number.isInteger(n) && n > 0 && n <= 10_000_000;
const ES_COSTO = (n: number | null) => n === null || (Number.isFinite(n) && n >= 0 && n <= 100_000_000);

/**
 * El total de una compra con productos: la QTY Total es la suma de lo pedido y el Monto Total la de cada línea (cantidad ×
 * costo unitario, en centavos). Una línea sin costo suma $0: si ninguna tiene costo, el Monto Total queda en $0 (pedido de
 * Hernán, 22 oct 2026; antes se dejaba el monto que traía la compra y afuera salía un valor que la ficha no tenía). Sin
 * productos, el Monto Total es el que se escribe a mano y no se toca.
 */
async function sincronizarCantidad(compraId: string) {
  const supabase = createServiceClient();
  const { data } = await supabase.from("wms_compra_items").select("cantidad_pedida, costo_unitario").eq("compra_id", compraId);
  const lineas = data ?? [];
  const unidades = lineas.reduce((suma, i) => suma + Number(i.cantidad_pedida), 0);
  const conCosto = lineas.filter((i) => i.costo_unitario !== null);
  const monto = conCosto.reduce((suma, i) => suma + Math.round(Number(i.cantidad_pedida) * Number(i.costo_unitario) * 100) / 100, 0);
  await supabase
    .from("wms_compras")
    .update({
      qty_total: lineas.length ? unidades : null,
      ...(lineas.length ? { monto_total: Math.round(monto * 100) / 100 } : {}),
      actualizado_en: new Date().toISOString(),
    })
    .eq("id", compraId);
}

// Las acciones de las líneas de una compra no llaman a `revalidatePath`: rearmar toda la página de Compras (más de mil
// compras con sus productos) antes de responder hacía lenta cada edición. El bloque «Productos» recarga sus líneas y pide al
// navegador refrescar la tabla en segundo plano (`router.refresh()` dentro de una transición).

/**
 * Agrega un producto de la ficha a una compra de país, con lo pedido y su costo unitario. Toma el número de lote siguiente
 * de ese producto en el país de la compra (Lote #1, #2…). Un producto en Test no se compra: primero pasa a Activo
 * (`useConfirmarProductoActivo`).
 */
export async function agregarProductoCompra(compraId: string, skuId: string, cantidadPedida: number, costoPedido: number | null): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura("compras");
  const cantidad = cantidadPedida;
  // El costo es dinero de la compra: sin poder editar el monto, la línea entra sin costo.
  const costo = campoEditableParaRol(restriccionesDe(usuario.afinado.compras), "monto") ? costoPedido : null;
  if (!ES_ID(compraId) || !ES_ID(skuId)) return { error: "Datos no válidos." };
  const sinAcceso = await sinAccesoACompras([compraId]);
  if (sinAcceso) return { error: sinAcceso };
  if (!ES_CANTIDAD(cantidad)) return { error: "La cantidad debe ser un número entero mayor que cero." };
  if (!ES_COSTO(costo)) return { error: "El costo unitario no es válido." };
  const { data: compra } = await createServiceClient().from("wms_compras").select("pais_id").eq("id", compraId).maybeSingle();
  const sku = await productoComprable(skuId, (compra?.pais_id as string | null) ?? null);
  if ("error" in sku) return sku;
  const supabase = createServiceClient();
  const { error } = await supabase.rpc("wms_agregar_item_compra", {
    p_compra: compraId,
    p_sku: skuId,
    p_cantidad: cantidad,
    p_costo: costo,
    p_lote: null,
    p_origen: "sistema",
    p_usuario: usuario.id,
  });
  if (error) {
    if (error.code === "23505") return { error: "Ese producto ya está en la compra: cambia su cantidad." };
    return { error: error.message.length < 200 ? error.message : "No se pudo agregar el producto." };
  }
  await sincronizarCantidad(compraId);
  refrescarHojaCostos([compraId]);
  await anotarCambios(compraId, [{ campo: "productoAgregado", antes: null, despues: `${sku.codigo} · ${sku.nombre} · ${textoLinea(cantidad, costo)}` }]);
  await registrarAuditoria({ accion: "agregar_producto_compra", entidad: "wms_compras", entidadId: compraId, detalle: `${sku.codigo} · ${cantidad} u.` });
  return {};
}

/**
 * Un producto que se puede comprar (existe, no es compuesto, no está en Test, Inactivo ni Descontinuado —ni descontinuado en el país de la
 * compra, migración 0211— y no tiene variantes), o por qué no.
 */
async function productoComprable(skuId: string, paisId: string | null): Promise<{ codigo: string; nombre: string } | { error: string }> {
  const supabase = createServiceClient();
  const { data: sku } = await supabase.from("skus_maestros").select("codigo, nombre, tipo, clase").eq("id", skuId).maybeSingle();
  if (!sku) return { error: "El producto no existe." };
  if (sku.tipo === "combo") return { error: "Un producto compuesto no se compra: se compran sus componentes." };
  if (sku.clase === "test") return { error: `${sku.codigo} está en Test: pásalo a Activo para comprarlo.` };
  if (sku.clase === "inactivo") return { error: `${sku.codigo} está Inactivo: pásalo a Activo para volver a comprarlo.` };
  if (sku.clase === "descontinuado") return { error: `${sku.codigo} está Descontinuado: pásalo a Activo para volver a comprarlo.` };
  const enPais = await descontinuadoEn(supabase, skuId, paisId);
  if (enPais) return { error: `${sku.codigo} está Descontinuado en ${enPais}: quítale la marca en su ficha (Producto) para volver a comprarlo para ese país.` };
  const { count: variantes } = await supabase.from("skus_maestros").select("id", { count: "exact", head: true }).eq("padre_id", skuId);
  if ((variantes ?? 0) > 0) return { error: `${sku.codigo} tiene variantes: se compra por variante.` };
  return { codigo: sku.codigo as string, nombre: sku.nombre as string };
}

/** Los productos que se pueden agregar a una compra nueva (la que todavía no se crea). Basta poder abrir Compras. */
export async function productosComprables(): Promise<{ productos: ProductoComprable[] } | { error: string }> {
  await requireModulo("compras");
  const productos = await cargarProductosComprables(createServiceClient());
  if (!productos) return { error: "No se pudieron cargar los productos." };
  return { productos: productos.map(aProductoComprable) };
}

/** Cambia lo pedido o el costo unitario de un producto de una compra. */
export async function actualizarProductoCompra(itemId: string, cantidad: number, costoPedido: number | null): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura("compras");
  if (!ES_ID(itemId)) return { error: "Producto no válido." };
  const sinAcceso = await sinAccesoALinea(itemId);
  if (sinAcceso) return { error: sinAcceso };
  if (!ES_CANTIDAD(cantidad)) return { error: "La cantidad debe ser un número entero mayor que cero." };
  if (!ES_COSTO(costoPedido)) return { error: "El costo unitario no es válido." };
  const supabase = createServiceClient();
  const { data: antes } = await supabase.from("wms_compra_items").select("cantidad_pedida, costo_unitario, skus_maestros(codigo, nombre)").eq("id", itemId).maybeSingle();
  // Sin poder editar el monto, el costo de la línea se queda como estaba.
  const costo = campoEditableParaRol(restriccionesDe(usuario.afinado.compras), "monto") ? costoPedido : antes && antes.costo_unitario !== null ? Number(antes.costo_unitario) : null;
  const { data, error } = await supabase
    .from("wms_compra_items")
    .update({ cantidad_pedida: cantidad, costo_unitario: costo, actualizado_en: new Date().toISOString() })
    .eq("id", itemId)
    .select("compra_id")
    .single();
  if (error || !data) return { error: "No se pudo guardar el cambio." };
  await sincronizarCantidad(data.compra_id);
  refrescarHojaCostos([data.compra_id]);
  if (antes) {
    const sku = (Array.isArray(antes.skus_maestros) ? antes.skus_maestros[0] : antes.skus_maestros) as { codigo: string; nombre: string } | null;
    const previo = textoLinea(Number(antes.cantidad_pedida), antes.costo_unitario === null ? null : Number(antes.costo_unitario));
    const ahora = textoLinea(cantidad, costo);
    if (previo !== ahora) await anotarCambios(data.compra_id, [{ campo: "productoCambiado", antes: `${sku?.codigo ?? ""} · ${sku?.nombre ?? ""} · ${previo}`, despues: ahora }]);
  }
  return {};
}

/** Quita un producto de una compra, si todavía no se recibió nada de él. */
export async function quitarProductoCompra(itemId: string): Promise<{ error?: string }> {
  await requireModuloEscritura("compras");
  if (!ES_ID(itemId)) return { error: "Producto no válido." };
  const sinAcceso = await sinAccesoALinea(itemId);
  if (sinAcceso) return { error: sinAcceso };
  const supabase = createServiceClient();
  const { data: item } = await supabase
    .from("wms_compra_items")
    .select("compra_id, cantidad_recibida, cantidad_pedida, costo_unitario, skus_maestros(codigo, nombre)")
    .eq("id", itemId)
    .maybeSingle();
  if (!item) return { error: "El producto ya no está en la compra." };
  if (item.cantidad_recibida !== null) return { error: "Ya se recibió mercancía de este producto: no se puede quitar." };
  const { error } = await supabase.from("wms_compra_items").delete().eq("id", itemId);
  if (error) return { error: "No se pudo quitar el producto." };
  await sincronizarCantidad(item.compra_id);
  refrescarHojaCostos([item.compra_id]);
  const sku = (Array.isArray(item.skus_maestros) ? item.skus_maestros[0] : item.skus_maestros) as { codigo: string; nombre: string } | null;
  await anotarCambios(item.compra_id, [
    {
      campo: "productoQuitado",
      antes: `${sku?.codigo ?? ""} · ${sku?.nombre ?? ""} · ${textoLinea(Number(item.cantidad_pedida), item.costo_unitario === null ? null : Number(item.costo_unitario))}`,
      despues: null,
    },
  ]);
  await registrarAuditoria({ accion: "quitar_producto_compra", entidad: "wms_compras", entidadId: item.compra_id, detalle: sku?.codigo ?? itemId });
  return {};
}

/** Elige el color de un destino de Compras (antes «tienda»; como el de las etiquetas): vale para todas las compras que lo tengan. */
export async function guardarColorTienda(nombre: string, color: string): Promise<{ error?: string }> {
  await requireModuloEscritura("compras");
  const limpio = String(nombre ?? "").trim().slice(0, 60);
  if (!limpio) return { error: "Destino no válido." };
  if (!/^#[0-9a-fA-F]{6}$/.test(String(color))) return { error: "Color no válido." };
  const { error } = await createServiceClient()
    .from("wms_compras_tiendas")
    .upsert({ nombre: limpio, color, actualizado_en: new Date().toISOString() }, { onConflict: "nombre" });
  if (error) return { error: "No se pudo guardar el color." };
  return {};
}

/** Destino (columna `tiendas`, catálogo `wms_compras_tiendas`) o Etiqueta (columna `etiquetas`, catálogo `wms_compras_etiquetas`). */
type OpcionCatalogo = "destino" | "etiqueta";
const CATALOGO: Record<OpcionCatalogo, { tabla: string; columna: "tiendas" | "etiquetas"; campo: string; nombre: string; largo: number }> = {
  destino: { tabla: "wms_compras_tiendas", columna: "tiendas", campo: "tienda", nombre: "destino", largo: 60 },
  etiqueta: { tabla: "wms_compras_etiquetas", columna: "etiquetas", campo: "etiquetas", nombre: "etiqueta", largo: 40 },
};

/**
 * Lo que pide cambiar o eliminar una opción del catálogo (toca compras de todos los países): poder editar ese dato, poder
 * «Cambiar varias a la vez» y ver todas las compras (auditoría del 27 oct 2026). Devuelve el error, o nada si puede.
 */
async function sinPermisoCatalogo(tipo: OpcionCatalogo): Promise<string | null> {
  if ((await getUsuarioActual())?.paisesPermitidos != null) return `Cambiar un ${CATALOGO[tipo].nombre} toca las compras de todos los países: pídeselo a quien los ve todos.`;
  const r = await restriccionesActuales();
  if (!celdaEditable(r, CATALOGO[tipo].campo)) return SIN_PERMISO_DATO;
  if (!accionPermitidaEnCompras(r, "lote")) return MENSAJE_ACCION_BLOQUEADA;
  if (ES_ALCANCE_LIMITADO(r.alcance)) return `Cambiar un ${CATALOGO[tipo].nombre} toca compras que no son tuyas: pídeselo a quien ve todas.`;
  return null;
}

/** Cambia la lista de varias compras (de 20 en 20) y deja la línea en la Actividad de cada una. */
async function reescribirListaEnCompras(
  tipo: OpcionCatalogo,
  filas: { id: string; lista: string[] }[],
  nueva: (lista: string[]) => string[],
): Promise<{ error?: string }> {
  const { columna, campo } = CATALOGO[tipo];
  const supabase = createServiceClient();
  for (let i = 0; i < filas.length; i += 20) {
    const tramo = filas.slice(i, i + 20);
    const r = await Promise.all(tramo.map((f) => supabase.from("wms_compras").update({ [columna]: nueva(f.lista), actualizado_en: new Date().toISOString() }).eq("id", f.id)));
    if (r.some((x) => x.error)) return { error: "No se pudo cambiar en todas las compras; vuelve a intentarlo." };
  }
  if (filas.length) {
    const usuario = await getUsuarioActual();
    const base = Date.now();
    await supabase.from("wms_compra_eventos").insert(
      filas.map((f, i) => ({
        compra_id: f.id,
        campo,
        valor_antes: textoSimple(f.lista),
        valor_despues: textoSimple(nueva(f.lista)),
        ocurrido_en: new Date(base + i).toISOString(),
        autor: usuario?.nombre || usuario?.email || null,
        origen: "sistema",
      })),
    );
  }
  return {};
}

/** Las compras que tienen esa opción puesta. */
async function comprasConOpcion(tipo: OpcionCatalogo, nombre: string) {
  const { columna } = CATALOGO[tipo];
  const supabase = createServiceClient();
  const filas = await traerTodasLasFilas<Record<string, unknown>>((desde, hasta) =>
    supabase.from("wms_compras").select(`id, ${columna}`).contains(columna, [nombre]).order("id").range(desde, hasta),
  );
  return filas.map((f) => ({ id: String(f.id), lista: (f[columna] as string[] | null) ?? [] }));
}

/** Cuántas compras (de todos los países) tienen ese destino o esa etiqueta: se avisa antes de eliminarla. */
export async function contarComprasConOpcion(tipo: OpcionCatalogo, nombre: string): Promise<number> {
  await requireModulo("compras");
  if (tipo !== "destino" && tipo !== "etiqueta") return 0;
  const { count } = await createServiceClient()
    .from("wms_compras")
    .select("id", { count: "exact", head: true })
    .contains(CATALOGO[tipo].columna, [String(nombre ?? "").trim()]);
  return count ?? 0;
}

/**
 * Cambia el nombre de un destino o una etiqueta **en todas las compras** que lo tienen (de todos los países) y en su catálogo,
 * con su color, sus países y su lugar. Si el nombre nuevo ya existe, se juntan. Cada compra deja la línea en su Actividad.
 * Devuelve cuántas compras cambiaron.
 */
export async function renombrarOpcionCompras(tipo: OpcionCatalogo, antes: string, despues: string): Promise<{ error?: string; compras?: number; nombre?: string }> {
  await requireModuloEscritura("compras");
  if (tipo !== "destino" && tipo !== "etiqueta") return { error: "Opción no válida." };
  const bloqueo = await sinPermisoCatalogo(tipo);
  if (bloqueo) return { error: bloqueo };
  const { tabla, largo, nombre: queEs } = CATALOGO[tipo];
  const viejo = String(antes ?? "").trim();
  const escrito = String(despues ?? "").replace(/,/g, " ").trim().replace(/\s+/g, " ").slice(0, largo);
  if (!viejo || !escrito) return { error: `Escribe el nombre nuevo del ${queEs}.` };
  if (viejo === escrito) return { compras: 0, nombre: viejo };
  const supabase = createServiceClient();

  // Si ya existe otra con ese nombre (sin importar mayúsculas), se usa como está escrita: se juntan.
  const { data: catalogo } = await supabase.from(tabla).select("*");
  const filasCat = (catalogo ?? []) as Record<string, unknown>[];
  const existente = filasCat.find((c) => c.nombre !== viejo && String(c.nombre).toLowerCase() === escrito.toLowerCase());
  const nombre = existente ? String(existente.nombre) : escrito;
  const previa = filasCat.find((c) => c.nombre === viejo);

  // Primero el catálogo (así el nombre nuevo conserva color, países y lugar), luego las compras.
  if (previa && !existente) {
    const { error } = await supabase.from(tabla).update({ nombre, actualizado_en: new Date().toISOString() }).eq("nombre", viejo);
    if (error) return { error: "No se pudo cambiar el nombre." };
  } else if (previa && existente) {
    if (!existente.color && previa.color) await supabase.from(tabla).update({ color: previa.color }).eq("nombre", nombre);
    await supabase.from(tabla).delete().eq("nombre", viejo);
  } else if (!existente) {
    await supabase.from(tabla).upsert({ nombre }, { onConflict: "nombre", ignoreDuplicates: true });
  }

  const filas = await comprasConOpcion(tipo, viejo);
  const r = await reescribirListaEnCompras(tipo, filas, (l) => [...new Set(l.map((x) => (x === viejo ? nombre : x)))]);
  if (r.error) return r;
  await registrarAuditoria({ accion: tipo === "destino" ? "renombrar_tienda" : "renombrar_etiqueta_compras", entidad: "wms_compras", detalle: `${viejo} → ${nombre} (${filas.length} compras)` });
  return { compras: filas.length, nombre };
}

/** Cambia el nombre de un destino (antes «tienda») en todas las compras. Se mantiene por compatibilidad. */
export async function renombrarTienda(antes: string, despues: string) {
  return renombrarOpcionCompras("destino", antes, despues);
}

/**
 * Elimina un destino o una etiqueta: la quita de todas las compras que la tienen (cada una deja la línea en su Actividad) y
 * la borra del catálogo, así deja de ofrecerse. Lo confirma quien lo pide antes de llamar. Devuelve cuántas compras cambiaron.
 */
export async function eliminarOpcionCompras(tipo: OpcionCatalogo, nombre: string): Promise<{ error?: string; compras?: number }> {
  await requireModuloEscritura("compras");
  if (tipo !== "destino" && tipo !== "etiqueta") return { error: "Opción no válida." };
  const bloqueo = await sinPermisoCatalogo(tipo);
  if (bloqueo) return { error: bloqueo };
  const viejo = String(nombre ?? "").trim();
  if (!viejo) return { error: "Opción no válida." };
  const filas = await comprasConOpcion(tipo, viejo);
  const r = await reescribirListaEnCompras(tipo, filas, (l) => l.filter((x) => x !== viejo));
  if (r.error) return r;
  const { error } = await createServiceClient().from(CATALOGO[tipo].tabla).delete().eq("nombre", viejo);
  if (error) return { error: "Se quitó de las compras, pero no se pudo borrar del catálogo; vuelve a intentarlo." };
  await registrarAuditoria({ accion: tipo === "destino" ? "eliminar_destino_compras" : "eliminar_etiqueta_compras", entidad: "wms_compras", detalle: `${viejo} (${filas.length} compras)` });
  return { compras: filas.length };
}

/** Elige el color de una etiqueta de Compras (como en ClickUp): vale para todas las compras que la tengan. */
export async function guardarColorEtiqueta(nombre: string, color: string): Promise<{ error?: string }> {
  await requireModuloEscritura("compras");
  const limpio = String(nombre ?? "").trim().slice(0, 40);
  if (!limpio) return { error: "Etiqueta no válida." };
  if (!/^#[0-9a-fA-F]{6}$/.test(String(color))) return { error: "Color no válido." };
  const { error } = await createServiceClient()
    .from("wms_compras_etiquetas")
    .upsert({ nombre: limpio, color, actualizado_en: new Date().toISOString() }, { onConflict: "nombre" });
  if (error) return { error: "No se pudo guardar el color." };
  return {};
}

/**
 * Pone o quita una reacción (👍, ❤️…) de la persona en un comentario de una compra, como en ClickUp. Devuelve las reacciones de
 * ese comentario como quedaron. Devuelve el error como valor.
 */
export async function alternarReaccion(comentarioId: string, emoji: string): Promise<{ error?: string; reacciones?: ReaccionComentario[] }> {
  const usuario = await requireModuloEscritura("compras");
  {
    const bloqueada = await accionBloqueadaEnCompras("comentar");
    if (bloqueada) return { error: bloqueada };
  }
  if (!ES_ID(String(comentarioId))) return { error: "Comentario no válido." };
  if (!(EMOJIS_REACCION as readonly string[]).includes(emoji)) return { error: "Esa reacción no está permitida." };
  const supabase = createServiceClient();
  const { data: comentario } = await supabase.from("wms_compra_comentarios").select("compra_id").eq("id", comentarioId).maybeSingle();
  if (!comentario) return { error: "El comentario ya no existe." };
  const sinAcceso = await sinAccesoACompras([comentario.compra_id as string]);
  if (sinAcceso) return { error: sinAcceso };

  const tabla = supabase.from("wms_compra_comentario_reacciones");
  const { data: ya, error: errorLeer } = await tabla.select("emoji").eq("comentario_id", comentarioId).eq("usuario_id", usuario.id).eq("emoji", emoji).maybeSingle();
  if (errorLeer) return { error: errorLeer.code === "42P01" || errorLeer.code === "PGRST205" ? "Falta correr la migración 0095 para reaccionar." : "No se pudo guardar la reacción." };
  const { error } = ya
    ? await supabase.from("wms_compra_comentario_reacciones").delete().eq("comentario_id", comentarioId).eq("usuario_id", usuario.id).eq("emoji", emoji)
    : await supabase.from("wms_compra_comentario_reacciones").insert({ comentario_id: comentarioId, usuario_id: usuario.id, usuario_nombre: usuario.nombre || usuario.email, emoji });
  if (error) return { error: "No se pudo guardar la reacción." };

  const { data: filas } = await supabase.from("wms_compra_comentario_reacciones").select("usuario_id, usuario_nombre, emoji").eq("comentario_id", comentarioId).order("creado_en");
  const reacciones: ReaccionComentario[] = [];
  for (const r of filas ?? []) {
    let g = reacciones.find((x) => x.emoji === r.emoji);
    if (!g) reacciones.push((g = { emoji: r.emoji, n: 0, mia: false, nombres: [] }));
    g.n++;
    g.mia ||= r.usuario_id === usuario.id;
    g.nombres.push(r.usuario_nombre ?? "—");
  }
  return { reacciones };
}

// --- Copiar cotización (17 oct 2026) ---------------------------------------------------------------------------------

/** Un texto para `ilike` sin comodines: el nombre se busca tal cual (sin importar mayúsculas). */
const sinComodines = (t: string) => t.replace(/[%_\\]/g, (x) => `\\${x}`);

/**
 * Lo que va en la imagen de «Copiar cotización»: las métricas del test (de la descripción de la compra, con sus puntos de
 * color; si no las trae, de su test en Test productos, solo para quien puede abrir ese módulo) y la fila de la cotización
 * (producto, foto, destino, «DDP BY SEA» con la modalidad de la ruta del agente en Envíos, cantidad, monto y por unidad).
 * Basta poder abrir Compras.
 */
export async function obtenerCotizacionCompra(compraId: string): Promise<{ cotizacion: Cotizacion } | { error: string }> {
  const usuario = await requireModulo("compras");
  {
    const bloqueada = await accionBloqueadaEnCompras("cotizacion");
    if (bloqueada) return { error: bloqueada };
  }
  if (!ES_ID(compraId)) return { error: "Compra no válida." };
  const sinAcceso = await sinAccesoACompras([compraId]);
  if (sinAcceso) return { error: sinAcceso };
  const supabase = createServiceClient();
  const [{ data: c }, { data: items }] = await Promise.all([
    supabase
      .from("wms_compras")
      .select("nombre, descripcion, foto_url, qty_total, monto_total, via_envio, agente_envio, pais_id, paises_destino, paises(codigo, nombre)")
      .eq("id", compraId)
      .maybeSingle(),
    supabase.from("wms_compra_items").select("sku_maestro_id, skus_maestros(nombre, foto_url)").eq("compra_id", compraId).order("creado_en"),
  ]);
  if (!c) return { error: "Compra no encontrada." };
  const pais = (Array.isArray(c.paises) ? c.paises[0] : c.paises) as { codigo: string; nombre: string } | null;
  const vias = (c.via_envio as string[] | null) ?? [];
  const skuIds = (items ?? []).map((i) => i.sku_maestro_id as string).filter(Boolean);

  let metricas = leerMetricasDescripcion(c.descripcion as string | null);
  if (!metricas && usuario.modulos.includes("productos-test")) {
    const columnas = "pais_id, fecha_test, metrica_oferta, metrica_cpm, metrica_efectividad, metrica_hook_rate, metrica_ctr, metrica_cpa, metrica_gasto, metrica_compras, metrica_cvr";
    const consulta = supabase.from("wms_productos_test").select(columnas).order("fecha_test", { ascending: false, nullsFirst: false }).limit(20);
    const { data: tests } = skuIds.length ? await consulta.in("sku_maestro_id", skuIds) : await consulta.ilike("nombre", sinComodines(String(c.nombre ?? "")));
    const lista = (tests ?? []) as unknown as (TestParaCotizacion & { pais_id: string | null })[];
    const test = lista.find((t) => t.pais_id === c.pais_id) ?? lista[0];
    if (test) metricas = metricasDeTest(test, pais?.nombre ?? null);
  }

  let modalidad: string | null = null;
  if (c.agente_envio && pais && vias.length === 1) {
    const { data: ruta } = await supabase
      .from("wms_rutas_envio")
      .select("modalidad")
      .ilike("agente", sinComodines(String(c.agente_envio)))
      .eq("pais_codigo", pais.codigo)
      .eq("via", vias[0])
      .eq("activo", true)
      .limit(1)
      .maybeSingle();
    modalidad = (ruta?.modalidad as string | null) ?? null;
  }

  // El nombre es el del producto de la compra (las compras ya no tienen nombre propio); sin productos, el que traía de ClickUp.
  const skus = (items ?? []).map((i) => (Array.isArray(i.skus_maestros) ? i.skus_maestros[0] : i.skus_maestros) as { nombre: string | null; foto_url: string | null } | null);
  const fotoSku = skus.find((s) => s?.foto_url)?.foto_url;
  const nombre = skus.map((s) => s?.nombre).filter(Boolean).join(" + ") || String(c.nombre ?? "");
  const cantidad = c.qty_total === null ? null : Number(c.qty_total);
  // Quien tiene «Monto» oculto tampoco lo ve en la cotización copiada (auditoría del 27 oct 2026).
  const monto = c.monto_total === null || campoOculto(restriccionesDe(usuario.afinado.compras), "monto") ? null : Number(c.monto_total);
  return {
    cotizacion: {
      producto: nombre,
      fotoUrl: (c.foto_url as string | null) ?? fotoSku ?? null,
      destino: pais?.nombre ?? ((c.paises_destino as string[] | null) ?? []).join(", "),
      logistica: textoLogistica(modalidad, vias),
      cantidad,
      monto,
      porUnidad: precioUnidad(monto, cantidad),
      metricas,
    },
  };
}
