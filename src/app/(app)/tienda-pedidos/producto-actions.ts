"use server";

import { registrarAuditoria } from "@/lib/auditoria";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { limitar } from "@/lib/seguridad/limite";
import { DEMASIADAS_ACCIONES, LIMITES, claveLimite } from "@/lib/seguridad/limite-reglas";
import { createServiceClient } from "@/lib/supabase/server";
import { conRespuestaDelEquipo, limpiarPregunta, type FichaProducto } from "@/lib/tienda/ficha-producto";
import { SIN_MIGRACION_FICHA, generarFicha, investigarPregunta, leerFichas, preguntarProducto, productosDeLaOrden, type FichaGuardada, type ProductoDeOrden } from "@/lib/tienda/ficha-producto-datos";

// «Sobre el producto» en la ficha del pedido (1 dic 2026, pedido de Jhokser): lo que la IA arma del producto con lo que dicen las tiendas, para que las asesoras contesten rápido.
// Ver: quien abre Pedidos o Confirmación de tienda; preparar, preguntar, responder y confirmar: quien los edita. Todo se revisa contra el pedido (sus tiendas, su país) y contra
// los productos que lleva: nadie arma ni responde la ficha de un producto que el pedido no tiene. Las reglas de la ficha están en `src/lib/tienda/ficha-producto.ts`.

