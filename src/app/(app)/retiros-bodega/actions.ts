"use server";

import { revalidatePath } from "next/cache";
import { requireAlgunModulo, requireModuloEscritura, type UsuarioActual } from "@/lib/auth";
import { registrarAuditoria } from "@/lib/auditoria";
import { BUCKET_RETIROS, cambiosDeRetiro, claseDeArchivo, etiquetaTipo, leerArchivosExtra, leerFecha, leerTipoRetiro, limpiarTexto, MAX_ARCHIVOS_RETIRO, MAX_NOTA, MAX_TITULO, rutaDeRetiroValida, type ArchivoSubido } from "@/lib/retiros-bodega/reglas";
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
const SIN_MIGRACION_ARCHIVOS = "Falta correr en Supabase la migración 1239 (varios archivos por retiro).";
const TABLA_ARCHIVOS = "despacho_retiros_bodega_archivos";
const FALTA_TABLA = /despacho_retiros_bodega|schema cache|does not exist/i;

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

/**
 * Revisa un archivo recién subido y dice qué es. **Uno que ya sea de un retiro se rechaza sin tocarlo**: la ruta llega del navegador (y se ve en los enlaces para descargar), así que
 * nunca se borra por lo que diga quien llama. Solo se borra lo que no es un PDF ni una imagen. Si después falla el guardado, el archivo queda suelto en el almacén (no se borra).
 */
async function revisarSubido(supabase: ReturnType<typeof createServiceClient>, ruta: string): Promise<{ clase: "pdf" | "imagen" } | { error: string }> {
  const { data: enUso, error } = await supabase.from("despacho_retiros_bodega").select("id").eq("archivo_ruta", ruta).limit(1);
  if (error) return { error: /despacho_retiros_bodega|schema cache|does not exist/i.test(error.message) ? SIN_MIGRACION : "No se pudo revisar el archivo." };
  if (enUso?.length) return { error: "El archivo no es válido: vuelve a subirlo." };
  // Uno que ya es archivo extra de otro retiro tampoco se toca. Sin la migración 1239 la tabla no existe y no hay nada que revisar.
  const { data: enUsoExtra } = await supabase.from(TABLA_ARCHIVOS).select("id").eq("ruta", ruta).limit(1);
  if (enUsoExtra?.length) return { error: "El archivo no es válido: vuelve a subirlo." };
  const bytes = await primerosBytes(ruta);
  if (!bytes) return { error: "No se pudo leer el archivo: vuelve a subirlo." };
  const clase = claseDeArchivo(bytes, detectarImagen);
  if (clase) return { clase };
  await supabase.storage.from(BUCKET_RETIROS).remove([ruta]);
  return { error: "El archivo tiene que ser un PDF o una imagen (JPG, PNG o WebP)." };
}

/** Revisa todos los archivos extra antes de guardar nada (así no queda un retiro a medias). Sin la migración 1239 los rechaza con su aviso. */
async function revisarExtras(supabase: ReturnType<typeof createServiceClient>, extras: ArchivoSubido[]): Promise<{ clases: ("pdf" | "imagen")[] } | { error: string }> {
  if (!extras.length) return { clases: [] };
  const { error: sinTabla } = await supabase.from(TABLA_ARCHIVOS).select("id").limit(1);
  if (sinTabla) return { error: SIN_MIGRACION_ARCHIVOS };
  const clases: ("pdf" | "imagen")[] = [];
  for (const e of extras) {
    const r = await revisarSubido(supabase, e.ruta);
    if ("error" in r) return r;
    clases.push(r.clase);
  }
  return { clases };
}

/** Guarda los archivos extra de un retiro. Devuelve cuántos quedaron guardados. */
async function guardarExtras(supabase: ReturnType<typeof createServiceClient>, retiroId: string, extras: ArchivoSubido[], clases: ("pdf" | "imagen")[], usuario: UsuarioActual): Promise<number> {
  const { data, error } = await supabase
    .from(TABLA_ARCHIVOS)
    .insert(extras.map((e, i) => ({ retiro_id: retiroId, ruta: e.ruta, nombre: e.nombre, tipo: clases[i], creado_por: usuario.id, creado_por_nombre: (usuario.nombre || usuario.email || "").trim() || null })))
    .select("id");
  return error ? 0 : (data?.length ?? 0);
}

