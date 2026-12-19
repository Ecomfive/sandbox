"use server";

import { revalidatePath } from "next/cache";
import { hoyPanama } from "@/lib/af4/fecha";
import { registrarAuditoria } from "@/lib/auditoria";
import { detectarAdjunto, MAX_BYTES_ADJUNTO, nombreSeguro } from "@/lib/compras/adjuntos";
import { getUsuarioActual } from "@/lib/auth";
import { CARPETA_FACTURAS, enlazarFacturasAlLibro, rutaEsFacturaDeCompra } from "@/lib/compras/factura-libro";
import { esPagoFinanzas, revisarMarcarPagados } from "@/lib/compras/pagos-finanzas";
import { esAdministrador } from "@/lib/permisos/acceso";
import { esUuid, rutaEnCarpeta } from "@/lib/seguridad/ruta-almacen";
import { createServiceClient } from "@/lib/supabase/server";
import { sinAccesoACompras } from "../acceso-compras";
import { numeroOC } from "../def-compras";
import { permisosDePagos } from "./datos";

const RUTA = "/compras/pagos-asignados";
const BUCKET = "wms-compras";
/** Carpeta de los comprobantes de pago de Finanzas en el bucket privado. */
const CARPETA = "pagos-finanzas/";
const dinero = (n: number) => `$${n.toLocaleString("es-PA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Finanzas (María José, Andreina o Yanixia) marca pagados uno o varios pagos de su lista (5 dic 2026, pedido de Hernán: «Majo lo marca pagado»): cada uno con su monto y todos el mismo día. Solo los que siguen asignados a
 * Finanzas; uno que ya estaba marcado no se repite. No cambia la etapa ni «Pagado a Proveedor» de la compra. Devuelve el error como valor.
 * Desde el 9 dic 2026 (pedido de Hernán: «en un mismo pago se pagan varias órdenes»), lo marcado de una vez es UN pago: con su referencia y su comprobante
 * (imagen o PDF, ya subido con `prepararSubidaComprobante`), y cada orden queda apuntando a ese pago.
 */
export async function marcarPagadosFinanzas(pagos: unknown, dia: unknown, datosPago?: unknown): Promise<{ error?: string; marcados?: number }> {
  const usuario = await getUsuarioActual();
  if (!usuario) return { error: "Vuelve a iniciar sesión." };
  const supabase = createServiceClient();
  const permisos = await permisosDePagos(supabase, usuario);
  if (!permisos.puedeMarcar) return { error: "No puedes marcar pagos." };
  const extra = (datosPago ?? {}) as { referencia?: unknown; ruta?: unknown; nombre?: unknown };
  const rutaArchivo = extra.ruta == null || extra.ruta === "" ? null : extra.ruta;
  const revisado = revisarMarcarPagados(pagos, dia, hoyPanama());
  if ("error" in revisado) {
    if (rutaArchivo) await borrarSiLibre(rutaArchivo);
    return revisado;
  }
  const referencia = typeof extra.referencia === "string" ? extra.referencia.trim().slice(0, 200) || null : null;
  let archivo: { ruta: string; nombre: string } | null = null;
  if (rutaArchivo) {
    const r = await revisarComprobante(rutaArchivo, extra.nombre);
    if ("error" in r) return r;
    archivo = r;
  }
  const fallar = async (mensaje: string) => {
    if (archivo) await borrarSiLibre(archivo.ruta);
    return { error: mensaje };
  };

  const ids = [...new Set(revisado.pagos.map((p) => p.compraId))];
  if (!permisos.todas) {
    const sinAcceso = await sinAccesoACompras(ids, usuario);
    if (sinAcceso) return fallar(sinAcceso);
  }
  const { data: compras, error } = await supabase.from("wms_compras").select("id, numero, pago1_quien, pago2_quien, anulada_en").in("id", ids);
  if (error) return fallar("No se pudo leer las compras.");
  const porId = new Map(((compras ?? []) as { id: string; numero: number | null; pago1_quien: string | null; pago2_quien: string | null; anulada_en: string | null }[]).map((c) => [c.id, c]));
  for (const p of revisado.pagos) {
    const c = porId.get(p.compraId);
    if (!c || c.anulada_en) return fallar("Una de las compras ya no existe o está anulada.");
    if (!esPagoFinanzas(p.pago === 1 ? c.pago1_quien : c.pago2_quien)) return fallar(`El ${p.pago === 1 ? "primer" : "segundo"} pago de ${c.numero == null ? "una compra" : numeroOC(c.numero)} ya no está asignado a Finanzas.`);
  }

  const nombre = usuario.nombre || usuario.email;
  // El pago (la transferencia): su día, su referencia y su comprobante. Las órdenes que cubre apuntan a él.
  const { data: comprobante, error: errComprobante } = await supabase
    .from("compras_pagos_comprobantes")
    .insert({ dia: revisado.dia, referencia, ruta: archivo?.ruta ?? null, nombre_archivo: archivo?.nombre ?? null, creado_por: usuario.id, creado_por_nombre: nombre })
    .select("id")
    .single();
  if (errComprobante || !comprobante) return fallar(/compras_pagos_comprobantes|relation|schema cache/i.test(errComprobante?.message ?? "") ? "Falta correr la migración 1009 en Supabase." : "No se pudo guardar el pago.");
  const { data: guardados, error: errGuardar } = await supabase
    .from("compras_pagos_finanzas")
    .upsert(
      revisado.pagos.map((p) => ({ compra_id: p.compraId, pago: p.pago, monto: p.monto, dia: revisado.dia, pagado_por: usuario.id, pagado_por_nombre: nombre, comprobante_id: comprobante.id })),
      { onConflict: "compra_id,pago", ignoreDuplicates: true },
    )
    .select("compra_id, pago, monto");
  const nuevos = (guardados ?? []) as { compra_id: string; pago: number; monto: number | string }[];
  if (errGuardar || nuevos.length === 0) {
    // Nada quedó en este pago (un error, o ya estaban todas marcadas): no queda un pago vacío.
    await supabase.from("compras_pagos_comprobantes").delete().eq("id", comprobante.id);
    if (errGuardar) return fallar(errGuardar.message.includes("compras_pagos_finanzas") ? "Falta correr la migración 1005 en Supabase." : "No se pudo guardar.");
    if (archivo) await borrarSiLibre(archivo.ruta);
  }
  if (nuevos.length) {
    await registrarAuditoria({
      accion: "pago_finanzas_compras",
      entidad: "wms_compras",
      detalle: `Pagado por Finanzas el ${revisado.dia}${referencia ? ` (ref. ${referencia})` : ""}${archivo ? " con comprobante" : ""}: ${nuevos
        .map((n) => {
          const c = porId.get(n.compra_id);
          return `${c?.numero == null ? "OC" : numeroOC(c.numero)} (${n.pago === 1 ? "1.er pago" : "2.º pago"}, ${dinero(Number(n.monto))})`;
        })
        .join(", ")}`.slice(0, 2000),
    });
  }
  revalidatePath(RUTA);
  return { marcados: nuevos.length };
}

/** Quita la marca de pagado (se equivocó): quien la puso o un administrador. Vuelve a su lista. */
export async function deshacerPagoFinanzas(id: string): Promise<{ error?: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario) return { error: "Vuelve a iniciar sesión." };
  if (!esUuid(id)) return { error: "Datos no válidos." };
  const supabase = createServiceClient();
  const permisos = await permisosDePagos(supabase, usuario);
  if (!permisos.puedeMarcar) return { error: "No puedes cambiar pagos." };
  const { data: marca } = await supabase.from("compras_pagos_finanzas").select("id, compra_id, pago, monto, dia, pagado_por, comprobante_id").eq("id", id).maybeSingle();
  if (!marca) return { error: "Ese pago ya no está marcado." };
  if (!esAdministrador(usuario) && marca.pagado_por !== usuario.id) return { error: "Solo quien lo marcó (o un administrador) puede deshacerlo." };
  const { error } = await supabase.from("compras_pagos_finanzas").delete().eq("id", id);
  if (error) return { error: "No se pudo deshacer." };
  if (marca.comprobante_id) await borrarPagoSiQuedoVacio(marca.comprobante_id as string);
  const { data: c } = await supabase.from("wms_compras").select("numero").eq("id", marca.compra_id).maybeSingle();
  await registrarAuditoria({
    accion: "deshacer_pago_finanzas_compra",
    entidad: "wms_compras",
    entidadId: marca.compra_id,
    detalle: `Se quitó la marca de pagado por Finanzas: ${c?.numero == null ? "OC" : numeroOC(c.numero)}, ${marca.pago === 1 ? "1.er pago" : "2.º pago"} (${dinero(Number(marca.monto))} el ${marca.dia})`,
  });
  revalidatePath(RUTA);
  return {};
}

/**
 * Da permiso (URL firmada) para subir el comprobante de un pago directo desde el navegador (la acción del servidor no admite archivos grandes). Va a una carpeta nueva de
 * «pagos-finanzas/» del bucket privado; el contenido se revisa de verdad al guardar el pago (`marcarPagadosFinanzas` o `adjuntarComprobantePago`).
 */
export async function prepararSubidaComprobante(nombreArchivo: string): Promise<{ ruta: string; token: string } | { error: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario) return { error: "Vuelve a iniciar sesión." };
  const supabase = createServiceClient();
  if (!(await permisosDePagos(supabase, usuario)).puedeMarcar) return { error: "No puedes registrar pagos." };
  if (typeof nombreArchivo !== "string" || !nombreArchivo.trim()) return { error: "El archivo no tiene nombre." };
  const ruta = `${CARPETA}${crypto.randomUUID()}/${nombreSeguro(nombreArchivo)}`;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(ruta);
  if (error || !data) return { error: "No se pudo preparar la subida." };
  return { ruta, token: data.token };
}

/** Borra un comprobante subido que no llegó a guardarse: solo de la carpeta de pagos y si ningún pago lo usa. Nunca lanza. */
async function borrarSiLibre(ruta: unknown): Promise<void> {
  if (!rutaEnCarpeta(ruta, CARPETA)) return;
  try {
    const supabase = createServiceClient();
    const { data, error } = await supabase.from("compras_pagos_comprobantes").select("id").eq("ruta", ruta).limit(1);
    if (error || (data ?? []).length) return;
    await supabase.storage.from(BUCKET).remove([ruta]);
  } catch {
    /* sin limpiar no pasa nada grave */
  }
}

/**
 * Revisa el comprobante subido: de la carpeta de pagos, sin usar por otro pago, que exista, que no pase del peso y que su contenido sea de verdad una imagen o un PDF
 * (se mira el contenido, no el nombre). Si falla, se borra.
 */
async function revisarComprobante(ruta: unknown, nombre: unknown): Promise<{ error: string } | { ruta: string; nombre: string }> {
  if (!rutaEnCarpeta(ruta, CARPETA)) return { error: "El comprobante no es válido. Vuelve a adjuntarlo." };
  const supabase = createServiceClient();
  const { data: usado, error: errUsado } = await supabase.from("compras_pagos_comprobantes").select("id").eq("ruta", ruta).limit(1);
  if (errUsado) return { error: /compras_pagos_comprobantes|relation|schema cache/i.test(errUsado.message) ? "Falta correr la migración 1009 en Supabase." : "No se pudo revisar el comprobante." };
  if ((usado ?? []).length) return { error: "Ese comprobante ya es de otro pago. Vuelve a adjuntarlo." };
  const storage = supabase.storage.from(BUCKET);
  const falla = async (error: string) => {
    await storage.remove([ruta]).catch(() => undefined);
    return { error };
  };
  const { data, error } = await storage.download(ruta);
  if (error || !data) return falla("No se encontró el comprobante. Vuelve a adjuntarlo.");
  if (data.size > MAX_BYTES_ADJUNTO) return falla("El comprobante pesa más de 25 MB.");
  const contenido = new Uint8Array(await data.arrayBuffer());
  const nombreLimpio = String(nombre ?? "").trim().slice(0, 120) || "comprobante";
  const tipo = detectarAdjunto(contenido, nombreLimpio);
  if (!tipo || (tipo.clase !== "foto" && tipo.extension !== "pdf")) return falla("El comprobante tiene que ser una imagen (foto o captura) o un PDF.");
  // Se guarda con el tipo de su contenido, no el que mandó el navegador.
  if ((data.type || "").split(";")[0] !== tipo.tipo) {
    const { error: errTipo } = await storage.update(ruta, contenido, { contentType: tipo.tipo, upsert: true });
    if (errTipo) return falla("No se pudo guardar el comprobante.");
  }
  return { ruta, nombre: nombreLimpio };
}

/** Si un pago se quedó sin órdenes (se deshicieron todas), se borra con su comprobante. Nunca lanza. */
async function borrarPagoSiQuedoVacio(comprobanteId: string): Promise<void> {
  try {
    const supabase = createServiceClient();
    const { count } = await supabase.from("compras_pagos_finanzas").select("id", { count: "exact", head: true }).eq("comprobante_id", comprobanteId);
    if (count !== 0) return;
    const { data: pago } = await supabase.from("compras_pagos_comprobantes").select("ruta").eq("id", comprobanteId).maybeSingle();
    await supabase.from("compras_pagos_comprobantes").delete().eq("id", comprobanteId);
    if (pago?.ruta && rutaEnCarpeta(pago.ruta, CARPETA)) await supabase.storage.from(BUCKET).remove([pago.ruta]);
  } catch {
    /* queda un pago vacío, que no se muestra */
  }
}

/**
 * Sube (o cambia) el comprobante de un pago ya marcado, cuando no se tenía al marcarlo. Quien puede marcar pagos y ve todas las órdenes de ese pago. El anterior se
 * borra del almacenamiento.
 */
export async function adjuntarComprobantePago(comprobanteId: string, ruta: unknown, nombre: unknown): Promise<{ error?: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario) return { error: "Vuelve a iniciar sesión." };
  const supabase = createServiceClient();
  const permisos = await permisosDePagos(supabase, usuario);
  // Sin permiso no se borra nada (19 dic 2026): la ruta llega del navegador y podría ser un archivo recién subido por otra persona.
  if (!permisos.puedeMarcar) return { error: "No puedes cambiar pagos." };
  if (!esUuid(comprobanteId)) {
    await borrarSiLibre(ruta);
    return { error: "Datos no válidos." };
  }
  const { data: pago } = await supabase.from("compras_pagos_comprobantes").select("id, dia, ruta").eq("id", comprobanteId).maybeSingle();
  const { data: ordenes } = await supabase.from("compras_pagos_finanzas").select("compra_id").eq("comprobante_id", comprobanteId);
  const ids = [...new Set(((ordenes ?? []) as { compra_id: string }[]).map((o) => o.compra_id))];
  if (!pago || ids.length === 0) {
    await borrarSiLibre(ruta);
    return { error: "Ese pago ya no existe." };
  }
  if (!permisos.todas) {
    const sinAcceso = await sinAccesoACompras(ids, usuario);
    if (sinAcceso) return { error: sinAcceso };
  }
  const revisado = await revisarComprobante(ruta, nombre);
  if ("error" in revisado) return revisado;
  const { error } = await supabase.from("compras_pagos_comprobantes").update({ ruta: revisado.ruta, nombre_archivo: revisado.nombre }).eq("id", comprobanteId);
  if (error) {
    await borrarSiLibre(revisado.ruta);
    return { error: "No se pudo guardar el comprobante." };
  }
  if (pago.ruta && pago.ruta !== revisado.ruta && rutaEnCarpeta(pago.ruta, CARPETA)) await supabase.storage.from(BUCKET).remove([pago.ruta]).catch(() => undefined);
  const { data: compras } = await supabase.from("wms_compras").select("numero").in("id", ids);
  await registrarAuditoria({
    accion: "comprobante_pago_finanzas",
    entidad: "wms_compras",
    detalle: `${pago.ruta ? "Cambió" : "Subió"} el comprobante del pago del ${pago.dia}: ${((compras ?? []) as { numero: number | null }[]).map((c) => (c.numero == null ? "OC" : numeroOC(c.numero))).join(", ")}`.slice(0, 2000),
  });
  revalidatePath(RUTA);
  return {};
}

/**
 * Corrige el día o la referencia de un pago ya marcado (10 dic 2026, pedido de Hernán: María José se equivocó en la referencia). Quien puede marcar pagos y ve todas las
 * órdenes de ese pago. El día cambia también en cada orden del pago. Queda en la auditoría con lo de antes y lo de después.
 */
export async function editarPagoFinanzas(comprobanteId: string, dia: unknown, referencia: unknown): Promise<{ error?: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario) return { error: "Vuelve a iniciar sesión." };
  if (!esUuid(comprobanteId)) return { error: "Datos no válidos." };
  const d = String(dia ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`))) return { error: "Elige el día del pago." };
  if (d > hoyPanama()) return { error: "El día del pago no puede ser futuro." };
  const ref = typeof referencia === "string" ? referencia.trim().slice(0, 200) || null : null;
  const supabase = createServiceClient();
  const permisos = await permisosDePagos(supabase, usuario);
  if (!permisos.puedeMarcar) return { error: "No puedes cambiar pagos." };
  const { data: pago } = await supabase.from("compras_pagos_comprobantes").select("id, dia, referencia").eq("id", comprobanteId).maybeSingle();
  const { data: ordenes } = await supabase.from("compras_pagos_finanzas").select("compra_id").eq("comprobante_id", comprobanteId);
  const ids = [...new Set(((ordenes ?? []) as { compra_id: string }[]).map((o) => o.compra_id))];
  if (!pago || ids.length === 0) return { error: "Ese pago ya no existe." };
  if (!permisos.todas) {
    const sinAcceso = await sinAccesoACompras(ids, usuario);
    if (sinAcceso) return { error: sinAcceso };
  }
  if (pago.dia === d && (pago.referencia ?? null) === ref) return {};
  const { error } = await supabase.from("compras_pagos_comprobantes").update({ dia: d, referencia: ref }).eq("id", comprobanteId);
  if (error) return { error: "No se pudo guardar el cambio." };
  if (pago.dia !== d) {
    const { error: errDia } = await supabase.from("compras_pagos_finanzas").update({ dia: d }).eq("comprobante_id", comprobanteId);
    if (errDia) return { error: "Se cambió la referencia, pero no el día de las órdenes. Inténtalo de nuevo." };
  }
  const { data: compras } = await supabase.from("wms_compras").select("numero").in("id", ids);
  await registrarAuditoria({
    accion: "editar_pago_finanzas",
    entidad: "wms_compras",
    detalle: `Pago de Finanzas corregido: ${((compras ?? []) as { numero: number | null }[]).map((c) => (c.numero == null ? "OC" : numeroOC(c.numero))).join(", ")}`.slice(0, 2000),
    antes: { Día: pago.dia, Referencia: pago.referencia ?? "—" },
    despues: { Día: d, Referencia: ref ?? "—" },
  });
  revalidatePath(RUTA);
  return {};
}

