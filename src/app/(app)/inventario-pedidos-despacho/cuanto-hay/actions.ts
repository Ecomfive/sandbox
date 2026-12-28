"use server";

import { revalidatePath } from "next/cache";
import { requireModuloEscritura, type UsuarioActual } from "@/lib/auth";
import { cargarTiendasCuantoHay } from "@/lib/cuanto-hay/datos";
import { registrarAuditoria } from "@/lib/auditoria";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { BUCKET_FOTOS_CUANTO_HAY, MAX_FOTOS_POR_PEDIDO, MAX_FOTOS_POR_SUBIDA, PROVEEDURIA, avisoFotos, avisoMensaje, avisoPregunta, avisoRespuesta, cuantosArchivos, detalleVariantes, leerCantidadesVariantes, limpiarMensaje, nombreVariante, decidirConteoDespacho, leerCantidad, leerTipo, limpiarNota, motivoConteoDespacho, rutasDeFotosValidas, tiendasDePersona } from "@/lib/cuanto-hay/reglas";
import { SIN_ACCESO_TIENDA } from "@/lib/finanzas/acceso-tienda";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { alcanceInventario, estaACargoDelInventario, revisarLimite } from "@/lib/permisos/inventario";
import { existenciasEnPais, NO_SE_PUDO_COMPROBAR } from "@/lib/wms/existencia-servidor";
import { getPaisActual } from "@/lib/pais";
import { detectarImagen } from "@/lib/seguridad/imagen";
import { detectarVideo } from "@/lib/seguridad/video";
import { nombreArchivoSeguro } from "@/lib/seguridad/ruta-almacen";
import { createServiceClient } from "@/lib/supabase/server";

// «¿Cuánto hay?» (16 nov 2026, migración 0302): la tienda pregunta y Yiletsi responde. Cada acción revisa su permiso en el servidor.

const MODULO_TIENDA = "tienda-cuanto-hay";
const MODULO_DESPACHO = "despacho-cuanto-hay";
const RUTAS = ["/inventario-pedidos-despacho/cuanto-hay", "/inventario-despacho"];
const ES_UUID = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const SIN_MIGRACION = "Falta correr en Supabase la migración 0302 («¿Cuánto hay?»).";
const SIN_MIGRACION_FOTOS = "Falta correr en Supabase la migración 0342 (fotos reales en «Cuánto hay»).";
const SIN_MIGRACION_VIDEOS = "Falta correr en Supabase la migración 0375 (videos en «Cuánto hay»): por ahora sube solo fotos.";
const nombreDe = (u: UsuarioActual) => (u.nombre || u.email || "Alguien").trim();

/** Lo que pasó con el inventario de Despacho al responder: `ok` si quedó en la cantidad contada (o ya estaba), y el texto para mostrarlo. */
export type EstadoInventario = { ok: boolean; texto: string };
type Resultado = { ok: true; inventario?: EstadoInventario } | { error: string };

async function conPermiso<T>(modulo: string, hacer: (u: UsuarioActual) => Promise<T>): Promise<T | { error: string }> {
  let u: UsuarioActual;
  try {
    u = await requireModuloEscritura(modulo);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No tienes permiso." };
  }
  return hacer(u);
}

/**
 * Una tienda (o Proveeduría, `PROVEEDURIA.id`: solo quien ve toda la empresa) pregunta cuánto hay de un producto del catálogo, con una nota
 * opcional. Le llega el aviso a quien responde. Con `tipoPedido` = «fotos» no pregunta cuánto hay: pide que despacho tome fotos reales del producto (migración 0342); queda anotado el país de la barra.
 */
