"use server";

import { registrarAuditoria } from "@/lib/auditoria";
import { registrarComprobantesDeAsesor } from "@/lib/conciliacion/adelantados";
import { tiendasYCuentas } from "@/lib/conciliacion/cobros-tiendas-contexto";
import { avisarAConciliacion } from "@/lib/tienda/adelantado-servidor";
import { esperaPago } from "@/lib/tienda/pago-anticipado";
import { requireAlgunModulo, type UsuarioActual } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { BUCKET_TEMPORAL, MAX_BYTES_COMPROBANTE, detectarComprobante, esIdDeArchivo, nombreEnShopify, rutaEsTemporalDe, rutaTemporal } from "@/lib/tienda/comprobantes-pedido";
import { listarEnShopify, puedeSubirArchivos, quitarDeShopify, subirAShopify, type ComprobanteShopify } from "@/lib/tienda/comprobantes-shopify";
import { MODULOS_FINANZAS } from "@/lib/tienda/gestion-atc";
import { pedidoVisible } from "@/lib/tienda/pedido-visible";
import { appDeTienda, type AppTienda } from "@/lib/tienda/shopify-app";

// Comprobantes de pago en la ficha del pedido (11 dic 2026, pedido de Jhokser): quedan en el pedido de Shopify, campo «Comprobantes». Suben y quitan
// quienes editan Pedidos o Confirmación de tienda y Finanzas, cada persona solo en sus tiendas, con «Escribir en Shopify» encendido.

const SUBEN = ["tienda-pedidos", "tienda-confirmacion", ...MODULOS_FINANZAS];
// Quien lleva el seguimiento en la Reportería ve el comprobante de un pago por adelantado, sin poder tocarlo (26 dic 2026).
const VEN = [...SUBEN, "tienda-logistica", "tienda-reporteria"];

export type Comprobantes = { archivos: ComprobanteShopify[]; puede: boolean; motivo: string | null } | { error: string };

