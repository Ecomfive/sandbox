"use server";

import { revalidatePath } from "next/cache";
import { requireModuloEscritura } from "@/lib/auth";
import { registrarAuditoria } from "@/lib/auditoria";
import { esFormaPagoRecibo, esRevisionFallido, fechaPagoDe, finSemanaPago, inicioSemanaPago, leerAjuste, TARIFAS_BASE, tiendasDelControl, type Ajuste } from "@/lib/despacho/control-envios";
import { cargarControl, cargarDeliverys, COLUMNAS_SEMANA, aSemana } from "@/lib/despacho/datos-control";
import { nombreRepartidor } from "@/lib/despacho/panel-repartidor";
import { rangoDespacho } from "@/lib/despacho/datos";
import { BUCKET_COMPROBANTES_PAGO, MAX_COMPROBANTES_PAGO, rutaComprobantePago, type ComprobantePago } from "@/lib/despacho/comprobantes-pago";
import { listasDelEspacio } from "@/lib/espacios/listas-servidor";
import { SOLO_TODA_LA_EMPRESA } from "@/lib/finanzas/acceso-tienda";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { esUuid } from "@/lib/seguridad/ruta-almacen";
import { createServiceClient } from "@/lib/supabase/server";

// Envíos Delivery › Control de envíos (25 nov 2026, migración 0366), lo que hace Yiletsi (edición de Envíos Delivery, con todas las tiendas: lo que
// se le paga a cada delivery no es de una tienda): los datos del recibo y las tarifas de cada delivery, las propinas, los ajustes y la nota de la
// semana, y cerrar la semana (se le manda al delivery para que firme). Una semana enviada se puede volver a abrir mientras no esté firmada; una firmada
// se anula (el PDF queda guardado y anotado) para corregirla y volver a mandarla.

type Resultado = { error?: string; aviso?: string };
const SIN_MIGRACION = "Falta correr en Supabase la migración 0366 (control de envíos).";
const esJueves = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && inicioSemanaPago(v) === v;
const RUTAS = ["/despacho-ciudad/control", "/repartidor/pagos"];
const refrescar = () => RUTAS.forEach((r) => revalidatePath(r));

async function exigirEscritura() {
  const usuario = await requireModuloEscritura("despacho-ciudad-control");
  if (await cargarTiendasPermitidas()) throw new Error(SOLO_TODA_LA_EMPRESA);
  return usuario;
}

/** La semana guardada (o null si todavía no tiene nada anotado). */
async function semanaDe(deliveryId: string, jueves: string) {
  const { data, error } = await createServiceClient().from("despacho_semanas").select(COLUMNAS_SEMANA).eq("delivery_id", deliveryId).eq("semana", jueves).maybeSingle();
  if (error) return { error: SIN_MIGRACION } as const;
  return { semana: data ? aSemana(data as Record<string, unknown>) : null } as const;
}