export async function preguntarCuantoHay(tiendaId: string, skuId: string, nota: string, tipoPedido: string = "cantidad"): Promise<Resultado> {
  return conPermiso(MODULO_TIENDA, async (u) => {
    const deProveeduria = tiendaId === PROVEEDURIA.id;
    if (!deProveeduria && !ES_UUID(tiendaId)) return { error: "Elige para quién es." };
    if (!ES_UUID(skuId)) return { error: "Elige el producto de la lista." };
    const supabase = createServiceClient();
    const permitidas = await cargarTiendasPermitidas();
    let tienda: { id: string | null; nombre: string } | undefined;
    if (deProveeduria) {
      if (permitidas !== null) return { error: "No puedes preguntar para Proveeduría." };
      tienda = { id: null, nombre: PROVEEDURIA.nombre };
    } else tienda = tiendasDePersona(await cargarTiendasCuantoHay(supabase), permitidas, (t) => t.unidadId).find((t) => t.id === tiendaId);
    if (!tienda) return { error: "No puedes preguntar por esa tienda." };
    const { data: sku } = await supabase.from("skus_maestros").select("id, nombre, tipo").eq("id", skuId).maybeSingle();
    if (!sku || sku.tipo !== "simple") return { error: "Elige un producto de la lista (los combos no se cuentan: pregunta por cada producto)." };
    const tipo = leerTipo(tipoPedido);
    const pais = tipo === "fotos" ? await getPaisActual(supabase) : null;
    const fila = { tienda_id: tienda.id, sku_id: sku.id as string, producto: String(sku.nombre).slice(0, 300), nota: limpiarNota(nota), pedido_por: u.id, pedido_por_nombre: nombreDe(u), ...(tipo === "fotos" ? { tipo, pais_id: pais?.id ?? null } : {}) };
    const { error } = await supabase.from("tienda_cuanto_hay").insert(fila);
    if (error && tipo === "fotos" && /tipo|pais_id/.test(error.message)) return { error: SIN_MIGRACION_FOTOS };
    if (error && deProveeduria && /tienda_id/.test(error.message)) return { error: "Falta correr en Supabase la migración 0336 (Cuánto hay para Proveeduría)." };
    if (error) return { error: /tienda_cuanto_hay/.test(error.message) ? SIN_MIGRACION : "No se pudo guardar la pregunta." };
    // El aviso «Para ti» a quien tiene el panel para ella sola (Yiletsi, migración 0302); a los administradores no, para no llenarles la campana.
    const { data: responden } = await supabase.from("permisos_persona").select("perfil_id").eq("modulo", MODULO_DESPACHO).eq("nivel", "edicion");
    const aviso = avisoPregunta({ producto: fila.producto, tienda: tienda.nombre, nota: fila.nota, tipo }, nombreDe(u));
    const destinos = ((responden ?? []) as { perfil_id: string }[]).map((r) => r.perfil_id).filter((id) => id !== u.id);
    if (destinos.length)
      await supabase
        .from("notificaciones_usuario")
        .insert(destinos.map((id) => ({ usuario_id: id, tipo: "tarea", titulo: aviso.titulo, texto: aviso.texto, href: "/inventario-despacho", autor_id: u.id, autor_nombre: nombreDe(u) })));
    for (const r of RUTAS) revalidatePath(r);
    return { ok: true as const };
  });
}

/**
 * Yiletsi responde con la cantidad que contó despacho (también corrige una respuesta). El aviso le llega a quien preguntó. Un producto con variantes
 * (1 dic 2026, migración 0380) se responde variante por variante (`porVariante`): se guarda el detalle y el total, y cada variante deja su inventario.
 */
