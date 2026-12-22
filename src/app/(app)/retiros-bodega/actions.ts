"use server";

import { revalidatePath } from "next/cache";
import { requireAlgunModulo, requireModuloEscritura } from "@/lib/auth";
import { registrarAuditoria } from "@/lib/auditoria";
import { BUCKET_RETIROS, claseDeArchivo, etiquetaTipo, leerFecha, leerTipoRetiro, limpiarTexto, MAX_NOTA, MAX_TITULO, rutaDeRetiroValida } from "@/lib/retiros-bodega/reglas";
import { detectarImagen } from "@/lib/seguridad/imagen";
import { esUuid, nombreArchivoSeguro } from "@/lib/seguridad/ruta-almacen";
import { createServiceClient } from "@/lib/supabase/server";

// Retiros de bodega (11 dic 2026, migración 1017). Suben los dos lados (22 dic 2026): inventario (Comunicación despacho, módulo inventario-pedidos-despacho) y despacho (Inventario despacho,
// despacho-pedir-inventario, cuando le va a mandar mercancía a inventario); los dos los ven y descargan. El aviso le llega al otro lado. Los archivos suben directo al almacén con un permiso firmado y se revisan por su contenido (PDF o imagen).

const MODULO_SUBE = "inventario-pedidos-despacho";
const MODULO_DESPACHO = "despacho-pedir-inventario";
const MODULOS_VEN = [MODULO_SUBE, MODULO_DESPACHO];
const RUTAS = ["/inventario-pedidos-despacho/retiros", "/inventario-despacho/retiros"];
const SIN_MIGRACION = "Falta correr en Supabase la migración 1017 (Retiros de bodega).";

type Resultado = { ok: true } | { error: string };

/** Da permiso para subir directo al almacén el archivo de un retiro (una acción del servidor no admite archivos grandes). */
export async function prepararSubidaRetiro(nombre: string): Promise<{ ruta: string; token: string } | { error: string }> {
  try {
    await requireAlgunModulo(MODULOS_VEN, true);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No tienes permiso." };
  }
  const ruta = `retiros/${crypto.randomUUID()}-${nombreArchivoSeguro(typeof nombre === "string" ? nombre : "", "orden")}`.slice(0, 300);
  const { data, error } = await createServiceClient().storage.from(BUCKET_RETIROS).createSignedUploadUrl(ruta);
  if (error || !data) return { error: "No se pudo preparar la subida. Si es la primera vez, falta la migración 1017." };
  return { ruta, token: data.token };
}