/**
 * El aviso va al otro lado, en «Para ti» y como tarjeta en pantalla (tipo «remision»): lo de inventario le llega a Yiletsi (despacho); lo de despacho, a quien atiende el inventario
 * como permiso propio (la misma regla de los pedidos). Si no se encuentra a nadie o falla, lo guardado queda igual.
 */
async function avisarAlOtroLado(supabase: ReturnType<typeof createServiceClient>, usuario: UsuarioActual, desdeDespacho: boolean, titulo: string, hizo: string) {
  try {
    const { data: personas } = desdeDespacho
      ? await supabase.from("permisos_persona").select("id:perfil_id").eq("modulo", MODULO_SUBE).eq("nivel", "edicion")
      : await supabase.from("perfiles").select("id").ilike("nombre", "Yiletsi%").eq("activo", true);
    const destinos = ((personas ?? []) as { id: string }[]).map((p) => p.id).filter((id) => id !== usuario.id);
    if (!destinos.length) return;
    const quien = (usuario.nombre || usuario.email || "Alguien").trim();
    await supabase.from("notificaciones_usuario").insert(
      destinos.map((usuario_id) => ({
        usuario_id,
        tipo: "remision",
        titulo: titulo.slice(0, 300),
        texto: `${quien} ${hizo}`.slice(0, 500),
        href: desdeDespacho ? "/inventario-pedidos-despacho/retiros" : "/inventario-despacho/retiros",
        autor_id: usuario.id,
        autor_nombre: quien,
      })),
    );
  } catch {
    // El aviso no debe deshacer lo guardado.
  }
}

/** Registra el retiro con el archivo ya subido: se revisa por su contenido (PDF o imagen; lo demás se borra). */
export async function registrarRetiro(datos: { ruta: unknown; nombre: unknown; tipo: unknown; titulo?: unknown; fecha?: unknown; nota?: unknown; extras?: unknown; desdeDespacho?: unknown }): Promise<Resultado> {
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
  const extras = leerArchivosExtra(datos.extras, ruta);
  if (!extras) return { error: `Los archivos no son válidos o son más de ${MAX_ARCHIVOS_RETIRO}: vuelve a subirlos.` };
  const supabase = createServiceClient();
  const revisado = await revisarSubido(supabase, ruta);
  if ("error" in revisado) return revisado;
  const clase = revisado.clase;
  const revisadosExtra = await revisarExtras(supabase, extras);
  if ("error" in revisadosExtra) return revisadosExtra;
  const nombre = limpiarTexto(datos.nombre, 200) ?? "orden";
  const titulo = limpiarTexto(datos.titulo, MAX_TITULO);
  const { data, error } = await supabase
    .from("despacho_retiros_bodega")
    .insert({ tipo, titulo, nota: limpiarTexto(datos.nota, MAX_NOTA), fecha: leerFecha(datos.fecha), archivo_ruta: ruta, archivo_nombre: nombre, archivo_tipo: clase, creado_por: usuario.id, creado_por_nombre: (usuario.nombre || usuario.email || "").trim() || null })
    .select("id, numero")
    .single();
  if (error || !data) {
    return { error: /despacho_retiros_bodega|schema cache|does not exist/i.test(error?.message ?? "") ? SIN_MIGRACION : "No se pudo guardar el retiro." };
  }
  let faltaron = 0;
  if (extras.length) {
    const guardados = await guardarExtras(supabase, data.id as string, extras, revisadosExtra.clases, usuario);
    faltaron = extras.length - guardados;
  }
  await registrarAuditoria({ accion: "subir_retiro_bodega", entidad: "despacho_retiros_bodega", entidadId: data.id as string, detalle: `Retiro ${etiquetaTipo(tipo)}${titulo ? `: ${titulo}` : ""} (${[nombre, ...extras.map((e) => e.nombre)].join(", ")})`.slice(0, 1000) });
  await avisarAlOtroLado(supabase, usuario, desdeDespacho, `Nueva orden de retiro: ${titulo ?? nombre}`, `subió una orden de retiro (${etiquetaTipo(tipo)})${extras.length ? ` con ${extras.length + 1} archivos` : ""}. Ábrela o descárgala en Retiros de bodega.`);
  if (faltaron) {
    for (const r of RUTAS) revalidatePath(r);
    return { error: `El retiro se guardó, pero ${faltaron === 1 ? "1 archivo no se pudo guardar" : `${faltaron} archivos no se pudieron guardar`}. Agrégalos con «Editar».` };
  }
  for (const r of RUTAS) revalidatePath(r);
  return { ok: true };
}