export async function responderCuantoHay(id: string, cantidadCruda: string, porVariante?: { skuId: string; cantidad: string | number }[]): Promise<Resultado> {
  return conPermiso(MODULO_DESPACHO, async (u) => {
    if (!ES_UUID(id)) return { error: "Pregunta no válida." };
    const supabase = createServiceClient();
    // Por variante: las variantes son las hijas del producto en el catálogo.
    let detalle: { sku_id: string; variante: string; cantidad: number }[] | null = null;
    let cantidad: number | null;
    if (porVariante) {
      const { data: preg } = await supabase.from("tienda_cuanto_hay").select("sku_id").eq("id", id).maybeSingle();
      const padre = (preg?.sku_id as string | null) ?? null;
      const { data: hijas } = padre ? await supabase.from("skus_maestros").select("id, nombre, opciones").eq("padre_id", padre) : { data: [] };
      const validas = ((hijas ?? []) as { id: string; nombre: string; opciones: unknown }[]).map((h) => ({ skuId: h.id, variante: nombreVariante(h.opciones, h.nombre) }));
      if (!validas.length) return { error: "Este producto ya no tiene variantes: recarga la página y responde el total." };
      const r = leerCantidadesVariantes(porVariante, validas);
      if ("error" in r) return { error: r.error };
      detalle = r.lista;
      cantidad = r.total;
    } else cantidad = leerCantidad(cantidadCruda);
    if (cantidad === null) return { error: "Escribe la cantidad (un número entero, 0 si no hay)." };
    let { data: p, error: e0 } = await supabase.from("tienda_cuanto_hay").select("id, tienda_id, sku_id, producto, pedido_por, pedido_por_nombre, tipo").eq("id", id).maybeSingle();
    if (e0) ({ data: p, error: e0 } = await supabase.from("tienda_cuanto_hay").select("id, tienda_id, sku_id, producto, pedido_por, pedido_por_nombre").eq("id", id).maybeSingle());
    // Las de Proveeduría no tienen tienda (migración 0336).
    if (e0) return { error: SIN_MIGRACION };
    if (!p) return { error: "Esa pregunta ya no existe." };
    if ((p as { tipo?: string }).tipo === "fotos") return { error: "Esa es una petición de fotos reales: usa «Subir fotos»." };
    // Con tiendas limitadas, solo responde las de sus tiendas (auditoría de seguridad, 18 nov 2026).
    const permitidas = await cargarTiendasPermitidas();
    if (permitidas) {
      const suyas = tiendasDePersona(await cargarTiendasCuantoHay(supabase), permitidas, (t) => t.unidadId);
      if (!suyas.some((t) => t.id === p.tienda_id)) return { error: SIN_ACCESO_TIENDA };
    }
    const { error } = await supabase
      .from("tienda_cuanto_hay")
      .update({ cantidad, ...(detalle ? { cantidades: detalle } : {}), respondido_por: u.id, respondido_por_nombre: nombreDe(u), respondido_en: new Date().toISOString() })
      .eq("id", id);
    if (error) return { error: detalle && /cantidades/.test(error.message) ? "Falta correr en Supabase la migración 0380 (variantes en Mercancía existente)." : "No se pudo guardar la respuesta." };
    if (p.pedido_por !== u.id) {
      const { data: t } = p.tienda_id ? await supabase.from("tiendas").select("nombre").eq("id", p.tienda_id).maybeSingle() : { data: { nombre: PROVEEDURIA.nombre } };
      const base = avisoRespuesta({ producto: p.producto as string, tienda: (t?.nombre as string | undefined) ?? "tu tienda" }, cantidad, nombreDe(u));
      const aviso = detalle ? { titulo: base.titulo, texto: `${base.texto} Por variante: ${detalleVariantes(detalle)}.`.slice(0, 600) } : base;
      await supabase
        .from("notificaciones_usuario")
        .insert({ usuario_id: p.pedido_por, tipo: "tarea", titulo: aviso.titulo, texto: aviso.texto, href: "/inventario-pedidos-despacho/cuanto-hay", autor_id: u.id, autor_nombre: nombreDe(u) });
    }
    // Al responder, el inventario de la bodega Despacho queda en lo contado (19 nov 2026, pedido de Hernán: no hacerlo doble). Si no se puede, la respuesta ya quedó guardada y se dice por qué.
    // Con variantes, cada una queda en lo suyo (el producto padre no guarda stock propio).
    let inventario: EstadoInventario;
    if (detalle) {
      const partes = await Promise.all(detalle.map((d) => ajustarInventarioDeDespacho(supabase, { skuId: d.sku_id, cantidad: d.cantidad, u, pidio: (p.pedido_por_nombre as string | null) ?? null })));
      const malas = partes.map((x, i) => ({ x, v: detalle![i].variante })).filter((y) => !y.x.ok);
      inventario = malas.length
        ? { ok: false, texto: `La respuesta quedó guardada, pero el inventario no se actualizó en ${malas.length === 1 ? `la variante ${malas[0].v}` : `${malas.length} variantes (${malas.slice(0, 4).map((m) => m.v).join(", ")}${malas.length > 4 ? "…" : ""})`}: ${malas[0].x.texto.replace(/^La respuesta quedó guardada, pero el inventario no se actualizó:?\s*/, "")}` }
        : { ok: true, texto: `El inventario de Despacho quedó en lo contado de cada variante (${detalleVariantes(detalle)}).` };
    } else inventario = await ajustarInventarioDeDespacho(supabase, { skuId: (p.sku_id as string | null) ?? null, cantidad, u, pidio: (p.pedido_por_nombre as string | null) ?? null });
    for (const r of RUTAS) revalidatePath(r);
    revalidatePath("/inventario");
    return { ok: true as const, inventario };
  });
}

