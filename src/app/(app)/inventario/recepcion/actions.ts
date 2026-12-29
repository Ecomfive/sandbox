"use server";

import { revalidatePath } from "next/cache";
import { hoyPanama } from "@/lib/af4/fecha";
import { registrarAuditoria } from "@/lib/auditoria";
import { requireModuloEscritura } from "@/lib/auth";
import { activarProductosAlRecibir } from "@/lib/compras/activar-al-recibir";
import { destinatariosDe } from "@/lib/compras/llegadas-servidor";
import { alcanceInventario, SOLO_A_CARGO } from "@/lib/permisos/inventario";
import { puedeVerBodega, puedeVerPaisId } from "@/lib/seguridad/pais-acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { MOTIVO_CORTO, esMotivo, motivosPara, numeroDiferencia, pideFoto, type Motivo } from "@/lib/wms/diferencias";
import { faltaTabla, revisarPruebas, type Prueba } from "@/lib/wms/diferencias-servidor";
import { reglaDeRecepcion, revisarRecepcion } from "@/lib/wms/recepcion";
import { avisoDeCorreccion, revisarCorreccion } from "@/lib/wms/recepcion-correccion";

const ES_ID = /^[0-9a-fA-F-]{8,64}$/;

interface Detalle {
  motivo: Motivo | null;
  danadas: number;
  pruebas: unknown;
}

/** Lo que la pantalla anota de cada línea además de la cantidad: el motivo de la diferencia, cuántas llegaron dañadas y sus fotos. */
function leerDetalles(v: unknown): Map<string, Detalle> {
  const salida = new Map<string, Detalle>();
  if (!Array.isArray(v)) return salida;
  for (const x of v.slice(0, 500)) {
    const o = (x ?? {}) as Record<string, unknown>;
    if (typeof o.item !== "string" || !ES_ID.test(o.item)) continue;
    const danadas = Number(o.danadas ?? 0);
    salida.set(o.item, { motivo: esMotivo(o.motivo) ? o.motivo : null, danadas: Number.isInteger(danadas) && danadas > 0 ? danadas : 0, pruebas: o.pruebas });
  }
  return salida;
}

/**
 * Recibe productos de una compra: cuenta contra lo pedido y entra al inventario en un solo paso (`wms_recibir_compra`, migración 0241). Devuelve el error como valor.
 * Desde el 16 dic 2026 (regla de costeo; migración 1035), lo que no cuadra lleva su motivo (lote parcial, faltante, unidades de más o producto cambiado) y lo que llega dañado se
 * cuenta aparte: queda en `wms_diferencias` y lo dañado pasa solo a Defectuosos. La foto es obligatoria con dañadas y con 50 faltantes o más. Aquí no se ve ningún costo.
 */
