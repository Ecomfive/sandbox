"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { requireModuloEscritura, type UsuarioActual } from "@/lib/auth";
import { cargarBodegasPedido, cargarComprometido, cargarStock, cargarStockLibre, stockInventario } from "@/lib/pedidos-inventario/datos";
import { avisoEdicion, avisoPedido, errorDeLosDosLados, cambiosDeEdicion, diferenciasDeEnvio, numeroPedido, estadoAntesDeEnviar, partirPorBodega, puedeArchivar, puedeDeshacerEnvio, puedeEditar, revisarConfirmacion, revisarEdicion, leerCantidad, limpiarTexto, revisarEnvio, revisarLineas, revisarQuedan, revisarSalida, revisarStockPedido, MAX_LINEAS, type EstadoPedido } from "@/lib/pedidos-inventario/reglas";
import { puedeVerBodega } from "@/lib/seguridad/pais-acceso";
import { detectarImagen } from "@/lib/seguridad/imagen";
import { nombreArchivoSeguro, rutaEnCarpeta } from "@/lib/seguridad/ruta-almacen";
import { BUCKET_CAPTURAS_NOVEDAD, carpetaDeCapturas, revisarCapturas, type Captura } from "@/lib/pedidos-inventario/capturas-novedad";
import { createServiceClient } from "@/lib/supabase/server";
import { personasConModulos } from "@/lib/whatsapp/personas-crm";
import { numeroTraslado } from "@/lib/wms/traslado";
import { novedadDeItem } from "@/lib/pedidos-inventario/novedades";

// Pedir a inventario (16 nov 2026, migración 0305): despacho pide, inventario pone en proceso y envía, despacho confirma lo que llegó y lo recibe.
// Desde el 26 nov 2026 (migración 0368) «Enviar» solo anota de qué bodega sale cada producto: el inventario se mueve cuando despacho confirma y recibe.
// Cada acción revisa su permiso en el servidor y cambia el estado solo si el pedido sigue en el estado que corresponde (dos clics no hacen dos traslados).

const MODULO_DESPACHO = "despacho-pedir-inventario";
const MODULO_INVENTARIO = "inventario-pedidos-despacho";
const RUTAS = ["/inventario-despacho/solicitudes", "/inventario-pedidos-despacho"];
const ES_UUID = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const SIN_MIGRACION = "Falta correr en Supabase la migración 0305 («Solicitud de inventario»).";
const SIN_MIGRACION_TIPO = "Falta correr en Supabase la migración 1243 («Productos nuevos»).";
const SIN_MIGRACION_ENVIOS = "Falta correr en Supabase la migración 0368 (confirmación de despacho).";
const errorDeBase = (mensaje: string | undefined, porDefecto: string) => (!mensaje ? porDefecto : /despacho_(pedidos_inventario_envios|recibir_pedido|deshacer_recepcion)|schema cache/i.test(mensaje) ? SIN_MIGRACION_ENVIOS : mensaje.length < 220 ? mensaje : porDefecto);
const nombreDe = (u: UsuarioActual) => (u.nombre || u.email || "Alguien").trim();

type Resultado = { ok: true; mensaje?: string } | { error: string };

async function conPermiso(modulo: string, hacer: (u: UsuarioActual) => Promise<Resultado>): Promise<Resultado> {
  let u: UsuarioActual;
  try {
    u = await requireModuloEscritura(modulo);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No tienes permiso." };
  }
  const r = await hacer(u);
  if ("ok" in r) for (const ruta of RUTAS) revalidatePath(ruta);
  return r;
}

type Supa = ReturnType<typeof createServiceClient>;

/** Error si el pedido va a una bodega de un país que la persona no ve (28 dic 2026: a estos pasos les faltaba). Un pedido que no existe no da error: lo dice cada acción. */
async function sinAccesoAlPedido(supabase: Supa, u: UsuarioActual, id: string): Promise<string | null> {
  if (u.paisesPermitidos === null) return null;
  const { data, error } = await supabase.from("despacho_pedidos_inventario").select("bodega_destino_id").eq("id", id).maybeSingle();
  if (error) return "No se pudo comprobar el pedido. Intenta otra vez.";
  return !data || (await puedeVerBodega(supabase, u.paisesPermitidos, data.bodega_destino_id as string)) ? null : "No tienes acceso al país de ese pedido.";
}

/** Deja un aviso «Para ti» a esas personas (menos a quien hace la acción). */
async function avisar(supabase: Supa, a: (string | null | undefined)[], u: UsuarioActual, aviso: { titulo: string; texto: string }, href: string, tipo: "tarea" | "remision" = "tarea") {
  const destinos = [...new Set(a.filter((id): id is string => !!id && id !== u.id))];
  if (!destinos.length) return;
  const { error } = await supabase
    .from("notificaciones_usuario")
    .insert(destinos.map((id) => ({ usuario_id: id, tipo, titulo: aviso.titulo, texto: aviso.texto, href, autor_id: u.id, autor_nombre: nombreDe(u) })));
  // Un aviso que no se pudo guardar no frena el paso, pero queda en el registro del servidor (antes se perdía sin decir nada).
  if (error) console.error("[pedidos-inventario] no se pudo guardar el aviso:", error.message);
}

/** Quienes atienden los pedidos como permiso propio (Dinora, migración 0305); a los administradores no, para no llenarles la campana. */
async function quienesAtienden(supabase: Supa): Promise<string[]> {
  const { data } = await supabase.from("permisos_persona").select("perfil_id").eq("modulo", MODULO_INVENTARIO).eq("nivel", "edicion");
  return ((data ?? []) as { perfil_id: string }[]).map((r) => r.perfil_id);
}

/**
 * Quienes reciben en despacho (28 dic 2026): quienes pueden modificar «Solicitud de inventario» de despacho, sin los administradores (para no llenarles la campana, como con quienes atienden en inventario).
 * Para los pedidos de «Productos nuevos», que los manda inventario y confirma despacho.
 */
async function quienesRecibenEnDespacho(supabase: Supa): Promise<string[]> {
  const personas = (await personasConModulos(supabase, [MODULO_DESPACHO]).catch(() => [])).filter((p) => !p.soloLectura);
  if (!personas.length) return [];
  const { data } = await supabase.from("perfiles").select("id, rol:roles(nombre)").in("id", personas.map((p) => p.id));
  const admin = new Set(((data ?? []) as unknown as { id: string; rol: { nombre: string } | { nombre: string }[] | null }[]).filter((x) => /^admin/i.test((Array.isArray(x.rol) ? x.rol[0]?.nombre : x.rol?.nombre) ?? "")).map((x) => x.id));
  return personas.map((p) => p.id).filter((id) => !admin.has(id));
}

/**
 * A quién avisarle por un paso de un pedido: a quien lo pidió o, si es de «Productos nuevos» (lo manda inventario y despacho confirma), a quienes reciben en despacho.
 * Sin la migración 1243 todos los pedidos son solicitudes.
 */
async function receptores(supabase: Supa, id: string, pedidoPor: string): Promise<string[]> {
  const { data, error } = await supabase.from("despacho_pedidos_inventario").select("tipo").eq("id", id).maybeSingle();
  if (error || data?.tipo !== "nuevos") return [pedidoPor];
  return quienesRecibenEnDespacho(supabase);
}

/** Un producto de un pedido con sus envíos, para revisar su novedad en el servidor (10 dic 2026). */
async function leerNovedad(supabase: Supa, u: UsuarioActual, itemId: string) {
  if (!ES_UUID(itemId)) return { error: "Producto no válido." as const };
  const { data: it, error } = await supabase
    .from("despacho_pedidos_inventario_items")
    .select("id, sku_id, producto, codigo, cantidad_pedida, cantidad_entregada, novedad_cero, novedad_gestion, novedad_gestionada_en, novedad_huella, pedido:despacho_pedidos_inventario!inner(id, numero, estado, creado_en, pedido_por, pedido_por_nombre, bodega_destino_id)")
    .eq("id", itemId)
    .maybeSingle();
  if (error) return { error: /novedad_/.test(error.message) ? "Falta correr en Supabase la migración 1015 (Novedades)." : errorDeBase(error.message, "No se pudo leer el producto.") };
  if (!it) return { error: "Ese producto ya no está en el pedido: recarga la página." };
  const pedido = (Array.isArray(it.pedido) ? it.pedido[0] : it.pedido) as { id: string; numero: number; estado: string; creado_en: string; pedido_por: string; pedido_por_nombre: string | null; bodega_destino_id: string };
  if (!(await puedeVerBodega(supabase, u.paisesPermitidos, pedido.bodega_destino_id))) return { error: "No tienes acceso al país de ese pedido." };
  return { it, pedido };
}

const SIN_MIGRACION_CAPTURAS = "Falta correr en Supabase la migración 1079 (capturas de las novedades).";

/** Si una captura ya la usa la gestión de algún producto (la ruta llega del navegador: lo que ya está en uso no se toca). Sin la columna, nada se usa todavía. */
async function capturaEnUso(supabase: Supa, ruta: string): Promise<boolean> {
  const { data, error } = await supabase.from("despacho_pedidos_inventario_items").select("id").contains("novedad_adjuntos", [{ ruta }]).limit(1);
  return !error && !!data?.length;
}

/**
 * Da permiso para subir directo al almacén una captura o foto de la gestión de una novedad (23 dic 2026; una acción del servidor no admite archivos grandes). Inventario, y solo de
 * un producto que ve.
 */
export async function prepararCapturaNovedad(itemId: string, nombre: string): Promise<{ ruta: string; token: string } | { error: string }> {
  let u: UsuarioActual;
  try {
    u = await requireModuloEscritura(MODULO_INVENTARIO);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No tienes permiso." };
  }
  const supabase = createServiceClient();
  const r = await leerNovedad(supabase, u, itemId);
  if ("error" in r) return { error: r.error as string };
  const ruta = `${carpetaDeCapturas(itemId)}${crypto.randomUUID()}-${nombreArchivoSeguro(typeof nombre === "string" ? nombre : "", "captura")}`.slice(0, 300);
  const { data, error } = await supabase.storage.from(BUCKET_CAPTURAS_NOVEDAD).createSignedUploadUrl(ruta);
  if (error || !data) return { error: `No se pudo preparar la subida. Si es la primera vez: ${SIN_MIGRACION_CAPTURAS.toLowerCase()}` };
  return { ruta, token: data.token };
}

/** Quita del almacén una captura que se subió y no se guardó (la persona la quitó o canceló). Una que ya es de una gestión no se toca. */
export async function descartarCapturaNovedad(itemId: string, ruta: string): Promise<{ ok: true } | { error: string }> {
  try {
    await requireModuloEscritura(MODULO_INVENTARIO);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No tienes permiso." };
  }
  if (!ES_UUID(itemId) || !rutaEnCarpeta(ruta, carpetaDeCapturas(itemId))) return { error: "Captura no válida." };
  const supabase = createServiceClient();
  if (await capturaEnUso(supabase, ruta)) return { ok: true };
  await supabase.storage.from(BUCKET_CAPTURAS_NOVEDAD).remove([ruta]);
  return { ok: true };
}