/**
 * Deja el stock físico del producto en la bodega «Despacho» de Panamá (código `despacho`, la propia y activa) en la cantidad que contó Yiletsi, con un ajuste que lleva el motivo en el historial.
 * Desde el 26 nov 2026 solo lo baja (o lo deja igual): subir una existencia pasa por Recepción o por una corrección con motivo de quien está a cargo; y solo si quien responde puede modificar Inventario.
 * Nunca lanza ni deshace la respuesta: devuelve el resultado en palabras. Los productos con vencimiento, con variantes, compuestos o de prueba no se ajustan (ver `decidirConteoDespacho`).
 */
async function ajustarInventarioDeDespacho(
  supabase: ReturnType<typeof createServiceClient>,
  d: { skuId: string | null; cantidad: number; u: UsuarioActual; pidio: string | null },
): Promise<EstadoInventario> {
  const NO = (texto: string): EstadoInventario => ({ ok: false, texto: `La respuesta quedó guardada, pero el inventario no se actualizó: ${texto}.` });
  try {
    if (!d.skuId) return NO("la pregunta no tiene un producto del catálogo");
    // Responder no basta para mover el inventario: hay que poder modificarlo (26 nov 2026).
    if (alcanceInventario(d.u) === "lectura") return NO("tu usuario solo puede ver el inventario");
    // La bodega es la de Panamá: quien no ve Panamá responde, pero no le mueve el inventario (28 dic 2026).
    if (!puedeVerPais(d.u.paisesPermitidos, "PA")) return NO("no tienes acceso al inventario de Panamá");
    const { data: bodega } = await supabase.from("wms_bodegas").select("id, nombre, pais_id, paises!inner(codigo)").eq("codigo", "despacho").eq("tipo", "propia").eq("activa", true).eq("paises.codigo", "PA").maybeSingle();
    if (!bodega) return NO("no se encontró la bodega Despacho de Panamá");
    const [{ data: sku }, { data: hijas }, { data: fila }] = await Promise.all([
      supabase.from("skus_maestros").select("codigo, tipo, clase, maneja_vencimiento").eq("id", d.skuId).maybeSingle(),
      supabase.from("skus_maestros").select("id").eq("padre_id", d.skuId).limit(1),
      supabase.from("wms_stock").select("fisico").eq("sku_maestro_id", d.skuId).eq("bodega_id", bodega.id as string).maybeSingle(),
    ]);
    if (!sku) return NO("el producto ya no existe");
    const actual = Number(fila?.fisico ?? 0);
    const decision = decidirConteoDespacho({ actual, cantidad: d.cantidad, tipo: String(sku.tipo), clase: String(sku.clase ?? "fisico"), manejaVencimiento: sku.maneja_vencimiento === true, conVariantes: (hijas ?? []).length > 0 });
    if (decision.tipo === "no") return NO(decision.motivo);
    if (decision.tipo === "igual") return { ok: true, texto: `El inventario de ${bodega.nombre} ya decía ${d.cantidad.toLocaleString("es-PA")}.` };
    // Una respuesta nunca sube la existencia: no lleva motivo. Si el conteo encontró más, lo corrige en Inventario la persona a cargo.
    if (decision.diferencia > 0) {
      const existencias = await existenciasEnPais(supabase, [d.skuId], bodega.pais_id as string);
      if (!existencias) return { ok: false, texto: `La respuesta quedó guardada, pero el inventario no se actualizó. ${NO_SE_PUDO_COMPROBAR}` };
      const limite = revisarLimite({ pais: "PA", existencia: existencias.get(d.skuId) ?? 0, aumento: decision.diferencia, aCargo: estaACargoDelInventario(d.u), motivo: null, dondeVaElMotivo: "al corregirlo en Inventario" });
      if (limite) return { ok: false, texto: `La respuesta quedó guardada, pero el inventario no se actualizó. ${limite}` };
    }
    const { error } = await supabase.rpc("wms_registrar_movimiento", {
      p_sku: d.skuId,
      p_bodega: bodega.id,
      p_tipo: "ajuste",
      p_cantidad: decision.diferencia,
      p_origen: "manual",
      p_referencia: "¿Cuánto hay?",
      p_motivo: motivoConteoDespacho({ quien: nombreDe(d.u), pidio: d.pidio, antes: actual, despues: d.cantidad }),
      p_usuario: d.u.id,
    });
    if (error) return NO(error.message.length < 160 ? error.message.replace(/\.$/, "") : "la base no lo dejó");
    await registrarAuditoria({
      accion: "conteo_despacho_inventario",
      entidad: "skus_maestros",
      entidadId: d.skuId,
      detalle: `¿Cuánto hay? ${sku.codigo}: ${actual} → ${d.cantidad} en ${bodega.nombre} · Panamá`,
    });
    return { ok: true, texto: `El inventario de ${bodega.nombre} pasó de ${actual.toLocaleString("es-PA")} a ${d.cantidad.toLocaleString("es-PA")}.` };
  } catch {
    return NO("no se pudo guardar el ajuste");
  }
}

