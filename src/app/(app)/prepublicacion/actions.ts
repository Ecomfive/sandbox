"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { formatearEventoAuditoria } from "@/lib/auditoria-cambios";
import { motivoSinModulo, requireModulo, requireModuloEscritura, type UsuarioActual } from "@/lib/auth";
import type { ContextoConsumo } from "@/lib/ia/consumo";
import { geminiConectado } from "@/lib/landings/gemini-api";
import { montoDePais } from "@/lib/moneda/simbolo";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { plataformaDe, plataformaDisponible, type PlataformaId } from "@/lib/plataformas";
import { formatearNombreProducto } from "@/lib/producto/nombre-producto";
import { encolarCrear } from "@/lib/publicaciones/cambios-dropi";
import { faltantesCrearDropi, MAX_FOTOS_CREAR, MAX_NOMBRE_CREAR, MIN_FOTOS_CREAR, MIN_STOCK_CREAR, normalizarDatosCrear, type FotoCrear } from "@/lib/publicaciones/crear-dropi";
import { descripcionAHtml } from "@/lib/publicaciones/descripcion-dropi";
import { MAX_FOTOS, normalizarPlanFotos, normalizarPropuestaTexto, pedidoFotos, pedidoTexto, type ContextoIA, type DatosPublicacionIA, type FotoPlan } from "@/lib/publicaciones/ia/asistente";
import { reglasParaIA } from "@/lib/publicaciones/ia/criterios";
import { cargarEstilos } from "@/lib/publicaciones/ia/estilos-datos";
import { editarFotoProducto, generarFotoProducto } from "@/lib/publicaciones/ia/generar-foto";
import { cargarIndicaciones } from "@/lib/publicaciones/ia/indicaciones-datos";
import { pedirIA, proveedorTexto } from "@/lib/publicaciones/ia/proveedor";
import { ETIQUETA_FALTA, margenBajo, PAISES_PREPUBLICACION, resultadoDe } from "@/lib/publicaciones/prepublicacion";
import { cargarPrepublicacion, rutaDeFoto, urlDeFoto } from "@/lib/publicaciones/prepublicacion-datos";
import { numeroPublicacion } from "@/lib/publicaciones/publicacion";
import { cargarReglas } from "@/lib/publicaciones/reglas-datos";
import { detectarImagen } from "@/lib/seguridad/imagen";
import { createServiceClient } from "@/lib/supabase/server";