export async function recibirCompra(compraId: string, bodegaId: string, items: unknown, detalles?: unknown): Promise<{ error?: string; lineas?: number; unidades?: number; faltan?: number; aviso?: string }> {
  const usuario = await requireModuloEscritura("inventario");
  // La mercancía nueva entra por aquí: la recibe la persona a cargo del inventario o un administrador (26 nov 2026).
  if (alcanceInventario(usuario) !== "total") return { error: SOLO_A_CARGO };
  if (!ES_ID.test(compraId)) return { error: "Compra no válida." };
  if (!ES_ID.test(bodegaId)) return { error: "Elige la bodega." };
  const revisado = revisarRecepcion(items);
  if ("error" in revisado) return { error: revisado.error };
  const supabase = createServiceClient();
  if (!(await puedeVerBodega(supabase, usuario.paisesPermitidos, bodegaId))) return { error: "No tienes acceso al país de esa bodega." };

  // Lo pedido de cada línea, para saber qué no cuadra y exigir su motivo y su foto antes de recibir nada.
  const det = leerDetalles(detalles);
  const { data: lineas, error: eLineas } = await supabase.from("wms_compra_items").select("id, sku_maestro_id, cantidad_pedida, skus_maestros(codigo, nombre)").eq("compra_id", compraId).in("id", revisado.items.map((i) => i.item));
  if (eLineas) return { error: "No se pudo leer la compra." };
  const lineaDe = new Map((lineas ?? []).map((l) => [l.id as string, l]));
  const porAnotar: { item: string; skuId: string; producto: string; motivo: Motivo; unidades: number; nota: string | null; pruebas: Prueba[] }[] = [];
  for (const i of revisado.items) {
    const l = lineaDe.get(i.item);
    if (!l) return { error: "Un producto no es de esta compra." };
    const s = (Array.isArray(l.skus_maestros) ? l.skus_maestros[0] : l.skus_maestros) as { codigo: string; nombre: string } | null;
    const codigo = s?.codigo ?? "el producto";
    const d = det.get(i.item) ?? { motivo: null, danadas: 0, pruebas: [] };
    const diferencia = i.cantidad - Number(l.cantidad_pedida);
    if (d.danadas > i.cantidad) return { error: `En ${codigo} hay más dañadas que las que llegaron. «Llegaron» cuenta todas, también las dañadas.` };
    const motivo = diferencia !== 0 ? d.motivo : null;
    if (diferencia !== 0 && (!motivo || !motivosPara(diferencia).includes(motivo))) return { error: `Elige por qué no cuadra ${codigo}: ${motivosPara(diferencia).map((m) => MOTIVO_CORTO[m].toLowerCase()).join(", ")}.` };
    if (motivo === "cambiado" && !i.nota) return { error: `En ${codigo}, escribe en la nota qué llegó en su lugar.` };
    const pruebas = motivo || d.danadas > 0 ? await revisarPruebas(supabase, d.pruebas, usuario.id) : [];
    if (pideFoto({ motivo, diferencia, danadas: d.danadas }) && pruebas.length === 0) return { error: `Falta la foto de ${codigo}: es obligatoria cuando llega algo dañado y cuando faltan 50 unidades o más.` };
    const producto = `${codigo} · ${s?.nombre ?? ""}`.slice(0, 300);
    const notaEscrita = i.nota ?? null;
    if (d.danadas > 0) porAnotar.push({ item: i.item, skuId: l.sku_maestro_id as string, producto, motivo: "danado", unidades: d.danadas, nota: notaEscrita, pruebas });
    if (motivo) {
      porAnotar.push({ item: i.item, skuId: l.sku_maestro_id as string, producto, motivo, unidades: Math.abs(diferencia), nota: i.nota ?? null, pruebas });
      // La nota de la línea de la compra lleva el motivo, como pide la base cuando la cantidad no es la pedida.
      i.nota = [MOTIVO_CORTO[motivo], i.nota].filter(Boolean).join(": ");
    }
  }

  // Los productos Inactivos, Descontinuados o en Test pasan a Activo ANTES de recibir (29 dic 2026): un producto en Test rechaza los movimientos de inventario.
  const nuevos = await activarProductosAlRecibir(supabase, [compraId], { itemIds: revisado.items.filter((i) => i.cantidad > 0).map((i) => i.item), donde: "al recibir en inventario" });
  const { data, error } = await supabase.rpc("wms_recibir_compra", { p_compra: compraId, p_bodega: bodegaId, p_items: revisado.items, p_usuario: usuario.id });
  if (error) {
    if (error.code === "PGRST202" || /wms_recibir_compra/.test(error.message)) return { error: "Falta correr la migración 0241 en la base." };
    return { error: error.message.length < 200 ? error.message : "No se pudo recibir la compra." };
  }
  const r = (data ?? {}) as { lineas?: number; unidades?: number; faltan?: number };
  const { data: compra } = await supabase.from("wms_compras").select("codigo, pais_id").eq("id", compraId).maybeSingle();

  // La compra ya entró al inventario. Lo que no cuadró queda anotado aparte y lo dañado pasa a Defectuosos.
  const avisos: string[] = [];
  if (porAnotar.length) {
    const quien = usuario.nombre || usuario.email;
    const { data: creadas, error: eDif } = await supabase
      .from("wms_diferencias")
      .insert(
        porAnotar.map((p) => ({
          pais_id: compra?.pais_id ?? null,
          origen: "recepcion",
          motivo: p.motivo,
          tienda: "ECOMFIVE",
          sku_maestro_id: p.skuId,
          producto: p.producto,
          unidades: p.unidades,
          descripcion: p.nota,
          pruebas: p.pruebas,
          compra_id: compraId,
          compra_item_id: p.item,
          compra_codigo: compra?.codigo ?? null,
          bodega_id: bodegaId,
          creado_por: usuario.id,
          creado_por_nombre: quien,
        })),
      )
      .select("id, numero, motivo, sku_maestro_id, unidades");
    if (eDif) avisos.push(faltaTabla(eDif) ? "Lo recibido se guardó, pero el motivo y las fotos no quedaron registrados: falta correr la migración 1035." : "Lo recibido se guardó, pero no se pudo anotar el motivo de la diferencia: avisa a administración.");
    for (const c of creadas ?? []) {
      if (c.motivo !== "danado") continue;
      const { error: eDan } = await supabase.rpc("wms_marcar_danado", {
        p_sku: c.sku_maestro_id,
        p_bodega: bodegaId,
        p_accion: "marcar",
        p_cantidad: c.unidades,
        p_motivo: `Llegaron dañadas · ${compra?.codigo ?? "compra"} · ${numeroDiferencia(Number(c.numero))}`,
        p_usuario: usuario.id,
      });
      if (eDan) avisos.push(`${c.unidades} dañadas quedaron registradas, pero no se pudieron pasar a Defectuosos en el inventario: márcalas desde la ficha del producto.`);
      else {
        // Ya tienen su registro: en Defectuosos salen como enviadas a Finanzas (1072).
        await supabase.rpc("wms_danado_registrado", { p_sku: c.sku_maestro_id, p_bodega: bodegaId, p_unidades: c.unidades });
        await supabase.from("wms_diferencias").update({ en_danado: c.unidades }).eq("id", c.id);
      }
    }
  }
  await registrarAuditoria({
    accion: "recepcion_compra",
    entidad: "wms_compras",
    entidadId: compraId,
    detalle: `${compra?.codigo ?? "Compra"}: ${r.lineas ?? 0} productos, ${r.unidades ?? 0} u. recibidas${r.faltan ? `, faltaron ${r.faltan} u.` : ""}`,
  });
  if (nuevos.activados.length) {
    revalidatePath("/producto");
    if (nuevos.filtro) revalidatePath("/filtro-productos");
  }
  revalidatePath("/inventario");
  revalidatePath("/inventario/recepcion");
  revalidatePath("/compras", "layout");
  revalidatePath("/inventario/defectuosos");
  revalidatePath("/costos-mercancia/mermas");
  return { lineas: r.lineas ?? 0, unidades: r.unidades ?? 0, faltan: r.faltan ?? 0, ...(avisos.length ? { aviso: avisos.join(" ") } : {}) };
}