/** Carga la petición de fotos y comprueba que sea de fotos y que la persona pueda atenderla (con tiendas limitadas, solo las de sus tiendas). */
async function peticionDeFotos(supabase: ReturnType<typeof createServiceClient>, id: string): Promise<{ p: { id: string; tienda_id: string | null; producto: string; pedido_por: string; respondido_en: string | null } } | { error: string }> {
  const { data: p, error } = await supabase.from("tienda_cuanto_hay").select("id, tienda_id, producto, pedido_por, respondido_en, tipo").eq("id", id).maybeSingle();
  if (error) return { error: SIN_MIGRACION_FOTOS };
  if (!p) return { error: "Esa petición ya no existe." };
  if (p.tipo !== "fotos") return { error: "Esa pregunta no es de fotos: se responde con la cantidad." };
  const permitidas = await cargarTiendasPermitidas();
  if (permitidas) {
    const suyas = tiendasDePersona(await cargarTiendasCuantoHay(supabase), permitidas, (t) => t.unidadId);
    if (!suyas.some((t) => t.id === p.tienda_id)) return { error: SIN_ACCESO_TIENDA };
  }
  return { p: p as { id: string; tienda_id: string | null; producto: string; pedido_por: string; respondido_en: string | null } };
}

/** Da permiso para subir directo al almacén las fotos de una petición (una acción del servidor no admite archivos grandes). Hasta 8 por vez. */
export async function prepararFotosCuantoHay(id: string, nombres: string[]): Promise<{ permisos: { ruta: string; token: string }[] } | { error: string }> {
  return conPermiso(MODULO_DESPACHO, async () => {
    if (!ES_UUID(id)) return { error: "Petición no válida." };
    if (!Array.isArray(nombres) || nombres.length === 0) return { error: "Elige al menos una foto." };
    if (nombres.length > MAX_FOTOS_POR_SUBIDA) return { error: `Sube hasta ${MAX_FOTOS_POR_SUBIDA} fotos por vez.` };
    const supabase = createServiceClient();
    const r = await peticionDeFotos(supabase, id);
    if ("error" in r) return r;
    const permisos: { ruta: string; token: string }[] = [];
    for (const nombre of nombres) {
      const ruta = `fotos/${id}/${crypto.randomUUID()}-${nombreArchivoSeguro(typeof nombre === "string" ? nombre : "", "foto")}`.slice(0, 300);
      const { data, error } = await supabase.storage.from(BUCKET_FOTOS_CUANTO_HAY).createSignedUploadUrl(ruta);
      if (error || !data) return { error: "No se pudo preparar la subida de las fotos." };
      permisos.push({ ruta, token: data.token });
    }
    return { permisos };
  });
}