/**
 * Factura de una compra (10 dic 2026, migración 1016): permiso firmado para subirla directo al bucket privado, a la carpeta
 * de esa compra. El contenido se revisa al guardarla (`adjuntarFacturaCompra`).
 */
export async function prepararSubidaFactura(compraId: string, nombreArchivo: string): Promise<{ ruta: string; token: string } | { error: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario) return { error: "Vuelve a iniciar sesión." };
  const supabase = createServiceClient();
  const permisos = await permisosDePagos(supabase, usuario);
  if (!permisos.puedeMarcar) return { error: "No puedes subir facturas." };
  if (!esUuid(compraId) || typeof nombreArchivo !== "string" || !nombreArchivo.trim()) return { error: "Datos no válidos." };
  if (!permisos.todas) {
    const sinAcceso = await sinAccesoACompras([compraId], usuario);
    if (sinAcceso) return { error: sinAcceso };
  }
  const ruta = `${CARPETA_FACTURAS}${compraId}/${crypto.randomUUID().slice(0, 8)}-${nombreSeguro(nombreArchivo)}`;
  if (!rutaEsFacturaDeCompra(ruta, compraId)) return { error: "El nombre del archivo es demasiado largo." };
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(ruta);
  if (error || !data) return { error: "No se pudo preparar la subida." };
  return { ruta, token: data.token };
}