const YA_CONTADA = "Ya estaba en el inventario: no se sumó";

/**
 * Marca productos de una compra como recibidos **sin sumarlos** al inventario, porque ya se habían contado a mano (26 nov 2026: al empezar la recepción en Panamá había compras en puerto
 * ya cargadas con un levantamiento; recibirlas las contaría dos veces). Anota la cantidad escrita y lo deja en la Actividad. Devuelve el error como valor.
 */
export async function marcarYaContadas(compraId: string, items: unknown): Promise<{ error?: string; lineas?: number }> {
  const usuario = await requireModuloEscritura("inventario");
  if (alcanceInventario(usuario) !== "total") return { error: SOLO_A_CARGO };
  if (!ES_ID.test(compraId)) return { error: "Compra no válida." };
  const revisado = revisarRecepcion(items);
  if ("error" in revisado) return { error: revisado.error };
  const supabase = createServiceClient();
  const { data: compra } = await supabase.from("wms_compras").select("codigo, pais_id, etapa, anulada_en, paises(codigo)").eq("id", compraId).maybeSingle();
  if (!compra) return { error: "La compra no existe." };
  if (!(await puedeVerPaisId(supabase, usuario.paisesPermitidos, compra.pais_id as string | null))) return { error: "No tienes acceso al país de esa compra." };
  const p = compra.paises as { codigo: string } | { codigo: string }[] | null;
  if (!reglaDeRecepcion((Array.isArray(p) ? p[0] : p)?.codigo)?.admiteYaContadas) return { error: "Esto no aplica en el país de esa compra." };
  if (compra.anulada_en || compra.etapa === "descartado") return { error: "Esa compra está anulada o descartada." };

  const { data: lineas, error: eLineas } = await supabase.from("wms_compra_items").select("id, notas").eq("compra_id", compraId).in("id", revisado.items.map((i) => i.item)).is("cantidad_recibida", null);
  if (eLineas) return { error: "No se pudo leer la compra." };
  const pendientes = new Map((lineas ?? []).map((l) => [l.id as string, (l.notas as string | null) ?? ""]));
  let hechas = 0;
  let unidades = 0;
  for (const i of revisado.items) {
    if (!pendientes.has(i.item)) continue;
    // Solo si sigue sin recibir: dos clics no la marcan dos veces.
    const { data, error } = await supabase
      .from("wms_compra_items")
      .update({ cantidad_recibida: i.cantidad, fecha_recepcion: hoyPanama(), notas: [pendientes.get(i.item), YA_CONTADA, i.nota].filter(Boolean).join(" · "), actualizado_en: new Date().toISOString() })
      .eq("id", i.item)
      .eq("compra_id", compraId)
      .is("cantidad_recibida", null)
      .select("id");
    if (error) break;
    if (data?.length) {
      hechas++;
      unidades += i.cantidad;
    }
  }
  if (!hechas) return { error: "No se marcó nada: esos productos ya estaban recibidos o no se pudo guardar." };
  await registrarAuditoria({
    accion: "recepcion_ya_contada",
    entidad: "wms_compras",
    entidadId: compraId,
    detalle: `${compra.codigo ?? "Compra"}: ${hechas} productos (${unidades} u.) marcados como recibidos sin sumar al inventario, porque ya estaban contados`,
  });
  revalidatePath("/inventario/recepcion");
  revalidatePath("/compras", "layout");
  return { lineas: hechas };
}