/**
 * Los primeros bytes de un archivo del almacén, para revisar qué es sin bajarlo entero (un video pesa hasta 50 MB): se pide con un enlace firmado de un
 * minuto y un rango, y se corta la lectura al tener lo necesario. null si no se pudo leer.
 */
async function primerosBytes(supabase: ReturnType<typeof createServiceClient>, ruta: string, cuantos = 64): Promise<Uint8Array | null> {
  try {
    const { data } = await supabase.storage.from(BUCKET_FOTOS_CUANTO_HAY).createSignedUrl(ruta, 60);
    if (!data?.signedUrl) return null;
    const r = await fetch(data.signedUrl, { headers: { Range: `bytes=0-${cuantos - 1}` }, signal: AbortSignal.timeout(20_000) });
    if (!r.ok || !r.body) return null;
    const lector = r.body.getReader();
    const partes: Uint8Array[] = [];
    let total = 0;
    while (total < cuantos) {
      const { done, value } = await lector.read();
      if (done || !value) break;
      partes.push(value);
      total += value.length;
    }
    await lector.cancel().catch(() => undefined);
    const bytes = new Uint8Array(total);
    let i = 0;
    for (const p of partes) {
      bytes.set(p, i);
      i += p.length;
    }
    return bytes.slice(0, cuantos);
  } catch {
    return null;
  }
}

/**
 * Registra las fotos y videos que despacho ya subió: **cada archivo se revisa por su contenido** (fotos JPG, PNG, WebP o GIF; videos MP4, MOV o WebM desde
 * el 30 nov 2026; lo demás se borra), la petición queda atendida y a quien la pidió le llega el aviso. Solo se aceptan rutas de la carpeta de esa petición.
 */