/** El pedido, la app de su tienda y por qué no se puede subir (si no se puede). */
async function contexto(usuario: UsuarioActual, ordenId: string): Promise<{ error: string } | { app: AppTienda; numero: string; tienda: string; escribe: boolean; ordenId: string; o: Extract<Awaited<ReturnType<typeof pedidoVisible>>, { o: unknown }>["o"]; unidad: string }> {
  const p = await pedidoVisible(usuario, ordenId);
  if ("error" in p) return { error: p.error ?? "No se encontró el pedido." };
  const tienda = p.tienda;
  if (!tienda || tienda.estado !== "conectada") return { error: "La tienda de este pedido no está conectada a Shopify." };
  const numero = (p.o.numero as string | null) ?? "";
  if (!numero) return { error: "El pedido no tiene número de Shopify." };
  const nombre = tienda.nombre as string;
  const app = await appDeTienda(nombre);
  if (!app) return { error: `Faltan las claves de ${nombre} en Vercel.` };
  try {
    if (!(await puedeSubirArchivos(app))) return { error: `A la app de Shopify de ${nombre} le falta el permiso de archivos (write_files).` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Shopify no dio acceso." };
  }
  return { app, numero, tienda: nombre, escribe: !!tienda.escribe_shopify, ordenId: p.o.id as string, o: p.o, unidad: p.unidad.nombre };
}

export async function comprobantesPedido(ordenId: string): Promise<Comprobantes> {
  let usuario;
  try {
    usuario = await requireAlgunModulo(VEN);
  } catch {
    return { error: "No tienes acceso a los pedidos." };
  }
  const c = await contexto(usuario, ordenId);
  if ("error" in c) return { error: c.error };
  const edita = SUBEN.some((m) => usuario.modulos.includes(m) && !usuario.modulosSoloLectura.includes(m));
  try {
    const motivo = !edita ? "Tu rol solo puede verlos." : !c.escribe ? `${c.tienda} no tiene encendido «Escribir en Shopify».` : null;
    return { archivos: await listarEnShopify(c.app, c.numero), puede: !motivo, motivo };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudieron leer de Shopify." };
  }
}

/** El permiso para subir el archivo desde el navegador a una carpeta temporal: de ahí lo lee el servidor, lo revisa y lo manda a Shopify. */
export async function prepararComprobante(ordenId: string, tamano: number): Promise<{ ruta: string; token: string } | { error: string }> {
  let usuario;
  try {
    usuario = await requireAlgunModulo(SUBEN, true);
  } catch {
    return { error: "No tienes permiso para subir comprobantes." };
  }
  if (!Number.isFinite(tamano) || tamano <= 0 || tamano > MAX_BYTES_COMPROBANTE) return { error: "El archivo pesa más de 10 MB." };
  const c = await contexto(usuario, ordenId);
  if ("error" in c) return { error: c.error };
  if (!c.escribe) return { error: `${c.tienda} no tiene encendido «Escribir en Shopify».` };
  const supabase = createServiceClient();
  const { data: bucket } = await supabase.storage.getBucket(BUCKET_TEMPORAL);
  if (!bucket) await supabase.storage.createBucket(BUCKET_TEMPORAL, { public: false, fileSizeLimit: MAX_BYTES_COMPROBANTE });
  const ruta = rutaTemporal(c.ordenId);
  const { data, error } = await supabase.storage.from(BUCKET_TEMPORAL).createSignedUploadUrl(ruta);
  if (error || !data) return { error: "No se pudo preparar la subida." };
  return { ruta, token: data.token };
}

async function anotar(usuario: UsuarioActual, ordenId: string, accion: string, detalle: string) {
  const quien = (usuario.nombre || usuario.email || "Alguien").trim();
  await Promise.all([
    createServiceClient().from("ven_orden_eventos").insert({ orden_id: ordenId, tipo: "nota", detalle, usuario: quien }),
    registrarAuditoria({ accion, entidad: "ven_ordenes", entidadId: ordenId, detalle }),
  ]);
}

export async function subirComprobante(ordenId: string, ruta: string): Promise<{ ok: true } | { error: string }> {
  let usuario;
  try {
    usuario = await requireAlgunModulo(SUBEN, true);
  } catch {
    return { error: "No tienes permiso para subir comprobantes." };
  }
  const c = await contexto(usuario, ordenId);
  if ("error" in c) return { error: c.error };
  if (!c.escribe) return { error: `${c.tienda} no tiene encendido «Escribir en Shopify».` };
  if (!rutaEsTemporalDe(ruta, c.ordenId)) return { error: "El archivo no es de este pedido: vuelve a subirlo." };
  const almacen = createServiceClient().storage.from(BUCKET_TEMPORAL);
  try {
    const { data, error } = await almacen.download(ruta);
    if (error || !data) return { error: "No se encontró el archivo: vuelve a subirlo." };
    if (data.size > MAX_BYTES_COMPROBANTE) return { error: "El archivo pesa más de 10 MB." };
    const bytes = new Uint8Array(await data.arrayBuffer());
    const archivo = detectarComprobante(bytes);
    if (!archivo) return { error: "El comprobante debe ser una foto JPG, PNG o WebP, o un PDF." };
    await subirAShopify(c.app, c.numero, archivo, bytes, nombreEnShopify(c.numero, archivo.extension), `Comprobante del pedido ${c.numero}`);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo subir a Shopify." };
  } finally {
    // La copia temporal no se queda: el comprobante vive en Shopify.
    await almacen.remove([ruta]);
  }
  await anotar(usuario, c.ordenId, "comprobante_shopify", `${c.tienda} ${c.numero}: subió un comprobante a Shopify`);
  await pasarAConciliacion(usuario, c).catch((e: unknown) => console.error("[adelantado] comprobante", e instanceof Error ? e.message : e));
  return { ok: true };
}

/** Lo que sube el asesor queda a la mano de quien concilia; si el pedido está esperando su pago, además le llega el aviso (27 dic 2026). */
async function pasarAConciliacion(usuario: UsuarioActual, c: Exclude<Awaited<ReturnType<typeof contexto>>, { error: string }>): Promise<void> {
  const supabase = createServiceClient();
  if (c.o.acreditado_en || c.o.estado_entrega === "cancelada") return;
  if (!(await tiendasYCuentas(supabase)).tiendas.some((t) => t.id === c.o.unidad_id)) return;
  const total = c.o.total === null ? null : Number(c.o.total);
  await registrarComprobantesDeAsesor(supabase, c.app, { id: c.ordenId, numero: c.numero, unidad: c.unidad, total });
  if (esperaPago(c.o)) await avisarAConciliacion(supabase, { ordenId: c.ordenId, numero: c.numero, tienda: c.unidad, total }, true, { id: usuario.id, nombre: (usuario.nombre || usuario.email || "Alguien").trim() });
}

export async function quitarComprobante(ordenId: string, archivoId: string): Promise<{ ok: true } | { error: string }> {
  let usuario;
  try {
    usuario = await requireAlgunModulo(SUBEN, true);
  } catch {
    return { error: "No tienes permiso para quitar comprobantes." };
  }
  if (!esIdDeArchivo(archivoId)) return { error: "Comprobante no válido." };
  const c = await contexto(usuario, ordenId);
  if ("error" in c) return { error: c.error };
  if (!c.escribe) return { error: `${c.tienda} no tiene encendido «Escribir en Shopify».` };
  try {
    // Un pago por adelantado siempre lleva su comprobante: el último no se quita sin quitar antes la marca (26 dic 2026).
    if (c.o.pago_anticipado_en && !(await listarEnShopify(c.app, c.numero)).some((a) => a.id !== archivoId)) return { error: "Es el único comprobante de un pago por adelantado: sube el correcto antes de borrarlo, o quita la marca." };
    await quitarDeShopify(c.app, c.numero, archivoId);
    // Conciliación deja de verlo, salvo que ya lo haya usado en una línea del banco.
    await createServiceClient().from("cob_comprobantes").delete().eq("clave", `asesor|${c.ordenId}|${archivoId}`).is("linea_id", null);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo quitar de Shopify." };
  }
  await anotar(usuario, c.ordenId, "quitar_comprobante_shopify", `${c.tienda} ${c.numero}: quitó un comprobante de Shopify`);
  return { ok: true };
}