/** Los datos del recibo y las tarifas de un delivery (los completa Yiletsi). */
export async function guardarDatosDelivery(
  deliveryId: string,
  datos: { nombreCompleto: string; cedula: string; formaPago: string; tarifaEntrega: string; tarifaCambio: string; tarifaFueraRuta?: string },
): Promise<Resultado> {
  await exigirEscritura();
  if (!esUuid(deliveryId)) return { error: "Delivery no válido." };
  const nombreCompleto = String(datos.nombreCompleto ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  const cedula = String(datos.cedula ?? "").replace(/\s+/g, "").slice(0, 40);
  const entrega = Number(String(datos.tarifaEntrega).replace(",", "."));
  const cambio = Number(String(datos.tarifaCambio).replace(",", "."));
  // La tarifa fuera de ruta (28 dic 2026, migración 1245); vacía = no se cambia.
  const fueraRuta = datos.tarifaFueraRuta?.trim() ? Number(String(datos.tarifaFueraRuta).replace(",", ".")) : null;
  if (!esFormaPagoRecibo(datos.formaPago)) return { error: "Elige la forma de pago." };
  if (!Number.isFinite(entrega) || entrega <= 0 || entrega > 100 || !Number.isFinite(cambio) || cambio < 0 || cambio > 100) return { error: "Revisa las tarifas." };
  if (fueraRuta !== null && (!Number.isFinite(fueraRuta) || fueraRuta <= 0 || fueraRuta > 100)) return { error: "Revisa la tarifa fuera de ruta." };
  const cambios: Record<string, unknown> = {
    nombre_completo: nombreCompleto || null,
    cedula: cedula || null,
    forma_pago: datos.formaPago,
    tarifa_entrega: Math.round(entrega * 100) / 100,
    tarifa_cambio: Math.round(cambio * 100) / 100,
    actualizado_en: new Date().toISOString(),
  };
  if (fueraRuta !== null) cambios.tarifa_fuera_ruta = Math.round(fueraRuta * 100) / 100;
  const { data, error } = await createServiceClient().from("despacho_deliverys").update(cambios).eq("id", deliveryId).select("nombre").maybeSingle();
  if (error && /tarifa_fuera_ruta/.test(error.message)) return { error: "Falta correr en Supabase la migración 1245 (tarifa fuera de ruta)." };
  if (error) return { error: SIN_MIGRACION };
  if (!data) return { error: "Ese delivery ya no existe." };
  await registrarAuditoria({ accion: "datos_delivery", entidad: "despacho_deliverys", entidadId: deliveryId, detalle: `${data.nombre}: tarifas ${entrega} / ${cambio}${fueraRuta !== null ? ` / fuera de ruta ${fueraRuta}` : ""}, ${datos.formaPago}` });
  refrescar();
  return {};
}

const titulo = (t: string) => t.toLowerCase().replace(/(^|\s)\p{L}/gu, (l) => l.toUpperCase());

/**
 * Un repartidor nuevo de Envíos Delivery (28 dic 2026, pedido de María José: «los nuevos entran solos, con un aviso»): sale en Control de envíos como
 * «Sin registrar» y aquí se registra con las tarifas de siempre ($3.65 / $2.00 / fuera de ruta $4.00), o se suma como otro nombre de un delivery que ya
 * existe (una zona nueva de Deimibel). Después se completan sus datos del recibo.
 */
export async function registrarRepartidorNuevo(courier: string, deliveryId: string | null): Promise<Resultado> {
  const usuario = await exigirEscritura();
  const limpio = String(courier ?? "").replace(/\s+/g, " ").trim();
  if (!limpio || limpio.length > 60 || !nombreRepartidor(limpio)) return { error: "Repartidor no válido." };
  if (deliveryId !== null && !esUuid(deliveryId)) return { error: "Delivery no válido." };
  const supabase = createServiceClient();
  const deliverys = await cargarDeliverys(supabase);
  if (!deliverys) return { error: SIN_MIGRACION };
  const clave = nombreRepartidor(limpio);
  const ya = deliverys.find((d) => d.couriers.some((c) => nombreRepartidor(c) === clave));
  if (ya) return { error: `«${limpio}» ya es de ${ya.nombre}.` };
  if (deliveryId) {
    const d = deliverys.find((x) => x.id === deliveryId);
    if (!d) return { error: "Ese delivery ya no existe." };
    const { error } = await supabase.from("despacho_deliverys").update({ couriers: [...d.couriers, limpio], actualizado_en: new Date().toISOString() }).eq("id", d.id);
    if (error) return { error: "No se pudo guardar." };
    await registrarAuditoria({ accion: "datos_delivery", entidad: "despacho_deliverys", entidadId: d.id, detalle: `${d.nombre}: suma el nombre «${limpio}» (${usuario.nombre ?? usuario.email})` });
  } else {
    const fila = { nombre: titulo(limpio), couriers: [limpio], activo: true, forma_pago: "transferencia", tarifa_entrega: TARIFAS_BASE.entrega, tarifa_cambio: TARIFAS_BASE.cambio };
    let { data, error } = await supabase.from("despacho_deliverys").insert({ ...fila, tarifa_fuera_ruta: TARIFAS_BASE.fueraRuta }).select("id").maybeSingle();
    if (error && /tarifa_fuera_ruta/.test(error.message)) ({ data, error } = await supabase.from("despacho_deliverys").insert(fila).select("id").maybeSingle());
    if (error || !data) return { error: "No se pudo registrar." };
    await registrarAuditoria({ accion: "datos_delivery", entidad: "despacho_deliverys", entidadId: data.id as string, detalle: `Repartidor nuevo registrado: ${fila.nombre} (${limpio})` });
  }
  refrescar();
  return { aviso: deliveryId ? `«${limpio}» quedó sumado.` : `${titulo(limpio)} quedó registrado: completa sus datos del recibo.` };
}

/**
 * Aprobar o no un fallido (28 dic 2026, pedido de María José; migración 1245): se paga solo con la evidencia y aprobado. «No aprobar» lleva motivo; queda
 * quién lo decidió y cuándo, en la actividad del pedido, y el repartidor lo ve en su panel. `decision` null lo devuelve a «por aprobar». No se cambia un
 * fallido de una semana que ya se le mandó al delivery (habría que volver a abrirla).
 */
export async function revisarFallido(itemId: string, decision: string | null, motivo: string): Promise<Resultado> {
  const usuario = await exigirEscritura();
  if (typeof itemId !== "string" || !/^([0-9]{1,20}|S[0-9a-f]{32})$/.test(itemId)) return { error: "Pedido no válido." };
  if (decision !== null && !esRevisionFallido(decision)) return { error: "Decisión no válida." };
  const texto = String(motivo ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (decision === "rechazado" && !texto) return { error: "Escribe por qué no se aprueba." };
  const supabase = createServiceClient();
  const { data: fila } = await supabase.from("mon_despachos").select("item_id, clase, estado, courier, fecha_despacho, numero_pedido, comprobantes").eq("item_id", itemId).maybeSingle();
  if (!fila || fila.clase !== "ciudad" || String(fila.estado ?? "").toUpperCase() !== "FALLIDO") return { error: "Ese pedido ya no está como fallido." };
  if (!((fila.comprobantes as string[] | null) ?? []).length) return { error: "Ese fallido no tiene evidencia: no se paga." };
  const dia = String(fila.fecha_despacho ?? "");
  const deliverys = (await cargarDeliverys(supabase)) ?? [];
  const d = deliverys.find((x) => x.couriers.some((c) => nombreRepartidor(c) === nombreRepartidor(fila.courier as string | null)));
  if (d && /^\d{4}-\d{2}-\d{2}$/.test(dia)) {
    const { data: semana } = await supabase.from("despacho_semanas").select("estado").eq("delivery_id", d.id).eq("semana", inicioSemanaPago(dia)).maybeSingle();
    if (semana && semana.estado !== "abierta") return { error: "La semana de ese fallido ya se le mandó al delivery: vuelve a abrirla para cambiarlo." };
  }
  const nombre = usuario.nombre ?? usuario.email ?? "Alguien del equipo";
  const { error } = await supabase
    .from("mon_despachos")
    .update({
      fallido_revision: decision,
      fallido_revision_motivo: decision === "rechazado" ? texto : decision === "aprobado" && texto ? texto : null,
      fallido_revisado_por: decision ? usuario.id : null,
      fallido_revisado_por_nombre: decision ? nombre : null,
      fallido_revisado_en: decision ? new Date().toISOString() : null,
    })
    .eq("item_id", itemId);
  if (error) return { error: /fallido_/.test(error.message) ? "Falta correr en Supabase la migración 1245 (aprobación de fallidos)." : "No se pudo guardar." };
  const que = decision === "aprobado" ? "Fallido aprobado: se paga" : decision === "rechazado" ? `Fallido no aprobado: ${texto}` : "Fallido devuelto a «por aprobar»";
  await supabase.from("despacho_actividad").insert({ item_id: itemId, texto: que.slice(0, 500), autor_id: usuario.id, autor_nombre: nombre });
  await registrarAuditoria({ accion: "revisar_fallido", entidad: "mon_despachos", entidadId: itemId, detalle: `${fila.numero_pedido ?? itemId} (${fila.courier ?? ""}, ${dia}): ${que}` });
  refrescar();
  revalidatePath("/repartidor");
  return { aviso: decision === "aprobado" ? "Fallido aprobado." : decision === "rechazado" ? "Fallido no aprobado." : "Vuelve a «por aprobar»." };
}

/** Cambia las propinas y ajustes de una semana todavía abierta. */
async function cambiarSemana(deliveryId: string, jueves: string, cambio: (ajustes: Ajuste[]) => { ajustes: Ajuste[] } | { error: string }): Promise<Resultado> {
  if (!esUuid(deliveryId) || !esJueves(jueves)) return { error: "Semana no válida." };
  const leida = await semanaDe(deliveryId, jueves);
  if ("error" in leida) return { error: leida.error };
  if (leida.semana && leida.semana.estado !== "abierta") return { error: "Esa semana ya se le mandó al delivery: vuelve a abrirla para cambiarla." };
  const nuevo = cambio(leida.semana?.ajustes ?? []);
  if ("error" in nuevo) return nuevo;
  const supabase = createServiceClient();
  const fila = { ajustes: nuevo.ajustes, actualizado_en: new Date().toISOString() };
  const { error } = leida.semana
    ? await supabase.from("despacho_semanas").update(fila).eq("id", leida.semana.id).eq("estado", "abierta")
    : await supabase.from("despacho_semanas").insert({ delivery_id: deliveryId, semana: jueves, ...fila });
  if (error) return { error: "No se pudo guardar. Vuelve a probar." };
  refrescar();
  return {};
}

/** Una propina o un ajuste, siempre con su tienda (31 dic 2026, pedido de María José): suma dentro de ella, y en ClickSi lo paga ClickSi. */
export async function agregarAjuste(deliveryId: string, jueves: string, tipo: string, monto: string, motivo: string, tienda: string): Promise<Resultado> {
  await exigirEscritura();
  const a = leerAjuste(tipo, monto, motivo, tienda);
  if (!a) return { error: tipo === "propina" ? "Escribe el monto de la propina." : "Escribe el monto (con − si descuenta) y el motivo." };
  const listas = await listasDelEspacio();
  if (!a.tienda || ![...tiendasDelControl(listas), ...(listas.principal ? ["CLICKSI"] : [])].includes(a.tienda)) return { error: "Elige de qué tienda es." };
  const r = await cambiarSemana(deliveryId, jueves, (ajustes) => (ajustes.length >= 30 ? { error: "Esa semana ya tiene muchos ajustes." } : { ajustes: [...ajustes, a] }));
  if (!r.error) await registrarAuditoria({ accion: "ajuste_delivery", entidad: "despacho_semanas", entidadId: deliveryId, detalle: `${jueves} · ${a.tipo} ${a.monto} · ${a.tienda} · ${a.motivo}` });
  return r;
}

export async function quitarAjuste(deliveryId: string, jueves: string, indice: number): Promise<Resultado> {
  await exigirEscritura();
  return cambiarSemana(deliveryId, jueves, (ajustes) => (Number.isInteger(indice) && indice >= 0 && indice < ajustes.length ? { ajustes: ajustes.filter((_, i) => i !== indice) } : { error: "Ese ajuste ya no está." }));
}

export async function guardarNota(deliveryId: string, jueves: string, nota: string): Promise<Resultado> {
  await exigirEscritura();
  const texto = String(nota ?? "").trim().slice(0, 1500);
  return guardarEnSemana(deliveryId, jueves, () => ({ nota: texto || null }));
}

/**
 * La nota y los comprobantes del pago se pueden cambiar aunque la semana ya se haya mandado o firmado (31 dic 2026): no van en el recibo ni en el total. El
 * pago sale después de cerrar la semana, así que es ahí cuando se suben.
 */
async function guardarEnSemana(deliveryId: string, jueves: string, cambio: (s: { comprobantes: ComprobantePago[] }) => Record<string, unknown> | { error: string }): Promise<Resultado> {
  if (!esUuid(deliveryId) || !esJueves(jueves)) return { error: "Semana no válida." };
  const leida = await semanaDe(deliveryId, jueves);
  if ("error" in leida) return { error: leida.error };
  const nuevo = cambio({ comprobantes: leida.semana?.comprobantes ?? [] });
  if ("error" in nuevo) return { error: String(nuevo.error) };
  const supabase = createServiceClient();
  const fila = { ...nuevo, actualizado_en: new Date().toISOString() };
  const { error } = leida.semana
    ? await supabase.from("despacho_semanas").update(fila).eq("id", leida.semana.id)
    : await supabase.from("despacho_semanas").insert({ delivery_id: deliveryId, semana: jueves, ...fila });
  if (error) return { error: /comprobantes_pago/.test(error.message) ? "Falta correr en Supabase la migración 1267 (comprobantes del pago)." : "No se pudo guardar. Vuelve a probar." };
  refrescar();
  return {};
}

const TIPOS_COMPROBANTE: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "application/pdf": "pdf" };

/** El comprobante de lo que se le pagó en la semana: el delivery lo ve en Mis pagos, en esa semana. */
export async function subirComprobantePago(deliveryId: string, jueves: string, datos: FormData): Promise<Resultado> {
  const usuario = await exigirEscritura();
  if (!esUuid(deliveryId) || !esJueves(jueves)) return { error: "Semana no válida." };
  const archivo = datos.get("archivo");
  if (!(archivo instanceof File) || !archivo.size) return { error: "Elige la foto o el PDF del comprobante." };
  const ext = TIPOS_COMPROBANTE[archivo.type];
  if (!ext) return { error: "Solo fotos (JPG, PNG, WEBP, HEIC) o PDF." };
  if (archivo.size > 10 * 1024 * 1024) return { error: "El archivo pasa de 10 MB." };
  const leida = await semanaDe(deliveryId, jueves);
  if ("error" in leida) return { error: leida.error };
  if ((leida.semana?.comprobantes.length ?? 0) >= MAX_COMPROBANTES_PAGO) return { error: `Esa semana ya tiene ${MAX_COMPROBANTES_PAGO} comprobantes.` };
  const ruta = rutaComprobantePago(deliveryId, jueves, crypto.randomUUID(), ext);
  const { error } = await createServiceClient().storage.from(BUCKET_COMPROBANTES_PAGO).upload(ruta, archivo, { contentType: archivo.type, upsert: false });
  if (error) return { error: "No se pudo subir el archivo." };
  const nuevo: ComprobantePago = { ruta, nombre: archivo.name.replace(/\s+/g, " ").trim().slice(0, 120) || "Comprobante", por: usuario.nombre ?? usuario.email ?? "Despacho", en: new Date().toISOString() };
  const r = await guardarEnSemana(deliveryId, jueves, (s) => ({ comprobantes_pago: [...s.comprobantes, nuevo] }));
  if (!r.error) await registrarAuditoria({ accion: "comprobante_pago_delivery", entidad: "despacho_semanas", entidadId: deliveryId, detalle: `${jueves} · subió ${nuevo.nombre}` });
  return r;
}

/** Quita un comprobante de la lista (el archivo queda guardado en el almacén). */
export async function quitarComprobantePago(deliveryId: string, jueves: string, ruta: string): Promise<Resultado> {
  await exigirEscritura();
  const r = await guardarEnSemana(deliveryId, jueves, (s) => (s.comprobantes.some((c) => c.ruta === ruta) ? { comprobantes_pago: s.comprobantes.filter((c) => c.ruta !== ruta) } : { error: "Ese comprobante ya no está." }));
  if (!r.error) await registrarAuditoria({ accion: "comprobante_pago_delivery", entidad: "despacho_semanas", entidadId: deliveryId, detalle: `${jueves} · quitó un comprobante` });
  return r;
}

/**
 * Cierra la semana y se la manda a los deliverys (todos, o uno): queda fija (lo que se le paga por tienda, ClickSi, propinas y ajustes, día por
 * día) y el delivery la ve en «Mis pagos» para firmar el recibo. Solo después del miércoles en que termina (el de prueba, cuando sea, para probar).
 * Sin nombre completo y cédula no se manda (el recibo los lleva): se avisa a cuáles les falta.
 */
export async function enviarSemana(jueves: string, deliveryId: string | null): Promise<Resultado> {
  const usuario = await exigirEscritura();
  if (!esJueves(jueves) || (deliveryId !== null && !esUuid(deliveryId))) return { error: "Semana no válida." };
  const supabase = createServiceClient();
  const control = await cargarControl(supabase, jueves);
  if (!control) return { error: SIN_MIGRACION };
  const terminada = finSemanaPago(jueves) < rangoDespacho(1).hoy;
  const porId = new Map(control.deliverys.map((d) => [d.id, d]));
  const enviados: string[] = [];
  const faltanDatos: string[] = [];
  const conFallidos: string[] = [];
  let sinTerminar = false;
  for (const r of control.resumenes) {
    if (!r.deliveryId || (deliveryId && r.deliveryId !== deliveryId)) continue;
    const d = porId.get(r.deliveryId)!;
    const guardada = control.semanas.get(r.deliveryId);
    if (guardada && guardada.estado !== "abierta") continue;
    if (!deliveryId && r.asignados === 0 && !guardada?.ajustes.length) continue;
    if (!terminada && !r.prueba) {
      sinTerminar = true;
      continue;
    }
    if (!d.nombreCompleto || !d.cedula) {
      faltanDatos.push(d.nombre);
      continue;
    }
    // Con fallidos sin decidir no se cierra (28 dic 2026, pedido de María José).
    if ((r.fallidosPorAprobar ?? 0) > 0) {
      conFallidos.push(`${d.nombre} (${r.fallidosPorAprobar})`);
      continue;
    }
    const fila = {
      estado: "enviada",
      detalle: r,
      total_oceans: r.totalOceans,
      total_clicksi: r.clicksi,
      fecha_pago: fechaPagoDe(jueves),
      enviada_por: usuario.id,
      enviada_en: new Date().toISOString(),
      actualizado_en: new Date().toISOString(),
    };
    const { error } = guardada
      ? await supabase.from("despacho_semanas").update(fila).eq("id", guardada.id).eq("estado", "abierta")
      : await supabase.from("despacho_semanas").insert({ delivery_id: r.deliveryId, semana: jueves, ...fila });
    if (error) return { error: `No se pudo mandar la semana de ${d.nombre}. Vuelve a probar.` };
    enviados.push(d.nombre);
  }
  if (enviados.length) await registrarAuditoria({ accion: "enviar_semana_deliverys", entidad: "despacho_semanas", entidadId: jueves, detalle: enviados.join(", ") });
  refrescar();
  const partes = [
    enviados.length ? `Se mandó a ${enviados.join(", ")}.` : "",
    faltanDatos.length ? `Falta el nombre completo o la cédula de ${faltanDatos.join(", ")}: complétalos en sus datos y vuelve a mandar.` : "",
    conFallidos.length ? `Hay fallidos por aprobar de ${conFallidos.join(", ")}: apruébalos o no y vuelve a mandar.` : "",
    sinTerminar ? "La semana todavía no termina: se cierra a partir del jueves." : "",
  ].filter(Boolean);
  if (!enviados.length) return { error: partes.join(" ") || "No había nada que mandar." };
  return { aviso: partes.join(" ") };
}

/** Vuelve a abrir una semana enviada que el delivery todavía no firma (para corregirla). */
export async function reabrirSemana(semanaId: string): Promise<Resultado> {
  await exigirEscritura();
  if (!esUuid(semanaId)) return { error: "Semana no válida." };
  const { data, error } = await createServiceClient()
    .from("despacho_semanas")
    .update({ estado: "abierta", detalle: null, total_oceans: null, total_clicksi: null, enviada_en: null, enviada_por: null, actualizado_en: new Date().toISOString() })
    .eq("id", semanaId)
    .eq("estado", "enviada")
    .select("semana")
    .maybeSingle();
  if (error) return { error: "No se pudo abrir." };
  if (!data) return { error: "Esa semana ya está firmada o abierta." };
  await registrarAuditoria({ accion: "reabrir_semana_delivery", entidad: "despacho_semanas", entidadId: semanaId, detalle: String(data.semana) });
  refrescar();
  return {};
}

/** Anula la firma de una semana (para corregirla): el PDF firmado queda guardado y anotado, y la semana vuelve a estar abierta. */
export async function anularFirma(semanaId: string, motivo: string): Promise<Resultado> {
  const usuario = await exigirEscritura();
  if (!esUuid(semanaId)) return { error: "Semana no válida." };
  const texto = String(motivo ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (!texto) return { error: "Escribe por qué se anula." };
  const supabase = createServiceClient();
  const { data: s } = await supabase.from("despacho_semanas").select("id, estado, semana, firmada_en, pdf_ruta, anulados").eq("id", semanaId).maybeSingle();
  if (!s || s.estado !== "firmada") return { error: "Esa semana no está firmada." };
  const anulados = [...(Array.isArray(s.anulados) ? s.anulados : []), { firmadaEn: s.firmada_en, pdfRuta: s.pdf_ruta, anuladaEn: new Date().toISOString(), por: usuario.nombre ?? usuario.email, motivo: texto }];
  const { error } = await supabase
    .from("despacho_semanas")
    .update({ estado: "abierta", anulados, detalle: null, total_oceans: null, total_clicksi: null, enviada_en: null, enviada_por: null, firmada_en: null, firma_ruta: null, pdf_ruta: null, codigo: null, actualizado_en: new Date().toISOString() })
    .eq("id", semanaId)
    .eq("estado", "firmada");
  if (error) return { error: "No se pudo anular." };
  await registrarAuditoria({ accion: "anular_recibo_delivery", entidad: "despacho_semanas", entidadId: semanaId, detalle: `${s.semana}: ${texto}` });
  refrescar();
  return {};
}
