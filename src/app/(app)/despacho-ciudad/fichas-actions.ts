"use server";

// Envíos Delivery › fichas C, D y E (29 dic 2026, pedido de María José; migración 1253).
// - C «Falta un paquete»: el delivery marcó que lo devuelve, pero no lo trajo. Lo trae después, o se perdió: se le descuenta el COSTO del producto
//   (Costos de producto) en su próximo pago semanal y el pedido sigue en Devoluciones para que atención al cliente le ofrezca otro envío.
//   («Sí lo entregó, marcó mal» abre la ficha B con Entregado.)
// - D/E «Recibir producto»: cómo llegó el producto que trae el delivery de un cambio o retiro. Bueno vuelve al inventario y dañado pasa a Defectuosos
//   (con el cambio de producto del sistema, como «Retiro recibido»); si no lo trajo, el motivo dice quién responde.

import { revalidatePath } from "next/cache";
import { requireAlgunModulo, type UsuarioActual } from "@/lib/auth";
import { registrarAuditoria } from "@/lib/auditoria";
import { leerRecibirProducto, respondeNoLoTrajo, textoNoLoTrajo } from "@/lib/despacho/fichas-despacho";
import { tipoReparto } from "@/lib/despacho/panel-repartidor";
import { costoDeLineas, costoDePedidos, deliveryDe, descontarAlDelivery, lineasDePedidos, mermaAFinanzas } from "@/lib/despacho/perdidas-delivery";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { registrarCaso } from "@/lib/postventa/servidor";
import { createServiceClient } from "@/lib/supabase/server";
import { recibirRetiroCambio } from "@/app/(app)/tienda-pedidos/cambio-actions";

type Supabase = ReturnType<typeof createServiceClient>;
const FALTA_MIGRACION = "Falta correr en Supabase la migración 1253 (fichas de Envíos Delivery).";
const BUCKET = "despacho-comprobantes";
const TIPOS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heic" };
const RUTAS = ["/despacho-ciudad", "/despacho-ciudad/devoluciones", "/despacho-ciudad/cambios", "/repartidor"];
const quien = (u: UsuarioActual) => u.nombre ?? u.email;
const esItem = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(v);

async function filaDeDespacho(itemId: string): Promise<{ supabase: Supabase; usuario: UsuarioActual; fila: Record<string, unknown> } | { error: string }> {
  let usuario: UsuarioActual;
  try {
    usuario = await requireAlgunModulo(["despacho-ciudad"], true);
  } catch {
    return { error: "No tienes permiso para esto en Envíos Delivery." };
  }
  if (!esItem(itemId)) return { error: "Fila no válida." };
  const supabase = createServiceClient();
  const { data: fila, error } = await supabase.from("mon_despachos").select("*").eq("item_id", itemId).maybeSingle();
  if (error || !fila) return { error: "Esa fila ya no existe." };
  if (fila.archivado_en) return { error: "Esa fila está archivada." };
  if (fila.clase !== "ciudad") return { error: "Esto es para los repartos de ciudad." };
  if (!puedeVerUnidad(await cargarTiendasPermitidas(), (fila.unidad_id as string | null) ?? null)) return { error: "No tienes acceso a esa tienda." };
  if (!("falta_paquete" in fila)) return { error: FALTA_MIGRACION };
  return { supabase, usuario, fila };
}

async function registrar(supabase: Supabase, itemId: string, usuario: UsuarioActual, texto: string) {
  await supabase.from("despacho_actividad").insert({ item_id: itemId, texto: texto.slice(0, 500), autor_id: usuario.id, autor_nombre: quien(usuario) });
}