export async function registrarFotosCuantoHay(id: string, rutas: string[]): Promise<{ ok: true; fotos: number; videos: number; descartadas: number } | { error: string }> {
  return conPermiso(MODULO_DESPACHO, async (u) => {
    if (!ES_UUID(id)) return { error: "Petición no válida." };
    const supabase = createServiceClient();
    const r = await peticionDeFotos(supabase, id);
    if ("error" in r) return r;
    const { p } = r;
    const candidatas = rutasDeFotosValidas(rutas, id);
    if (!candidatas.length) return { error: "No llegó ninguna foto: vuelve a subirlas." };
    const borrar = async (lista: string[]) => {
      if (lista.length) await supabase.storage.from(BUCKET_FOTOS_CUANTO_HAY).remove(lista);
    };
    const { count } = await supabase.from("tienda_cuanto_hay_fotos").select("id", { count: "exact", head: true }).eq("pregunta_id", id);
    if ((count ?? 0) + candidatas.length > MAX_FOTOS_POR_PEDIDO) {
      await borrar(candidatas);
      return { error: `Una petición admite hasta ${MAX_FOTOS_POR_PEDIDO} fotos.` };
    }
    const buenas: { ruta: string; video: boolean }[] = [];
    const malas: string[] = [];
    for (const ruta of candidatas) {
      const bytes = await primerosBytes(supabase, ruta);
      if (bytes && detectarImagen(bytes)) buenas.push({ ruta, video: false });
      else if (bytes && detectarVideo(bytes)) buenas.push({ ruta, video: true });
      else malas.push(ruta);
    }
    await borrar(malas);
    if (!buenas.length) return { error: "Los archivos no son fotos (JPG, PNG o WebP) ni videos (MP4 o MOV)." };
    const videos = buenas.filter((b) => b.video).length;
    const fotos = buenas.length - videos;
    const filas = buenas.map((b) => ({ pregunta_id: id, ruta: b.ruta, subido_por: u.id, subido_por_nombre: nombreDe(u), es_video: b.video }));
    let { error: e1 } = await supabase.from("tienda_cuanto_hay_fotos").insert(filas);
    // Sin la migración 0375 no hay `es_video`: las fotos entran igual; un video no.
    if (e1 && /es_video/.test(e1.message)) {
      if (videos) {
        await borrar(buenas.map((b) => b.ruta));
        return { error: SIN_MIGRACION_VIDEOS };
      }
      ({ error: e1 } = await supabase.from("tienda_cuanto_hay_fotos").insert(filas.map(({ es_video: _v, ...resto }) => resto)));
    }
    if (e1) {
      await borrar(buenas.map((b) => b.ruta));
      return { error: "No se pudieron guardar los archivos." };
    }
    if (!p.respondido_en) await supabase.from("tienda_cuanto_hay").update({ respondido_por: u.id, respondido_por_nombre: nombreDe(u), respondido_en: new Date().toISOString() }).eq("id", id);
    if (p.pedido_por !== u.id) {
      const { data: t } = p.tienda_id ? await supabase.from("tiendas").select("nombre").eq("id", p.tienda_id).maybeSingle() : { data: { nombre: PROVEEDURIA.nombre } };
      const aviso = avisoFotos({ producto: p.producto, tienda: (t?.nombre as string | undefined) ?? "tu tienda" }, fotos, nombreDe(u), videos);
      await supabase.from("notificaciones_usuario").insert({ usuario_id: p.pedido_por, tipo: "tarea", titulo: aviso.titulo, texto: aviso.texto, href: "/inventario-pedidos-despacho/cuanto-hay", autor_id: u.id, autor_nombre: nombreDe(u) });
    }
    await registrarAuditoria({ accion: "subir_fotos_cuanto_hay", entidad: "tienda_cuanto_hay", entidadId: id, detalle: `${cuantosArchivos(fotos, videos)} de ${p.producto}${malas.length ? ` (${malas.length} descartadas)` : ""}` });
    for (const ruta of RUTAS) revalidatePath(ruta);
    return { ok: true as const, fotos, videos, descartadas: malas.length };
  });
}

/** Quita una foto subida por equivocación. Si era la última, la petición vuelve a quedar pendiente. */
export async function quitarFotoCuantoHay(fotoId: string): Promise<Resultado> {
  return conPermiso(MODULO_DESPACHO, async (u) => {
    if (!ES_UUID(fotoId)) return { error: "Foto no válida." };
    const supabase = createServiceClient();
    const { data: foto, error } = await supabase.from("tienda_cuanto_hay_fotos").select("id, ruta, pregunta_id").eq("id", fotoId).maybeSingle();
    if (error) return { error: SIN_MIGRACION_FOTOS };
    if (!foto) return { error: "Esa foto ya no está." };
    const r = await peticionDeFotos(supabase, foto.pregunta_id as string);
    if ("error" in r) return r;
    await supabase.storage.from(BUCKET_FOTOS_CUANTO_HAY).remove([foto.ruta as string]);
    await supabase.from("tienda_cuanto_hay_fotos").delete().eq("id", fotoId);
    const { count } = await supabase.from("tienda_cuanto_hay_fotos").select("id", { count: "exact", head: true }).eq("pregunta_id", foto.pregunta_id as string);
    if (!count) await supabase.from("tienda_cuanto_hay").update({ respondido_por: null, respondido_por_nombre: null, respondido_en: null }).eq("id", foto.pregunta_id as string);
    await registrarAuditoria({ accion: "quitar_foto_cuanto_hay", entidad: "tienda_cuanto_hay", entidadId: foto.pregunta_id as string, detalle: `${nombreDe(u)} quitó una foto de ${r.p.producto}` });
    for (const ruta of RUTAS) revalidatePath(ruta);
    return { ok: true as const };
  });
}