/**
 * Guarda (o cambia) la factura de una compra: imagen o PDF por su contenido, de la carpeta de esa compra. Marca la casilla
 * «Factura» de la compra y, si el pago de esa compra ya se concilió con el banco, copia la factura a su línea del libro.
 * Quien puede marcar pagos y ve la compra. La anterior se borra del almacenamiento.
 */
export async function adjuntarFacturaCompra(compraId: string, ruta: unknown, nombre: unknown): Promise<{ error?: string; enlazadas?: number }> {
  const usuario = await getUsuarioActual();
  if (!usuario) return { error: "Vuelve a iniciar sesión." };
  const supabase = createServiceClient();
  const storage = supabase.storage.from(BUCKET);
  const esSuya = esUuid(compraId) && rutaEsFacturaDeCompra(ruta, compraId);
  // Lo subido se borra al fallar solo cuando ya pasó el permiso y el acceso a la compra, y nunca si es la factura vigente de la compra
  // (19 dic 2026: antes se borraba antes de revisar el permiso, y cualquiera con sesión podía borrar la factura guardada).
  let puedeBorrar = false;
  let vigente: string | null = null;
  const fallar = async (error: string) => {
    if (esSuya && puedeBorrar && ruta !== vigente) await storage.remove([ruta as string]).catch(() => undefined);
    return { error };
  };
  const permisos = await permisosDePagos(supabase, usuario);
  if (!permisos.puedeMarcar) return { error: "No puedes subir facturas." };
  if (!esSuya) return { error: "La factura no es válida. Vuelve a adjuntarla." };
  if (!permisos.todas) {
    const sinAcceso = await sinAccesoACompras([compraId], usuario);
    if (sinAcceso) return { error: sinAcceso };
  }
  const { data: compra, error: errCompra } = await supabase.from("wms_compras").select("id, numero, anulada_en, factura_ruta").eq("id", compraId).maybeSingle();
  if (!errCompra) {
    vigente = (compra?.factura_ruta as string | null) ?? null;
    puedeBorrar = true;
  }
  if (errCompra) return fallar(/factura_ruta|column|schema cache/i.test(errCompra.message) ? "Falta correr la migración 1016 en Supabase." : "No se pudo leer la compra.");
  if (!compra || compra.anulada_en) return fallar("Esa compra ya no existe o está anulada.");
  const { data, error } = await storage.download(ruta);
  if (error || !data) return fallar("No se encontró la factura. Vuelve a adjuntarla.");
  if (data.size > MAX_BYTES_ADJUNTO) return fallar("La factura pesa más de 25 MB.");
  const contenido = new Uint8Array(await data.arrayBuffer());
  const nombreLimpio = String(nombre ?? "").trim().slice(0, 120) || "factura";
  const tipo = detectarAdjunto(contenido, nombreLimpio);
  if (!tipo || (tipo.clase !== "foto" && tipo.extension !== "pdf")) return fallar("La factura tiene que ser una imagen (foto o captura) o un PDF.");
  if ((data.type || "").split(";")[0] !== tipo.tipo) {
    const { error: errTipo } = await storage.update(ruta, contenido, { contentType: tipo.tipo, upsert: true });
    if (errTipo) return fallar("No se pudo guardar la factura.");
  }
  const nombrePersona = usuario.nombre || usuario.email;
  const { error: errGuardar } = await supabase
    .from("wms_compras")
    .update({ factura_ruta: ruta, factura_nombre: nombreLimpio, factura_subida_en: new Date().toISOString(), factura_subida_por_nombre: nombrePersona, factura: true })
    .eq("id", compraId);
  if (errGuardar) return fallar("No se pudo guardar la factura.");
  const anterior = compra.factura_ruta as string | null;
  if (anterior && anterior !== ruta && rutaEsFacturaDeCompra(anterior, compraId)) await storage.remove([anterior]).catch(() => undefined);
  const enlazadas = await enlazarFacturasAlLibro(supabase, { compraId }, usuario.id);
  await registrarAuditoria({
    accion: "factura_compra",
    entidad: "wms_compras",
    entidadId: compraId,
    detalle: `${anterior ? "Cambió" : "Subió"} la factura de ${compra.numero == null ? "la compra" : numeroOC(compra.numero as number)}${enlazadas ? " y quedó en su línea del libro" : ""}`,
  });
  revalidatePath(RUTA);
  return { enlazadas };
}

/** Cuántos pagos asignados a Finanzas esperan (el globo de la pestaña «Pagos asignados»). null si la persona no tiene Compras o no ve los montos. */
export async function contarPagosAsignados(): Promise<number | null> {
  const usuario = await getUsuarioActual();
  if (!usuario?.modulos.includes("compras")) return null;
  try {
    const { cargarPanelPagos } = await import("./datos");
    const panel = await cargarPanelPagos(createServiceClient(), usuario);
    // El globo cuenta solo lo que paga Finanzas: lo financiado o con tarjeta se ve en la lista, pero no lo paga ella.
    return panel.verMontos ? [...panel.primeros, ...panel.recibida].filter((f) => !f.soloVer).length : null;
  } catch {
    return null;
  }
}