/** Los primeros bytes de una captura subida, para revisar qué es sin bajarla entera. null si no se pudo leer. */
async function primerosBytesDeCaptura(supabase: Supa, ruta: string): Promise<Uint8Array | null> {
  try {
    const { data } = await supabase.storage.from(BUCKET_CAPTURAS_NOVEDAD).createSignedUrl(ruta, 60);
    if (!data?.signedUrl) return null;
    const r = await fetch(data.signedUrl, { headers: { Range: "bytes=0-63" }, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) return null;
    return new Uint8Array(await r.arrayBuffer()).slice(0, 64);
  } catch {
    return null;
  }
}

/**
 * Revisa las capturas antes de guardarlas con la gestión: de la carpeta de ese producto, que ninguna gestión las use ya y que **sean imágenes por su contenido** (no por el nombre ni por
 * lo que diga el navegador). Lo que no es una imagen se borra del almacén; lo demás nunca se borra por lo que diga quien llama.
 */
async function capturasValidas(supabase: Supa, itemId: string, crudo: unknown): Promise<{ capturas: Captura[] } | { error: string }> {
  const r = revisarCapturas(itemId, crudo, rutaEnCarpeta);
  if ("error" in r) return r;
  for (const c of r.capturas) {
    if (await capturaEnUso(supabase, c.ruta)) return { error: "Una captura ya se usó en otra gestión: vuelve a subirla." };
    const bytes = await primerosBytesDeCaptura(supabase, c.ruta);
    if (!bytes) return { error: "No se pudo leer una captura: vuelve a subirla." };
    if (!detectarImagen(bytes)) {
      await supabase.storage.from(BUCKET_CAPTURAS_NOVEDAD).remove([c.ruta]);
      return { error: "Una de las capturas no es una imagen válida (PNG, JPG, WebP o GIF)." };
    }
  }
  return r;
}

/**
 * Inventario anota qué hizo con lo que llegó distinto o con el comentario de despacho; queda en el historial y le avisa a quien pidió. Con `capturas` (23 dic 2026) también deja las
 * imágenes que lo respaldan (el correo enviado, la solicitud de ajuste…): subidas antes con `prepararCapturaNovedad`.
 */
export async function gestionarNovedadPedido(itemId: string, texto: unknown, capturas?: unknown): Promise<Resultado> {
  return conPermiso(MODULO_INVENTARIO, async (u) => {
    const hecho = limpiarTexto(texto);
    if (!hecho) return { error: "Escribe qué se hizo." };
    const supabase = createServiceClient();
    const r = await leerNovedad(supabase, u, itemId);
    if ("error" in r) return { error: r.error as string };
    const { it, pedido } = r;
    const { data: envios } = await supabase.from("despacho_pedidos_inventario_envios").select("id, item_id, bodega_id, cantidad_enviada, cantidad_recibida, nota, bodega:wms_bodegas(nombre)").eq("item_id", itemId);
    const novedad = novedadDeItem(
      { id: pedido.id, numero: pedido.numero, estado: pedido.estado as EstadoPedido, creadoEn: pedido.creado_en, pedidoPorNombre: pedido.pedido_por_nombre },
      {
        id: it.id as string,
        skuId: it.sku_id as string,
        producto: it.producto as string,
        codigo: (it.codigo as string | null) ?? null,
        cantidadPedida: Number(it.cantidad_pedida),
        nota: null,
        cantidadEntregada: it.cantidad_entregada === null ? null : Number(it.cantidad_entregada),
        observacion: null,
        novedadCero: (it.novedad_cero as { bodega: string; nota: string | null } | null) ?? null,
      },
      (envios ?? []).map((e) => ({
        id: e.id as string,
        itemId: e.item_id as string,
        bodegaId: e.bodega_id as string,
        bodega: ((Array.isArray(e.bodega) ? e.bodega[0] : e.bodega) as { nombre: string } | null)?.nombre ?? "Bodega",
        cantidadEnviada: Number(e.cantidad_enviada),
        cantidadRecibida: e.cantidad_recibida === null ? null : Number(e.cantidad_recibida),
        nota: (e.nota as string | null) ?? null,
        confirmadoPorNombre: null,
        traslado: null,
      })),
    );
    if (!novedad) return { error: "Ese producto ya no tiene novedad: recarga la página." };
    const revisadas = await capturasValidas(supabase, itemId, capturas);
    if ("error" in revisadas) return { error: revisadas.error };
    const { error } = await supabase
      .from("despacho_pedidos_inventario_items")
      .update({
        novedad_gestion: hecho,
        novedad_gestionada_en: new Date().toISOString(),
        novedad_gestionada_por_nombre: nombreDe(u),
        novedad_huella: novedad.huella,
        // Solo con capturas: sin la migración 1079 no existe la columna y la gestión de siempre no debe fallar.
        ...(revisadas.capturas.length ? { novedad_adjuntos: revisadas.capturas } : {}),
      })
      .eq("id", itemId);
    if (error) return { error: revisadas.capturas.length && /novedad_adjuntos|schema cache/i.test(error.message) ? SIN_MIGRACION_CAPTURAS : "No se pudo guardar." };
    const n = numeroPedido(pedido.numero);
    const conCapturas = revisadas.capturas.length ? ` (${revisadas.capturas.length} ${revisadas.capturas.length === 1 ? "captura" : "capturas"})` : "";
    await registrarAuditoria({ accion: "gestionar_novedad_pedido_inventario", entidad: "despacho_pedidos_inventario", entidadId: pedido.id, detalle: `${n}: «${it.producto}»: ${hecho}${conCapturas}`.slice(0, 1000) });
    await avisar(supabase, await receptores(supabase, pedido.id, pedido.pedido_por), u, { titulo: `${n}: novedad atendida`, texto: `${nombreDe(u)} · ${it.producto}: ${hecho}`.slice(0, 600) }, "/inventario-despacho/solicitudes");
    return { ok: true, mensaje: "Novedad gestionada." };
  });
}

/** La novedad vuelve a quedar por gestionar. */
export async function reabrirNovedadPedido(itemId: string): Promise<Resultado> {
  return conPermiso(MODULO_INVENTARIO, async (u) => {
    const supabase = createServiceClient();
    const r = await leerNovedad(supabase, u, itemId);
    if ("error" in r) return { error: r.error as string };
    const { error } = await supabase.from("despacho_pedidos_inventario_items").update({ novedad_gestion: null, novedad_gestionada_en: null, novedad_gestionada_por_nombre: null, novedad_huella: null }).eq("id", itemId);
    if (error) return { error: "No se pudo guardar." };
    // Las capturas eran de esa gestión: dejan de verse (el archivo queda en el almacén). Aparte: sin la migración 1079 la columna no existe.
    await supabase.from("despacho_pedidos_inventario_items").update({ novedad_adjuntos: null }).eq("id", itemId);
    await registrarAuditoria({ accion: "reabrir_novedad_pedido_inventario", entidad: "despacho_pedidos_inventario", entidadId: r.pedido.id, detalle: `${numeroPedido(r.pedido.numero)}: «${r.it.producto}» vuelve a quedar por gestionar` });
    return { ok: true, mensaje: "Vuelve a quedar por gestionar." };
  });
}

/** Despacho hace una lista (productos del catálogo, con su cantidad y una nota) y salen uno o varios pedidos: uno por bodega, según dónde haya (26 nov 2026). Le llega el aviso a inventario. */
export async function crearPedidoInventario(lineas: unknown): Promise<Resultado> {
  return conPermiso(MODULO_DESPACHO, async (u) => {
    const revisadas = revisarLineas(lineas);
    if ("error" in revisadas) return revisadas;
    const supabase = createServiceClient();
    const { destino, origenes } = await cargarBodegasPedido(supabase);
    if (!destino) return { error: "No encontré la bodega de despacho de Panamá (una bodega propia activa que empiece con «Despacho»)." };
    if (!(await puedeVerBodega(supabase, u.paisesPermitidos, destino.id))) return { error: "No tienes acceso al país de esa bodega." };
    const ids = revisadas.lineas.map((l) => l.skuId);
    const { data: skus } = await supabase.from("skus_maestros").select("id, codigo, nombre, tipo, opciones_variantes").in("id", ids);
    const porId = new Map(((skus ?? []) as { id: string; codigo: string; nombre: string; tipo: string; opciones_variantes: unknown }[]).map((s) => [s.id, s]));
    for (const l of revisadas.lineas) {
      const s = porId.get(l.skuId);
      if (!s) return { error: "Un producto ya no existe: elígelo otra vez de la lista." };
      if (s.tipo !== "simple" || s.opciones_variantes) return { error: `«${s.nombre}» no se puede pedir así: elige el producto suelto (sin combo) o la variante exacta.` };
    }
    // No se pide lo que inventario no tiene (19 nov 2026): se revisa aquí también, no solo en la pantalla.
    const sinStock = revisarStockPedido(revisadas.lineas, await stockInventario(supabase, origenes, ids, await cargarComprometido(supabase)), Object.fromEntries([...porId].map(([id, s]) => [id, s.nombre])));
    if (sinStock) return { error: sinStock };
    // Un pedido por bodega, según dónde haya (descontando lo que ya va en camino).
    const partes = partirPorBodega(revisadas.lineas, origenes.map((o) => o.id), await cargarStockLibre(supabase, origenes.map((o) => o.id), ids));
    if (!partes.length) return { error: "No hay stock en ninguna bodega para ese pedido." };
    const grupo = partes.length > 1 ? crypto.randomUUID() : null;
    const creados: { id: string; numero: number; bodega: string }[] = [];
    // Todo o nada: si un pedido no se puede guardar, se borran los ya creados.
    const fallar = async (mensaje: string): Promise<Resultado> => {
      if (creados.length) await supabase.from("despacho_pedidos_inventario").delete().in("id", creados.map((x) => x.id));
      return { error: mensaje };
    };
    for (const parte of partes) {
      const { data: pedido, error } = await supabase
        .from("despacho_pedidos_inventario")
        .insert({ bodega_destino_id: destino.id, bodega_asignada_id: parte.bodegaId, solicitud_grupo: grupo, pedido_por: u.id, pedido_por_nombre: nombreDe(u) })
        .select("id, numero")
        .single();
      if (error || !pedido) return fallar(error && /bodega_asignada|solicitud_grupo/.test(error.message) ? SIN_MIGRACION_ENVIOS : error && /despacho_pedidos_inventario/.test(error.message) ? SIN_MIGRACION : "No se pudo guardar el pedido.");
      creados.push({ id: pedido.id as string, numero: pedido.numero as number, bodega: origenes.find((o) => o.id === parte.bodegaId)?.nombre ?? "bodega" });
      const { error: e2 } = await supabase.from("despacho_pedidos_inventario_items").insert(
        parte.lineas.map((l, i) => {
          const s = porId.get(l.skuId)!;
          return { pedido_id: pedido.id, orden: i, sku_id: s.id, producto: String(s.nombre).slice(0, 300), codigo: s.codigo, cantidad_pedida: l.cantidad, nota: l.nota };
        }),
      );
      if (e2) return fallar("No se pudo guardar el pedido.");
    }
    const lista = creados.map((x) => `${numeroPedido(x.numero)} (${x.bodega})`).join(", ");
    await avisar(supabase, await quienesAtienden(supabase), u, avisoPedido({ numero: creados[0].numero, items: revisadas.lineas.length }, nombreDe(u), "nuevo", lista), "/inventario-pedidos-despacho");
    return { ok: true, mensaje: creados.length === 1 ? `${lista} enviado a inventario.` : `Se crearon ${creados.length} pedidos según dónde está la mercancía: ${lista}.` };
  });
}

/**
 * Inventario le manda a despacho productos que recién llegaron (28 dic 2026, pedido de Dinora vía Jhokser): lo mismo que una solicitud, pero lo origina inventario y despacho confirma lo que llegó y reporta
 * novedades (falta o sobra algo). Sale de **una** bodega, la que se elige; se revisa que haya esas unidades libres allí. El pedido queda en «Solicitud» con la bodega ya elegida en cada producto: de ahí
 * sigue el camino de siempre (En proceso, Entregado y la confirmación de despacho, donde se hace el traslado). Le llega el aviso a despacho.
 */
export async function crearProductosNuevos(bodegaId: unknown, lineas: unknown): Promise<Resultado> {
  return conPermiso(MODULO_INVENTARIO, async (u) => {
    if (!ES_UUID(bodegaId)) return { error: "Elige de qué bodega salen." };
    const revisadas = revisarLineas(lineas);
    if ("error" in revisadas) return revisadas;
    const supabase = createServiceClient();
    const { destino, origenes } = await cargarBodegasPedido(supabase);
    if (!destino) return { error: "No encontré la bodega de despacho de Panamá (una bodega propia activa que empiece con «Despacho»)." };
    const origen = origenes.find((o) => o.id === bodegaId);
    if (!origen) return { error: "Esa bodega no sirve para este envío: elige una bodega propia de inventario." };
    for (const b of [destino.id, origen.id]) if (!(await puedeVerBodega(supabase, u.paisesPermitidos, b))) return { error: "No tienes acceso al país de esa bodega." };
    const ids = revisadas.lineas.map((l) => l.skuId);
    const { data: skus } = await supabase.from("skus_maestros").select("id, codigo, nombre, tipo, opciones_variantes").in("id", ids);
    const porId = new Map(((skus ?? []) as { id: string; codigo: string; nombre: string; tipo: string; opciones_variantes: unknown }[]).map((s) => [s.id, s]));
    for (const l of revisadas.lineas) {
      const s = porId.get(l.skuId);
      if (!s) return { error: "Un producto ya no existe: elígelo otra vez de la lista." };
      if (s.tipo !== "simple" || s.opciones_variantes) return { error: `«${s.nombre}» no se puede enviar así: elige el producto suelto (sin combo) o la variante exacta.` };
    }
    // Solo se manda lo que hay libre en esa bodega (sin lo que ya va en camino en otros pedidos).
    const libre = (await cargarStockLibre(supabase, [origen.id], ids))[origen.id] ?? {};
    for (const l of revisadas.lineas) {
      const hay = Math.max(0, libre[l.skuId] ?? 0);
      if (l.cantidad > hay) return { error: `De «${porId.get(l.skuId)!.nombre}» hay ${hay.toLocaleString("es-PA")} libres en ${origen.nombre} y quieres enviar ${l.cantidad.toLocaleString("es-PA")}.` };
    }
    const { data: pedido, error } = await supabase
      .from("despacho_pedidos_inventario")
      .insert({ bodega_destino_id: destino.id, bodega_asignada_id: origen.id, tipo: "nuevos", pedido_por: u.id, pedido_por_nombre: nombreDe(u) })
      .select("id, numero")
      .single();
    if (error || !pedido) return { error: error && /\btipo\b/.test(error.message) ? SIN_MIGRACION_TIPO : error && /bodega_asignada/.test(error.message) ? SIN_MIGRACION_ENVIOS : "No se pudo guardar el envío." };
    const { error: e2 } = await supabase.from("despacho_pedidos_inventario_items").insert(
      revisadas.lineas.map((l, i) => {
        const s = porId.get(l.skuId)!;
        return { pedido_id: pedido.id, orden: i, sku_id: s.id, producto: String(s.nombre).slice(0, 300), codigo: s.codigo, cantidad_pedida: l.cantidad, nota: l.nota, salida_elegida: { pedida: l.cantidad, partes: [{ bodegaId: origen.id, cantidad: l.cantidad }] } };
      }),
    );
    if (e2) {
      await supabase.from("despacho_pedidos_inventario").delete().eq("id", pedido.id);
      return { error: "No se pudo guardar el envío." };
    }
    const n = numeroPedido(pedido.numero as number);
    await registrarAuditoria({ accion: "crear_productos_nuevos_inventario", entidad: "despacho_pedidos_inventario", entidadId: pedido.id as string, detalle: `${n}: ${revisadas.lineas.length} ${revisadas.lineas.length === 1 ? "producto nuevo" : "productos nuevos"} de ${origen.nombre} para despacho` });
    await avisar(supabase, await quienesRecibenEnDespacho(supabase), u, avisoPedido({ numero: pedido.numero as number, items: revisadas.lineas.length }, nombreDe(u), "nuevos", `de ${origen.nombre}`), "/inventario-despacho/solicitudes");
    return { ok: true, mensaje: `${n} creado: ${revisadas.lineas.length === 1 ? "1 producto" : `${revisadas.lineas.length} productos`} de ${origen.nombre} para despacho.` };
  });
}

/**
 * Despacho edita su pedido (20 nov 2026, pedido de Jhokser): quita productos, cambia cantidades o notas y agrega productos, mientras inventario no lo haya enviado (solicitud o en proceso). Recibe todas las líneas
 * que deben quedar: las que ya existían llevan su `id` y las que no vienen se quitan. Un pedido no puede quedar vacío (para eso se cancela). Lo que se agrega o se sube de cantidad se revisa contra lo que hay en inventario,
 * como al hacer un pedido; lo que no cambia no se vuelve a revisar. Si inventario ya lo tenía, le llega un aviso con lo que cambió.
 * Desde el 27 nov 2026 (pedido de Hernán) también lo edita inventario (Dinora): entonces el aviso le llega a quien lo pidió.
 */
/**
 * Si ya no queda nada por entregar ni por recibir (todos los productos entregados y todo con su traslado), el pedido se cierra («Entregado»). Lo usa «Recibido» y también quitar un producto de un pedido:
 * PED-0010 (9 dic 2026) se quedó en «En proceso» con sus 6 productos recibidos porque el que faltaba se quitó después de editarlo y nada volvía a revisar si ya estaba completo.
 */
async function cerrarSiTodoRecibido(supabase: Supa, id: string, u: UsuarioActual): Promise<boolean> {
  const { data: items } = await supabase.from("despacho_pedidos_inventario_items").select("id, cantidad_entregada").eq("pedido_id", id);
  if (!items?.length || items.some((it) => it.cantidad_entregada === null)) return false;
  const { data: sinTraslado } = await supabase.from("despacho_pedidos_inventario_envios").select("id").eq("pedido_id", id).is("traslado_id", null).limit(1);
  if (sinTraslado?.length) return false;
  const { data: c } = await supabase.from("despacho_pedidos_inventario").update({ estado: "recibido", recibido_en: new Date().toISOString(), recibido_por: u.id, recibido_por_nombre: nombreDe(u) }).eq("id", id).in("estado", ["solicitud", "en_proceso"]).select("id");
  return !!c?.length;
}

export async function editarPedidoInventario(id: string, lineas: unknown): Promise<Resultado> {
  const hacer = async (u: UsuarioActual, lado: "inventario" | "despacho"): Promise<Resultado> => {
    if (!ES_UUID(id)) return { error: "Pedido no válido." };
    const supabase = createServiceClient();
    const ajeno = await sinAccesoAlPedido(supabase, u, id);
    if (ajeno) return { error: ajeno };
    const { data: p } = await supabase
      .from("despacho_pedidos_inventario")
      .select("id, numero, estado, pedido_por, despacho_pedidos_inventario_items(id, sku_id, producto, cantidad_pedida, nota, cantidad_entregada)")
      .eq("id", id)
      .maybeSingle();
    if (!p) return { error: "Ese pedido ya no existe." };
    const estado = p.estado as EstadoPedido;
    if (!puedeEditar(estado)) return { error: "Ya no se puede editar: inventario ya lo envió o se cerró. Recarga la página." };
    const items = ((p.despacho_pedidos_inventario_items as { id: string; sku_id: string; producto: string; cantidad_pedida: number; nota: string | null }[] | null) ?? []).map((it) => ({ id: it.id, skuId: it.sku_id, producto: it.producto, cantidad: it.cantidad_pedida, nota: it.nota }));
    const revisadas = revisarEdicion(lineas, items);
    if ("error" in revisadas) return revisadas;

    // Los productos nuevos: del catálogo, simples o la variante exacta (como al hacer el pedido).
    const nuevosIds = revisadas.lineas.filter((l) => !l.id).map((l) => l.skuId);
    const { data: skus } = nuevosIds.length ? await supabase.from("skus_maestros").select("id, codigo, nombre, tipo, opciones_variantes").in("id", nuevosIds) : { data: [] };
    const porId = new Map(((skus ?? []) as { id: string; codigo: string; nombre: string; tipo: string; opciones_variantes: unknown }[]).map((s) => [s.id, s]));
    for (const l of revisadas.lineas.filter((x) => !x.id)) {
      const s = porId.get(l.skuId);
      if (!s) return { error: "Un producto ya no existe: elígelo otra vez de la lista." };
      if (s.tipo !== "simple" || s.opciones_variantes) return { error: `«${s.nombre}» no se puede pedir así: elige el producto suelto (sin combo) o la variante exacta.` };
    }
    const nombres: Record<string, string> = { ...Object.fromEntries(items.map((it) => [it.skuId, it.producto])), ...Object.fromEntries([...porId].map(([k, s]) => [k, s.nombre])) };
    const cambios = cambiosDeEdicion(items, revisadas.lineas, nombres);
    if (!cambios.resumen.length) return { ok: true, mensaje: "No cambiaste nada." };
    // Lo ya entregado (27 nov 2026) movió inventario: no se quita ni se cambia desde aquí.
    const entregados = new Map(((p.despacho_pedidos_inventario_items as { id: string; producto: string; cantidad_entregada: number | null }[] | null) ?? []).filter((it) => it.cantidad_entregada !== null).map((it) => [it.id, it.producto]));
    const tocaEntregado = [...cambios.quitar, ...cambios.cambiar.map((l) => l.id!)].find((x) => entregados.has(x));
    if (tocaEntregado) return { error: `«${entregados.get(tocaEntregado)}» ya se entregó: vuélvelo a «En proceso» con ↶ antes de cambiarlo.` };

    // Solo lo nuevo o lo que sube de cantidad se compara con lo que hay en inventario.
    const previas = new Map(items.map((it) => [it.id, it]));
    const aRevisar = [...cambios.agregar, ...cambios.cambiar.filter((l) => l.cantidad > (previas.get(l.id!)?.cantidad ?? 0))];
    if (aRevisar.length) {
      const { origenes } = await cargarBodegasPedido(supabase);
      const sinStock = revisarStockPedido(aRevisar, await stockInventario(supabase, origenes, aRevisar.map((l) => l.skuId), await cargarComprometido(supabase)), nombres);
      if (sinStock) return { error: sinStock };
    }

    if (cambios.quitar.length) {
      const { error } = await supabase.from("despacho_pedidos_inventario_items").delete().eq("pedido_id", id).in("id", cambios.quitar);
      if (error) return { error: "No se pudo quitar el producto del pedido." };
    }
    // Quitar el último producto que faltaba puede dejar el pedido completo: entonces queda entregado (y se puede archivar).
    const cerrado = cambios.quitar.length ? await cerrarSiTodoRecibido(supabase, id, u) : false;
    for (const l of cambios.cambiar) {
      const { error } = await supabase.from("despacho_pedidos_inventario_items").update({ cantidad_pedida: l.cantidad, nota: l.nota }).eq("id", l.id!).eq("pedido_id", id);
      if (error) return { error: "No se pudo guardar un cambio del pedido. Revisa cómo quedó y vuelve a intentarlo." };
    }
    if (cambios.agregar.length) {
      const orden = revisadas.lineas.length;
      const { error } = await supabase.from("despacho_pedidos_inventario_items").insert(
        cambios.agregar.map((l, i) => {
          const s = porId.get(l.skuId)!;
          return { pedido_id: id, orden: orden + i, sku_id: s.id, producto: String(s.nombre).slice(0, 300), codigo: s.codigo, cantidad_pedida: l.cantidad, nota: l.nota };
        }),
      );
      if (error) return { error: "No se pudo agregar el producto al pedido. Revisa cómo quedó y vuelve a intentarlo." };
    }
    const n = numeroPedido(p.numero as number);
    await registrarAuditoria({ accion: "editar_pedido_inventario", entidad: "despacho_pedidos_inventario", entidadId: id, detalle: `${n}: ${cambios.resumen.join("; ")}${lado === "inventario" ? " (lo editó inventario)" : ""}` });
    // La otra parte se entera de lo que cambió: inventario si lo editó despacho, y quien lo pidió si lo editó inventario.
    if (lado === "despacho") await avisar(supabase, await quienesAtienden(supabase), u, avisoEdicion(p.numero as number, nombreDe(u), cambios.resumen), "/inventario-pedidos-despacho");
    else await avisar(supabase, await receptores(supabase, id, p.pedido_por as string), u, avisoEdicion(p.numero as number, nombreDe(u), cambios.resumen), "/inventario-despacho/solicitudes");
    return { ok: true, mensaje: cerrado ? `${n} editado: ya estaba todo entregado, así que quedó «Entregado».` : `${n} editado.` };
  };
  // Quien tiene edición en inventario o en despacho.
  const deInventario = await conPermiso(MODULO_INVENTARIO, (u) => hacer(u, "inventario"));
  if ("ok" in deInventario) return deInventario;
  const deDespacho = await conPermiso(MODULO_DESPACHO, (u) => hacer(u, "despacho"));
  if ("ok" in deDespacho) return deDespacho;
  const util = (e: string) => !/permiso|No tienes acceso/i.test(e);
  return { error: errorDeLosDosLados(deInventario.error, deDespacho.error, util) };
}

const SIN_MIGRACION_SALIDA = "Falta correr en Supabase la migración 1071: la bodega elegida no queda guardada.";

/** Guarda de qué bodega dijo inventario que sale cada producto todavía sin entregar, con la cantidad pedida de ese momento. Devuelve el mensaje de error o `null`. */
async function anotarSalidas(supabase: Supa, pedidoId: string, salidas: unknown): Promise<string | null> {
  if (!Array.isArray(salidas) || salidas.length > MAX_LINEAS) return "Revisa de qué bodega sale.";
  const { origenes } = await cargarBodegasPedido(supabase);
  const bodegas = origenes.map((b) => b.id);
  const { data: items } = await supabase.from("despacho_pedidos_inventario_items").select("id, cantidad_pedida").eq("pedido_id", pedidoId).is("cantidad_entregada", null);
  const pedidas = new Map(((items ?? []) as { id: string; cantidad_pedida: number }[]).map((it) => [it.id, Number(it.cantidad_pedida)]));
  for (const s of salidas) {
    const o = (s ?? {}) as { itemId?: unknown; partes?: unknown };
    const pedida = typeof o.itemId === "string" ? pedidas.get(o.itemId) : undefined;
    const partes = revisarSalida(o.partes, bodegas);
    if (pedida === undefined || !partes) continue;
    const { error } = await supabase.from("despacho_pedidos_inventario_items").update({ salida_elegida: { pedida, partes } }).eq("id", o.itemId as string).eq("pedido_id", pedidoId);
    if (error) return /salida_elegida/.test(error.message) ? SIN_MIGRACION_SALIDA : "No se pudo guardar de qué bodega sale.";
  }
  return null;
}

/**
 * La bodega y la cantidad que inventario elige quedan guardadas al cambiarlas (22 dic 2026: antes solo vivían en la pantalla y al recargar volvía la sugerida). No mueve inventario.
 * No pasa por `conPermiso`: revalidar la página en cada cambio la haría lenta.
 */
export async function guardarSalidaElegida(id: string, itemId: string, partes: unknown): Promise<Resultado> {
  let u: UsuarioActual;
  try {
    u = await requireModuloEscritura(MODULO_INVENTARIO);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No tienes permiso." };
  }
  if (!ES_UUID(id) || !ES_UUID(itemId)) return { error: "Producto no válido." };
  const supabase = createServiceClient();
  const { data: p } = await supabase.from("despacho_pedidos_inventario").select("estado, archivado_en, bodega_destino_id").eq("id", id).maybeSingle();
  if (!p || (p.estado !== "solicitud" && p.estado !== "en_proceso") || p.archivado_en) return { error: "Ese pedido ya cambió: recarga la página." };
  if (!(await puedeVerBodega(supabase, u.paisesPermitidos, p.bodega_destino_id as string))) return { error: "No tienes acceso al país de ese pedido." };
  const error = await anotarSalidas(supabase, id, [{ itemId, partes }]);
  return error ? { error } : { ok: true };
}

/**
 * Inventario marca productos como «En proceso» (ya se están preparando) o los vuelve a pendientes (27 nov 2026, pedido de Hernán; migración 0371): uno, varios o toda una bodega.
 * Lo marcado se oculta de lo pendiente en la pantalla. Marcar el primero pone el pedido «En proceso» (y le avisa a quien lo pidió). No mueve inventario.
 */
export async function marcarEnProcesoItems(id: string, itemIds: unknown, enProceso: boolean, salidas?: unknown): Promise<Resultado> {
  return conPermiso(MODULO_INVENTARIO, async (u) => {
    if (!ES_UUID(id)) return { error: "Pedido no válido." };
    if (!Array.isArray(itemIds) || !itemIds.length || itemIds.length > MAX_LINEAS || !itemIds.every(ES_UUID)) return { error: "Elige los productos." };
    const supabase = createServiceClient();
    const { data: p } = await supabase.from("despacho_pedidos_inventario").select("id, numero, estado, pedido_por, en_proceso_en, bodega_destino_id, despacho_pedidos_inventario_items(id)").eq("id", id).maybeSingle();
    if (!p) return { error: "Ese pedido ya no existe." };
    if (p.estado !== "solicitud" && p.estado !== "en_proceso") return { error: "Ese pedido ya fue enviado o cerrado: recarga la página." };
    if (!(await puedeVerBodega(supabase, u.paisesPermitidos, p.bodega_destino_id as string))) return { error: "No tienes acceso al país de ese pedido." };
    // Al pasar a «En proceso» queda fija la bodega que se veía, aunque solo fuera la sugerida.
    if (enProceso && salidas) await anotarSalidas(supabase, id, salidas);
    const ahora = new Date().toISOString();
    const { data: cambiados, error } = await supabase
      .from("despacho_pedidos_inventario_items")
      .update(enProceso ? { en_proceso_en: ahora, en_proceso_por: u.id, en_proceso_por_nombre: nombreDe(u) } : { en_proceso_en: null, en_proceso_por: null, en_proceso_por_nombre: null })
      .eq("pedido_id", id)
      .in("id", itemIds as string[])
      .is("cantidad_entregada", null)
      .select("id");
    if (error) return { error: /en_proceso_(en|por)/.test(error.message) ? "Falta correr en Supabase la migración 0371 (en proceso por producto)." : "No se pudo guardar." };
    if (!cambiados?.length) return { error: "Esos productos ya no están pendientes en el pedido (o ya se entregaron): recarga la página." };
    const n = numeroPedido(p.numero as number);
    // Sin nada en proceso ni entregado (27 nov 2026: la flecha ↶ de cada producto), el pedido vuelve a «Solicitud».
    if (!enProceso && p.estado === "en_proceso") {
      const { data: siguen } = await supabase.from("despacho_pedidos_inventario_items").select("id").eq("pedido_id", id).or("en_proceso_en.not.is.null,cantidad_entregada.not.is.null").limit(1);
      if (!siguen?.length) await supabase.from("despacho_pedidos_inventario").update({ estado: "solicitud", en_proceso_en: null, responsable_id: null, responsable_nombre: null }).eq("id", id).eq("estado", "en_proceso");
    }
    // El primer producto en proceso pone el pedido «En proceso».
    if (enProceso && p.estado === "solicitud") {
      const { data: tomado } = await supabase
        .from("despacho_pedidos_inventario")
        .update({ estado: "en_proceso", en_proceso_en: p.en_proceso_en ?? ahora, responsable_id: u.id, responsable_nombre: nombreDe(u) })
        .eq("id", id)
        .eq("estado", "solicitud")
        .select("id");
      if (tomado?.length) {
        const items = (p.despacho_pedidos_inventario_items as unknown[] | null)?.length ?? 0;
        await avisar(supabase, await receptores(supabase, id, p.pedido_por as string), u, avisoPedido({ numero: p.numero as number, items }, nombreDe(u), "en_proceso"), "/inventario-despacho/solicitudes");
      }
    }
    const cuantos = cambiados.length;
    await registrarAuditoria({ accion: "en_proceso_productos_pedido", entidad: "despacho_pedidos_inventario", entidadId: id, detalle: `${n}: ${cuantos} ${cuantos === 1 ? "producto" : "productos"} ${enProceso ? "en proceso" : "vuelven a pendientes"}` });
    return { ok: true, mensaje: enProceso ? `${cuantos === 1 ? "1 producto" : `${cuantos} productos`} en proceso en ${n}.` : `${cuantos === 1 ? "1 producto vuelve" : `${cuantos} productos vuelven`} a pendientes.` };
  });
}

/**
 * Inventario marca un producto «Entregado» (27 nov 2026, pedido de Hernán; prototipo aprobado https://claude.ai/artifact/4LWfh9jjXdp12BUdwcEXg3): lo llevó a despacho. Anota de qué bodega sale y cuánto,
 * pero **no mueve inventario**: el traslado se hace cuando despacho confirma lo que llegó y lo recibe («Recibir y transferir»). Solo un producto ya «En proceso».
 * Primero se aparta el producto (`cantidad_entregada` de null a lo entregado: un segundo clic no lo anota dos veces). Mientras despacho no confirma, lo entregado no se puede prometer en otro pedido.
 */
export async function entregarItemPedido(id: string, itemId: string, partes: unknown, observacion: unknown): Promise<Resultado> {
  return conPermiso(MODULO_INVENTARIO, async (u) => {
    const r = await entregarProducto(u, id, itemId, partes, observacion);
    if ("error" in r) return r;
    if (r.primeraEntrega) {
      const supabase = createServiceClient();
      await avisar(supabase, await receptores(supabase, id, r.pedidoPor), u, avisoPedido({ numero: r.numero, items: 1 }, nombreDe(u), "entregado", r.producto), "/inventario-despacho/solicitudes");
    }
    return { ok: true, mensaje: `«${r.producto}» entregado. El inventario se mueve cuando despacho confirme lo que llegó.` };
  });
}

/**
 * «Todo a Entregado» (28 dic 2026, pedido de Hernán): varios productos de un pedido en un solo toque, con las mismas reglas que uno por uno. El que no se puede (no alcanza, está en cajas…) se queda
 * «En proceso» y se dice por qué; los demás quedan entregados. A despacho le llega un solo aviso.
 */
export async function entregarItemsPedido(id: string, entradas: unknown): Promise<Resultado> {
  return conPermiso(MODULO_INVENTARIO, async (u) => {
    if (!ES_UUID(id)) return { error: "Pedido no válido." };
    if (!Array.isArray(entradas) || !entradas.length || entradas.length > MAX_LINEAS) return { error: "Elige los productos." };
    let hechos = 0;
    let aviso: { numero: number; pedidoPor: string } | null = null;
    const fallos: string[] = [];
    // Uno tras otro: dos productos del pedido pueden salir de la misma existencia.
    for (const e of entradas) {
      const x = (e ?? {}) as { itemId?: unknown; partes?: unknown; observacion?: unknown };
      const r = await entregarProducto(u, id, String(x.itemId ?? ""), x.partes, x.observacion);
      if ("error" in r) {
        fallos.push(r.error);
        continue;
      }
      hechos++;
      if (r.primeraEntrega) aviso = { numero: r.numero, pedidoPor: r.pedidoPor };
    }
    if (!hechos) return { error: [...new Set(fallos)].slice(0, 3).join(" ") || "No se pudo marcar como entregado." };
    if (aviso) {
      const supabase = createServiceClient();
      await avisar(supabase, await receptores(supabase, id, aviso.pedidoPor), u, avisoPedido({ numero: aviso.numero, items: hechos }, nombreDe(u), "entregados"), "/inventario-despacho/solicitudes");
    }
    const sin = fallos.length ? ` ${fallos.length === 1 ? "1 quedó" : `${fallos.length} quedaron`} en proceso: ${[...new Set(fallos)].slice(0, 2).join(" ")}` : " El inventario se mueve cuando despacho confirme lo que llegó.";
    return { ok: true, mensaje: `${hechos === 1 ? "1 producto entregado" : `${hechos} productos entregados`}.${sin}` };
  });
}

/** Lo que hace «Entregado» con un producto. El aviso a despacho lo manda quien la llama (uno solo si son varios). */
async function entregarProducto(u: UsuarioActual, id: string, itemId: string, partes: unknown, observacion: unknown): Promise<{ error: string } | { producto: string; numero: number; pedidoPor: string; primeraEntrega: boolean }> {
  if (!ES_UUID(id) || !ES_UUID(itemId)) return { error: "Producto no válido." };
  const supabase = createServiceClient();
  const { destino, origenes } = await cargarBodegasPedido(supabase);
  if (!destino || !origenes.length) return { error: "No encontré las bodegas de Panamá para entregar a despacho." };
  const { data: p } = await supabase
    .from("despacho_pedidos_inventario")
    .select("id, numero, estado, pedido_por, archivado_en, bodega_destino_id, despacho_pedidos_inventario_items(id, sku_id, producto, cantidad_pedida, cantidad_entregada, en_proceso_en)")
    .eq("id", id)
    .maybeSingle();
  if (!p) return { error: "Ese pedido ya no existe." };
  if ((p.estado !== "solicitud" && p.estado !== "en_proceso") || p.archivado_en) return { error: "Ese pedido ya está cerrado: recarga la página." };
  const items = (p.despacho_pedidos_inventario_items as { id: string; sku_id: string; producto: string; cantidad_pedida: number; cantidad_entregada: number | null; en_proceso_en: string | null }[] | null) ?? [];
  const it = items.find((x) => x.id === itemId);
  if (!it) return { error: "Ese producto ya no está en el pedido: recarga la página." };
  if (it.cantidad_entregada !== null) return { error: `«${it.producto}» ya está entregado: recarga la página.` };
  if (!it.en_proceso_en) return { error: `Pasa «${it.producto}» a «En proceso» antes de entregarlo.` };
  if (!(await puedeVerBodega(supabase, u.paisesPermitidos, p.bodega_destino_id as string))) return { error: "No tienes acceso al país de ese pedido." };

  const stock = await cargarStockLibre(supabase, origenes.map((b) => b.id), [it.sku_id]);
  const revisadas = revisarEnvio([{ id: it.id, skuId: it.sku_id, producto: it.producto }], [{ id: it.id, partes, observacion }], origenes, stock);
  if ("error" in revisadas) return revisadas;
  const usadas = [...new Set(revisadas.envios.map((e) => e.bodegaId))];
  for (const b of usadas) if (!(await puedeVerBodega(supabase, u.paisesPermitidos, b))) return { error: "No tienes acceso al país de esa bodega." };
  const { data: enCajas } = await supabase.from("wms_cajas").select("bodega_id").in("bodega_id", usadas).eq("sku_maestro_id", it.sku_id).limit(1);
  if (enCajas?.length) return { error: `«${it.producto}» está guardado por cajas en esa bodega: pásalo con «Nuevo traslado».` };

  // ¿Ya había algo entregado sin confirmar? Entonces despacho ya tiene el aviso.
  const { data: yaHabia } = await supabase.from("despacho_pedidos_inventario_envios").select("id").eq("pedido_id", id).is("traslado_id", null).limit(1);
  const total = revisadas.envios.reduce((t, e) => t + e.cantidad, 0);
  const { data: apartado } = await supabase
    .from("despacho_pedidos_inventario_items")
    .update({ cantidad_entregada: total, observacion: revisadas.observaciones[it.id] ?? null })
    .eq("id", it.id)
    .eq("pedido_id", id)
    .is("cantidad_entregada", null)
    .select("id");
  if (!apartado?.length) return { error: `«${it.producto}» ya está entregado: recarga la página.` };
  // Si se devuelve con ↶, vuelve a mostrar de dónde salió (sin la migración 1071 no se guarda).
  await supabase.from("despacho_pedidos_inventario_items").update({ salida_elegida: { pedida: Number(it.cantidad_pedida), partes: revisadas.envios.map((e) => ({ bodegaId: e.bodegaId, cantidad: e.cantidad })) } }).eq("id", it.id);
  await supabase.from("despacho_pedidos_inventario_envios").delete().eq("item_id", it.id).is("traslado_id", null);
  const { error } = await supabase.from("despacho_pedidos_inventario_envios").insert(revisadas.envios.map((e) => ({ pedido_id: id, item_id: it.id, bodega_id: e.bodegaId, cantidad_enviada: e.cantidad })));
  if (error) {
    await supabase.from("despacho_pedidos_inventario_items").update({ cantidad_entregada: null }).eq("id", it.id);
    return { error: errorDeBase(error.message, "No se pudo guardar la entrega.") };
  }
  const n = numeroPedido(p.numero as number);
  const nombres = usadas.map((b) => origenes.find((o) => o.id === b)?.nombre ?? "bodega").join(", ");
  await registrarAuditoria({ accion: "entregar_producto_pedido_inventario", entidad: "despacho_pedidos_inventario", entidadId: id, detalle: `${n}: «${it.producto}» entregado, ${total.toLocaleString("es-PA")} desde ${nombres}; falta que despacho confirme` });
  return { producto: it.producto, numero: p.numero as number, pedidoPor: p.pedido_por as string, primeraEntrega: !yaHabia?.length };
}

/**
 * La flecha ↶ de un producto entregado (27 nov 2026). Si despacho todavía no lo recibió, solo se borra la entrega (no se había movido inventario) y vuelve a «En proceso».
 * Si ya lo recibió, lo entregado regresa a su bodega con un traslado de reversa por cada bodega (despacho tiene que tener todavía esas unidades) y, si el pedido estaba cerrado, vuelve a «En proceso».
 */
export async function deshacerEntregaItemPedido(id: string, itemId: string, desde?: unknown): Promise<Resultado> {
  const hacer = async (u: UsuarioActual, lado: "inventario" | "despacho"): Promise<Resultado> => {
    if (!ES_UUID(id) || !ES_UUID(itemId)) return { error: "Producto no válido." };
    const supabase = createServiceClient();
    const { data: p } = await supabase
      .from("despacho_pedidos_inventario")
      .select("id, numero, estado, pedido_por, responsable_id, archivado_en, bodega_destino_id, despacho_pedidos_inventario_items(id, sku_id, producto, cantidad_entregada)")
      .eq("id", id)
      .maybeSingle();
    if (!p) return { error: "Ese pedido ya no existe." };
    if (p.archivado_en) return { error: "Ese pedido está archivado: sácalo del archivo primero." };
    if (p.estado !== "en_proceso" && p.estado !== "recibido" && p.estado !== "solicitud") return { error: "Ese pedido no se puede cambiar así: recarga la página." };
    const it = ((p.despacho_pedidos_inventario_items as { id: string; sku_id: string; producto: string; cantidad_entregada: number | null }[] | null) ?? []).find((x) => x.id === itemId);
    if (!it || it.cantidad_entregada === null) return { error: "Ese producto ya no está entregado: recarga la página." };
    const destinoId = p.bodega_destino_id as string;
    if (!(await puedeVerBodega(supabase, u.paisesPermitidos, destinoId))) return { error: "No tienes acceso al país de ese pedido." };
    const n = numeroPedido(p.numero as number);
    const { data: todos } = await supabase.from("despacho_pedidos_inventario_envios").select("id, bodega_id, cantidad_enviada, cantidad_recibida, traslado_id, traslado:wms_traslados(numero)").eq("item_id", it.id);
    const sinRecibir = (todos ?? []).filter((e) => !e.traslado_id);
    if (sinRecibir.length && p.estado !== "recibido") {
      // Deshacer lo que inventario entregó es de inventario (30 dic 2026): despacho solo devuelve lo que ya recibió.
      if (lado === "despacho") return { error: "Ese producto todavía no lo has recibido: quien deshace lo entregado es inventario. Si llegó distinto, corrígelo en «Corregir lo que llegó»." };
      const { data: tomado } = await supabase.from("despacho_pedidos_inventario_items").update({ cantidad_entregada: null }).eq("id", it.id).not("cantidad_entregada", "is", null).select("id");
      if (!tomado?.length) return { error: "Ese producto ya no está entregado: recarga la página." };
      await supabase.from("despacho_pedidos_inventario_envios").delete().in("id", sinRecibir.map((e) => e.id as string));
      await registrarAuditoria({ accion: "deshacer_entrega_producto_pedido_inventario", entidad: "despacho_pedidos_inventario", entidadId: id, detalle: `${n}: «${it.producto}» volvió a En proceso (despacho aún no lo recibía: no se movió inventario)` });
      return { ok: true, mensaje: `«${it.producto}» volvió a «En proceso». El inventario no se había movido.` };
    }
    const lineas = (todos ?? []).filter((e) => e.traslado_id && Number(e.cantidad_recibida ?? 0) > 0);
    if (!lineas.length) return { error: `«${it.producto}» se recibió con el sistema anterior: corrígelo desde Inventario › Traslados.` };
    for (const e of lineas) if (!(await puedeVerBodega(supabase, u.paisesPermitidos, e.bodega_id as string))) return { error: "No tienes acceso al país de esa bodega." };
    const total = lineas.reduce((t, e) => t + Number(e.cantidad_recibida), 0);
    const hay = (await cargarStock(supabase, [destinoId], [it.sku_id]))[destinoId]?.[it.sku_id] ?? 0;
    if (hay < total) return { error: `Despacho ya no tiene lo recibido de «${it.producto}» (recibió ${total.toLocaleString("es-PA")}, hay ${hay.toLocaleString("es-PA")}): no se puede devolver.` };

    const { data: tomado } = await supabase.from("despacho_pedidos_inventario_items").update({ cantidad_entregada: null }).eq("id", it.id).not("cantidad_entregada", "is", null).select("id");
    if (!tomado?.length) return { error: "Ese producto ya no está entregado: recarga la página." };
    // Si lo devuelve despacho (30 dic 2026, pedido de Dinora vía Jhokser), el producto sigue «Entregado» por inventario y despacho solo vuelve a confirmar lo que llegó: lo entregado y
    // su confirmación se conservan y solo se quita el traslado. Si lo devuelve inventario, vuelve a «En proceso» (la entrega se borra) para entregarlo otra vez.
    const conservar = lado === "despacho";
    const enviadas = (todos ?? []).reduce((t, x) => t + Number(x.cantidad_enviada ?? 0), 0);
    const reversas: string[] = [];
    for (const [i, e] of lineas.entries()) {
      const tr = (Array.isArray(e.traslado) ? e.traslado[0] : e.traslado) as { numero: number } | null;
      const original = tr ? numeroTraslado(tr.numero) : "el traslado";
      const { data: rev, error } = await supabase.rpc("wms_crear_traslado", { p_desde: destinoId, p_hacia: e.bodega_id, p_items: [{ sku: it.sku_id, cantidad: Number(e.cantidad_recibida) }], p_notas: `Reversa de ${original} · ${n} (entrega deshecha)`, p_usuario: u.id, p_nombre: nombreDe(u) });
      if (error || !rev) {
        // Lo que ya se devolvió queda devuelto; el producto sigue recibido con lo que falta devolver.
        await supabase.from("despacho_pedidos_inventario_items").update({ cantidad_entregada: conservar ? enviadas : lineas.slice(i).reduce((t, x) => t + Number(x.cantidad_recibida), 0) }).eq("id", it.id);
        const msg = error?.message ?? "";
        return { error: msg && msg.length < 220 && !/wms_crear_traslado/.test(msg) ? `No se pudo devolver: ${msg}` : "No se pudo hacer el traslado de reversa." };
      }
      reversas.push(numeroTraslado((rev as { numero: number }).numero));
      if (conservar) await supabase.from("despacho_pedidos_inventario_envios").update({ traslado_id: null }).eq("id", e.id as string);
      else await supabase.from("despacho_pedidos_inventario_envios").delete().eq("id", e.id as string);
    }
    if (conservar) await supabase.from("despacho_pedidos_inventario_items").update({ cantidad_entregada: enviadas }).eq("id", it.id);
    let reabierto = false;
    if (p.estado !== "en_proceso") {
      const { data: c } = await supabase
        .from("despacho_pedidos_inventario")
        .update({ estado: "en_proceso", recibido_en: null, recibido_por: null, recibido_por_nombre: null })
        .eq("id", id)
        .in("estado", ["recibido", "solicitud"])
        .select("id");
      reabierto = p.estado === "recibido" && !!c?.length;
    }
    await registrarAuditoria({ accion: "deshacer_entrega_producto_pedido_inventario", entidad: "despacho_pedidos_inventario", entidadId: id, detalle: `${n}: «${it.producto}» volvió a ${conservar ? "Entregado (recepción deshecha por despacho)" : "En proceso"}; ${total.toLocaleString("es-PA")} de vuelta a su bodega (${reversas.join(", ")})` });
    // A la otra parte: si lo devuelve inventario, a quien lo pidió (en «Productos nuevos», a despacho); si lo devuelve despacho, a quien lo atendía en inventario.
    if (reabierto) {
      const aviso = avisoPedido({ numero: p.numero as number, items: 1 }, nombreDe(u), conservar ? "recepcion_deshecha" : "entrega_reabierta", it.producto);
      if (lado === "inventario") await avisar(supabase, await receptores(supabase, id, p.pedido_por as string), u, aviso, "/inventario-despacho/solicitudes");
      else await avisar(supabase, [p.responsable_id as string | null, ...(await quienesAtienden(supabase))], u, aviso, "/inventario-pedidos-despacho");
    }
    revalidatePath("/inventario");
    revalidatePath("/inventario/traslados");
    return { ok: true, mensaje: conservar ? `«${it.producto}» volvió a «Entregado»: ${reversas.join(", ")} lo devolvió a su bodega. Confirma lo que llegó y vuelve a recibirlo.` : `«${it.producto}» volvió a «En proceso»: ${reversas.join(", ")} lo devolvió a su bodega.` };
  };
  // Desde el 29 dic 2026 también despacho (que confirma y puede descubrir un error), no solo inventario. La pantalla dice desde qué lado se pulsa (30 dic 2026): cada lado hace lo suyo.
  if (desde === "despacho") return conPermiso(MODULO_DESPACHO, (u) => hacer(u, "despacho"));
  if (desde === "inventario") return conPermiso(MODULO_INVENTARIO, (u) => hacer(u, "inventario"));
  const deInventario = await conPermiso(MODULO_INVENTARIO, (u) => hacer(u, "inventario"));
  if ("ok" in deInventario) return deInventario;
  const deDespacho = await conPermiso(MODULO_DESPACHO, (u) => hacer(u, "despacho"));
  if ("ok" in deDespacho) return deDespacho;
  const util = (e: string) => /ya no existe|ya no está|no se puede cambiar|archivado|Despacho ya no tiene|no válido|sistema anterior|No tienes acceso al país/.test(e);
  return { error: errorDeLosDosLados(deInventario.error, deDespacho.error, util) };
}

/**
 * Despacho recibe lo que inventario marcó entregado y ya confirmó producto por producto (27 nov 2026): un traslado por cada bodega con lo que llegó, hacia la de despacho. Lo que llegó en 0 se borra
 * (el producto vuelve a «En proceso» para entregarlo otra vez). Si un traslado falla, los ya hechos se devuelven. Cuando ya se recibió todo el pedido, queda «Entregado» (cerrado).
 */
async function recibirEntregados(supabase: Supa, u: UsuarioActual, p: { id: string; numero: number; responsable_id: string | null; bodega_destino_id: string; items: { id: string; sku_id: string; producto: string }[] }): Promise<Resultado> {
  const id = p.id;
  const n = numeroPedido(p.numero);
  const { data: filas } = await supabase.from("despacho_pedidos_inventario_envios").select("id, item_id, bodega_id, cantidad_enviada, cantidad_recibida, nota, bodega:wms_bodegas(nombre)").eq("pedido_id", id).is("traslado_id", null);
  const entregadas = (filas ?? []) as { id: string; item_id: string; bodega_id: string; cantidad_enviada: number; cantidad_recibida: number | null; nota: string | null; bodega: unknown }[];
  if (!entregadas.length) return { error: "No hay nada entregado por recibir: recarga la página." };
  // Se traslada lo que despacho ya confirmó (22 dic 2026: un solo producto sin confirmar frenaba el traslado de los otros 16). Lo demás sigue por recibir.
  const pendientes = entregadas.filter((e) => e.cantidad_recibida !== null);
  if (!pendientes.length) return { error: "Confirma al menos un producto." };
  const sinConfirmar = entregadas.length - pendientes.length;
  const skuDe = new Map(p.items.map((it) => [it.id, it]));
  const bodegas = [...new Set(pendientes.filter((e) => Number(e.cantidad_recibida) > 0).map((e) => e.bodega_id))];
  for (const b of bodegas) if (!(await puedeVerBodega(supabase, u.paisesPermitidos, b))) return { error: "No tienes acceso al país de esa bodega." };
  const hechos: { bodegaId: string; id: string; numero: number; lineas: { sku: string; cantidad: number }[] }[] = [];
  for (const b of bodegas) {
    const porSku = new Map<string, number>();
    for (const e of pendientes.filter((x) => x.bodega_id === b && Number(x.cantidad_recibida) > 0)) {
      const sku = skuDe.get(e.item_id)?.sku_id;
      if (sku) porSku.set(sku, (porSku.get(sku) ?? 0) + Number(e.cantidad_recibida));
    }
    const lineas = [...porSku].map(([sku, cantidad]) => ({ sku, cantidad }));
    const { data: tr, error } = await supabase.rpc("wms_crear_traslado", { p_desde: b, p_hacia: p.bodega_destino_id, p_items: lineas, p_notas: `${n} · pedido de despacho, recibido y confirmado`, p_usuario: u.id, p_nombre: nombreDe(u) });
    if (error || !tr) {
      for (const h of hechos) await supabase.rpc("wms_crear_traslado", { p_desde: p.bodega_destino_id, p_hacia: h.bodegaId, p_items: h.lineas, p_notas: `Reversa de ${numeroTraslado(h.numero)} · ${n} (no se pudo recibir)`, p_usuario: u.id, p_nombre: nombreDe(u) });
      const msg = error?.message ?? "";
      return { error: msg && msg.length < 220 && !/wms_crear_traslado/.test(msg) ? `No se pudo recibir: ${msg}. Avisa a inventario.` : "No se pudo hacer el traslado. Avisa a inventario." };
    }
    const hecho = tr as { id: string; numero: number };
    hechos.push({ bodegaId: b, id: hecho.id, numero: hecho.numero, lineas });
    await supabase.from("despacho_pedidos_inventario_envios").update({ traslado_id: hecho.id }).in("id", pendientes.filter((x) => x.bodega_id === b && Number(x.cantidad_recibida) > 0).map((x) => x.id));
  }
  // Lo que no llegó (0) se borra; cada producto queda con lo que de verdad recibió despacho.
  const enCero = pendientes.filter((e) => Number(e.cantidad_recibida) === 0).map((e) => e.id);
  if (enCero.length) await supabase.from("despacho_pedidos_inventario_envios").delete().in("id", enCero);
  // Lo que llegó en 0 y se acaba de borrar queda dicho en el producto, para «Novedades» (10 dic 2026). Sin la migración 1015, no se guarda.
  for (const e of pendientes.filter((x) => Number(x.cantidad_recibida) === 0)) {
    const bodega = ((Array.isArray(e.bodega) ? e.bodega[0] : e.bodega) as { nombre: string } | null)?.nombre ?? "bodega";
    await supabase.from("despacho_pedidos_inventario_items").update({ novedad_cero: { bodega, nota: e.nota } }).eq("id", e.item_id);
  }
  const tocados = [...new Set(pendientes.map((e) => e.item_id))];
  const { data: quedan } = await supabase.from("despacho_pedidos_inventario_envios").select("item_id, cantidad_recibida").in("item_id", tocados);
  for (const itemId of tocados) {
    const suyos = (quedan ?? []).filter((e) => e.item_id === itemId);
    // Con una parte todavía sin confirmar (otra bodega), el producto no se da por entregado.
    const completo = suyos.length > 0 && suyos.every((e) => e.cantidad_recibida !== null);
    await supabase.from("despacho_pedidos_inventario_items").update({ cantidad_entregada: completo ? suyos.reduce((t, e) => t + Number(e.cantidad_recibida ?? 0), 0) : null }).eq("id", itemId);
  }
  const diferencias = diferenciasDeEnvio(
    p.items,
    pendientes.map((e) => ({ itemId: e.item_id, bodega: ((Array.isArray(e.bodega) ? e.bodega[0] : e.bodega) as { nombre: string } | null)?.nombre ?? "bodega", cantidadEnviada: Number(e.cantidad_enviada), cantidadRecibida: Number(e.cantidad_recibida), nota: e.nota })),
  );
  // ¿Ya se recibió todo? Entonces el pedido se cierra.
  const { data: abiertos } = await supabase.from("despacho_pedidos_inventario_items").select("id").eq("pedido_id", id).is("cantidad_entregada", null).limit(1);
  let cerrado = false;
  if (!abiertos?.length) {
    const { data: c } = await supabase.from("despacho_pedidos_inventario").update({ estado: "recibido", recibido_en: new Date().toISOString(), recibido_por: u.id, recibido_por_nombre: nombreDe(u) }).eq("id", id).in("estado", ["solicitud", "en_proceso"]).select("id");
    cerrado = !!c?.length;
  }
  const traslados = hechos.map((h) => numeroTraslado(h.numero));
  const unidades = hechos.reduce((t, h) => t + h.lineas.reduce((s, l) => s + l.cantidad, 0), 0);
  await registrarAuditoria({ accion: "recibir_pedido_inventario", entidad: "despacho_pedidos_inventario", entidadId: id, detalle: `${n}: ${unidades.toLocaleString("es-PA")} unidades recibidas${traslados.length ? ` (${traslados.join(", ")})` : ""}${diferencias.length ? ` · Diferencias: ${diferencias.join("; ")}` : ""}`.slice(0, 1000) });
  for (const h of hechos) await registrarAuditoria({ accion: "traslado_inventario", entidad: "wms_traslados", entidadId: h.id, detalle: `${numeroTraslado(h.numero)}: ${n} · pedido de despacho, recibido y confirmado` });
  await avisar(supabase, [p.responsable_id, ...(await quienesAtienden(supabase))], u, avisoPedido({ numero: p.numero, items: tocados.length }, nombreDe(u), "recibido", diferencias.length ? `Diferencias: ${diferencias.join("; ")}` : undefined), "/inventario-pedidos-despacho");
  revalidatePath("/inventario");
  revalidatePath("/inventario/traslados");
  const faltan = sinConfirmar ? ` ${sinConfirmar === 1 ? "Queda 1 producto" : `Quedan ${sinConfirmar} productos`} por confirmar.` : "";
  return { ok: true, mensaje: `Recibido${traslados.length ? `: se hizo ${traslados.length === 1 ? "el traslado" : "los traslados"} ${traslados.join(", ")}` : ""}.${cerrado ? ` ${n} quedó entregado completo.` : ""}${faltan}` };
}

/**
 * Llegó otro producto en lugar del pedido (22 dic 2026, pedido de Jhokser): el pedido queda en 0 con su nota y lo que de verdad llegó entra como una línea
 * confirmada de la misma bodega, que se traslada al recibir. Las dos salen en Novedades para pedir el ajuste. No mueve inventario todavía.
 */
export async function recibirOtroProducto(envioId: string, skuId: string, cantidad: unknown, nota: unknown): Promise<Resultado> {
  return conPermiso(MODULO_DESPACHO, async (u) => {
    if (!ES_UUID(envioId) || !ES_UUID(skuId)) return { error: "Elige el producto que llegó." };
    const n = leerCantidad(cantidad, 1);
    if (n === null) return { error: "Escribe cuántas unidades llegaron." };
    const supabase = createServiceClient();
    const { data: e, error: eLeer } = await supabase
      .from("despacho_pedidos_inventario_envios")
      .select("id, item_id, bodega_id, traslado_id, cantidad_recibida, nota, bodega:wms_bodegas(nombre), pedido:despacho_pedidos_inventario!inner(id, numero, estado, bodega_destino_id)")
      .eq("id", envioId)
      .maybeSingle();
    if (eLeer) return { error: errorDeBase(eLeer.message, "No se pudo leer el pedido.") };
    if (!e) return { error: "Ese producto ya no está en el envío: recarga la página." };
    const pedido = (Array.isArray(e.pedido) ? e.pedido[0] : e.pedido) as { id: string; numero: number; estado: string; bodega_destino_id: string };
    if (e.traslado_id || !["enviado", "solicitud", "en_proceso"].includes(pedido.estado)) return { error: "Ese producto ya se recibió: recarga la página." };
    if (!(await puedeVerBodega(supabase, u.paisesPermitidos, pedido.bodega_destino_id))) return { error: "No tienes acceso al país de ese pedido." };

    const [{ data: items }, { data: sku }, { count: variantes }] = await Promise.all([
      supabase.from("despacho_pedidos_inventario_items").select("id, sku_id, producto, orden").eq("pedido_id", pedido.id),
      supabase.from("skus_maestros").select("id, nombre, codigo, tipo").eq("id", skuId).maybeSingle(),
      supabase.from("skus_maestros").select("id", { count: "exact", head: true }).eq("padre_id", skuId),
    ]);
    const lineas = (items ?? []) as { id: string; sku_id: string; producto: string; orden: number }[];
    const original = lineas.find((it) => it.id === e.item_id);
    if (!original || !sku) return { error: "No se encontró el producto: recarga la página." };
    if (original.sku_id === skuId) return { error: "Es el mismo producto: usa «Otra cantidad o comentario»." };
    if (sku.tipo === "combo" || variantes) return { error: "Elige el producto exacto que llegó (no un combo ni el producto que agrupa variantes)." };
    const nombre = String(sku.nombre).slice(0, 300);
    const bodega = ((Array.isArray(e.bodega) ? e.bodega[0] : e.bodega) as { nombre: string } | null)?.nombre ?? "la bodega";
    // El traslado no deja la bodega en negativo: si el sistema no tiene esas unidades ahí, se dice ahora y no al recibir.
    const { data: hay, error: eHay } = await supabase.rpc("despacho_disponible", { p_sku: skuId, p_bodega: e.bodega_id as string });
    if (eHay) return { error: errorDeBase(eHay.message, "No se pudo revisar el inventario.") };
    if (Number(hay ?? 0) < n) return { error: `En ${bodega} el sistema solo tiene ${Number(hay ?? 0).toLocaleString("es-PA")} de «${nombre.slice(0, 60)}»: avisa a inventario para que lo ajuste. Los demás productos ya los puedes recibir.` };

    const confirmado = { confirmado_por: u.id, confirmado_por_nombre: nombreDe(u), confirmado_en: new Date().toISOString() };
    const enLugarDe = `En lugar de ${original.producto}`.slice(0, 300);
    // Si el que llegó ya venía en el pedido por esa bodega, se le suman las unidades; si no, entra como línea nueva.
    const ya = lineas.find((it) => it.sku_id === skuId);
    const { data: suyo } = ya ? await supabase.from("despacho_pedidos_inventario_envios").select("id, traslado_id, cantidad_enviada, cantidad_recibida, nota").eq("item_id", ya.id).eq("bodega_id", e.bodega_id as string).maybeSingle() : { data: null };
    let deshacer: () => PromiseLike<unknown>;
    if (suyo && !suyo.traslado_id) {
      if (suyo.cantidad_recibida === null) return { error: "Ese producto también viene en este pedido: confirma primero su línea y vuelve a intentar." };
      const antes = { cantidad_enviada: Number(suyo.cantidad_enviada), cantidad_recibida: Number(suyo.cantidad_recibida), nota: (suyo.nota as string | null) ?? null };
      const { error } = await supabase
        .from("despacho_pedidos_inventario_envios")
        .update({ cantidad_enviada: antes.cantidad_enviada + n, cantidad_recibida: antes.cantidad_recibida + n, nota: [antes.nota, `+${n} ${enLugarDe.charAt(0).toLowerCase()}${enLugarDe.slice(1)}`].filter(Boolean).join(" · ").slice(0, 300), ...confirmado })
        .eq("id", suyo.id);
      if (error) return { error: "No se pudo anotar el producto que llegó." };
      deshacer = () => supabase.from("despacho_pedidos_inventario_envios").update(antes).eq("id", suyo.id);
    } else {
      let itemId = suyo ? null : (ya?.id ?? null);
      const nuevo = itemId === null;
      if (nuevo) {
        const { data: it, error } = await supabase
          .from("despacho_pedidos_inventario_items")
          .insert({ pedido_id: pedido.id, orden: Math.max(0, ...lineas.map((l) => Number(l.orden) || 0)) + 1, sku_id: skuId, producto: nombre, codigo: (sku.codigo as string | null) ?? null, cantidad_pedida: n, nota: enLugarDe })
          .select("id")
          .single();
        if (error || !it) return { error: "No se pudo agregar el producto que llegó." };
        itemId = it.id as string;
      }
      const quitarItem = () => supabase.from("despacho_pedidos_inventario_items").delete().eq("id", itemId!);
      const { data: env, error } = await supabase
        .from("despacho_pedidos_inventario_envios")
        .insert({ pedido_id: pedido.id, item_id: itemId, bodega_id: e.bodega_id as string, cantidad_enviada: n, cantidad_recibida: n, nota: enLugarDe, ...confirmado })
        .select("id")
        .single();
      if (error || !env) {
        if (nuevo) await quitarItem();
        return { error: "No se pudo agregar el producto que llegó." };
      }
      deshacer = nuevo ? quitarItem : () => supabase.from("despacho_pedidos_inventario_envios").delete().eq("id", env.id);
    }

    const extra = limpiarTexto(nota);
    const { error } = await supabase
      .from("despacho_pedidos_inventario_envios")
      .update({ cantidad_recibida: 0, nota: `Llegó otro producto: ${nombre} (${n})${extra ? ` · ${extra}` : ""}`.slice(0, 300), ...confirmado })
      .eq("id", envioId)
      .is("traslado_id", null);
    if (error) {
      await deshacer();
      return { error: "No se pudo guardar la confirmación." };
    }
    await registrarAuditoria({
      accion: "otro_producto_pedido_inventario",
      entidad: "despacho_pedidos_inventario",
      entidadId: pedido.id,
      detalle: `${numeroPedido(pedido.numero)}: en lugar de «${original.producto}» llegaron ${n} de «${nombre}» (${bodega})`.slice(0, 500),
    });
    return { ok: true, mensaje: `Anotado: llegaron ${n.toLocaleString("es-PA")} de ${nombre}. Se traslada al recibir.` };
  });
}

/**
 * Despacho recibió **de más** (29 dic 2026, pedido de Dinora vía Jhokser: por error puede pasar y despacho no tenía cómo anotarlo): un producto que no venía en el envío desde esa bodega.
 * Entra como una línea confirmada con su nota, que sale en Novedades para ajustar. Con el pedido todavía abierto se traslada al recibir; con el pedido ya «Entregado» el traslado se hace en el acto
 * (la línea queda recibida con su traslado y se puede deshacer como las demás). El sistema tiene que tener esas unidades en la bodega: si no, se dice ahora y no al recibir.
 * Un producto que ya viene de esa bodega y ya se recibió no se suma aquí (su traslado ya está hecho): se corrige deshaciendo la entrega.
 */
export async function recibirDeMas(pedidoId: string, bodegaId: string, skuId: string, cantidad: unknown, nota: unknown): Promise<Resultado> {
  return conPermiso(MODULO_DESPACHO, async (u) => {
    if (!ES_UUID(pedidoId) || !ES_UUID(bodegaId) || !ES_UUID(skuId)) return { error: "Elige el producto que llegó." };
    const n = leerCantidad(cantidad, 1);
    if (n === null) return { error: "Escribe cuántas unidades llegaron." };
    const texto = limpiarTexto(nota);
    if (!texto) return { error: "Anota qué pasó (por ejemplo: llegó una caja de más)." };
    const supabase = createServiceClient();
    const { data: p } = await supabase
      .from("despacho_pedidos_inventario")
      .select("id, numero, estado, archivado_en, bodega_destino_id, bodega_asignada_id, responsable_id, despacho_pedidos_inventario_items(id, sku_id, producto, orden), despacho_pedidos_inventario_envios(id, item_id, bodega_id, cantidad_enviada, cantidad_recibida, nota, traslado_id)")
      .eq("id", pedidoId)
      .maybeSingle();
    if (!p) return { error: "Ese pedido ya no existe." };
    if (p.archivado_en) return { error: "Ese pedido está archivado: sácalo del archivo primero." };
    if (!["solicitud", "en_proceso", "enviado", "recibido"].includes(p.estado as string)) return { error: "A este pedido ya no se le puede anotar nada: recarga la página." };
    const items = (p.despacho_pedidos_inventario_items as { id: string; sku_id: string; producto: string; orden: number }[] | null) ?? [];
    const envios = (p.despacho_pedidos_inventario_envios as { id: string; item_id: string; bodega_id: string; cantidad_enviada: number; cantidad_recibida: number | null; nota: string | null; traslado_id: string | null }[] | null) ?? [];
    const destinoId = p.bodega_destino_id as string;
    // Solo desde una bodega que ya es de este pedido.
    const deEsteEnvio = new Set([...envios.map((e) => e.bodega_id), ...(p.bodega_asignada_id ? [p.bodega_asignada_id as string] : [])]);
    if (!deEsteEnvio.has(bodegaId)) return { error: "Elige una bodega de este pedido." };
    for (const b of [destinoId, bodegaId]) if (!(await puedeVerBodega(supabase, u.paisesPermitidos, b))) return { error: "No tienes acceso al país de ese pedido." };
    const [{ data: sku }, { count: variantes }] = await Promise.all([
      supabase.from("skus_maestros").select("id, nombre, codigo, tipo").eq("id", skuId).maybeSingle(),
      supabase.from("skus_maestros").select("id", { count: "exact", head: true }).eq("padre_id", skuId),
    ]);
    if (!sku) return { error: "Ese producto ya no existe: elígelo otra vez de la lista." };
    if (sku.tipo !== "simple" || variantes) return { error: "Elige el producto exacto que llegó (no un combo ni el producto que agrupa variantes)." };
    const nombre = String(sku.nombre).slice(0, 300);
    const { data: hay, error: eHay } = await supabase.rpc("despacho_disponible", { p_sku: skuId, p_bodega: bodegaId });
    if (eHay) return { error: errorDeBase(eHay.message, "No se pudo revisar el inventario.") };
    const bodegaNombre = ((await supabase.from("wms_bodegas").select("nombre").eq("id", bodegaId).maybeSingle()).data?.nombre as string | undefined) ?? "la bodega";
    if (Number(hay ?? 0) < n) return { error: `En ${bodegaNombre} el sistema solo tiene ${Number(hay ?? 0).toLocaleString("es-PA")} de «${nombre.slice(0, 60)}»: avisa a inventario para que lo ajuste.` };

    const cerrado = p.estado === "recibido";
    const confirmado = { confirmado_por: u.id, confirmado_por_nombre: nombreDe(u), confirmado_en: new Date().toISOString() };
    const anota = `Llegó de más: ${texto}`.slice(0, 300);
    const ya = items.find((it) => it.sku_id === skuId);
    const suyo = ya ? envios.find((e) => e.item_id === ya.id && e.bodega_id === bodegaId) : undefined;
    let envioId: string;
    let deshacer: () => PromiseLike<unknown>;
    if (suyo) {
      // Ya viene de esa bodega: solo se le suma si todavía no se trasladó.
      if (suyo.traslado_id) return { error: "Ese producto ya se recibió desde esa bodega: deshaz la entrega, corrige la cantidad y vuelve a recibir." };
      if (suyo.cantidad_recibida === null) return { error: "Ese producto también viene en este pedido: confirma primero su línea y vuelve a intentar." };
      const antes = { cantidad_enviada: Number(suyo.cantidad_enviada), cantidad_recibida: Number(suyo.cantidad_recibida), nota: suyo.nota };
      const { error } = await supabase
        .from("despacho_pedidos_inventario_envios")
        .update({ cantidad_enviada: antes.cantidad_enviada + n, cantidad_recibida: antes.cantidad_recibida + n, nota: [antes.nota, `+${n} ${anota.charAt(0).toLowerCase()}${anota.slice(1)}`].filter(Boolean).join(" · ").slice(0, 300), ...confirmado })
        .eq("id", suyo.id);
      if (error) return { error: "No se pudo anotar lo que llegó." };
      envioId = suyo.id;
      deshacer = () => supabase.from("despacho_pedidos_inventario_envios").update(antes).eq("id", suyo.id);
    } else {
      let itemId = ya?.id ?? null;
      const nuevo = itemId === null;
      if (nuevo) {
        const { data: it, error } = await supabase
          .from("despacho_pedidos_inventario_items")
          .insert({ pedido_id: pedidoId, orden: Math.max(0, ...items.map((l) => Number(l.orden) || 0)) + 1, sku_id: skuId, producto: nombre, codigo: (sku.codigo as string | null) ?? null, cantidad_pedida: n, nota: "Llegó de más" })
          .select("id")
          .single();
        if (error || !it) return { error: "No se pudo agregar lo que llegó." };
        itemId = it.id as string;
      }
      const quitarItem = () => supabase.from("despacho_pedidos_inventario_items").delete().eq("id", itemId!);
      const { data: env, error } = await supabase
        .from("despacho_pedidos_inventario_envios")
        .insert({ pedido_id: pedidoId, item_id: itemId, bodega_id: bodegaId, cantidad_enviada: n, cantidad_recibida: n, nota: anota, ...confirmado })
        .select("id")
        .single();
      if (error || !env) {
        if (nuevo) await quitarItem();
        return { error: "No se pudo agregar lo que llegó." };
      }
      envioId = env.id as string;
      deshacer = nuevo ? quitarItem : () => supabase.from("despacho_pedidos_inventario_envios").delete().eq("id", env.id);
    }

    let traslado: string | null = null;
    if (cerrado) {
      // El pedido ya estaba «Entregado»: esta línea se traslada en el acto, con su propio traslado.
      const { data: tr, error } = await supabase.rpc("wms_crear_traslado", { p_desde: bodegaId, p_hacia: destinoId, p_items: [{ sku: skuId, cantidad: n }], p_notas: `${numeroPedido(p.numero as number)} · llegó de más`, p_usuario: u.id, p_nombre: nombreDe(u) });
      if (error || !tr) {
        await deshacer();
        const msg = error?.message ?? "";
        return { error: msg && msg.length < 220 && !/wms_crear_traslado/.test(msg) ? `No se pudo recibir: ${msg}. Avisa a inventario.` : "No se pudo hacer el traslado. Avisa a inventario." };
      }
      const hecho = tr as { id: string; numero: number };
      traslado = numeroTraslado(hecho.numero);
      await supabase.from("despacho_pedidos_inventario_envios").update({ traslado_id: hecho.id }).eq("id", envioId);
      const itemId = ya?.id ?? (await supabase.from("despacho_pedidos_inventario_envios").select("item_id").eq("id", envioId).maybeSingle()).data?.item_id;
      const { data: suyos } = await supabase.from("despacho_pedidos_inventario_envios").select("cantidad_recibida").eq("item_id", itemId as string);
      await supabase.from("despacho_pedidos_inventario_items").update({ cantidad_entregada: (suyos ?? []).reduce((t, e) => t + Number(e.cantidad_recibida ?? 0), 0) }).eq("id", itemId as string);
      await registrarAuditoria({ accion: "traslado_inventario", entidad: "wms_traslados", entidadId: hecho.id, detalle: `${traslado}: ${numeroPedido(p.numero as number)} · llegó de más` });
    }
    const resumen = `${n.toLocaleString("es-PA")} de «${nombre}» (${bodegaNombre})`;
    await registrarAuditoria({ accion: "llego_de_mas_pedido_inventario", entidad: "despacho_pedidos_inventario", entidadId: pedidoId, detalle: `${numeroPedido(p.numero as number)}: despacho recibió de más ${resumen}${traslado ? ` (${traslado})` : ""} · ${texto}`.slice(0, 500) });
    await avisar(supabase, [p.responsable_id as string | null, ...(await quienesAtienden(supabase))], u, avisoPedido({ numero: p.numero as number, items: 1 }, nombreDe(u), "de_mas", `${resumen} · ${texto}`), "/inventario-pedidos-despacho");
    revalidatePath("/inventario");
    revalidatePath("/inventario/traslados");
    return { ok: true, mensaje: `Anotado: llegaron ${resumen} de más${traslado ? `. Se hizo el traslado ${traslado}` : ". Se traslada al recibir"}. Sale en Novedades.` };
  });
}

/** Despacho cancela un pedido que inventario todavía no tomó. */
export async function cancelarPedidoInventario(id: string): Promise<Resultado> {
  return conPermiso(MODULO_DESPACHO, async (u) => {
    if (!ES_UUID(id)) return { error: "Pedido no válido." };
    const supabase = createServiceClient();
    const ajeno = await sinAccesoAlPedido(supabase, u, id);
    if (ajeno) return { error: ajeno };
    const { data } = await supabase
      .from("despacho_pedidos_inventario")
      .update({ estado: "cancelado", cancelado_en: new Date().toISOString() })
      .eq("id", id)
      .eq("estado", "solicitud")
      .select("numero, despacho_pedidos_inventario_items(id)");
    const p = data?.[0];
    if (!p) return { error: "Ya no se puede cancelar: inventario ya lo tomó." };
    const items = (p.despacho_pedidos_inventario_items as unknown[] | null)?.length ?? 0;
    await avisar(supabase, await quienesAtienden(supabase), u, avisoPedido({ numero: p.numero as number, items }, nombreDe(u), "cancelado"), "/inventario-pedidos-despacho", "remision");
    return { ok: true, mensaje: `${numeroPedido(p.numero as number)} cancelado.` };
  });
}

/** Inventario toma el pedido: queda «En proceso» y le llega el aviso a quien lo pidió. */
export async function ponerEnProcesoPedido(id: string): Promise<Resultado> {
  return conPermiso(MODULO_INVENTARIO, async (u) => {
    if (!ES_UUID(id)) return { error: "Pedido no válido." };
    const supabase = createServiceClient();
    const ajeno = await sinAccesoAlPedido(supabase, u, id);
    if (ajeno) return { error: ajeno };
    const { data } = await supabase
      .from("despacho_pedidos_inventario")
      .update({ estado: "en_proceso", en_proceso_en: new Date().toISOString(), responsable_id: u.id, responsable_nombre: nombreDe(u) })
      .eq("id", id)
      .eq("estado", "solicitud")
      .select("numero, pedido_por, despacho_pedidos_inventario_items(id)");
    const p = data?.[0];
    if (!p) return { error: "Ese pedido ya cambió de estado: recarga la página." };
    const items = (p.despacho_pedidos_inventario_items as unknown[] | null)?.length ?? 0;
    await avisar(supabase, await receptores(supabase, id, p.pedido_por as string), u, avisoPedido({ numero: p.numero as number, items }, nombreDe(u), "en_proceso"), "/inventario-despacho/solicitudes");
    return { ok: true, mensaje: `${numeroPedido(p.numero as number)} en proceso.` };
  });
}

/**
 * Inventario envía: anota de qué bodega sale cada producto (puede repartirlo entre varias) y cuánto. **No mueve inventario** (26 nov 2026): eso pasa cuando despacho confirma y recibe.
 * Primero marca el pedido como enviado (así un segundo clic no anota dos veces); si algo falla, lo devuelve al estado que tenía.
 * `quedan` (26 nov 2026, pedido de Hernán): los productos que no van en este envío. Pasan a un pedido nuevo de la misma lista, en el estado que tenía, para enviarlos después.
 */
export async function enviarPedidoInventario(id: string, entregas: unknown, quedan?: unknown): Promise<Resultado> {
  return conPermiso(MODULO_INVENTARIO, async (u) => {
    if (!ES_UUID(id)) return { error: "Pedido no válido." };
    const supabase = createServiceClient();
    const { destino, origenes } = await cargarBodegasPedido(supabase);
    if (!destino || !origenes.length) return { error: "No encontré las bodegas de Panamá para enviar a despacho." };
    const { data: p } = await supabase
      .from("despacho_pedidos_inventario")
      .select("id, numero, estado, pedido_por, pedido_por_nombre, creado_en, bodega_destino_id, bodega_asignada_id, solicitud_grupo, responsable_id, responsable_nombre, en_proceso_en, despacho_pedidos_inventario_items(id, sku_id, producto)")
      .eq("id", id)
      .maybeSingle();
    if (!p) return { error: "Ese pedido ya no existe." };
    const estadoAntes = p.estado as string;
    if (estadoAntes !== "solicitud" && estadoAntes !== "en_proceso") return { error: "Ese pedido ya fue enviado o cerrado: recarga la página." };
    const todos = ((p.despacho_pedidos_inventario_items as { id: string; sku_id: string; producto: string }[] | null) ?? []).map((it) => ({ id: it.id, skuId: it.sku_id, producto: it.producto }));
    const pendientes = revisarQuedan(todos, quedan);
    if ("error" in pendientes) return pendientes;
    const aparte = new Set(pendientes.quedan);
    // Lo que va en este envío; lo demás queda para después.
    const items = todos.filter((it) => !aparte.has(it.id));
    const skus = items.map((it) => it.skuId);
    // Lo disponible, descontando lo que ya va en camino en otros pedidos.
    const stock = await cargarStockLibre(supabase, origenes.map((b) => b.id), skus);
    const revisadas = revisarEnvio(items, entregas, origenes, stock);
    if ("error" in revisadas) return revisadas;
    const usadas = [...new Set(revisadas.envios.map((e) => e.bodegaId))];
    for (const b of usadas) if (!(await puedeVerBodega(supabase, u.paisesPermitidos, b))) return { error: "No tienes acceso al país de esa bodega." };
    // Lo guardado por cajas se mueve desde «Nuevo traslado», eligiendo las cajas: aquí fallaría al recibir.
    const { data: enCajas } = await supabase.from("wms_cajas").select("bodega_id, sku_maestro_id").in("bodega_id", usadas).in("sku_maestro_id", skus);
    const skuDe = new Map(items.map((it) => [it.id, it]));
    const conCaja = revisadas.envios.find((e) => (enCajas ?? []).some((x) => x.bodega_id === e.bodegaId && x.sku_maestro_id === skuDe.get(e.itemId)!.skuId));
    if (conCaja) return { error: `«${skuDe.get(conCaja.itemId)!.producto}» está guardado por cajas en esa bodega: pásalo con «Nuevo traslado» y déjalo en 0 aquí.` };

    const ahora = new Date().toISOString();
    const unaSola = usadas.length === 1 ? usadas[0] : null;
    const { data: tomado } = await supabase
      .from("despacho_pedidos_inventario")
      .update({ estado: "enviado", enviado_en: ahora, bodega_origen_id: unaSola, responsable_id: u.id, responsable_nombre: nombreDe(u), en_proceso_en: p.en_proceso_en ?? ahora })
      .eq("id", id)
      .eq("estado", estadoAntes)
      .select("id");
    if (!tomado?.length) return { error: "Ese pedido ya cambió de estado: recarga la página." };
    const volver = () =>
      supabase
        .from("despacho_pedidos_inventario")
        .update({ estado: estadoAntes, enviado_en: null, bodega_origen_id: null, responsable_id: p.responsable_id, responsable_nombre: p.responsable_nombre, en_proceso_en: p.en_proceso_en })
        .eq("id", id);

    // Lo que no va ahora pasa a un pedido nuevo de la misma lista, con el estado, la fecha y quién lo pidió del original.
    let resto: { id: string; numero: number } | null = null;
    if (aparte.size) {
      const grupo = (p.solicitud_grupo as string | null) ?? crypto.randomUUID();
      const { data: nuevo, error: eNuevo } = await supabase
        .from("despacho_pedidos_inventario")
        .insert({
          estado: estadoAntes,
          bodega_destino_id: p.bodega_destino_id,
          bodega_asignada_id: p.bodega_asignada_id,
          solicitud_grupo: grupo,
          pedido_por: p.pedido_por,
          pedido_por_nombre: p.pedido_por_nombre,
          creado_en: p.creado_en,
          responsable_id: p.responsable_id,
          responsable_nombre: p.responsable_nombre,
          en_proceso_en: p.en_proceso_en,
        })
        .select("id, numero")
        .single();
      if (eNuevo || !nuevo) {
        await volver();
        return { error: errorDeBase(eNuevo?.message, "No se pudo separar lo que queda pendiente.") };
      }
      resto = { id: nuevo.id as string, numero: nuevo.numero as number };
      const { data: movidos, error: eMover } = await supabase.from("despacho_pedidos_inventario_items").update({ pedido_id: resto.id }).eq("pedido_id", id).in("id", [...aparte]).select("id");
      if (eMover || (movidos?.length ?? 0) !== aparte.size) {
        await supabase.from("despacho_pedidos_inventario_items").update({ pedido_id: id }).eq("pedido_id", resto.id);
        await supabase.from("despacho_pedidos_inventario").delete().eq("id", resto.id);
        await volver();
        return { error: "No se pudo separar lo que queda pendiente. Recarga la página y vuelve a intentarlo." };
      }
      if (!p.solicitud_grupo) await supabase.from("despacho_pedidos_inventario").update({ solicitud_grupo: grupo }).eq("id", id);
    }
    /** Si el envío no se guarda, lo separado vuelve al pedido original. */
    const juntar = async () => {
      if (!resto) return;
      await supabase.from("despacho_pedidos_inventario_items").update({ pedido_id: id }).eq("pedido_id", resto.id);
      await supabase.from("despacho_pedidos_inventario").delete().eq("id", resto.id);
    };

    await supabase.from("despacho_pedidos_inventario_envios").delete().eq("pedido_id", id);
    const { error } = await supabase.from("despacho_pedidos_inventario_envios").insert(revisadas.envios.map((e) => ({ pedido_id: id, item_id: e.itemId, bodega_id: e.bodegaId, cantidad_enviada: e.cantidad })));
    if (error) {
      await juntar();
      await volver();
      return { error: errorDeBase(error.message, "No se pudo guardar el envío.") };
    }
    await Promise.all(
      items.map((it) =>
        supabase
          .from("despacho_pedidos_inventario_items")
          .update({ cantidad_entregada: revisadas.envios.filter((e) => e.itemId === it.id).reduce((t, e) => t + e.cantidad, 0), observacion: revisadas.observaciones[it.id] ?? null })
          .eq("id", it.id),
      ),
    );
    const unidades = revisadas.envios.reduce((t, e) => t + e.cantidad, 0);
    const nombres = usadas.map((b) => origenes.find((o) => o.id === b)?.nombre ?? "bodega").join(", ");
    const n = numeroPedido(p.numero as number);
    const quedanTexto = resto ? `${aparte.size} ${aparte.size === 1 ? "producto queda pendiente" : "productos quedan pendientes"} en ${numeroPedido(resto.numero)}` : "";
    await registrarAuditoria({ accion: "enviar_pedido_inventario", entidad: "despacho_pedidos_inventario", entidadId: id, detalle: `${n}: ${unidades.toLocaleString("es-PA")} unidades desde ${nombres}; falta que despacho confirme${quedanTexto ? `; ${quedanTexto}` : ""}` });
    await avisar(supabase, await receptores(supabase, id, p.pedido_por as string), u, avisoPedido({ numero: p.numero as number, items: items.length }, nombreDe(u), "enviado", `desde ${nombres}${quedanTexto ? `; ${quedanTexto}` : ""}`), "/inventario-despacho/solicitudes");
    return { ok: true, mensaje: `${n} enviado${quedanTexto ? ` (${quedanTexto})` : ""}. El inventario se mueve cuando despacho confirme lo que llegó.` };
  });
}

/** Despacho confirma un producto (de una bodega): cuántas llegaron y, si no son las enviadas, qué pasó. Se puede corregir hasta que recibe el pedido. No mueve inventario. */
export async function confirmarLineaPedido(envioId: string, recibida: unknown, nota: unknown): Promise<Resultado> {
  return conPermiso(MODULO_DESPACHO, async (u) => {
    if (!ES_UUID(envioId)) return { error: "Producto no válido." };
    const supabase = createServiceClient();
    const { data: e, error: eLeer } = await supabase
      .from("despacho_pedidos_inventario_envios")
      .select("id, item_id, bodega_id, cantidad_enviada, bodega:wms_bodegas(nombre), pedido:despacho_pedidos_inventario!inner(estado, bodega_destino_id)")
      .eq("id", envioId)
      .maybeSingle();
    if (eLeer) return { error: errorDeBase(eLeer.message, "No se pudo leer el pedido.") };
    if (!e) return { error: "Ese producto ya no está en el envío: recarga la página." };
    const pedido = (Array.isArray(e.pedido) ? e.pedido[0] : e.pedido) as { estado: string; bodega_destino_id: string };
    // Desde el 27 nov 2026 lo entregado se confirma mientras el pedido sigue abierto (ya no pasa por «Enviado»).
    if (!["enviado", "solicitud", "en_proceso"].includes(pedido.estado)) return { error: "Ese pedido ya no está por recibir: recarga la página." };
    if (!(await puedeVerBodega(supabase, u.paisesPermitidos, pedido.bodega_destino_id))) return { error: "No tienes acceso al país de ese pedido." };
    const r = revisarConfirmacion(Number(e.cantidad_enviada), recibida, nota);
    if ("error" in r) return r;
    // Llegó de más (29 dic 2026): el traslado mueve lo que llegó, así que el sistema tiene que tener esas unidades en la bodega de donde salieron; si no, se dice ahora y no al recibir.
    if (r.recibida > Number(e.cantidad_enviada)) {
      const { data: it } = await supabase.from("despacho_pedidos_inventario_items").select("sku_id, producto").eq("id", e.item_id as string).maybeSingle();
      if (!it) return { error: "Ese producto ya no está en el pedido: recarga la página." };
      const { data: hay, error: eHay } = await supabase.rpc("despacho_disponible", { p_sku: it.sku_id as string, p_bodega: e.bodega_id as string });
      if (eHay) return { error: errorDeBase(eHay.message, "No se pudo revisar el inventario.") };
      if (Number(hay ?? 0) < r.recibida) {
        const bodega = ((Array.isArray(e.bodega) ? e.bodega[0] : e.bodega) as { nombre: string } | null)?.nombre ?? "la bodega";
        return { error: `En ${bodega} el sistema solo tiene ${Number(hay ?? 0).toLocaleString("es-PA")} de «${String(it.producto).slice(0, 60)}» y llegaron ${r.recibida.toLocaleString("es-PA")}: avisa a inventario para que lo ajuste y vuelve a confirmar.` };
      }
    }
    const { error } = await supabase
      .from("despacho_pedidos_inventario_envios")
      .update({ cantidad_recibida: r.recibida, nota: r.nota, confirmado_por: u.id, confirmado_por_nombre: nombreDe(u), confirmado_en: new Date().toISOString() })
      .eq("id", envioId)
      .is("traslado_id", null);
    if (error) return { error: "No se pudo guardar la confirmación." };
    return { ok: true };
  });
}

/**
 * Despacho corrige o borra la nota de lo que recibió (10 dic 2026, pedido de Yiletsi: dejó una nota en el producto equivocado y el pedido ya estaba recibido). Solo cambia el
 * texto: la cantidad y el inventario no se tocan, así que se puede en cualquier estado (también recibido o archivado). Si llegó distinto de lo entregado, la nota no puede quedar
 * vacía (dice qué pasó). Queda en la auditoría con el texto de antes y el de ahora.
 */
export async function corregirNotaRecibida(envioId: string, nota: unknown): Promise<Resultado> {
  return conPermiso(MODULO_DESPACHO, async (u) => {
    if (!ES_UUID(envioId)) return { error: "Producto no válido." };
    const supabase = createServiceClient();
    const { data: e, error: eLeer } = await supabase
      .from("despacho_pedidos_inventario_envios")
      .select("id, item_id, cantidad_enviada, cantidad_recibida, nota, pedido:despacho_pedidos_inventario!inner(id, numero, bodega_destino_id)")
      .eq("id", envioId)
      .maybeSingle();
    if (eLeer) return { error: errorDeBase(eLeer.message, "No se pudo leer el pedido.") };
    if (!e) return { error: "Ese producto ya no está en el pedido: recarga la página." };
    const pedido = (Array.isArray(e.pedido) ? e.pedido[0] : e.pedido) as { id: string; numero: number; bodega_destino_id: string };
    if (!(await puedeVerBodega(supabase, u.paisesPermitidos, pedido.bodega_destino_id))) return { error: "No tienes acceso al país de ese pedido." };
    if (e.cantidad_recibida === null) return { error: "Ese producto todavía no está confirmado: usa «Recibir»." };
    const texto = limpiarTexto(nota);
    if (!texto && Number(e.cantidad_recibida) !== Number(e.cantidad_enviada))
      return { error: `Inventario entregó ${Number(e.cantidad_enviada).toLocaleString("es-PA")} y llegaron ${Number(e.cantidad_recibida).toLocaleString("es-PA")}: la nota tiene que decir qué pasó.` };
    const antes = (e.nota as string | null) ?? null;
    if (antes === texto) return { ok: true };
    const { error } = await supabase.from("despacho_pedidos_inventario_envios").update({ nota: texto }).eq("id", envioId);
    if (error) return { error: "No se pudo guardar la nota." };
    const { data: it } = await supabase.from("despacho_pedidos_inventario_items").select("producto").eq("id", e.item_id as string).maybeSingle();
    await registrarAuditoria({
      accion: "nota_recibida_pedido_inventario",
      entidad: "despacho_pedidos_inventario",
      entidadId: pedido.id,
      detalle: `${numeroPedido(pedido.numero)} · ${(it?.producto as string | undefined) ?? "producto"}: nota «${antes ?? ""}» → ${texto ? `«${texto}»` : "borrada"}`.slice(0, 500),
    });
    return { ok: true, mensaje: texto ? "Nota corregida." : "Nota borrada." };
  });
}

/**
 * Deshace «Entregado» (23 nov 2026, pedido de Jhokser: se marcó entregado un pedido por error): el pedido vuelve a «Enviado». Si se recibió con confirmación (26 nov 2026) hubo traslados, así que
 * se hacen los traslados de reversa (desde el 29 dic 2026 también lo puede deshacer despacho, que es quien confirma: descubre un error y corrige) (`despacho_deshacer_recepcion`, todo o nada), conservando las confirmaciones para corregirlas. En un pedido recibido antes
 * de ese cambio no se toca inventario (el traslado se hizo al enviar) y lo puede deshacer inventario o despacho. Queda en la auditoría y le llega el aviso a la otra parte.
 */
export async function deshacerEntregaPedidoInventario(id: string): Promise<Resultado> {
  const hacer = async (u: UsuarioActual, lado: "inventario" | "despacho"): Promise<Resultado> => {
    if (!ES_UUID(id)) return { error: "Pedido no válido." };
    const supabase = createServiceClient();
    const { data: conEnvios } = await supabase.from("despacho_pedidos_inventario_envios").select("id").eq("pedido_id", id).limit(1);
    let numero: number;
    let pedidoPor: string | null = null;
    let responsable: string | null = null;
    let items = 0;
    let detalle: string;
    if (conEnvios?.length) {
      const { data: destino } = await supabase.from("despacho_pedidos_inventario").select("bodega_destino_id").eq("id", id).maybeSingle();
      if (!destino || !(await puedeVerBodega(supabase, u.paisesPermitidos, destino.bodega_destino_id as string))) return { error: "No tienes acceso al país de ese pedido." };
      const { data, error } = await supabase.rpc("despacho_deshacer_recepcion", { p_pedido: id, p_usuario: u.id, p_nombre: nombreDe(u) });
      if (error) return { error: errorDeBase(error.message, "No se pudo deshacer la recepción.") };
      const { data: p } = await supabase.from("despacho_pedidos_inventario").select("numero, pedido_por, responsable_id, despacho_pedidos_inventario_items(id)").eq("id", id).maybeSingle();
      numero = Number(p?.numero ?? 0);
      pedidoPor = (p?.pedido_por as string | null) ?? null;
      responsable = (p?.responsable_id as string | null) ?? null;
      items = (p?.despacho_pedidos_inventario_items as unknown[] | null)?.length ?? 0;
      const reversas = ((data as { traslados?: { numero: number }[] } | null)?.traslados ?? []).map((t) => numeroTraslado(t.numero));
      detalle = `${numeroPedido(numero)} volvió a Enviado (recepción deshecha)${reversas.length ? ` con los traslados de reversa ${reversas.join(", ")}` : ""}`;
    } else {
      const { data } = await supabase
        .from("despacho_pedidos_inventario")
        .update({ estado: "enviado", recibido_en: null, recibido_por: null, recibido_por_nombre: null })
        .eq("id", id)
        .eq("estado", "recibido")
        .select("numero, pedido_por, responsable_id, despacho_pedidos_inventario_items(id)");
      const p = data?.[0];
      if (!p) return { error: "Ese pedido ya no está entregado: recarga la página." };
      numero = p.numero as number;
      pedidoPor = (p.pedido_por as string | null) ?? null;
      responsable = (p.responsable_id as string | null) ?? null;
      items = (p.despacho_pedidos_inventario_items as unknown[] | null)?.length ?? 0;
      detalle = `${numeroPedido(numero)} volvió a Enviado (se había marcado entregado por error)`;
    }
    await registrarAuditoria({ accion: "deshacer_entrega_pedido_inventario", entidad: "despacho_pedidos_inventario", entidadId: id, detalle });
    const aviso = avisoPedido({ numero, items }, nombreDe(u), "entrega_deshecha");
    // A la otra parte: si lo deshace inventario, a quien lo pidió (en «Productos nuevos», a despacho); si lo deshace despacho, a quien lo atendía en inventario.
    if (lado === "inventario") await avisar(supabase, await receptores(supabase, id, pedidoPor as string), u, aviso, "/inventario-despacho/solicitudes");
    else await avisar(supabase, [responsable], u, aviso, "/inventario-pedidos-despacho");
    revalidatePath("/inventario");
    revalidatePath("/inventario/traslados");
    return { ok: true, mensaje: `${numeroPedido(numero)} volvió a «Enviado».` };
  };
  // Quien tiene edición en inventario o en despacho.
  const deInventario = await conPermiso(MODULO_INVENTARIO, (u) => hacer(u, "inventario"));
  if ("ok" in deInventario) return deInventario;
  const deDespacho = await conPermiso(MODULO_DESPACHO, (u) => hacer(u, "despacho"));
  if ("ok" in deDespacho) return deDespacho;
  // Si la persona sí podía y el pedido ya cambió, ese es el error útil; si no podía con ninguno, el de permiso.
  const util = (e: string) => /ya no está entregado|no válido|Despacho ya no tiene|migración/.test(e);
  return { error: errorDeLosDosLados(deInventario.error, deDespacho.error, util) };
}

/**
 * Deshace un envío hecho por error (23 nov 2026, pedido de Jhokser: Dinora envió un pedido sin querer): el pedido vuelve al estado de ANTES de enviarlo («Solicitud» si se envió directo, «En proceso» si ya lo había puesto en
 * proceso: `estadoAntesDeEnviar`). Un envío sin traslado (26 nov 2026) solo se devuelve. En los de antes, con traslado hecho, se hace un **traslado de reversa** (de la bodega de despacho a la de origen, `wms_crear_traslado`, todo o nada) con lo que se había enviado; el traslado original queda en el historial
 * y el de reversa lo dice en su nota. Si despacho ya no tiene esas unidades (se vendieron o se movieron), la reversa no se hace y el pedido sigue «Enviado». **Si el traslado ya se devolvió a mano** (hay otro traslado
 * «Reversa de TRA-…» en sentido contrario) no se hace una segunda reversa: solo se corrige el estado. Solo inventario (edición); primero cambia el estado (un segundo clic no hace dos reversas) y, si la reversa falla, lo devuelve.
 */
export async function deshacerEnvioPedidoInventario(id: string): Promise<Resultado> {
  return conPermiso(MODULO_INVENTARIO, async (u) => {
    if (!ES_UUID(id)) return { error: "Pedido no válido." };
    const supabase = createServiceClient();
    const { data: p } = await supabase
      .from("despacho_pedidos_inventario")
      .select("id, numero, estado, pedido_por, traslado_id, bodega_origen_id, bodega_destino_id, enviado_en, en_proceso_en, responsable_id, responsable_nombre, traslado:wms_traslados!despacho_pedidos_inventario_traslado_id_fkey(numero), despacho_pedidos_inventario_items(id, sku_id, producto, cantidad_entregada)")
      .eq("id", id)
      .maybeSingle();
    if (!p) return { error: "Ese pedido ya no existe." };
    if (!puedeDeshacerEnvio(p.estado as EstadoPedido)) return { error: "Ese pedido ya no está enviado: recarga la página." };
    const anterior = estadoAntesDeEnviar(p.en_proceso_en as string | null, p.enviado_en as string | null);
    const nombreAnterior = anterior === "solicitud" ? "Solicitud" : "En proceso";
    const sinEnvio =
      anterior === "solicitud"
        ? { estado: "solicitud", enviado_en: null, bodega_origen_id: null, traslado_id: null, en_proceso_en: null, responsable_id: null, responsable_nombre: null }
        : { estado: "en_proceso", enviado_en: null, bodega_origen_id: null, traslado_id: null };
    // Desde el 26 nov 2026 enviar no mueve inventario: deshacerlo solo devuelve el pedido y borra de dónde salía.
    if (!p.traslado_id) {
      if (!(await puedeVerBodega(supabase, u.paisesPermitidos, p.bodega_destino_id as string))) return { error: "No tienes acceso al país de ese pedido." };
      const { data: hayEnvios } = await supabase.from("despacho_pedidos_inventario_envios").select("id").eq("pedido_id", id).limit(1);
      if (!hayEnvios?.length) return { error: "Ese pedido no tiene un envío que deshacer." };
      const { data: tomado } = await supabase.from("despacho_pedidos_inventario").update(sinEnvio).eq("id", id).eq("estado", "enviado").select("id");
      if (!tomado?.length) return { error: "Ese pedido ya cambió de estado: recarga la página." };
      await supabase.from("despacho_pedidos_inventario_envios").delete().eq("pedido_id", id);
      await supabase.from("despacho_pedidos_inventario_items").update({ cantidad_entregada: null, observacion: null }).eq("pedido_id", id);
      await registrarAuditoria({ accion: "deshacer_envio_pedido_inventario", entidad: "despacho_pedidos_inventario", entidadId: id, detalle: `${numeroPedido(p.numero as number)}: volvió a ${nombreAnterior} (no se había movido inventario)` });
      await avisar(supabase, await receptores(supabase, id, p.pedido_por as string), u, avisoPedido({ numero: p.numero as number, items: (p.despacho_pedidos_inventario_items as unknown[] | null)?.length ?? 0 }, nombreDe(u), "envio_deshecho", nombreAnterior), "/inventario-despacho/solicitudes");
      return { ok: true, mensaje: `${numeroPedido(p.numero as number)} volvió a «${nombreAnterior}». El inventario no se había movido.` };
    }
    const origenId = p.bodega_origen_id as string | null;
    const destinoId = p.bodega_destino_id as string | null;
    if (!p.traslado_id || !origenId || !destinoId) return { error: "Ese pedido no tiene un traslado que revertir." };
    if (!(await puedeVerBodega(supabase, u.paisesPermitidos, origenId))) return { error: "No tienes acceso al país de esa bodega." };
    const items = (p.despacho_pedidos_inventario_items as { id: string; sku_id: string; producto: string; cantidad_entregada: number | null }[] | null) ?? [];
    const lineas = items.filter((it) => (it.cantidad_entregada ?? 0) > 0).map((it) => ({ sku: it.sku_id, cantidad: it.cantidad_entregada as number }));
    const tr = (Array.isArray(p.traslado) ? p.traslado[0] : p.traslado) as { numero: number } | null;
    const numOriginal = tr ? numeroTraslado(tr.numero) : "el traslado";

    // ¿Ya se devolvió ese traslado (a mano, con otro traslado en sentido contrario)? Entonces solo falta corregir el estado.
    const { data: yaHecha } = tr
      ? await supabase.from("wms_traslados").select("numero").ilike("notas", `Reversa de ${numOriginal}%`).eq("bodega_origen_id", destinoId).eq("bodega_destino_id", origenId).limit(1)
      : { data: [] };
    const yaRevertida = (yaHecha?.length ?? 0) > 0;
    if (!yaRevertida) {
      if (!lineas.length) return { error: "Ese pedido no tiene nada enviado que devolver." };
      // Despacho tiene que tener todavía lo que se le envió: si ya lo vendió o lo movió, no se devuelve (nunca se deja su inventario en negativo).
      const hayEnDespacho = (await cargarStock(supabase, [destinoId], lineas.map((l) => l.sku)))[destinoId] ?? {};
      const faltan = items.filter((it) => (it.cantidad_entregada ?? 0) > (hayEnDespacho[it.sku_id] ?? 0));
      if (faltan.length) {
        const detalle = faltan.slice(0, 3).map((it) => `${it.producto} (envió ${it.cantidad_entregada}, hay ${hayEnDespacho[it.sku_id] ?? 0})`).join("; ");
        return { error: `Despacho ya no tiene lo que se le envió, así que no se puede devolver: ${detalle}${faltan.length > 3 ? " y más" : ""}.` };
      }
    }

    const { data: tomado } = await supabase.from("despacho_pedidos_inventario").update(sinEnvio).eq("id", id).eq("estado", "enviado").select("id");
    if (!tomado?.length) return { error: "Ese pedido ya cambió de estado: recarga la página." };

    let numRev: string | null = null;
    if (!yaRevertida) {
      const nota = `Reversa de ${numOriginal} · ${numeroPedido(p.numero as number)} (envío deshecho)`;
      const { data: rev, error } = await supabase.rpc("wms_crear_traslado", { p_desde: destinoId, p_hacia: origenId, p_items: lineas, p_notas: nota, p_usuario: u.id, p_nombre: nombreDe(u) });
      if (error || !rev) {
        await supabase
          .from("despacho_pedidos_inventario")
          .update({ estado: "enviado", enviado_en: p.enviado_en, bodega_origen_id: origenId, traslado_id: p.traslado_id, en_proceso_en: p.en_proceso_en, responsable_id: p.responsable_id, responsable_nombre: p.responsable_nombre })
          .eq("id", id);
        const msg = error?.message ?? "";
        return { error: msg && msg.length < 220 && !/wms_crear_traslado/.test(msg) ? `No se pudo devolver el inventario: ${msg}` : "No se pudo hacer el traslado de reversa." };
      }
      numRev = numeroTraslado((rev as { numero: number }).numero);
    }
    await supabase.from("despacho_pedidos_inventario_items").update({ cantidad_entregada: null, observacion: null }).eq("pedido_id", id);
    const unidades = lineas.reduce((t, l) => t + l.cantidad, 0);
    await registrarAuditoria({
      accion: "deshacer_envio_pedido_inventario",
      entidad: "despacho_pedidos_inventario",
      entidadId: id,
      detalle: yaRevertida
        ? `${numeroPedido(p.numero as number)}: volvió a ${nombreAnterior}; ${numOriginal} ya estaba devuelto con otro traslado, así que no se hizo una segunda reversa`
        : `${numeroPedido(p.numero as number)}: volvió a ${nombreAnterior} con el traslado de reversa ${numRev} (${unidades.toLocaleString("es-PA")} unidades de vuelta a la bodega de origen; el original fue ${numOriginal})`,
    });
    await avisar(supabase, await receptores(supabase, id, p.pedido_por as string), u, avisoPedido({ numero: p.numero as number, items: items.length }, nombreDe(u), "envio_deshecho", nombreAnterior), "/inventario-despacho/solicitudes");
    revalidatePath("/inventario");
    revalidatePath("/inventario/traslados");
    return {
      ok: true,
      mensaje: yaRevertida
        ? `${numeroPedido(p.numero as number)} volvió a «${nombreAnterior}» (el inventario ya estaba devuelto).`
        : `${numeroPedido(p.numero as number)} volvió a «${nombreAnterior}»: el traslado de reversa ${numRev} devolvió lo enviado.`,
    };
  });
}

/** Inventario devuelve a «Solicitud» un pedido que puso «En proceso» por error (23 nov 2026, pedido de Jhokser: «que regrese a la acción anterior»). No toca inventario. */
export async function volverASolicitudPedido(id: string): Promise<Resultado> {
  return conPermiso(MODULO_INVENTARIO, async (u) => {
    if (!ES_UUID(id)) return { error: "Pedido no válido." };
    const supabase = createServiceClient();
    const ajeno = await sinAccesoAlPedido(supabase, u, id);
    if (ajeno) return { error: ajeno };
    const { data } = await supabase
      .from("despacho_pedidos_inventario")
      .update({ estado: "solicitud", en_proceso_en: null, responsable_id: null, responsable_nombre: null })
      .eq("id", id)
      .eq("estado", "en_proceso")
      .select("numero");
    const p = data?.[0];
    if (!p) return { error: "Ese pedido ya no está en proceso: recarga la página." };
    await registrarAuditoria({ accion: "volver_solicitud_pedido_inventario", entidad: "despacho_pedidos_inventario", entidadId: id, detalle: `${numeroPedido(p.numero as number)} volvió a Solicitud (se había puesto en proceso por error) · ${nombreDe(u)}` });
    return { ok: true, mensaje: `${numeroPedido(p.numero as number)} volvió a «Solicitud».` };
  });
}

/** Despacho reabre un pedido que canceló por error: vuelve a «Solicitud» y le llega el aviso a inventario. */
export async function reabrirPedidoInventario(id: string): Promise<Resultado> {
  return conPermiso(MODULO_DESPACHO, async (u) => {
    if (!ES_UUID(id)) return { error: "Pedido no válido." };
    const supabase = createServiceClient();
    const ajeno = await sinAccesoAlPedido(supabase, u, id);
    if (ajeno) return { error: ajeno };
    const { data } = await supabase
      .from("despacho_pedidos_inventario")
      .update({ estado: "solicitud", cancelado_en: null })
      .eq("id", id)
      .eq("estado", "cancelado")
      .is("archivado_en", null)
      .select("numero, despacho_pedidos_inventario_items(id)");
    const p = data?.[0];
    if (!p) return { error: "Ese pedido ya no está cancelado (o está archivado): recarga la página." };
    const items = (p.despacho_pedidos_inventario_items as unknown[] | null)?.length ?? 0;
    await registrarAuditoria({ accion: "reabrir_pedido_inventario", entidad: "despacho_pedidos_inventario", entidadId: id, detalle: `${numeroPedido(p.numero as number)} reabierto (estaba cancelado) · ${nombreDe(u)}` });
    await avisar(supabase, await quienesAtienden(supabase), u, avisoPedido({ numero: p.numero as number, items }, nombreDe(u), "reabierto"), "/inventario-pedidos-despacho");
    return { ok: true, mensaje: `${numeroPedido(p.numero as number)} reabierto.` };
  });
}

/**
 * Archiva un pedido ya realizado (entregado) o cancelado, o lo saca del archivo (23 nov 2026, pedido de Jhokser; migración 0354): sale de la lista de siempre y queda en «Ver archivados». Lo puede hacer
 * quien tenga edición en inventario o en despacho; no toca inventario ni cambia el estado. Un solo `update … eq(estado)` (solo recibido o cancelado).
 */
export async function archivarPedidoInventario(id: string, archivar = true): Promise<Resultado> {
  const hacer = async (u: UsuarioActual): Promise<Resultado> => {
    if (!ES_UUID(id)) return { error: "Pedido no válido." };
    const supabase = createServiceClient();
    const ajeno = await sinAccesoAlPedido(supabase, u, id);
    if (ajeno) return { error: ajeno };
    const cambio = archivar ? { archivado_en: new Date().toISOString(), archivado_por: u.id, archivado_por_nombre: nombreDe(u) } : { archivado_en: null, archivado_por: null, archivado_por_nombre: null };
    const base = supabase.from("despacho_pedidos_inventario").update(cambio).eq("id", id);
    const { data, error } = await (archivar ? base.in("estado", ["recibido", "cancelado"]).is("archivado_en", null) : base.not("archivado_en", "is", null)).select("numero, estado");
    if (error) return { error: /archivado_/.test(error.message) ? "Falta correr en Supabase la migración 0354 (archivar pedidos)." : "No se pudo guardar. Intenta otra vez." };
    const p = data?.[0];
    if (!p) return { error: archivar ? "Solo se archiva un pedido entregado o cancelado que no esté ya archivado: recarga la página." : "Ese pedido ya no está archivado: recarga la página." };
    if (archivar && !puedeArchivar(p.estado as EstadoPedido)) return { error: "Solo se archiva un pedido entregado o cancelado." };
    await registrarAuditoria({ accion: archivar ? "archivar_pedido_inventario" : "desarchivar_pedido_inventario", entidad: "despacho_pedidos_inventario", entidadId: id, detalle: `${numeroPedido(p.numero as number)} ${archivar ? "archivado" : "sacado del archivo"}` });
    return { ok: true, mensaje: `${numeroPedido(p.numero as number)} ${archivar ? "archivado" : "sacado del archivo"}.` };
  };
  const deInventario = await conPermiso(MODULO_INVENTARIO, hacer);
  if ("ok" in deInventario) return deInventario;
  const deDespacho = await conPermiso(MODULO_DESPACHO, hacer);
  if ("ok" in deDespacho) return deDespacho;
  const util = (e: string) => /migración|Solo se archiva|ya no está archivado|no válido/.test(e);
  return { error: errorDeLosDosLados(deInventario.error, deDespacho.error, util) };
}

/**
 * Despacho recibe el pedido, con todos sus productos confirmados: un traslado por cada bodega de origen hacia la de despacho, todo o nada (`despacho_recibir_pedido`), y el pedido queda cerrado.
 * A quien lo envió le llega el aviso, con las diferencias si las hubo. Un pedido enviado antes del 26 nov 2026 ya tenía su traslado: solo se cierra.
 */
export async function recibirPedidoInventario(id: string): Promise<Resultado> {
  return conPermiso(MODULO_DESPACHO, async (u) => {
    if (!ES_UUID(id)) return { error: "Pedido no válido." };
    const supabase = createServiceClient();
    const { data: p } = await supabase
      .from("despacho_pedidos_inventario")
      .select("numero, estado, traslado_id, responsable_id, bodega_destino_id, despacho_pedidos_inventario_items(id, sku_id, producto)")
      .eq("id", id)
      .maybeSingle();
    if (!p) return { error: "Ese pedido ya no existe." };
    // Desde el 27 nov 2026: se recibe lo que inventario marcó entregado, producto por producto, sin pasar por «Enviado».
    if (p.estado === "solicitud" || p.estado === "en_proceso") {
      if (!(await puedeVerBodega(supabase, u.paisesPermitidos, p.bodega_destino_id as string))) return { error: "No tienes acceso al país de ese pedido." };
      return recibirEntregados(supabase, u, {
        id,
        numero: p.numero as number,
        responsable_id: (p.responsable_id as string | null) ?? null,
        bodega_destino_id: p.bodega_destino_id as string,
        items: (p.despacho_pedidos_inventario_items as { id: string; sku_id: string; producto: string }[] | null) ?? [],
      });
    }
    if (p.estado !== "enviado") return { error: "Ese pedido no está por recibir: recarga la página." };
    if (!(await puedeVerBodega(supabase, u.paisesPermitidos, p.bodega_destino_id as string))) return { error: "No tienes acceso al país de ese pedido." };
    const items = (p.despacho_pedidos_inventario_items as { id: string; producto: string }[] | null) ?? [];
    const n = numeroPedido(p.numero as number);

    if (p.traslado_id) {
      const { data } = await supabase
        .from("despacho_pedidos_inventario")
        .update({ estado: "recibido", recibido_en: new Date().toISOString(), recibido_por: u.id, recibido_por_nombre: nombreDe(u) })
        .eq("id", id)
        .eq("estado", "enviado")
        .select("id");
      if (!data?.length) return { error: "Ese pedido no está enviado: recarga la página." };
      await avisar(supabase, [p.responsable_id as string | null], u, avisoPedido({ numero: p.numero as number, items: items.length }, nombreDe(u), "recibido"), "/inventario-pedidos-despacho");
      return { ok: true, mensaje: `${n} recibido.` };
    }

    const { data, error } = await supabase.rpc("despacho_recibir_pedido", { p_pedido: id, p_usuario: u.id, p_nombre: nombreDe(u) });
    if (error) return { error: errorDeBase(error.message, "No se pudo recibir el pedido.") };
    const r = (data ?? {}) as { traslados?: { id: string; numero: number }[]; unidades?: number };
    const traslados = (r.traslados ?? []).map((t) => numeroTraslado(t.numero));
    const { data: envios } = await supabase.from("despacho_pedidos_inventario_envios").select("item_id, cantidad_enviada, cantidad_recibida, nota, bodega:wms_bodegas(nombre)").eq("pedido_id", id);
    const diferencias = diferenciasDeEnvio(
      items,
      (envios ?? []).map((e) => ({
        itemId: e.item_id as string,
        bodega: ((Array.isArray(e.bodega) ? e.bodega[0] : e.bodega) as { nombre: string } | null)?.nombre ?? "bodega",
        cantidadEnviada: Number(e.cantidad_enviada),
        cantidadRecibida: e.cantidad_recibida === null ? null : Number(e.cantidad_recibida),
        nota: (e.nota as string | null) ?? null,
      })),
    );
    const unidades = Number(r.unidades ?? 0).toLocaleString("es-PA");
    await registrarAuditoria({
      accion: "recibir_pedido_inventario",
      entidad: "despacho_pedidos_inventario",
      entidadId: id,
      detalle: `${n}: ${unidades} unidades recibidas${traslados.length ? ` (${traslados.join(", ")})` : ""}${diferencias.length ? ` · Diferencias: ${diferencias.join("; ")}` : ""}`.slice(0, 1000),
    });
    for (const t of r.traslados ?? [])
      await registrarAuditoria({ accion: "traslado_inventario", entidad: "wms_traslados", entidadId: t.id, detalle: `${numeroTraslado(t.numero)}: ${n} · pedido de despacho, recibido y confirmado` });
    await avisar(supabase, [p.responsable_id as string | null], u, avisoPedido({ numero: p.numero as number, items: items.length }, nombreDe(u), "recibido", diferencias.length ? `Diferencias: ${diferencias.join("; ")}` : undefined), "/inventario-pedidos-despacho");
    revalidatePath("/inventario");
    revalidatePath("/inventario/traslados");
    return { ok: true, mensaje: `${n} recibido${traslados.length ? `: se hizo ${traslados.length === 1 ? "el traslado" : "los traslados"} ${traslados.join(", ")}` : ""}.` };
  });
}
