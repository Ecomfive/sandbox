"use server";

import { revalidatePath } from "next/cache";
import { nombreDeFiltro } from "@/lib/compras/desde-filtro";
import { MAX_COMPRAS_LOTE } from "@/lib/compras/lote";
import { filaDePaisPermitida, idsPaisesPermitidos } from "@/lib/seguridad/fila-pais";
import { puedeVerPaisId, SIN_ACCESO_PAIS } from "@/lib/seguridad/pais-acceso";
import { rutaPropia } from "@/lib/seguridad/ruta-almacen";
import { createServiceClient } from "@/lib/supabase/server";
import { registrarAuditoria, registrarAuditoriaLote } from "@/lib/auditoria";
import { requireModuloEscritura } from "@/lib/auth";
import { ESTADOS, ESTADOS_REGISTRO, etiquetaEstado, etiquetaEstadoRegistro, etiquetaTipoEnvio, PRIORIDADES, TIENDAS, TIPOS_ENVIO, type CampoLoteFiltro } from "./def-filtros";

const MODULO = "filtro-productos";
const TABLA = "wms_filtro_productos";

const REGISTROS_VALIDOS: Set<string> = new Set(ESTADOS_REGISTRO.map((e) => e.valor));
const ESTADOS_VALIDOS: Set<string> = new Set(ESTADOS.map((e) => e.valor));
const ENVIOS_VALIDOS: Set<string> = new Set(TIPOS_ENVIO.map((t) => t.valor));
const PRIORIDADES_VALIDAS: Set<string> = new Set(PRIORIDADES.map((p) => p.valor));
const TIENDAS_VALIDAS: Set<string> = new Set(TIENDAS.map((t) => t.valor));