/** Los primeros bytes del archivo subido, para revisar qué es sin bajarlo entero. null si no se pudo leer. */
async function primerosBytes(ruta: string): Promise<Uint8Array | null> {
  try {
    const { data } = await createServiceClient().storage.from(BUCKET_RETIROS).createSignedUrl(ruta, 60);
    if (!data?.signedUrl) return null;
    const r = await fetch(data.signedUrl, { headers: { Range: "bytes=0-63" }, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) return null;
    return new Uint8Array(await r.arrayBuffer()).slice(0, 64);
  } catch {
    return null;
  }
}

/** Registra el retiro con el archivo ya subido: se revisa por su contenido (PDF o imagen; lo demás se borra). */
export async function registrarRetiro(datos: { ruta: unknown; nombre: unknown; tipo: unknown; titulo?: unknown; fecha?: unknown; nota?: unknown; desdeDespacho?: unknown }): Promise<Resultado> {
  const desdeDespacho = datos?.desdeDespacho === true;
  let usuario;
  try {
    usuario = await requireModuloEscritura(desdeDespacho ? MODULO_DESPACHO : MODULO_SUBE);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No tienes permiso." };
  }
  const tipo = leerTipoRetiro(datos?.tipo);
  if (!tipo) return { error: "Elige de dónde es el retiro." };
  if (!rutaDeRetiroValida(datos?.ruta)) return { error: "El archivo no es válido: vuelve a subirlo." };
  const ruta = datos.ruta;
  const supabase = createServiceClient();
  const clase = claseDeArchivo((await primerosBytes(ruta)) ?? new Uint8Array(), detectarImagen);
  if (!clase) {
    await supabase.storage.from(BUCKET_RETIROS).remove([ruta]);
    return { error: "El archivo tiene que ser un PDF o una imagen (JPG, PNG o WebP)." };
  }
  const nombre = limpiarTexto(datos.nombre, 200) ?? "orden";
  const titulo = limpiarTexto(datos.titulo, MAX_TITULO);
  const { data, error } = await supabase
    .from("despacho_retiros_bodega")
    .insert({ tipo, titulo, nota: limpiarTexto(datos.nota, MAX_NOTA), fecha: leerFecha(datos.fecha), archivo_ruta: ruta, archivo_nombre: nombre, archivo_tipo: clase, creado_por: usuario.id, creado_por_nombre: (usuario.nombre || usuario.email || "").trim() || null })
    .select("id, numero")
    .single();
  if (error || !data) {
    await supabase.storage.from(BUCKET_RETIROS).remove([ruta]);
    return { error: /despacho_retiros_bodega|schema cache|does not exist/i.test(error?.message ?? "") ? SIN_MIGRACION : "No se pudo guardar el retiro." };
  }
  await registrarAuditoria({ accion: "subir_retiro_bodega", entidad: "despacho_retiros_bodega", entidadId: data.id as string, detalle: `Retiro ${etiquetaTipo(tipo)}${titulo ? `: ${titulo}` : ""} (${nombre})` });
  // El aviso va al otro lado, en «Para ti» y como tarjeta en pantalla (tipo «remision»): lo de inventario le llega a Yiletsi (despacho); lo de despacho, a quien atiende el inventario
  // como permiso propio (la misma regla de los pedidos). Si no se encuentra a nadie o falla, el retiro ya quedó subido.
  try {
    const { data: personas } = desdeDespacho
      ? await supabase.from("permisos_persona").select("id:perfil_id").eq("modulo", MODULO_SUBE).eq("nivel", "edicion")
      : await supabase.from("perfiles").select("id").ilike("nombre", "Yiletsi%").eq("activo", true);
    const destinos = ((personas ?? []) as { id: string }[]).map((p) => p.id).filter((id) => id !== usuario.id);
    if (destinos.length) {
      const quien = (usuario.nombre || usuario.email || "Alguien").trim();
      await supabase.from("notificaciones_usuario").insert(
        destinos.map((usuario_id) => ({
          usuario_id,
          tipo: "remision",
          titulo: `Nueva orden de retiro: ${titulo ?? nombre}`,
          texto: `${quien} subió una orden de retiro (${etiquetaTipo(tipo)}). Ábrela o descárgala en Retiros de bodega.`.slice(0, 500),
          href: desdeDespacho ? "/inventario-pedidos-despacho/retiros" : "/inventario-despacho/retiros",
          autor_id: usuario.id,
          autor_nombre: quien,
        })),
      );
    }
  } catch {
    // El aviso no debe deshacer lo subido.
  }
  for (const r of RUTAS) revalidatePath(r);
  return { ok: true };
}

/** Quita un retiro subido por equivocación: sale de la lista, pero queda guardado (no se borra el archivo). Inventario quita cualquiera; despacho, solo lo que subió. */
export async function quitarRetiro(id: string): Promise<Resultado> {
  let usuario;
  try {
    usuario = await requireAlgunModulo(MODULOS_VEN, true);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No tienes permiso." };
  }
  if (!esUuid(id)) return { error: "Retiro no válido." };
  const deInventario = usuario.modulos.includes(MODULO_SUBE) && !usuario.modulosSoloLectura.includes(MODULO_SUBE);
  const cambio = createServiceClient()
    .from("despacho_retiros_bodega")
    .update({ quitado_en: new Date().toISOString(), quitado_por_nombre: (usuario.nombre || usuario.email || "").trim() || null })
    .eq("id", id)
    .is("quitado_en", null);
  const { data, error } = await (deInventario ? cambio : cambio.eq("creado_por", usuario.id)).select("id, titulo, archivo_nombre").maybeSingle();
  if (error) return { error: "No se pudo quitar el retiro." };
  if (!data) return { error: deInventario ? "Ese retiro ya no está." : "Solo puedes quitar los que subiste tú." };
  await registrarAuditoria({ accion: "quitar_retiro_bodega", entidad: "despacho_retiros_bodega", entidadId: id, detalle: `Quitó el retiro ${(data.titulo as string | null) ?? (data.archivo_nombre as string)}` });
  for (const r of RUTAS) revalidatePath(r);
  return { ok: true };
}

/** Los enlaces (de una hora) para ver y para descargar el archivo de un retiro. */
export async function enlacesDeRetiro(id: string): Promise<{ ver: string; descargar: string } | { error: string }> {
  try {
    await requireAlgunModulo(MODULOS_VEN);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No tienes acceso." };
  }
  if (!esUuid(id)) return { error: "Retiro no válido." };
  const supabase = createServiceClient();
  const { data } = await supabase.from("despacho_retiros_bodega").select("archivo_ruta, archivo_nombre").eq("id", id).is("quitado_en", null).maybeSingle();
  if (!data) return { error: "Ese retiro ya no está." };
  const [ver, descargar] = await Promise.all([
    supabase.storage.from(BUCKET_RETIROS).createSignedUrl(data.archivo_ruta as string, 3600),
    supabase.storage.from(BUCKET_RETIROS).createSignedUrl(data.archivo_ruta as string, 3600, { download: data.archivo_nombre as string }),
  ]);
  if (!ver.data?.signedUrl || !descargar.data?.signedUrl) return { error: "No se pudo abrir el archivo." };
  return { ver: ver.data.signedUrl, descargar: descargar.data.signedUrl };
}