/**
 * Corrige un retiro ya subido (22 dic 2026): de dónde es, título, fecha, nota y, si se quiere, otro archivo (el anterior queda guardado en el almacén). Inventario edita cualquiera;
 * despacho, solo lo que subió. Si cambia el archivo o la fecha, el otro lado recibe un aviso.
 */
export async function editarRetiro(datos: { id: unknown; tipo: unknown; titulo?: unknown; fecha?: unknown; nota?: unknown; ruta?: unknown; nombre?: unknown; mas?: unknown; desdeDespacho?: unknown }): Promise<Resultado> {
  let usuario;
  try {
    usuario = await requireAlgunModulo(MODULOS_VEN, true);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No tienes permiso." };
  }
  const id = datos?.id;
  if (!esUuid(id)) return { error: "Retiro no válido." };
  const tipo = leerTipoRetiro(datos.tipo);
  if (!tipo) return { error: "Elige de dónde es el retiro." };
  const supabase = createServiceClient();
  const { data: previo } = await supabase.from("despacho_retiros_bodega").select("numero, tipo, titulo, nota, fecha, archivo_nombre, archivo_ruta, creado_por").eq("id", id).is("quitado_en", null).maybeSingle();
  if (!previo) return { error: "Ese retiro ya no está." };
  const deInventario = usuario.modulos.includes(MODULO_SUBE) && !usuario.modulosSoloLectura.includes(MODULO_SUBE);
  if (!deInventario && previo.creado_por !== usuario.id) return { error: "Solo puedes editar los que subiste tú." };

  // Otro archivo (opcional): se revisa como al subirlo.
  let archivo: { archivo_ruta: string; archivo_nombre: string; archivo_tipo: "pdf" | "imagen" } | null = null;
  if (datos.ruta !== undefined && datos.ruta !== null) {
    if (!rutaDeRetiroValida(datos.ruta)) return { error: "El archivo no es válido: vuelve a subirlo." };
    const revisado = await revisarSubido(supabase, datos.ruta);
    if ("error" in revisado) return revisado;
    archivo = { archivo_ruta: datos.ruta, archivo_nombre: limpiarTexto(datos.nombre, 200) ?? "orden", archivo_tipo: revisado.clase };
  }

  const nuevo = { tipo, titulo: limpiarTexto(datos.titulo, MAX_TITULO), fecha: leerFecha(datos.fecha), nota: limpiarTexto(datos.nota, MAX_NOTA) };
  // Más archivos (opcional): se revisan como al subirlos, antes de cambiar nada.
  const { count: yaExtras } = await supabase.from(TABLA_ARCHIVOS).select("id", { count: "exact", head: true }).eq("retiro_id", id).is("quitado_en", null);
  const mas = leerArchivosExtra(datos.mas, archivo?.archivo_ruta ?? (previo.archivo_ruta as string), yaExtras ?? 0);
  if (!mas) return { error: `Los archivos no son válidos o el retiro pasaría de ${MAX_ARCHIVOS_RETIRO}: vuelve a subirlos.` };
  const revisadosMas = await revisarExtras(supabase, mas);
  if ("error" in revisadosMas) return revisadosMas;
  const cambios = cambiosDeRetiro(
    { tipo: previo.tipo as string, titulo: (previo.titulo as string | null) ?? null, fecha: previo.fecha ? String(previo.fecha).slice(0, 10) : null, nota: (previo.nota as string | null) ?? null, archivo: previo.archivo_nombre as string },
    { ...nuevo, archivo: archivo?.archivo_nombre ?? (previo.archivo_nombre as string) },
  );
  if (!cambios.length && !archivo && !mas.length) return { ok: true };

  const { data, error } = await supabase
    .from("despacho_retiros_bodega")
    .update({ ...nuevo, ...(archivo ?? {}) })
    .eq("id", id)
    .is("quitado_en", null)
    .select("id");
  if (error || !data?.length) {
    return { error: "No se pudo guardar el retiro. Recarga la página." };
  }
  const numero = `RET-${String(previo.numero).padStart(4, "0")}`;
  const guardadosMas = mas.length ? await guardarExtras(supabase, id, mas, revisadosMas.clases, usuario) : 0;
  const agregado = mas.length ? `Agregó ${guardadosMas === 1 ? "1 archivo" : `${guardadosMas} archivos`} (${mas.map((m) => m.nombre).join(", ")})` : "";
  const detalle = `${numero}: ${[...cambios, agregado].filter(Boolean).join("; ") || "cambió el archivo"}${archivo ? ` (el anterior queda en ${previo.archivo_ruta as string})` : ""}`;
  await registrarAuditoria({ accion: "editar_retiro_bodega", entidad: "despacho_retiros_bodega", entidadId: id, detalle: detalle.slice(0, 1000) });
  if (archivo || guardadosMas || cambios.some((c) => c.startsWith("Fecha:"))) {
    await avisarAlOtroLado(supabase, usuario, datos.desdeDespacho === true, `Cambió la orden de retiro ${numero}`, `cambió ${archivo ? "el archivo" : guardadosMas ? "los archivos" : "la fecha"} de la orden. Revísala en Retiros de bodega.`);
  }
  for (const r of RUTAS) revalidatePath(r);
  if (mas.length && guardadosMas < mas.length) return { error: "Los cambios se guardaron, pero algunos archivos no se pudieron agregar. Inténtalo de nuevo con «Editar»." };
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

/** Quita un archivo extra de un retiro (el principal se cambia con «Editar»): sale de la lista pero queda guardado en el almacén. Mismos permisos que editar. */
export async function quitarArchivoRetiro(retiroId: string, archivoId: string): Promise<Resultado> {
  let usuario;
  try {
    usuario = await requireAlgunModulo(MODULOS_VEN, true);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No tienes permiso." };
  }
  if (!esUuid(retiroId) || !esUuid(archivoId)) return { error: "Archivo no válido." };
  const supabase = createServiceClient();
  const { data: retiro } = await supabase.from("despacho_retiros_bodega").select("numero, creado_por").eq("id", retiroId).is("quitado_en", null).maybeSingle();
  if (!retiro) return { error: "Ese retiro ya no está." };
  const deInventario = usuario.modulos.includes(MODULO_SUBE) && !usuario.modulosSoloLectura.includes(MODULO_SUBE);
  if (!deInventario && retiro.creado_por !== usuario.id) return { error: "Solo puedes editar los que subiste tú." };
  const { data, error } = await supabase
    .from(TABLA_ARCHIVOS)
    .update({ quitado_en: new Date().toISOString(), quitado_por_nombre: (usuario.nombre || usuario.email || "").trim() || null })
    .eq("id", archivoId)
    .eq("retiro_id", retiroId)
    .is("quitado_en", null)
    .select("nombre")
    .maybeSingle();
  if (error) return { error: FALTA_TABLA.test(error.message) ? SIN_MIGRACION_ARCHIVOS : "No se pudo quitar el archivo." };
  if (!data) return { error: "Ese archivo ya no está." };
  await registrarAuditoria({ accion: "editar_retiro_bodega", entidad: "despacho_retiros_bodega", entidadId: retiroId, detalle: `RET-${String(retiro.numero).padStart(4, "0")}: quitó el archivo ${data.nombre as string}` });
  for (const r of RUTAS) revalidatePath(r);
  return { ok: true };
}

/** Los enlaces (de una hora) para ver y para descargar un archivo de un retiro: el principal o, con `archivoId`, uno de los que se le agregaron. */
export async function enlacesDeRetiro(id: string, archivoId?: string): Promise<{ ver: string; descargar: string } | { error: string }> {
  try {
    await requireAlgunModulo(MODULOS_VEN);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No tienes acceso." };
  }
  if (!esUuid(id) || (archivoId !== undefined && !esUuid(archivoId))) return { error: "Retiro no válido." };
  const supabase = createServiceClient();
  const { data: retiro } = await supabase.from("despacho_retiros_bodega").select("archivo_ruta, archivo_nombre").eq("id", id).is("quitado_en", null).maybeSingle();
  if (!retiro) return { error: "Ese retiro ya no está." };
  let ruta = retiro.archivo_ruta as string;
  let nombre = retiro.archivo_nombre as string;
  if (archivoId) {
    const { data: extra } = await supabase.from(TABLA_ARCHIVOS).select("ruta, nombre").eq("id", archivoId).eq("retiro_id", id).is("quitado_en", null).maybeSingle();
    if (!extra) return { error: "Ese archivo ya no está." };
    ruta = extra.ruta as string;
    nombre = extra.nombre as string;
  }
  const [ver, descargar] = await Promise.all([
    supabase.storage.from(BUCKET_RETIROS).createSignedUrl(ruta, 3600),
    supabase.storage.from(BUCKET_RETIROS).createSignedUrl(ruta, 3600, { download: nombre }),
  ]);
  if (!ver.data?.signedUrl || !descargar.data?.signedUrl) return { error: "No se pudo abrir el archivo." };
  return { ver: ver.data.signedUrl, descargar: descargar.data.signedUrl };
}

/** Los enlaces (de diez minutos) de todos los archivos de un retiro, en orden, para verlos seguidos o descargarlos de una vez (28 dic 2026). */
export async function enlacesDeTodoElRetiro(id: string): Promise<{ archivos: { nombre: string; tipo: "pdf" | "imagen"; url: string }[] } | { error: string }> {
  try {
    await requireAlgunModulo(MODULOS_VEN);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No tienes acceso." };
  }
  if (!esUuid(id)) return { error: "Retiro no válido." };
  const supabase = createServiceClient();
  const { data: retiro } = await supabase.from("despacho_retiros_bodega").select("archivo_ruta, archivo_nombre, archivo_tipo").eq("id", id).is("quitado_en", null).maybeSingle();
  if (!retiro) return { error: "Ese retiro ya no está." };
  const { data: extras, error } = await supabase.from(TABLA_ARCHIVOS).select("ruta, nombre, tipo").eq("retiro_id", id).is("quitado_en", null).order("creado_en").order("nombre");
  if (error && !FALTA_TABLA.test(error.message)) return { error: "No se pudieron abrir los archivos." };
  const todos = [{ ruta: retiro.archivo_ruta as string, nombre: retiro.archivo_nombre as string, tipo: retiro.archivo_tipo as "pdf" | "imagen" }, ...((extras ?? []) as { ruta: string; nombre: string; tipo: "pdf" | "imagen" }[])];
  const archivos: { nombre: string; tipo: "pdf" | "imagen"; url: string }[] = [];
  for (const a of todos) {
    const { data } = await supabase.storage.from(BUCKET_RETIROS).createSignedUrl(a.ruta, 600);
    if (!data?.signedUrl) return { error: `No se pudo abrir «${a.nombre}».` };
    archivos.push({ nombre: a.nombre, tipo: a.tipo, url: data.signedUrl });
  }
  return { archivos };
}