/**
 * Observaciones de una solicitud (1 dic 2026, pedido de Yiletsi, migración 0380): un canal entre despacho y quien la pidió («solo hay talla M», «el empaque
 * está golpeado», «¿te sirve el de otro color?»). Escribe despacho (quien responde Mercancía existente) o quien hizo la solicitud; a la otra parte le llega
 * el aviso en «Para ti». Con tiendas limitadas, despacho solo escribe en las de sus tiendas.
 */
export async function escribirObservacionCuantoHay(id: string, textoCrudo: string): Promise<{ ok: true } | { error: string }> {
  let u: UsuarioActual;
  try {
    u = await requireModuloEscritura(MODULO_TIENDA).catch(() => requireModuloEscritura(MODULO_DESPACHO));
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No tienes permiso." };
  }
  if (!ES_UUID(id)) return { error: "Solicitud no válida." };
  const texto = limpiarMensaje(textoCrudo);
  if (!texto) return { error: "Escribe la observación." };
  const supabase = createServiceClient();
  const { data: p } = await supabase.from("tienda_cuanto_hay").select("id, tienda_id, producto, pedido_por").eq("id", id).maybeSingle();
  if (!p) return { error: "Esa solicitud ya no existe." };
  const esQuienPidio = p.pedido_por === u.id;
  const esDespacho = u.modulos.includes(MODULO_DESPACHO) && !u.modulosSoloLectura.includes(MODULO_DESPACHO);
  if (!esQuienPidio && !esDespacho) return { error: "Solo despacho o quien hizo la solicitud pueden escribir aquí." };
  if (!esQuienPidio) {
    const permitidas = await cargarTiendasPermitidas();
    if (permitidas) {
      const suyas = tiendasDePersona(await cargarTiendasCuantoHay(supabase), permitidas, (t) => t.unidadId);
      if (!suyas.some((t) => t.id === p.tienda_id)) return { error: SIN_ACCESO_TIENDA };
    }
  }
  // Quien pidió y además es de despacho (un administrador) escribe como quien pidió.
  const deDespacho = !esQuienPidio;
  const { error } = await supabase.from("tienda_cuanto_hay_mensajes").insert({ pregunta_id: id, autor_id: u.id, autor_nombre: nombreDe(u), de_despacho: deDespacho, texto });
  if (error) return { error: /tienda_cuanto_hay_mensajes|schema cache/.test(error.message) ? "Falta correr en Supabase la migración 0380 (observaciones en Mercancía existente)." : "No se pudo guardar la observación." };
  const aviso = avisoMensaje({ producto: p.producto as string }, texto, nombreDe(u), deDespacho);
  const destinos = deDespacho
    ? [p.pedido_por as string]
    : (((await supabase.from("permisos_persona").select("perfil_id").eq("modulo", MODULO_DESPACHO).eq("nivel", "edicion")).data ?? []) as { perfil_id: string }[]).map((r) => r.perfil_id);
  const para = [...new Set(destinos)].filter((x) => x && x !== u.id);
  if (para.length)
    await supabase.from("notificaciones_usuario").insert(
      para.map((usuario_id) => ({
        usuario_id,
        tipo: "tarea",
        titulo: aviso.titulo,
        texto: aviso.texto,
        href: deDespacho ? "/inventario-pedidos-despacho/cuanto-hay" : "/inventario-despacho",
        autor_id: u.id,
        autor_nombre: nombreDe(u),
      })),
    );
  for (const r of RUTAS) revalidatePath(r);
  return { ok: true as const };
}