const ordenesDe = (fila: Record<string, unknown>) => [...new Set([fila.orden_id as string | null, ...((fila.otras_ordenes as string[] | null) ?? [])].filter(Boolean) as string[])];
const numeroDe = (fila: Record<string, unknown>) => String(fila.numero_pedido ?? fila.nombre ?? "").replace(/^#/, "") || "sin número";
const plata = (n: number) => `$${n.toFixed(2)}`;

/** Ficha C: lo que se le descontaría al delivery si el paquete se perdió (para verlo antes de guardar). */
export async function costoPaqueteFaltante(itemId: string): Promise<{ costo: number; delivery: string } | { error: string }> {
  const r = await filaDeDespacho(itemId);
  if ("error" in r) return r;
  const [costo, delivery] = await Promise.all([costoDePedidos(r.supabase, ordenesDe(r.fila)), deliveryDe(r.supabase, r.fila.courier as string | null)]);
  if (!delivery) return { error: "Ese delivery no está registrado en Control de envíos: regístralo primero." };
  if (costo === null) return { error: "Ese producto no tiene costo en Costos de producto (o el pedido no está unido): avísale a Finanzas." };
  return { costo, delivery: delivery.nombre };
}

/** Ficha C: el paquete que falta lo trae después, o se perdió (se le descuenta el costo en su próximo pago semanal). */
export async function marcarFaltaPaquete(itemId: string, que: "lo_trae" | "perdido"): Promise<{ ok: true; texto: string } | { error: string }> {
  const r = await filaDeDespacho(itemId);
  if ("error" in r) return r;
  const { supabase, usuario, fila } = r;
  if (!["FALLIDO", "POSPUESTO"].includes(String(fila.estado))) return { error: "Solo para paquetes en Fallido o Por devolver a bodega." };
  if (fila.recibido_bodega_en) return { error: "Ese paquete ya está recibido en bodega." };
  if (fila.falta_paquete === "perdido") return { error: "Ese paquete ya está marcado como perdido." };
  const ahora = new Date().toISOString();
  const numero = numeroDe(fila);
  if (que === "lo_trae") {
    const { error } = await supabase.from("mon_despachos").update({ falta_paquete: "lo_trae", falta_en: ahora }).eq("item_id", itemId);
    if (error) return { error: "No se pudo guardar. Vuelve a probar." };
    await registrar(supabase, itemId, usuario, "Falta el paquete: lo trae después");
    for (const p of RUTAS) revalidatePath(p);
    return { ok: true, texto: `#${numero}: lo trae después.` };
  }
  if (que !== "perdido") return { error: "Elige qué pasó." };
  const [costo, delivery] = await Promise.all([costoDePedidos(supabase, ordenesDe(fila)), deliveryDe(supabase, fila.courier as string | null)]);
  if (!delivery) return { error: "Ese delivery no está registrado en Control de envíos: regístralo primero." };
  if (costo === null) return { error: "Ese producto no tiene costo en Costos de producto: avísale a Finanzas antes de marcarlo perdido." };
  const desc = await descontarAlDelivery(supabase, delivery.id, costo, `Paquete perdido #${numero}`);
  if ("error" in desc) return desc;
  const { error } = await supabase
    .from("mon_despachos")
    .update({ falta_paquete: "perdido", falta_costo: costo, falta_en: ahora, motivo_devolver: "Se perdió con el delivery" })
    .eq("item_id", itemId);
  if (error) return { error: `Se anotó el descuento de ${plata(costo)} en su semana del ${desc.semana.slice(8, 10)}/${desc.semana.slice(5, 7)}, pero no se pudo marcar el paquete. Vuelve a probar o quita el descuento en Control de envíos.` };
  // A Mermas por aprobar, sin mover inventario (la unidad ya salió con la ruta). La fila queda en Fallido / Por devolver, sin «Recibido en bodega».
  const merma = await mermaAFinanzas(supabase, usuario, {
    tipo: "perdido",
    lineas: await lineasDePedidos(supabase, ordenesDe(fila)),
    ordenId: ordenesDe(fila)[0] ?? null,
    tiendaTexto: (fila.tienda_texto as string | null) ?? null,
    numero,
    nota: `Paquete perdido con el delivery ${delivery.nombre} (Envíos Delivery). Se le descuenta ${plata(costo)} en su pago semanal: el costo se recupera.`,
  });
  const textoMerma = merma.difs.length ? ` Pasó a Mermas por aprobar (${merma.difs.map((n) => `DIF-${n}`).join(", ")}).` : merma.pendiente ? ` No pasó a Mermas: ${merma.pendiente}.` : "";
  await registrar(supabase, itemId, usuario, `Paquete perdido: se le descuenta ${plata(costo)} (costo del producto) a ${delivery.nombre} en su pago semanal. Queda en Devoluciones para ofrecerle otro envío al cliente.${textoMerma}`);
  await registrarAuditoria({ accion: "despacho_paquete_perdido", entidad: "mon_despachos", entidadId: itemId, detalle: `#${numero} · ${delivery.nombre} · ${plata(costo)}` });
  for (const p of RUTAS) revalidatePath(p);
  revalidatePath("/despacho-ciudad/control");
  return { ok: true, texto: `#${numero} marcado como perdido: se le descuenta ${plata(costo)} a ${delivery.nombre} en su próximo pago.${textoMerma}` };
}

/** El cambio de producto del sistema (y su solicitud) que se reparte en esta fila. */
async function cambioDeFila(supabase: Supabase, itemId: string) {
  const { data: caso } = await supabase.from("mon_postventa").select("item_id").eq("despacho_item_id", itemId).limit(1).maybeSingle();
  if (!caso) return { solicitud: null, cambio: null };
  const { data: cambio } = await supabase
    .from("ven_cambios")
    .select("id, numero, estado, retira, retiro_estado, original_sku_maestro_id, original_cantidad, original_producto, bodega_id")
    .eq("postventa_item_id", caso.item_id as string)
    .neq("estado", "cancelado")
    .order("creado_en", { ascending: false })
    .limit(1)
    .maybeSingle();
  return { solicitud: String(caso.item_id), cambio: (cambio as Record<string, unknown> | null) ?? null };
}

/**
 * Fichas D y E: cómo llegó el producto que trae el delivery de un cambio o retiro (la fila ya está Entregada: el delivery hizo el viaje).
 *  Bueno: vuelve al inventario. Dañado (qué tiene + foto): pasa a Defectuosos, no al disponible. Las dos con el cambio de producto del sistema.
 *  No lo trajo: el cliente no lo quiso entregar o no estaba → atención al cliente, la solicitud sigue abierta; se le quedó al delivery → se espera;
 *  se perdió con el delivery → se le descuenta el costo y el cambio o reembolso del cliente sigue (él sí lo entregó).
 */
export async function recibirProductoReparto(itemId: string, datos: FormData): Promise<{ ok: true; texto: string } | { error: string }> {
  const r = await filaDeDespacho(itemId);
  if ("error" in r) return r;
  const { supabase, usuario, fila } = r;
  const tipo = tipoReparto(fila.forma_pago as string | null);
  if (tipo !== "CAMBIO" && tipo !== "RETIRO") return { error: "Solo para cambios y retiros." };
  if (fila.estado !== "ENTREGADO") return { error: "Primero tiene que estar Entregado (el delivery hizo el viaje)." };
  if (fila.retiro_recibido) return { error: "El producto de este viaje ya se recibió." };
  const d = leerRecibirProducto({ estado: datos.get("estado"), motivo: datos.get("motivo"), nota: datos.get("nota") });
  if ("error" in d) return d;
  const foto = datos.get("foto");
  const hayFoto = foto instanceof File && foto.size > 0;
  if (d.estado === "danado" && !hayFoto) return { error: "Agrega la foto de cómo llegó." };
  let fotos: string[] = [];
  if (hayFoto) {
    const ext = TIPOS[(foto as File).type];
    if (!ext) return { error: "La foto tiene que ser JPG, PNG, WEBP o HEIC." };
    if ((foto as File).size > 10 * 1024 * 1024) return { error: "La foto pasa de 10 MB." };
    const ruta = `${itemId}/retiro-${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from(BUCKET).upload(ruta, foto as File, { contentType: (foto as File).type, upsert: false });
    if (error) return { error: "No se pudo subir la foto. Vuelve a probar." };
    fotos = [`storage:${ruta}`];
  }
  const numero = numeroDe(fila);
  const { solicitud, cambio } = await cambioDeFila(supabase, itemId);
  const autor = { id: usuario.id, nombre: quien(usuario) };
  const ahora = new Date().toISOString();
  const nota = d.nota ? ` · ${d.nota}` : "";
  let texto: string;
  let aviso = "";
  let costo: number | null = null;
  let recibido: "bueno" | "danado" | "no_vino" | null = d.estado;
  const conRetiro = !!cambio && !!cambio.retira && !cambio.retiro_estado;

  if (d.estado === "bueno" || d.estado === "danado") {
    if (conRetiro) {
      const rr = await recibirRetiroCambio(String(cambio!.id), d.estado);
      if ("error" in rr) return { error: `No se pudo registrar en el cambio ${cambio!.numero}: ${rr.error}` };
      aviso = rr.texto ? ` ${rr.texto}` : "";
      // Dañado: además de Defectuosos, a Mermas por aprobar (como «Pasar a Finanzas»; no se manda dos veces).
      if (d.estado === "danado" && cambio!.original_sku_maestro_id) {
        const m = await mermaAFinanzas(supabase, usuario, {
          tipo: "danado",
          lineas: [{ skuId: String(cambio!.original_sku_maestro_id), cantidad: Math.round(Number(cambio!.original_cantidad ?? 1)) }],
          ordenId: ordenesDe(fila)[0] ?? null,
          tiendaTexto: (fila.tienda_texto as string | null) ?? null,
          numero,
          nota: `Retiro del cambio ${cambio!.numero} llegó dañado: ${d.motivo}${d.nota ? `. ${d.nota}` : ""} (Envíos Delivery).`,
          bodegaId: (cambio!.bodega_id as string | null) ?? null,
        });
        aviso += m.difs.length ? ` Pasó a Mermas por aprobar (${m.difs.map((n) => `DIF-${n}`).join(", ")}).` : m.pendiente ? ` No pasó a Mermas: ${m.pendiente}.` : "";
      }
    } else aviso = " No se movió el inventario: este viaje no tiene un cambio de producto del sistema. Ingrésalo desde Inventario.";
    texto = d.estado === "bueno" ? "Producto recibido: llegó bueno" : `Producto recibido: llegó dañado (${d.motivo})`;
  } else {
    const responde = respondeNoLoTrajo(d.motivo);
    texto = `No trajo el producto: ${textoNoLoTrajo(d.motivo)}`;
    if (responde === "espera") recibido = null;
    if (responde === "delivery") {
      const delivery = await deliveryDe(supabase, fila.courier as string | null);
      if (!delivery) return { error: "Ese delivery no está registrado en Control de envíos: regístralo primero." };
      costo = cambio?.original_sku_maestro_id
        ? await costoDeLineas(supabase, [{ skuId: String(cambio.original_sku_maestro_id), cantidad: Math.round(Number(cambio.original_cantidad ?? 1)) }])
        : await costoDePedidos(supabase, ordenesDe(fila));
      if (costo === null) return { error: "Ese producto no tiene costo en Costos de producto: avísale a Finanzas antes de guardarlo." };
      const desc = await descontarAlDelivery(supabase, delivery.id, costo, `Producto de cambio perdido #${numero}`);
      if ("error" in desc) return desc;
      if (conRetiro) await recibirRetiroCambio(String(cambio!.id), "no_vino");
      const m = await mermaAFinanzas(supabase, usuario, {
        tipo: "perdido",
        lineas: cambio?.original_sku_maestro_id ? [{ skuId: String(cambio.original_sku_maestro_id), cantidad: Math.round(Number(cambio.original_cantidad ?? 1)) }] : await lineasDePedidos(supabase, ordenesDe(fila)),
        ordenId: ordenesDe(fila)[0] ?? null,
        tiendaTexto: (fila.tienda_texto as string | null) ?? null,
        numero,
        nota: `Producto de cambio perdido con el delivery ${delivery.nombre} (Envíos Delivery). Se le descuenta ${plata(costo)} en su pago semanal: el costo se recupera.`,
      });
      texto += `: se le descuenta ${plata(costo)} a ${delivery.nombre} en su pago semanal; el cambio o reembolso del cliente sigue`;
      aviso += m.difs.length ? ` Pasó a Mermas por aprobar (${m.difs.map((n) => `DIF-${n}`).join(", ")}).` : m.pendiente ? ` No pasó a Mermas: ${m.pendiente}.` : "";
    }
    if (responde === "cliente") texto += ". Va a atención al cliente: la solicitud sigue abierta";
    if (responde === "espera") texto += ". Se espera a que lo traiga";
  }

  const { error } = await supabase
    .from("mon_despachos")
    .update({
      retiro_recibido: recibido,
      retiro_motivo: d.estado === "danado" ? d.motivo : d.estado === "no_vino" ? d.motivo : null,
      retiro_fotos: fotos.length ? fotos : null,
      retiro_costo: costo,
      retiro_en: ahora,
      ...(fotos.length ? { comprobantes: [...((fila.comprobantes as string[] | null) ?? []), ...fotos].slice(-10) } : {}),
    })
    .eq("item_id", itemId);
  if (error) return { error: "No se pudo guardar. Vuelve a probar." };
  await registrar(supabase, itemId, usuario, `${texto}${nota}`);
  if (solicitud) await registrarCaso(supabase, solicitud, autor, `Envíos Delivery: ${texto}${nota}`);
  await registrarAuditoria({ accion: "despacho_recibir_producto", entidad: "mon_despachos", entidadId: itemId, detalle: `#${numero} · ${texto}`.slice(0, 500) });
  for (const p of RUTAS) revalidatePath(p);
  return { ok: true, texto: `${texto}.${aviso}` };
}