const uno = <T,>(r: T | T[] | null | undefined): T | null => (Array.isArray(r) ? (r[0] ?? null) : (r ?? null));

interface DiferenciaViva {
  id: string;
  numero: number;
  motivo: string;
  unidades: number;
  pruebas: unknown;
  reclamo_resultado: string | null;
  merma_aprobada_en: string | null;
  movimiento_id: string | null;
  cobrado_en: string | null;
}

/**
 * Corrige lo recibido de un producto (22 dic 2026, pedido de Dinora vía Jhokser; migración 1073): si al recibir se escribió mal cuánto llegó, la persona a cargo del inventario lo cambia desde
 * Recepción › Recibidas. `wms_corregir_recepcion` ajusta el inventario de la bodega donde entró por la diferencia, cambia la cantidad recibida de la línea y guarda la corrección con su motivo. Después:
 *  - lo que se había anotado de esa línea en Mermas y reclamos (faltante, lote parcial, de más, cambiado) se anula y, si lo nuevo sigue sin cuadrar con lo pedido, se anota de nuevo con su motivo; si
 *    Administración ya lo trabajó, no se corrige hasta que lo devuelvan; las dañadas no se tocan (no se puede dejar «Llegaron» por debajo de ellas);
 *  - le llega un aviso, que sale en pantalla y pone el menú en rojo, a quienes estén marcados en Configuración › «Avisos de Compras» (de entrada María José y Francis).
 * Devuelve el error como valor.
 */