// La foto del producto vive en el mismo bucket público que las fichas de producto (Shopify/Dropi).
const BUCKET_FOTOS = "wms-productos";
const PREFIJO_URL_PUBLICA = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${BUCKET_FOTOS}/`;

function limpiarNombreArchivo(nombre: string): string {
  return nombre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .slice(-120);
}

/** Da permiso (URL firmada) para subir la foto directo desde el navegador, sin pasar el archivo por la acción. */
export async function prepararSubidaFotoFiltro(nombreArchivo: string): Promise<{ ruta: string; token: string } | { error: string }> {
  await requireModuloEscritura(MODULO);
  if (typeof nombreArchivo !== "string" || !nombreArchivo.trim()) return { error: "El archivo no tiene nombre." };

  const ruta = `filtros/${crypto.randomUUID()}/${Date.now()}-${limpiarNombreArchivo(nombreArchivo)}`;
  const { data, error } = await createServiceClient().storage.from(BUCKET_FOTOS).createSignedUploadUrl(ruta);
  if (error || !data) return { error: error?.message ?? "No se pudo preparar la subida." };
  return { ruta, token: data.token };
}

/** Borra del bucket una foto que ya no queda referenciada (se reemplazó o se quitó). Nunca lanza. */
async function borrarFotoSiEsNuestra(url: string | null) {
  // Solo una foto de la carpeta de este módulo (filtros/<uuid>/…): nunca la de un producto u otra ficha del mismo bucket.
  const ruta = rutaPropia(url, PREFIJO_URL_PUBLICA, "filtros");
  if (!ruta) return;
  // Se llama después de guardar o borrar la fila: si otra fila todavía usa la foto (alguien copió su dirección en otra
  // ficha), no se borra. Si la consulta falla, tampoco.
  const supabase = createServiceClient();
  const { count, error } = await supabase.from("wms_filtro_productos").select("id", { count: "exact", head: true }).eq("foto_url", url);
  if (error || (count ?? 0) > 0) return;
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

/** Los campos comunes a crear y actualizar (todo lo que no sea el nombre o el país). */
function leerCambios(formData: FormData) {
  const tipoEnvio = (formData.get("tipo_envio") as string | null) || null;
  const tienda = (formData.get("tienda") as string | null) || null;
  const sku = String(formData.get("sku_maestro_id") ?? "").trim();
  return {
    // El producto de Producto con que se vincula (vacío = ninguno).
    sku_maestro_id: /^[0-9a-fA-F-]{36}$/.test(sku) ? sku : null,
    foto_url: textoOptativo(formData, "foto_url"),
    tipo_envio: tipoEnvio && ENVIOS_VALIDOS.has(tipoEnvio) ? tipoEnvio : null,
    tienda: tienda && TIENDAS_VALIDAS.has(tienda) ? tienda : null,
    qty_producto: numeroOptativo(formData, "qty_producto"),
    precio_total: numeroOptativo(formData, "precio_total"),
    precio_unitario: numeroOptativo(formData, "precio_unitario"),
    aprobacion_gestionada: formData.get("aprobacion_gestionada") === "on",
    comentarios: textoOptativo(formData, "comentarios"),
  };
}

/** El nombre del producto elegido, que es el del registro (22 dic 2026: ya no se escribe aparte). null si el producto no existe. */
async function nombreDelProducto(supabase: ReturnType<typeof createServiceClient>, skuId: string): Promise<string | null> {
  const { data } = await supabase.from("skus_maestros").select("nombre").eq("id", skuId).maybeSingle();
  return (data?.nombre as string | undefined) ?? null;
}

const SIN_PRODUCTO = "Elige el producto de la lista.";

/** Devuelve el error como valor, no lo lanza: en producción Next.js oculta el mensaje de una excepción de una acción. */
export async function crearFiltro(formData: FormData): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  const pais_id = formData.get("pais_id") as string;
  const cambios = leerCambios(formData);
  const estado_registro = (formData.get("estado_registro") as string) || "en_cola";
  const estado = (formData.get("estado") as string) || "pendiente";
  const prioridad = (formData.get("prioridad") as string) || "normal";

  if (!cambios.sku_maestro_id) return { error: SIN_PRODUCTO };
  if (!REGISTROS_VALIDOS.has(estado_registro)) return { error: "Elige un estado del registro válido." };
  if (!ESTADOS_VALIDOS.has(estado)) return { error: "Elige un estado válido." };
  if (!PRIORIDADES_VALIDAS.has(prioridad)) return { error: "Elige una prioridad válida." };

  const supabase = createServiceClient();
  // El país viene del formulario: con países limitados, solo uno de la persona (auditoría de seguridad, 18 nov 2026).
  if (!(await puedeVerPaisId(supabase, usuario.paisesPermitidos, pais_id))) return { error: SIN_ACCESO_PAIS };
  const nombre = await nombreDelProducto(supabase, cambios.sku_maestro_id);
  if (!nombre) return { error: SIN_PRODUCTO };
  const { data, error } = await supabase
    .from("wms_filtro_productos")
    .insert({ pais_id, nombre, estado_registro, estado, prioridad, creado_por: usuario.id, ...cambios })
    .select("id")
    .single();
  if (error) return { error: error.message };

  await registrarAuditoria({ accion: "crear_filtro_producto", entidad: "wms_filtro_productos", entidadId: data.id, detalle: nombre });
  revalidatePath("/filtro-productos");
  return {};
}

/** Edita cualquier dato de un producto candidato ya creado — todo junto, desde su ficha. */
export async function actualizarFiltro(formData: FormData): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  const id = formData.get("id") as string;
  const estado_registro = formData.get("estado_registro") as string;
  const estado = formData.get("estado") as string;
  const prioridad = formData.get("prioridad") as string;

  if (!REGISTROS_VALIDOS.has(estado_registro)) return { error: "Elige un estado del registro válido." };
  if (!ESTADOS_VALIDOS.has(estado)) return { error: "Elige un estado válido." };
  if (!PRIORIDADES_VALIDAS.has(prioridad)) return { error: "Elige una prioridad válida." };

  const supabase = createServiceClient();
  if (!(await filaDePaisPermitida(supabase, usuario.paisesPermitidos, TABLA, id))) return { error: SIN_ACCESO_PAIS };
  const { data: actual } = await supabase.from("wms_filtro_productos").select("nombre, foto_url, sku_maestro_id").eq("id", id).single();
  if (!actual) return { error: "Este producto ya no está en Filtro." };
  const cambios = leerCambios(formData);
  // Un registro viejo sin producto conserva el nombre que tenía; uno que ya lo tiene no se queda sin él.
  if (!cambios.sku_maestro_id && actual.sku_maestro_id) return { error: SIN_PRODUCTO };
  const nombre = cambios.sku_maestro_id ? await nombreDelProducto(supabase, cambios.sku_maestro_id) : (actual.nombre as string);
  if (!nombre) return { error: SIN_PRODUCTO };
  const { error } = await supabase
    .from("wms_filtro_productos")
    .update({ nombre, estado_registro, estado, prioridad, actualizado_en: new Date().toISOString(), ...cambios })
    .eq("id", id);
  if (error) return { error: error.message };

  if (actual.foto_url !== cambios.foto_url) await borrarFotoSiEsNuestra(actual.foto_url);

  revalidatePath("/filtro-productos");
  return {};
}

/** Los datos que se cambian en lote: su columna, cómo se valida y cómo se lee en la auditoría. */
const CAMPOS_LOTE: Record<CampoLoteFiltro, { columna: string; etiqueta: string; valido: (v: string | number) => boolean; texto: (v: unknown) => string }> = {
  qtyProducto: { columna: "qty_producto", etiqueta: "QTY Producto", valido: (v) => typeof v === "number" && Number.isInteger(v) && v > 0 && v < 1e7, texto: (v) => (v === null ? "—" : String(v)) },
  tipoEnvio: { columna: "tipo_envio", etiqueta: "Tipo de Envío", valido: (v) => ENVIOS_VALIDOS.has(String(v)), texto: (v) => etiquetaTipoEnvio(v as string | null) ?? "—" },
  estadoRegistro: { columna: "estado_registro", etiqueta: "Estado del Registro", valido: (v) => REGISTROS_VALIDOS.has(String(v)), texto: (v) => etiquetaEstadoRegistro(String(v)) },
  estado: { columna: "estado", etiqueta: "Estado", valido: (v) => ESTADOS_VALIDOS.has(String(v)), texto: (v) => etiquetaEstado(String(v)) },
};

/** Cambia **un mismo dato** de varios productos marcados (barra de Filtro de productos). Devuelve cuántos cambiaron. */
export async function actualizarFiltrosLote(ids: string[], campo: CampoLoteFiltro, valor: string | number): Promise<{ error?: string; cambiados?: number }> {
  const usuario = await requireModuloEscritura(MODULO);
  if (!Array.isArray(ids) || ids.length === 0 || ids.some((id) => typeof id !== "string" || !/^[0-9a-fA-F-]{36}$/.test(id))) return { error: "Marca al menos un producto." };
  const unicos = [...new Set(ids)];
  if (unicos.length > MAX_COMPRAS_LOTE) return { error: `Se pueden cambiar hasta ${MAX_COMPRAS_LOTE} productos a la vez.` };
  const def = Object.hasOwn(CAMPOS_LOTE, campo) ? CAMPOS_LOTE[campo] : null;
  if (!def) return { error: "Ese dato no se cambia en lote." };
  if (!def.valido(valor)) return { error: campo === "qtyProducto" ? "La cantidad debe ser un número entero mayor que cero." : "Elige un valor válido." };

  const supabase = createServiceClient();
  const { data, error: errorLeer } = await supabase.from(TABLA).select(`id, nombre, pais_id, ${def.columna}, skus_maestros(nombre)`).in("id", unicos);
  if (errorLeer) return { error: "No se pudieron leer los productos." };
  const filas = (data ?? []) as unknown as (Record<string, unknown> & { id: string; nombre: string; pais_id: string })[];
  const visibles = await idsPaisesPermitidos(supabase, usuario.paisesPermitidos);
  if (visibles && filas.some((f) => !visibles.includes(f.pais_id))) return { error: SIN_ACCESO_PAIS };
  const cambian = filas.filter((f) => def.texto(f[def.columna]) !== def.texto(valor));
  if (cambian.length === 0) return { cambiados: 0 };

  const { error } = await supabase
    .from(TABLA)
    .update({ [def.columna]: valor, actualizado_en: new Date().toISOString() })
    .in("id", cambian.map((f) => f.id));
  if (error) return { error: "No se pudo guardar el cambio." };
  await registrarAuditoriaLote(
    cambian.map((f) => ({
      accion: "editar_filtro_producto",
      entidad: TABLA,
      entidadId: f.id,
      detalle: `${nombreDeFiltro(f)} · en lote (${cambian.length})`,
      antes: { [def.etiqueta]: def.texto(f[def.columna]) },
      despues: { [def.etiqueta]: def.texto(valor) },
    })),
  );
  revalidatePath("/filtro-productos");
  return { cambiados: cambian.length };
}

export async function eliminarFiltro(formData: FormData) {
  const usuario = await requireModuloEscritura(MODULO);
  const id = formData.get("id") as string;
  const nombre = formData.get("nombre") as string;

  const supabase = createServiceClient();
  if (!(await filaDePaisPermitida(supabase, usuario.paisesPermitidos, TABLA, id))) throw new Error(SIN_ACCESO_PAIS);
  const { data: actual } = await supabase.from("wms_filtro_productos").select("foto_url").eq("id", id).single();
  const { error } = await supabase.from("wms_filtro_productos").delete().eq("id", id);
  if (error) throw new Error(error.message);

  if (actual?.foto_url) await borrarFotoSiEsNuestra(actual.foto_url);

  await registrarAuditoria({ accion: "eliminar_filtro_producto", entidad: "wms_filtro_productos", entidadId: id, detalle: nombre });
  revalidatePath("/filtro-productos");
}