const MODULO = "prepublicacion";
const RUTA = "/prepublicacion";
const BUCKET = "wms-productos";
const FALTA_MIGRACION = "Falta correr en Supabase la migración 1263.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Las fotos subidas o generadas para una publicación que todavía no existe: la misma carpeta que usa «Publicar en Dropi». */
const FOTO_BORRADOR = /^publicaciones\/borrador\/[0-9a-f-]{36}\/\d+-[A-Za-z0-9._-]+$/;
/** Las que ya estaban: la foto de la compra o la del producto. */
const FOTO_DEL_SISTEMA = /^(compras|productos)\/(?!.*\.\.)[^\s?#\\]{1,400}$/;
const MAX_BYTES_FOTO = 10 * 1024 * 1024;
const MAX_CAMBIO_IA = 400;

type Supabase = ReturnType<typeof createServiceClient>;
type Error_ = { error: string };

/** De qué producto se habla: el país y la plataforma que muestra la pantalla (no los de la barra, que pudo cambiar en otra pestaña). */
export interface RefPrepublicacion {
  pais: string;
  plataforma: PlataformaId;
  skuId: string;
}

interface Contexto {
  usuario: UsuarioActual;
  supabase: Supabase;
  pais: { id: string; codigo: string; nombre: string };
  plataforma: PlataformaId;
  sku: { id: string; codigo: string; nombre: string; codigo_barras: string | null; foto_url: string | null };
}

async function abrir(ref: RefPrepublicacion): Promise<Contexto | Error_> {
  const usuario = await requireModuloEscritura(MODULO);
  const codigo = String(ref?.pais ?? "").toUpperCase();
  if (!UUID.test(String(ref?.skuId ?? "")) || !PAISES_PREPUBLICACION.includes(codigo) || !puedeVerPais(usuario.paisesPermitidos, codigo)) return { error: "Ese producto no está en un país que puedas ver." };
  if (!["dropi", "drop", "effi", "dunamixfy", "droplatam"].includes(ref.plataforma) || !plataformaDisponible(ref.plataforma, codigo)) return { error: "Esa plataforma no existe en ese país." };
  const supabase = createServiceClient();
  const [{ data: pais }, { data: sku }] = await Promise.all([
    supabase.from("paises").select("id, codigo, nombre").eq("codigo", codigo).maybeSingle(),
    supabase.from("skus_maestros").select("id, codigo, nombre, codigo_barras, foto_url").eq("id", ref.skuId).is("padre_id", null).maybeSingle(),
  ]);
  if (!pais || !sku) return { error: "El producto ya no existe." };
  return { usuario, supabase, pais: pais as Contexto["pais"], plataforma: ref.plataforma, sku: sku as Contexto["sku"] };
}

const donde = (c: Contexto) => `${plataformaDe(c.plataforma).nombre} · ${c.pais.nombre}`;
const quien = (u: UsuarioActual) => u.nombre || u.email;
const esFaltaMigracion = (m: string) => /does not exist|schema cache|relation/i.test(m);

/** Guarda lo preparado de un producto en el país (crea la fila la primera vez) y devuelve su id. */
async function guardarPreparado(c: Contexto, cambios: Record<string, unknown>): Promise<{ id: string } | Error_> {
  const fila = { ...cambios, actualizado_por: c.usuario.id, actualizado_por_nombre: quien(c.usuario), actualizado_en: new Date().toISOString() };
  const editar = () => c.supabase.from("prepublicaciones").update(fila).eq("pais_id", c.pais.id).eq("sku_id", c.sku.id).select("id").maybeSingle();
  const ya = await editar();
  if (ya.error) return { error: esFaltaMigracion(ya.error.message) ? FALTA_MIGRACION : "No se pudo guardar." };
  if (ya.data) return { id: ya.data.id as string };
  const nueva = await c.supabase.from("prepublicaciones").insert({ ...fila, pais_id: c.pais.id, sku_id: c.sku.id }).select("id").single();
  if (nueva.data) return { id: nueva.data.id as string };
  // Otra persona la creó en el mismo momento: se guarda sobre esa.
  if (nueva.error?.code === "23505") {
    const otra = await editar();
    if (otra.data) return { id: otra.data.id as string };
  }
  return { error: "No se pudo guardar." };
}

const medida = (v: unknown, max: number): number | null => {
  const n = Number(v);
  return v !== null && v !== "" && Number.isFinite(n) && n > 0 && n <= max ? Math.round(n * 1000) / 1000 : null;
};

/** Guarda el nombre público (con la regla de nombres aplicada), la descripción, la categoría, el peso, las medidas y la bodega de Dropi. Valen para todas las plataformas del país. */
export async function guardarDatos(
  ref: RefPrepublicacion,
  d: { nombre: string; descripcion: string; categorias: string[]; peso: number | null; largo: number | null; ancho: number | null; alto: number | null; bodegaId: number | null },
): Promise<{ error?: string; nombre?: string }> {
  const c = await abrir(ref);
  if ("error" in c) return c;
  const nombre = formatearNombreProducto(String(d?.nombre ?? "")).slice(0, 300);
  if (!nombre) return { error: "Escribe el nombre público." };
  const categorias = [...new Set((Array.isArray(d.categorias) ? d.categorias : []).map((x) => String(x).trim().slice(0, 80)).filter(Boolean))].slice(0, 5);
  const bodega = Number(d.bodegaId);
  const r = await guardarPreparado(c, {
    nombre,
    descripcion: String(d.descripcion ?? "").trim().slice(0, 20_000) || null,
    categorias,
    peso: medida(d.peso, 1_000_000),
    largo: medida(d.largo, 10_000),
    ancho: medida(d.ancho, 10_000),
    alto: medida(d.alto, 10_000),
    bodega_id: Number.isInteger(bodega) && bodega > 0 ? bodega : null,
  });
  if ("error" in r) return r;
  await registrarAuditoria({ accion: "prepublicacion_datos", entidad: "prepublicaciones", entidadId: r.id, detalle: `${nombre} · ${c.pais.nombre}` });
  revalidatePath(RUTA);
  return { nombre };
}

/** Da permiso para subir una foto directo a Storage. */
export async function prepararSubidaFoto(nombreArchivo: string): Promise<{ ruta: string; token: string; url: string } | Error_> {
  await requireModuloEscritura(MODULO);
  const ruta = rutaNueva(String(nombreArchivo ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-80) || "foto");
  const { data, error } = await createServiceClient().storage.from(BUCKET).createSignedUploadUrl(ruta);
  if (error || !data) return { error: "No se pudo preparar la subida." };
  return { ruta, token: data.token, url: urlDeFoto(ruta) };
}

const rutaNueva = (nombre: string) => `publicaciones/borrador/${crypto.randomUUID()}/${Date.now()}-${nombre}`;

/** Guarda la lista de fotos en el orden en que quedaron (la primera es la principal). Solo fotos de nuestro almacenamiento. */
export async function guardarFotos(ref: RefPrepublicacion, urls: string[]): Promise<{ error?: string }> {
  const c = await abrir(ref);
  if ("error" in c) return c;
  if (!Array.isArray(urls) || urls.length > MAX_FOTOS_CREAR) return { error: `Hasta ${MAX_FOTOS_CREAR} fotos.` };
  const rutas = [...new Set(urls.map((u) => rutaDeFoto(typeof u === "string" ? u : null)))];
  if (rutas.some((r) => r === null || !(FOTO_BORRADOR.test(r) || FOTO_DEL_SISTEMA.test(r)))) return { error: "Una de las fotos no es válida: vuelve a subirla." };
  const r = await guardarPreparado(c, { fotos: rutas });
  if ("error" in r) return r;
  await registrarAuditoria({ accion: "prepublicacion_fotos", entidad: "prepublicaciones", entidadId: r.id, detalle: `${c.sku.nombre}: ${rutas.length} ${rutas.length === 1 ? "foto" : "fotos"} · ${c.pais.nombre}` });
  revalidatePath(RUTA);
  return {};
}

const consumo = (c: Contexto) => (operacion: string): ContextoConsumo => ({ operacion, modulo: MODULO, usuario: c.usuario, publicacionId: null });

async function contextoIA(c: Contexto, d: { nombre: string; categorias: string[] }): Promise<{ datos: DatosPublicacionIA; contexto: ContextoIA }> {
  const [{ reglas }, { indicaciones }, { estilos }] = await Promise.all([cargarReglas(c.supabase), cargarIndicaciones(c.supabase), cargarEstilos(c.supabase)]);
  return {
    datos: { nombre: d.nombre, tituloDropi: null, categoria: d.categorias.length ? d.categorias.join(", ") : null, pais: c.pais.nombre, precio: null, producto: `${c.sku.codigo} · ${c.sku.nombre}`, revisiones: [], competidores: [], margen: null, ventas30: null },
    contexto: { reglas: reglasParaIA(reglas as Parameters<typeof reglasParaIA>[0]), indicaciones, ejemplos: { titulos: [], rechazos: [], correcciones: [] }, estilos },
  };
}

const deEntrada = (d: { nombre: string; categorias: string[] }) => ({
  nombre: String(d?.nombre ?? "").trim().slice(0, 120),
  categorias: (Array.isArray(d?.categorias) ? d.categorias : []).map((x) => String(x).trim().slice(0, 80)).filter(Boolean).slice(0, 5),
});

const SIN_FOTO = "Sube primero una foto del producto: la IA parte de ella.";
const SIN_GEMINI = "Falta conectar Gemini (la clave GEMINI_API_KEY en Vercel).";

function fotoPropia(url: unknown): string | null {
  const ruta = rutaDeFoto(typeof url === "string" ? url : null);
  return ruta && (FOTO_BORRADOR.test(ruta) || FOTO_DEL_SISTEMA.test(ruta)) ? urlDeFoto(ruta) : null;
}

/** «Generar con IA»: decide qué fotos le faltan al producto y cómo hacer cada una. No genera nada todavía ni guarda nada. */
export async function planearFotos(ref: RefPrepublicacion, d: { nombre: string; categorias: string[]; foto: string; cantidad: number }): Promise<{ error?: string; fotos?: FotoPlan[] }> {
  const c = await abrir(ref);
  if ("error" in c) return c;
  const foto = fotoPropia(d?.foto);
  if (!foto) return { error: SIN_FOTO };
  if (!(await geminiConectado())) return { error: SIN_GEMINI };
  if (!(await proveedorTexto())) return { error: "Falta conectar una IA de texto (OPENAI_API_KEY o ANTHROPIC_API_KEY en Vercel)." };
  const cantidad = Math.max(1, Math.min(MAX_FOTOS, Math.trunc(Number(d.cantidad)) || 1));
  const { datos, contexto } = await contextoIA(c, deEntrada(d));
  const r = await pedirIA({ ...pedidoFotos(datos, contexto, cantidad), imagenes: [foto] }, true, consumo(c)("fotos_plan"));
  if ("error" in r) return { error: r.error };
  const plan = normalizarPlanFotos(r.texto, cantidad);
  return plan ? { fotos: plan.fotos } : { error: "La IA no devolvió un plan que se pueda usar. Vuelve a intentar." };
}

async function subirGenerada(c: Contexto, g: { bytes: Uint8Array; tipo: string; extension: string }, nombre: string): Promise<{ url: string } | Error_> {
  const ruta = rutaNueva(`${nombre}.${g.extension}`);
  const { error } = await c.supabase.storage.from(BUCKET).upload(ruta, g.bytes, { contentType: g.tipo });
  return error ? { error: "No se pudo guardar la imagen generada." } : { url: urlDeFoto(ruta) };
}

/** Genera una foto del plan (de 10 a 60 segundos). La pantalla la agrega a la lista con `guardarFotos`. */
export async function generarFoto(ref: RefPrepublicacion, d: { nombre: string; foto: string; plan: FotoPlan }): Promise<{ error?: string; url?: string; textoOk?: boolean | null }> {
  const c = await abrir(ref);
  if ("error" in c) return c;
  const foto = fotoPropia(d?.foto);
  if (!foto) return { error: SIN_FOTO };
  if (!(await geminiConectado())) return { error: SIN_GEMINI };
  // El plan viene de la pantalla: pasa otra vez por la misma limpieza que la respuesta de la IA.
  const plan = normalizarPlanFotos(JSON.stringify({ analisis: "plan", fotos: [d.plan] }), 1)?.fotos[0];
  if (!plan) return { error: "Esa foto del plan no es válida." };
  const g = await generarFotoProducto(c.supabase, { nombre: deEntrada({ nombre: d.nombre, categorias: [] }).nombre || c.sku.nombre, fotoUrl: foto, foto: plan, textos: plan.textos ?? [], consumo: consumo(c) });
  if ("error" in g) return { error: g.error };
  const s = await subirGenerada(c, g, plan.tipo);
  return "error" in s ? s : { url: s.url, textoOk: g.textoOk };
}

/** «Editar con IA»: hace en una foto el cambio que se escribió y la devuelve como foto nueva (la original no se toca). */
export async function editarFoto(ref: RefPrepublicacion, d: { foto: string; cambio: string }): Promise<{ error?: string; url?: string }> {
  const c = await abrir(ref);
  if ("error" in c) return c;
  const foto = fotoPropia(d?.foto);
  const cambio = String(d?.cambio ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_CAMBIO_IA);
  if (!foto) return { error: "Esa foto no es válida." };
  if (cambio.length < 5) return { error: "Escribe qué quieres cambiar en la foto." };
  if (!(await geminiConectado())) return { error: SIN_GEMINI };
  const g = await editarFotoProducto({ fotoUrl: foto, cambio, consumo: consumo(c) });
  if ("error" in g) return { error: g.error };
  return subirGenerada(c, g, "editada");
}

/** «Sugerir con IA» de la descripción. No guarda nada: queda en el campo para revisarla. */
export async function sugerirDescripcion(ref: RefPrepublicacion, d: { nombre: string; categorias: string[]; foto: string | null }): Promise<{ error?: string; descripcion?: string }> {
  const c = await abrir(ref);
  if ("error" in c) return c;
  if (!(await proveedorTexto())) return { error: "Falta conectar una IA de texto (OPENAI_API_KEY o ANTHROPIC_API_KEY en Vercel)." };
  const entrada = deEntrada(d);
  if (entrada.nombre.length < 3) return { error: "Escribe primero el nombre: la IA parte de él." };
  const { datos, contexto } = await contextoIA(c, entrada);
  const foto = fotoPropia(d.foto);
  const r = await pedirIA({ ...pedidoTexto(datos, contexto), imagenes: foto ? [foto] : [] }, true, consumo(c)("texto"));
  if ("error" in r) return { error: r.error };
  const p = normalizarPropuestaTexto(r.texto, r.fuentes);
  return p?.descripcion ? { descripcion: p.descripcion } : { error: "La IA no devolvió una descripción que se pueda usar. Vuelve a intentar." };
}

const monto = (v: unknown): number | null => {
  const n = Math.round(Number(v) * 100) / 100;
  return Number.isFinite(n) && n > 0 && n < 1e9 ? n : null;
};

/**
 * Guarda el precio de venta y el sugerido de la plataforma. Con `aprobar`, lo aprueba: quién, cuándo y con qué costo y margen. Por debajo del margen mínimo solo se aprueba con
 * `aceptarMargenBajo`, y queda escrito en la actividad. Guardar otro precio sin aprobar quita la aprobación que tenía.
 */
export async function guardarPrecio(
  ref: RefPrepublicacion,
  d: { precio: number; precioSugerido: number; aprobar: boolean; aceptarMargenBajo?: boolean },
): Promise<{ error?: string; margenBajo?: boolean; aprobado?: boolean }> {
  const c = await abrir(ref);
  if ("error" in c) return c;
  const precio = monto(d?.precio);
  const sugerido = monto(d?.precioSugerido);
  if (precio === null || sugerido === null) return { error: "Escribe el precio de venta y el precio sugerido." };
  if (sugerido < precio) return { error: "El precio sugerido no puede ser menor que el precio de venta." };
  const datos = await cargarPrepublicacion(c.supabase, c.pais, c.plataforma, c.sku.id);
  if (datos.faltaMigracion) return { error: FALTA_MIGRACION };
  const fila = datos.filas[0];
  if (!fila || fila.estado === "publicado") return { error: "Este producto ya no está en Prepublicación: recarga la página." };
  if (fila.envio && fila.envio.estado !== "borrador") return { error: "Ya se envió a Dropi: el precio se cambia en Gestión de IDs." };
  const r = resultadoDe(precio, fila.costo, datos.fulfillment.cuenta);
  if (d.aprobar && !r) return { error: "La compra no tiene costo: ponlo en Compras para poder aprobar el precio." };
  const bajo = margenBajo(r?.margen, datos.margenMinimo);
  if (d.aprobar && bajo && !d.aceptarMargenBajo) return { margenBajo: true, error: `El margen queda en ${porciento(r!.margen)}, por debajo del mínimo de ${porciento(datos.margenMinimo)}.` };

  const base = await guardarPreparado(c, {});
  if ("error" in base) return base;
  const igual = fila.aprobado !== null && fila.precio === precio && fila.precioSugerido === sugerido;
  const ahora = new Date().toISOString();
  const cambios = {
    precio_venta: precio,
    precio_sugerido: sugerido,
    actualizado_en: ahora,
    ...(d.aprobar
      ? { aprobado_en: ahora, aprobado_por: c.usuario.id, aprobado_por_nombre: quien(c.usuario), aprobado_costo: fila.costo, aprobado_margen: Math.round(r!.margen * 10000) / 10000 }
      : igual
        ? {}
        : { aprobado_en: null, aprobado_por: null, aprobado_por_nombre: null, aprobado_costo: null, aprobado_margen: null }),
  };
  const editar = () => c.supabase.from("prepublicaciones_precios").update(cambios).eq("prepublicacion_id", base.id).eq("plataforma", c.plataforma).select("id").maybeSingle();
  let g = await editar();
  if (!g.error && !g.data) {
    const nuevo = await c.supabase.from("prepublicaciones_precios").insert({ ...cambios, prepublicacion_id: base.id, plataforma: c.plataforma }).select("id").single();
    g = nuevo.error?.code === "23505" ? await editar() : nuevo;
  }
  if (g.error || !g.data) return { error: "No se pudo guardar el precio." };
  const plata = (n: number) => montoDePais(n, c.pais.codigo);
  await registrarAuditoria({
    accion: d.aprobar ? "prepublicacion_aprobar_precio" : "prepublicacion_precio",
    entidad: "prepublicaciones",
    entidadId: base.id,
    detalle: `${fila.datos.nombre}: ${plata(precio)}${sugerido !== precio ? ` (sugerido ${plata(sugerido)})` : ""}${r ? ` · margen ${porciento(r.margen)}${bajo ? `, por debajo del mínimo de ${porciento(datos.margenMinimo)}` : ""}` : ""} · ${donde(c)}`,
  });
  revalidatePath(RUTA);
  return { aprobado: d.aprobar || igual };
}

const porciento = (m: number) => `${(Math.round(m * 1000) / 10).toLocaleString("es-PA")} %`;

const TABLA_COMPETENCIA: Record<PlataformaId, string> = {
  dropi: "competencia_productos",
  drop: "drop_competencia_productos",
  effi: "effi_competencia_productos",
  dunamixfy: "dunamixfy_competencia_productos",
  droplatam: "droplatam_competencia_productos",
};

/** «Es el mismo» / «No es el mismo» de un parecido. Es el mismo veredicto de Análisis de competencia y de la ficha del producto: vale en todas partes. */
export async function decidirCompetidor(ref: RefPrepublicacion, competidorId: string, veredicto: "mismo" | "distinto"): Promise<{ error?: string }> {
  const c = await abrir(ref);
  if ("error" in c) return c;
  if (!UUID.test(String(competidorId)) || (veredicto !== "mismo" && veredicto !== "distinto")) return { error: "Datos no válidos." };
  const { data: otro } = await c.supabase.from(TABLA_COMPETENCIA[c.plataforma]).select("id, pais_id, nombre, proveedor_nombre, es_nuestro").eq("id", competidorId).maybeSingle();
  if (!otro || otro.es_nuestro || otro.pais_id !== c.pais.id) return { error: "Ese producto de la competencia ya no está." };
  const motivo = veredicto === "mismo" ? `Confirmado a mano: es el mismo producto (${quien(c.usuario)})` : `No es el mismo producto (${quien(c.usuario)})`;
  const { error } = await c.supabase
    .from("competencia_verificaciones")
    .upsert({ plataforma: c.plataforma, producto_id: competidorId, nuestro_id: c.sku.id, veredicto, motivo, creado_por: c.usuario.id }, { onConflict: "plataforma,producto_id,nuestro_id" });
  if (error) return { error: "No se pudo guardar." };
  await registrarAuditoria({ accion: veredicto === "mismo" ? "competencia_es_el_mismo" : "competencia_no_es_el_mismo", entidad: "skus_maestros", entidadId: c.sku.id, detalle: `«${otro.nombre}» de ${otro.proveedor_nombre} en ${plataformaDe(c.plataforma).nombre} · ${c.pais.nombre}` });
  revalidatePath(RUTA);
  return {};
}

/**
 * Las fotos listas para Dropi: se comprueba que cada una sea de verdad una imagen de hasta 10 MB, las repetidas cuentan una vez y las de la compra o del producto se copian a la carpeta de
 * las publicaciones, para que la publicación no dependa de ellas.
 */
async function fotosParaDropi(c: Contexto, urls: string[]): Promise<{ fotos: FotoCrear[] } | Error_> {
  const vistas = new Set<string>();
  const fotos: FotoCrear[] = [];
  for (const url of urls.slice(0, MAX_FOTOS_CREAR)) {
    const ruta = rutaDeFoto(url);
    if (!ruta || !(FOTO_BORRADOR.test(ruta) || FOTO_DEL_SISTEMA.test(ruta))) return { error: "Una de las fotos no es de nuestro almacenamiento: vuelve a subirla." };
    const { data, error } = await c.supabase.storage.from(BUCKET).download(ruta);
    if (error || !data) return { error: "No se encontró una de las fotos: vuelve a subirla." };
    if (data.size > MAX_BYTES_FOTO) return { error: "Una foto pesa más de 10 MB, que es lo que admite Dropi." };
    const bytes = new Uint8Array(await data.arrayBuffer());
    const tipo = detectarImagen(bytes.subarray(0, 64));
    if (!tipo || tipo.tipo === "image/gif") return { error: "Una de las fotos no es una imagen JPG, PNG o WebP." };
    const contenido = createHash("sha256").update(bytes).digest("hex");
    if (vistas.has(contenido)) continue;
    vistas.add(contenido);
    let final = ruta;
    if (!FOTO_BORRADOR.test(ruta)) {
      final = rutaNueva(`producto.${tipo.extension}`);
      const copia = await c.supabase.storage.from(BUCKET).upload(final, bytes, { contentType: tipo.tipo });
      if (copia.error) return { error: "No se pudo copiar una de las fotos." };
    }
    fotos.push({ url: urlDeFoto(final), nombre: final.split("/").pop()! });
  }
  return { fotos };
}

/**
 * «Publicar en Dropi»: crea la publicación en Gestión de IDs («Sin publicar») con el precio aprobado, las fotos y los datos de aquí, y la deja pendiente para «Aplicar en Dropi», que es quien
 * la crea en Dropi desde su pestaña y le pone el ID. Con el ID, sale sola de Prepublicación. Pide poder modificar también Gestión de IDs Dropi.
 */
export async function publicarEnDropi(ref: RefPrepublicacion): Promise<{ error?: string; detalle?: string }> {
  const c = await abrir(ref);
  if ("error" in c) return c;
  if (c.plataforma !== "dropi") return { error: `El sistema todavía no crea productos en ${plataformaDe(c.plataforma).nombre}: publícalo allá con «Copiar datos».` };
  const sinPermiso = motivoSinModulo(c.usuario, "publicaciones-dropi", true);
  if (sinPermiso) return { error: "Para publicar en Dropi necesitas poder modificar Gestión de IDs Dropi." };
  const datos = await cargarPrepublicacion(c.supabase, c.pais, c.plataforma, c.sku.id);
  if (datos.faltaMigracion) return { error: FALTA_MIGRACION };
  const fila = datos.filas[0];
  if (!fila || fila.estado === "publicado") return { error: "Este producto ya está publicado o ya no está en Prepublicación: recarga la página." };
  if (fila.envio && fila.envio.estado !== "borrador") return { error: "Ya está pendiente para «Aplicar en Dropi»." };
  if (fila.falta.length) return { error: `Falta ${fila.falta.map((f) => ETIQUETA_FALTA[f]).join(", ")}.` };
  const bodega = datos.opciones.bodegas.find((b) => b.id === fila.bodegaId) ?? datos.opciones.bodegas[0];
  if (!bodega) return { error: "Todavía no se leyeron las bodegas de ECOMFIVE en Dropi: actualiza «Mis productos» de Dropi en Datos." };

  const { data: precio } = await c.supabase
    .from("prepublicaciones_precios")
    .select("id, precio_venta, precio_sugerido, aprobado_margen, publicacion_id, prepublicaciones!inner(id, pais_id, sku_id)")
    .eq("plataforma", c.plataforma)
    .eq("prepublicaciones.pais_id", c.pais.id)
    .eq("prepublicaciones.sku_id", c.sku.id)
    .maybeSingle();
  if (!precio) return { error: "Falta aprobar el precio." };
  const ahora = resultadoDe(fila.precio, fila.costo, datos.fulfillment.cuenta);
  if (margenBajo(ahora?.margen, datos.margenMinimo) && !margenBajo(Number(precio.aprobado_margen), datos.margenMinimo)) return { error: `El costo cambió desde que se aprobó el precio y el margen bajó a ${porciento(ahora!.margen)}: vuelve a aprobarlo.` };

  // Una publicación «Sin publicar» del mismo producto hecha en Gestión de IDs: publicar otra la duplicaría en Dropi.
  const { data: variantes } = await c.supabase.from("skus_maestros").select("id").eq("padre_id", c.sku.id);
  const { data: borradores } = await c.supabase
    .from("dropi_publicaciones")
    .select("id, numero")
    .eq("pais_id", c.pais.id)
    .eq("estado_publicacion", "borrador")
    .in("sku_maestro_id", [c.sku.id, ...(variantes ?? []).map((v) => v.id as string)])
    .or("estado.is.null,estado.neq.archivado");
  const otra = (borradores ?? []).find((b) => b.id !== precio.publicacion_id);
  if (otra) return { error: `Ya hay una publicación «Sin publicar» de este producto en Gestión de IDs (${numeroPublicacion(otra.numero as number)}): publícala o archívala ahí para no duplicarla en Dropi.` };

  const f = await fotosParaDropi(c, fila.fotos);
  if ("error" in f) return f;
  if (f.fotos.length < MIN_FOTOS_CREAR) return { error: `Hay fotos repetidas: Dropi pide ${MIN_FOTOS_CREAR} distintas.` };
  const crear = normalizarDatosCrear({
    nombre: fila.datos.nombre,
    // En la guía de envío va el SKU, para que despacho vea siempre el mismo nombre, si cabe en los 40 caracteres de Dropi.
    nombreGuia: c.sku.codigo.length <= MAX_NOMBRE_CREAR ? c.sku.codigo : null,
    precio: fila.precio,
    precioSugerido: fila.precioSugerido,
    peso: fila.datos.peso,
    largo: fila.datos.largo,
    ancho: fila.datos.ancho,
    alto: fila.datos.alto,
    categorias: fila.datos.categorias,
    descripcion: descripcionAHtml(fila.datos.descripcion),
    descripcionApp: "",
    sku: c.sku.codigo,
    codigoBarras: c.sku.codigo_barras,
    // Las 100 unidades que Dropi exige para crear el producto; el favorito las saca al terminar y el stock real entra por su camino de siempre.
    bodegas: [{ id: bodega.id, unidades: MIN_STOCK_CREAR }],
    quitarTemporal: true,
    fotos: f.fotos,
  });
  const falta = faltantesCrearDropi(crear);
  if (falta.length) return { error: falta[0] };

  const propia = (borradores ?? []).some((b) => b.id === precio.publicacion_id) ? (precio.publicacion_id as string) : null;
  const valores = {
    nombre: crear.nombre,
    precio_venta: crear.precio,
    costo_mercancia: fila.costo,
    coste_real: fila.costoRealUsd,
    fulfillment: datos.fulfillment.monto,
    datos_dropi: crear,
    descripcion: crear.descripcion,
    foto_url: crear.fotos[0]?.url ?? null,
  };
  let publicacionId = propia;
  if (propia) {
    const { error } = await c.supabase.from("dropi_publicaciones").update({ ...valores, actualizado_en: new Date().toISOString() }).eq("id", propia);
    if (error) return { error: "No se pudo actualizar la publicación." };
  } else {
    // Se aparta el envío antes de crear: dos personas (o dos clics) no crean dos publicaciones. Uno que se quedó a medias se puede repetir a los 10 minutos.
    const hace10 = new Date(Date.now() - 600_000).toISOString();
    const apartar = c.supabase.from("prepublicaciones_precios").update({ enviado_en: new Date().toISOString(), enviado_por_nombre: quien(c.usuario), publicacion_id: null }).eq("id", precio.id);
    const { data: apartado } = await (precio.publicacion_id ? apartar.eq("publicacion_id", precio.publicacion_id) : apartar.is("publicacion_id", null).or(`enviado_en.is.null,enviado_en.lt.${hace10}`)).select("id").maybeSingle();
    if (!apartado) return { error: "Otra persona lo está publicando en este momento: recarga la página." };
    const { data: pub, error } = await c.supabase
      .from("dropi_publicaciones")
      .insert({ ...valores, sku_maestro_id: c.sku.id, dropi_id: null, tipo_publicacion: "publico", estado_publicacion: "borrador", pais_id: c.pais.id, fecha_publicacion: null, responsable_id: c.usuario.id, creado_por: c.usuario.id })
      .select("id")
      .single();
    if (error || !pub) {
      await c.supabase.from("prepublicaciones_precios").update({ enviado_en: null, enviado_por_nombre: null }).eq("id", precio.id);
      return { error: "No se pudo crear la publicación." };
    }
    publicacionId = pub.id as string;
    await c.supabase.from("prepublicaciones_precios").update({ publicacion_id: publicacionId }).eq("id", precio.id);
  }
  const cola = await encolarCrear(c.supabase, { id: publicacionId!, pais_id: c.pais.id }, crear, { id: c.usuario.id, nombre: quien(c.usuario) });
  const prepId = ([precio.prepublicaciones].flat()[0] as { id: string } | undefined)?.id;
  if (!("error" in cola)) {
    await registrarAuditoria({ accion: "dropi_crear_pendiente", entidad: "dropi_publicaciones", entidadId: publicacionId!, detalle: `${crear.nombre}: pendiente para «Aplicar en Dropi», desde Prepublicación` });
    await registrarAuditoria({ accion: "prepublicacion_publicar", entidad: "prepublicaciones", entidadId: prepId, detalle: `${crear.nombre}: pendiente para «Aplicar en Dropi» · ${donde(c)}` });
  }
  revalidatePath(RUTA);
  revalidatePath("/publicaciones-dropi");
  if ("error" in cola) return { error: `Se guardó como «Sin publicar» en Gestión de IDs, pero no quedó pendiente para Dropi: ${cola.error}` };
  return { detalle: "Quedó pendiente: abre Dropi y pulsa «Aplicar en Dropi». Con el ID, pasa solo a Gestión de IDs." };
}

/** La actividad de un producto en Prepublicación, para su ficha. */
export async function obtenerHistorialPrepublicacion(ref: RefPrepublicacion): Promise<{ eventos: { id: string; evento: string; creadoEn: string }[] } | Error_> {
  const usuario = await requireModulo(MODULO);
  if (!UUID.test(String(ref?.skuId ?? "")) || !puedeVerPais(usuario.paisesPermitidos, String(ref.pais))) return { error: "Producto no válido." };
  const supabase = createServiceClient();
  const { data: prep } = await supabase.from("prepublicaciones").select("id, paises!inner(codigo)").eq("sku_id", ref.skuId).eq("paises.codigo", ref.pais).maybeSingle();
  if (!prep) return { eventos: [] };
  const { data, error } = await supabase.from("historial_auditoria").select("id, accion, usuario_nombre, detalle, antes, despues, creado_en").eq("entidad", "prepublicaciones").eq("entidad_id", prep.id).order("creado_en", { ascending: false }).limit(30);
  if (error) return { error: "No se pudo cargar la actividad." };
  return { eventos: (data ?? []).map((e) => ({ id: e.id, evento: formatearEventoAuditoria(e), creadoEn: e.creado_en })) };
}