export async function corregirRecepcion(
  itemId: string,
  cantidad: unknown,
  motivo: unknown,
  detalle?: { motivoDif?: unknown; nota?: unknown },
): Promise<{ error?: string; aviso?: string; antes?: number; despues?: number; avisados?: number }> {
  const usuario = await requireModuloEscritura("inventario");
  if (alcanceInventario(usuario) !== "total") return { error: SOLO_A_CARGO };
  if (typeof itemId !== "string" || !ES_ID.test(itemId)) return { error: "Producto no válido." };
  const supabase = createServiceClient();

  const { data: linea, error: eLinea } = await supabase.from("wms_compra_items").select("id, compra_id, sku_maestro_id, cantidad_pedida, cantidad_recibida, bodega_id, wms_compras(codigo, pais_id)").eq("id", itemId).maybeSingle();
  if (eLinea) return { error: "No se pudo leer el producto." };
  if (!linea) return { error: "Ese producto no existe." };
  if (linea.cantidad_recibida === null) return { error: "Ese producto todavía no se recibió." };
  const compra = uno(linea.wms_compras as { codigo: string | null; pais_id: string | null } | { codigo: string | null; pais_id: string | null }[] | null);
  if (!(await puedeVerPaisId(supabase, usuario.paisesPermitidos, compra?.pais_id ?? null))) return { error: "No tienes acceso al país de esa compra." };
  const bodegaId = (linea.bodega_id as string | null) ?? null;
  if (bodegaId && !(await puedeVerBodega(supabase, usuario.paisesPermitidos, bodegaId))) return { error: "No tienes acceso al país de esa bodega." };

  // Lo anotado de esa línea en Mermas y reclamos al recibirla (una línea «ya contada», sin bodega, no anotó nada).
  let vivas: DiferenciaViva[] = [];
  if (bodegaId) {
    const { data, error } = await supabase
      .from("wms_diferencias")
      .select("id, numero, motivo, unidades, pruebas, reclamo_resultado, merma_aprobada_en, movimiento_id, cobrado_en")
      .eq("compra_item_id", itemId)
      .eq("origen", "recepcion")
      .is("anulado_en", null);
    if (error && !faltaTabla(error)) return { error: "No se pudo leer lo que se anotó de ese producto al recibirlo." };
    vivas = (data ?? []) as DiferenciaViva[];
  }
  const danadas = vivas.filter((d) => d.motivo === "danado").reduce((t, d) => t + Number(d.unidades), 0);
  const deConteo = vivas.filter((d) => d.motivo !== "danado");
  const trabajada = deConteo.find((d) => d.reclamo_resultado || d.merma_aprobada_en || d.movimiento_id || d.cobrado_en);
  if (trabajada) return { error: `Administración ya trabajó lo anotado de este producto (${numeroDiferencia(Number(trabajada.numero))} en Mermas y reclamos): pídeles que lo devuelvan antes de corregir lo recibido.` };

  const revisado = revisarCorreccion({ pedida: Number(linea.cantidad_pedida), recibida: Number(linea.cantidad_recibida), nueva: cantidad, danadas, motivo, motivoDif: detalle?.motivoDif, nota: detalle?.nota, exigirMotivoDif: bodegaId !== null });
  if ("error" in revisado) return { error: revisado.error };

  const quien = usuario.nombre || usuario.email;
  const { data, error } = await supabase.rpc("wms_corregir_recepcion", { p_item: itemId, p_cantidad: revisado.cantidad, p_motivo: revisado.motivo, p_usuario: usuario.id, p_usuario_nombre: quien });
  if (error) {
    if (error.code === "PGRST202" || error.code === "42P01" || /wms_corregir_recepcion|wms_recepcion_correcciones/.test(error.message)) return { error: "Falta correr la migración 1073 en la base." };
    return { error: error.message.length < 200 ? error.message : "No se pudo corregir lo recibido." };
  }
  const r = (data ?? {}) as { compra_id: string; compra_codigo: string | null; sku: string; producto: string; bodega_id: string | null; pedida: number; antes: number; despues: number; sin_inventario: boolean };

  // El ajuste ya se hizo: lo anotado en Mermas y reclamos se pone al día. Un fallo aquí no lo deshace, se avisa.
  const avisos: string[] = [];
  if (bodegaId) {
    if (deConteo.length) {
      const { error: eAnular } = await supabase
        .from("wms_diferencias")
        .update({ anulado_en: new Date().toISOString(), anulado_por_nombre: quien })
        .in("id", deConteo.map((d) => d.id))
        .is("anulado_en", null)
        .is("merma_aprobada_en", null)
        .is("reclamo_resultado", null)
        .is("cobrado_en", null);
      if (eAnular) avisos.push("Se corrigió lo recibido, pero no se pudo anular lo que se había anotado en Mermas y reclamos: avisa a administración.");
    }
    if (revisado.motivoDif) {
      const pruebas = deConteo.find((d) => Array.isArray(d.pruebas) && d.pruebas.length > 0)?.pruebas ?? [];
      const { error: eNueva } = await supabase.from("wms_diferencias").insert({
        pais_id: compra?.pais_id ?? null,
        origen: "recepcion",
        motivo: revisado.motivoDif,
        tienda: "ECOMFIVE",
        sku_maestro_id: r.sku,
        producto: r.producto,
        unidades: Math.abs(revisado.diferencia),
        descripcion: (revisado.nota ?? `Corregido al revisar la recepción: ${revisado.motivo}`).slice(0, 600),
        pruebas,
        compra_id: r.compra_id,
        compra_item_id: itemId,
        compra_codigo: r.compra_codigo,
        bodega_id: bodegaId,
        creado_por: usuario.id,
        creado_por_nombre: quien,
      });
      if (eNueva) avisos.push("Se corrigió lo recibido, pero no se pudo anotar la nueva diferencia en Mermas y reclamos: avisa a administración.");
    }
  }

  // El aviso, para que lo vean: «Para ti», tarjeta en pantalla y el menú en rojo (tipo «llegada»; `esAvisoDeCorreccion`). No le llega a quien hizo la corrección.
  let avisados = 0;
  try {
    const { data: bodega } = bodegaId ? await supabase.from("wms_bodegas").select("nombre").eq("id", bodegaId).maybeSingle() : { data: null };
    const aviso = avisoDeCorreccion({ quien, compra: r.compra_codigo ?? "Compra", producto: r.producto, antes: r.antes, despues: r.despues, bodega: (bodega?.nombre as string | undefined) ?? null, motivo: revisado.motivo, sinInventario: r.sin_inventario });
    const personas = (await destinatariosDe(supabase, "recepcion_corregida")).filter((id) => id !== usuario.id);
    if (personas.length > 0) {
      const href = `/inventario/recepcion?ver=recibidas&buscar=${encodeURIComponent(r.compra_codigo ?? "")}`;
      const { error: eAviso } = await supabase.from("notificaciones_usuario").insert(personas.map((usuario_id) => ({ usuario_id, tipo: "llegada", titulo: aviso.titulo, texto: aviso.texto, href, autor_id: usuario.id, autor_nombre: quien })));
      if (eAviso) avisos.push("Se corrigió lo recibido, pero el aviso no salió: avísale a María José y a Francis.");
      else avisados = personas.length;
    }
  } catch {
    avisos.push("Se corrigió lo recibido, pero el aviso no salió: avísale a María José y a Francis.");
  }

  await registrarAuditoria({
    accion: "corregir_recepcion",
    entidad: "wms_compras",
    entidadId: r.compra_id,
    detalle: `${r.compra_codigo ?? "Compra"} · ${r.producto}: recibido de ${r.antes} a ${r.despues} u. · ${revisado.motivo}${r.sin_inventario ? " · sin tocar el inventario (ya estaba contado)" : ""}`.slice(0, 500),
  });
  revalidatePath("/inventario");
  revalidatePath("/inventario/recepcion");
  revalidatePath("/compras", "layout");
  revalidatePath("/inventario/defectuosos");
  revalidatePath("/costos-mercancia/mermas");
  return { antes: r.antes, despues: r.despues, avisados, ...(avisos.length ? { aviso: avisos.join(" ") } : {}) };
}