const MODULOS = ["tienda-pedidos", "tienda-confirmacion"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ProductoConFicha extends ProductoDeOrden {
  ficha: FichaGuardada | null;
}

type Contexto = { ok: true; usuario: { id: string; nombre: string | null; email: string }; paisNombre: string; productos: ProductoDeOrden[] } | { error: string };

/** El pedido y sus productos, con los controles de siempre (módulo de lectura o escritura, sus tiendas y su país). */
async function contexto(ordenId: string, escritura: boolean): Promise<Contexto> {
  if (!UUID.test(String(ordenId ?? ""))) return { error: "Pedido no válido." };
  let acceso = await exigirAcceso({ modulo: MODULOS[0], escritura, registros: { tabla: "ven_ordenes", ids: [ordenId] } });
  if (acceso.error) acceso = await exigirAcceso({ modulo: MODULOS[1], escritura, registros: { tabla: "ven_ordenes", ids: [ordenId] } });
  if (!acceso.usuario) return { error: acceso.error ?? "No hay sesión activa." };
  const supabase = createServiceClient();
  const { data: o } = await supabase.from("ven_ordenes").select("id, fin_unidades(pais_id, clase)").eq("id", ordenId).maybeSingle();
  const unidad = (o ? (Array.isArray(o.fin_unidades) ? o.fin_unidades[0] : o.fin_unidades) : null) as { pais_id: string; clase: string } | null;
  if (!o || !unidad || unidad.clase !== "tienda") return { error: "No se encontró el pedido." };
  const u = acceso.usuario;
  if (u.paisesPermitidos !== null) {
    const { puedeVerPaisId } = await import("@/lib/seguridad/pais-acceso");
    if (!(await puedeVerPaisId(supabase, u.paisesPermitidos, unidad.pais_id))) return { error: "No se encontró el pedido." };
  }
  const { data: pais } = await supabase.from("paises").select("nombre").eq("id", unidad.pais_id).maybeSingle();
  return { ok: true, usuario: { id: u.id, nombre: u.nombre, email: u.email }, paisNombre: String(pais?.nombre ?? "Panamá"), productos: await productosDeLaOrden(supabase, ordenId) };
}

/** Los productos del pedido con su ficha (si ya está armada) y las preguntas abiertas. No gasta IA. */
export async function fichasDelPedido(ordenId: string): Promise<{ ok: true; productos: ProductoConFicha[]; sinMigracion: boolean } | { error: string }> {
  const c = await contexto(ordenId, false);
  if ("error" in c) return c;
  const fichas = await leerFichas(createServiceClient(), c.productos.map((p) => p.skuId));
  return { ok: true, sinMigracion: fichas === null, productos: c.productos.map((p) => ({ ...p, ficha: fichas?.get(p.skuId) ?? null })) };
}

/** Arma (o vuelve a armar) la ficha de un producto del pedido con la IA. Cuesta unos centavos: se hace una sola vez por producto, salvo que se pida de nuevo. */
export async function prepararFichaProducto(ordenId: string, skuId: string): Promise<{ ok: true; ficha: FichaGuardada } | { error: string }> {
  const c = await contexto(ordenId, true);
  if ("error" in c) return c;
  if (!c.productos.some((p) => p.skuId === skuId)) return { error: "Ese producto no está en el pedido." };
  if (!(await limitar(claveLimite("ficha-producto-ia", c.usuario.id), LIMITES.fichaProductoIa))) return { error: DEMASIADAS_ACCIONES };
  const r = await generarFicha(createServiceClient(), skuId, c.paisNombre, c.usuario);
  if ("error" in r) return r;
  await registrarAuditoria({ accion: "ficha_producto_ia", entidad: "ven_ordenes", entidadId: ordenId, detalle: `Armó con IA la ficha del producto ${c.productos.find((p) => p.skuId === skuId)?.codigo ?? ""}` });
  return { ok: true, ficha: r.ficha };
}

/** La pregunta de una asesora sobre un producto del pedido: la contesta con la ficha o sugiere una respuesta (sin confirmar) y deja la pregunta abierta. */
export async function preguntarSobreProducto(ordenId: string, skuId: string, preguntaCruda: unknown): Promise<{ ok: true; respuesta: string; origen: "ficha" | "sugerida"; guardada: boolean } | { error: string }> {
  const pregunta = limpiarPregunta(preguntaCruda);
  if (pregunta.length < 3) return { error: "Escribe la pregunta del cliente." };
  const c = await contexto(ordenId, true);
  if ("error" in c) return c;
  const producto = c.productos.find((p) => p.skuId === skuId);
  if (!producto) return { error: "Ese producto no está en el pedido." };
  if (!(await limitar(claveLimite("ficha-producto-ia", c.usuario.id), LIMITES.fichaProductoIa))) return { error: DEMASIADAS_ACCIONES };
  const supabase = createServiceClient();
  const fichas = await leerFichas(supabase, [skuId]);
  if (fichas === null) return { error: SIN_MIGRACION_FICHA };
  const ficha = fichas.get(skuId);
  if (!ficha) return { error: "Todavía no hay ficha de este producto: espera a que se arme." };
  const r = await preguntarProducto(supabase, { skuId, ordenId, pregunta, nombre: producto.nombre, ficha: ficha.ficha }, c.usuario);
  if ("error" in r) return r;
  await registrarAuditoria({ accion: "producto_pregunta", entidad: "ven_ordenes", entidadId: ordenId, detalle: `Preguntó sobre el producto ${producto.codigo}${r.guardada ? " (quedó abierta)" : ""}` });
  return { ok: true, respuesta: r.respuesta, origen: r.origen, guardada: r.guardada };
}

/** El equipo contesta una pregunta abierta: queda en la ficha del producto, para todos. */
export async function responderPreguntaProducto(ordenId: string, preguntaId: string, respuestaCruda: unknown): Promise<{ ok: true } | { error: string }> {
  const respuesta = typeof respuestaCruda === "string" ? respuestaCruda.replace(/\s+/g, " ").trim().slice(0, 700) : "";
  if (respuesta.length < 3) return { error: "Escribe la respuesta." };
  if (!UUID.test(String(preguntaId ?? ""))) return { error: "Pregunta no válida." };
  const c = await contexto(ordenId, true);
  if ("error" in c) return c;
  const supabase = createServiceClient();
  const { data: q } = await supabase.from("producto_preguntas").select("id, sku_maestro_id, pregunta, estado").eq("id", preguntaId).maybeSingle();
  if (!q || q.estado !== "abierta" || !c.productos.some((p) => p.skuId === q.sku_maestro_id)) return { error: "Esa pregunta ya no está abierta." };
  const ahora = new Date().toISOString();
  const quien = (c.usuario.nombre || c.usuario.email).slice(0, 120);
  const { data: hecho, error } = await supabase.from("producto_preguntas").update({ estado: "respondida", respuesta, respondido_por: c.usuario.id, respondido_por_nombre: quien, respondido_en: ahora }).eq("id", preguntaId).eq("estado", "abierta").select("id");
  if (error || !hecho?.length) return { error: "No se pudo guardar la respuesta." };
  const { data: f } = await supabase.from("producto_fichas_ia").select("contenido").eq("sku_maestro_id", q.sku_maestro_id).maybeSingle();
  if (f) {
    const nueva = conRespuestaDelEquipo(f.contenido as FichaProducto, String(q.pregunta), respuesta);
    // Una ficha confirmada deja de estarlo: cambió.
    await supabase.from("producto_fichas_ia").update({ contenido: nueva, confirmada_por: null, confirmada_por_nombre: null, confirmada_en: null, actualizado_en: ahora }).eq("sku_maestro_id", q.sku_maestro_id);
  }
  await registrarAuditoria({ accion: "producto_respuesta", entidad: "ven_ordenes", entidadId: ordenId, detalle: `Respondió una pregunta abierta del producto ${c.productos.find((p) => p.skuId === q.sku_maestro_id)?.codigo ?? ""}` });
  return { ok: true };
}

/**
 * Una pregunta de «Falta confirmar»: la IA la investiga en internet y propone hasta 3 posibles respuestas, con las páginas que consultó. No guarda nada: la persona elige una
 * (o escribe la suya) y se guarda con `guardarRespuestaProducto`.
 */
export async function investigarPreguntaProducto(
  ordenId: string,
  skuId: string,
  preguntaCruda: unknown,
): Promise<{ ok: true; candidatas: { respuesta: string; fuente: string }[]; fuentes: { url: string; titulo: string }[] } | { error: string }> {
  const pregunta = limpiarPregunta(preguntaCruda);
  if (pregunta.length < 3) return { error: "Escribe la pregunta." };
  const c = await contexto(ordenId, true);
  if ("error" in c) return c;
  const producto = c.productos.find((p) => p.skuId === skuId);
  if (!producto) return { error: "Ese producto no está en el pedido." };
  if (!(await limitar(claveLimite("ficha-producto-ia", c.usuario.id), LIMITES.fichaProductoIa))) return { error: DEMASIADAS_ACCIONES };
  const fichas = await leerFichas(createServiceClient(), [skuId]);
  const ficha = fichas?.get(skuId);
  if (!ficha) return { error: "Todavía no hay ficha de este producto." };
  const r = await investigarPregunta({ nombre: producto.nombre, paisNombre: c.paisNombre, resumen: ficha.ficha.resumen, pregunta }, c.usuario);
  if ("error" in r) return r;
  await registrarAuditoria({ accion: "producto_investigar", entidad: "ven_ordenes", entidadId: ordenId, detalle: `Investigó en internet una pregunta del producto ${producto.codigo}` });
  return { ok: true, candidatas: r.candidatas, fuentes: r.fuentes };
}

/**
 * Pone o corrige la respuesta de una pregunta de la ficha (la que averiguó la persona, o una de las que encontró la IA en internet y ella eligió). Queda con su nombre, para todos;
 * una ficha confirmada deja de estarlo, y la pregunta abierta igual, si la había, se da por respondida.
 */
export async function guardarRespuestaProducto(ordenId: string, skuId: string, preguntaCruda: unknown, respuestaCruda: unknown, origenCrudo: unknown): Promise<{ ok: true } | { error: string }> {
  const pregunta = limpiarPregunta(preguntaCruda);
  const respuesta = typeof respuestaCruda === "string" ? respuestaCruda.replace(/\s+/g, " ").trim().slice(0, 700) : "";
  if (pregunta.length < 3) return { error: "Falta la pregunta." };
  if (respuesta.length < 3) return { error: "Escribe la respuesta." };
  const origen = origenCrudo === "internet" ? "internet" : "equipo";
  const c = await contexto(ordenId, true);
  if ("error" in c) return c;
  const producto = c.productos.find((p) => p.skuId === skuId);
  if (!producto) return { error: "Ese producto no está en el pedido." };
  const supabase = createServiceClient();
  const { data: f } = await supabase.from("producto_fichas_ia").select("contenido").eq("sku_maestro_id", skuId).maybeSingle();
  if (!f) return { error: "Todavía no hay ficha de este producto." };
  const ahora = new Date().toISOString();
  const quien = (c.usuario.nombre || c.usuario.email).slice(0, 120);
  const nueva = conRespuestaDelEquipo(f.contenido as FichaProducto, pregunta, respuesta, { origen, por: quien });
  const { error } = await supabase.from("producto_fichas_ia").update({ contenido: nueva, confirmada_por: null, confirmada_por_nombre: null, confirmada_en: null, actualizado_en: ahora }).eq("sku_maestro_id", skuId);
  if (error) return { error: "No se pudo guardar la respuesta." };
  // Si alguien había dejado esa misma pregunta abierta, ya quedó contestada.
  const { data: abiertas } = await supabase.from("producto_preguntas").select("id, pregunta").eq("sku_maestro_id", skuId).eq("estado", "abierta");
  const iguales = (abiertas ?? []).filter((a) => String(a.pregunta).trim().toLowerCase() === pregunta.toLowerCase()).map((a) => a.id as string);
  if (iguales.length) await supabase.from("producto_preguntas").update({ estado: "respondida", respuesta, respondido_por: c.usuario.id, respondido_por_nombre: quien, respondido_en: ahora }).in("id", iguales);
  await registrarAuditoria({ accion: "producto_respuesta", entidad: "ven_ordenes", entidadId: ordenId, detalle: `${origen === "internet" ? "Eligió una respuesta investigada" : "Puso o corrigió una respuesta"} en la ficha del producto ${producto.codigo}` });
  return { ok: true };
}

/** Una pregunta abierta que no hace falta responder (la hizo por error o ya no aplica). */
export async function descartarPreguntaProducto(ordenId: string, preguntaId: string): Promise<{ ok: true } | { error: string }> {
  if (!UUID.test(String(preguntaId ?? ""))) return { error: "Pregunta no válida." };
  const c = await contexto(ordenId, true);
  if ("error" in c) return c;
  const supabase = createServiceClient();
  const { data: q } = await supabase.from("producto_preguntas").select("id, sku_maestro_id, estado").eq("id", preguntaId).maybeSingle();
  if (!q || q.estado !== "abierta" || !c.productos.some((p) => p.skuId === q.sku_maestro_id)) return { error: "Esa pregunta ya no está abierta." };
  const { error } = await supabase.from("producto_preguntas").update({ estado: "descartada", respondido_por: c.usuario.id, respondido_por_nombre: (c.usuario.nombre || c.usuario.email).slice(0, 120), respondido_en: new Date().toISOString() }).eq("id", preguntaId).eq("estado", "abierta");
  return error ? { error: "No se pudo descartar la pregunta." } : { ok: true };
}

/** Alguien del equipo revisó la ficha y está bien: queda la marca con su nombre. */
export async function confirmarFichaProducto(ordenId: string, skuId: string): Promise<{ ok: true } | { error: string }> {
  const c = await contexto(ordenId, true);
  if ("error" in c) return c;
  if (!c.productos.some((p) => p.skuId === skuId)) return { error: "Ese producto no está en el pedido." };
  const ahora = new Date().toISOString();
  const { data, error } = await createServiceClient()
    .from("producto_fichas_ia")
    .update({ confirmada_por: c.usuario.id, confirmada_por_nombre: (c.usuario.nombre || c.usuario.email).slice(0, 120), confirmada_en: ahora, actualizado_en: ahora })
    .eq("sku_maestro_id", skuId)
    .select("sku_maestro_id");
  if (error || !data?.length) return { error: "No hay ficha que confirmar." };
  await registrarAuditoria({ accion: "ficha_producto_confirmar", entidad: "ven_ordenes", entidadId: ordenId, detalle: `Confirmó la ficha del producto ${c.productos.find((p) => p.skuId === skuId)?.codigo ?? ""}` });
  return { ok: true };
}
