"use server";

import { revalidatePath } from "next/cache";
import { revisarCorreccionStock } from "@/lib/wms/correccion-stock";
import { motivoDeBaja, planDeBajaEnBodega, totalDeBaja, type LoteDeBaja, type OperacionDeBaja } from "@/lib/wms/baja-total";
import { createServiceClient } from "@/lib/supabase/server";
import { alcanceInventario, bloqueoDeBodega, estaACargoDelInventario, revisarDevolucion, revisarLimite, SOLO_A_CARGO } from "@/lib/permisos/inventario";
import { autorizadaParaSalidaManual } from "@/lib/permisos/salida-manual";
import { comprasDe, completarCompras, existenciasEnPais, faltantesDeCompras, leerBodega, NO_SE_PUDO_COMPROBAR, ultimasCompras } from "@/lib/wms/existencia-servidor";
import { pideMotivo, puedeMoverAMano, SOLO_ADMIN_MOVIMIENTO } from "@/lib/wms/recepcion";
import { registrarAuditoria } from "@/lib/auditoria";
import { requireModulo, requireModuloEscritura } from "@/lib/auth";
import { getPaisActual } from "@/lib/pais";
import { puedeVerBodega } from "@/lib/seguridad/pais-acceso";
import type { CajaGuardada } from "@/lib/wms/cajas";
import { codigoLote } from "@/lib/wms/vencimiento";
import { ACCIONES_RETENIDO, ETIQUETA_ACCION_DEFECTUOSO, llegaAFinanzas, revisarDefectuoso } from "@/lib/wms/defectuoso";
import { leerMerma, numeroDiferencia, saleDelFisico } from "@/lib/wms/diferencias";
import { errorDePerdida, guardarPerdida, revisarMovimiento } from "@/lib/wms/perdidas-servidor";
import { compararOpciones, etiquetaTalla } from "@/lib/wms/talla";
import type { VarianteConStock } from "@/lib/wms/stock-con-variantes";
import { ORIGEN_DE_TIENDA, PREFIJO_DE_REVERSA } from "@/lib/wms/movimientos-de-tienda";
import { cargarBodegasWms, cargarConteos } from "@/lib/wms/wms-activo-servidor";
import type { WmsDeFicha } from "@/lib/wms/wms-activo";
import { esRetiroDePlataforma } from "@/lib/wms/remision";

const MODULO = "inventario";
const ES_ID = (v: string) => /^[0-9a-fA-F-]{8,64}$/.test(v);
const texto = (formData: FormData, campo: string) => String(formData.get(campo) ?? "").trim();

/** Unas cajas de un producto: en qué bodega y lugar, cuántas y de cuántas unidades (migración 0236). */
export interface CajaDeBodega extends CajaGuardada {
  bodegaId: string;
  bodega: string;
}

export interface StockBodega {
  bodegaId: string;
  codigo: string;
  nombre: string;
  /** «externa»: su stock manda un tercero (Dropi…) y aquí es de solo lectura. */
  tipo: string;
  fisico: number;
  reservado: number;
  disponible: number;
  danado: number;
  inspeccion: number;
  retenido: number;
  enCamino: number;
  vencido: number;
}

/** Un lote de un producto con vencimiento y lo que hay de él en una bodega. */
export interface LoteStock {
  loteId: string;
  lote: string;
  fechaVencimiento: string;
  diasRestantes: number;
  estado: "vencido" | "por_vencer" | "vigente";
  bodegaId: string;
  bodega: string;
  cantidad: number;
}

/** Un envío a la bodega de Dropi: cuánto salió, de dónde y, cuando Dropi confirma, cuánto llegó. */
export interface EnvioDropi {
  id: string;
  enviadoEn: string;
  desde: string;
  /** La bodega externa a la que fue (Dropi, Effi, Boxfull…). */
  hacia: string;
  enviada: number;
  recibida: number | null;
  estado: "en_camino" | "recibido";
  referencia: string | null;
  motivo: string | null;
}

export interface MovimientoStock {
  id: string;
  creadoEn: string;
  bodega: string;
  ubicacion: string | null;
  tipo: string;
  cambios: Record<string, number>;
  origen: string;
  referencia: string | null;
  motivo: string | null;
  usuario: string | null;
}

const aStockBodega = (b: Record<string, unknown>): StockBodega => ({
  bodegaId: String(b.bodega_id),
  codigo: String(b.codigo),
  nombre: String(b.nombre),
  tipo: String(b.tipo),
  fisico: Number(b.fisico),
  reservado: Number(b.reservado),
  disponible: Number(b.disponible),
  danado: Number(b.danado),
  inspeccion: Number(b.inspeccion),
  retenido: Number(b.retenido),
  enCamino: Number(b.en_camino),
  vencido: Number(b.vencido ?? 0),
});

/** El stock de un SKU en cada bodega del país y sus últimos movimientos, para su ficha. Basta poder abrir Inventario. */
export interface DatosStockDeSku {
  bodegas: StockBodega[];
  movimientos: MovimientoStock[];
  lotes: LoteStock[];
  envios: EnvioDropi[];
  cajas: CajaDeBodega[];
  variantes: VarianteConStock[];
  wms: WmsDeFicha;
}

export async function obtenerStockDeSku(skuId: string): Promise<DatosStockDeSku | { error: string }> {
  await requireModulo(MODULO);
  if (!ES_ID(skuId)) return { error: "SKU no válido." };
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);

  const [porBodega, libro, lotesRpc, enviosRes, cajasRes, hijasRes] = await Promise.all([
    supabase.rpc("wms_stock_por_bodega", { p_sku: skuId, p_pais: pais.id }),
    supabase
      .from("wms_movimientos")
      .select("id, creado_en, tipo, cambios, origen, referencia, motivo, usuario_id, wms_bodegas!inner(nombre, pais_id), wms_ubicaciones!wms_movimientos_ubicacion_id_fkey(codigo)")
      .eq("sku_maestro_id", skuId)
      .eq("wms_bodegas.pais_id", pais.id)
      // Los movimientos de las tiendas (lo que el WMS descuenta de un pedido) y sus reversas no salen aquí (24 dic 2026): ver `movimientos-de-tienda.ts`.
      .neq("origen", ORIGEN_DE_TIENDA)
      .or(`referencia.is.null,referencia.not.like.${PREFIJO_DE_REVERSA}*`)
      .order("creado_en", { ascending: false })
      .limit(30),
    supabase.rpc("wms_lotes_de_sku", { p_sku: skuId, p_pais: pais.id }),
    // Sin la migración 0214 no hay envíos: la ficha carga igual.
    supabase
      .from("wms_envios_dropi")
      .select("id, enviado_en, enviada, recibida, estado, referencia, motivo_diferencia, wms_bodegas!wms_envios_dropi_bodega_origen_id_fkey!inner(nombre, pais_id), destino:wms_bodegas!wms_envios_dropi_bodega_dropi_id_fkey(nombre)")
      .neq("estado", "anulado")
      .eq("sku_maestro_id", skuId)
      .eq("wms_bodegas.pais_id", pais.id)
      .order("enviado_en", { ascending: false })
      .limit(20),
    // Sin la migración 0236 no hay cajas: la ficha carga igual.
    supabase
      .from("wms_cajas")
      .select("id, bodega_id, cajas, unidades_por_caja, observacion, wms_ubicaciones(codigo, notas), wms_bodegas!inner(nombre, pais_id)")
      .eq("sku_maestro_id", skuId)
      .eq("wms_bodegas.pais_id", pais.id),
    // Las variantes del producto (si es un principal): su stock se junta con el general en la ficha.
    supabase.from("skus_maestros").select("id, codigo, opciones").eq("padre_id", skuId).order("codigo").limit(60),
  ]);
  if (porBodega.error) return { error: "No se pudo cargar el stock." };

  // Lo que hay de cada variante en cada bodega del país (la misma función de la ficha de una variante). Una variante que no se puede leer no rompe la ficha: sale sin su stock.
  const hijas = hijasRes.error ? [] : (hijasRes.data ?? []);
  const variantes: VarianteConStock[] = (
    await Promise.all(
      hijas.map(async (h) => {
        const r = await supabase.rpc("wms_stock_por_bodega", { p_sku: h.id as string, p_pais: pais.id });
        const etiqueta = etiquetaTalla(Object.values((h.opciones ?? {}) as Record<string, string>).join(" / ")) || (h.codigo as string);
        return { id: h.id as string, etiqueta, bodegas: r.error ? [] : (r.data ?? []).map(aStockBodega) };
      }),
    )
  ).sort((a, b) => compararOpciones(a.etiqueta, b.etiqueta));

  const uno = <T,>(r: T | T[] | null): T | null => (Array.isArray(r) ? (r[0] ?? null) : r);
  // Quién hizo cada movimiento: el libro guarda el id de la cuenta; el nombre se busca aparte.
  const idsUsuario = [...new Set((libro.data ?? []).map((m) => m.usuario_id as string | null).filter((x): x is string => !!x))];
  const { data: perfiles } = idsUsuario.length > 0 ? await supabase.from("perfiles").select("id, nombre, email").in("id", idsUsuario) : { data: [] };
  const nombreDe = new Map((perfiles ?? []).map((p) => [p.id as string, (p.nombre as string | null) || (p.email as string)]));
  // Qué bodegas propias hay y cuándo se contó este producto (y cada variante) en ellas; sin la migración 1217, sin etiquetas.
  const todasLasBodegas: StockBodega[] = (porBodega.data ?? []).map(aStockBodega);
  const propias = todasLasBodegas.filter((b) => b.tipo !== "externa").map((b) => ({ id: b.bodegaId, nombre: b.nombre }));
  const bodegasWms = await cargarBodegasWms(supabase, propias);
  const conteosWms = await cargarConteos(supabase, propias.map((b) => b.id), [skuId, ...hijas.map((h) => h.id as string)]);
  return {
    bodegas: todasLasBodegas,
    variantes,
    wms: { bodegas: bodegasWms, conteos: Object.fromEntries(conteosWms) },
    // Los lotes pueden fallar sin romper la ficha (producto sin vencimiento o migración sin correr).
    lotes: lotesRpc.error
      ? []
      : (lotesRpc.data ?? []).map((l: Record<string, unknown>) => ({
          loteId: String(l.lote_id),
          lote: String(l.lote),
          fechaVencimiento: String(l.fecha_vencimiento),
          diasRestantes: Number(l.dias_restantes),
          estado: l.estado as LoteStock["estado"],
          bodegaId: String(l.bodega_id),
          bodega: String(l.bodega),
          cantidad: Number(l.cantidad),
        })),
    envios: enviosRes.error
      ? []
      : (enviosRes.data ?? []).map((e) => ({
          id: e.id as string,
          enviadoEn: e.enviado_en as string,
          desde: uno<{ nombre: string }>(e.wms_bodegas as never)?.nombre ?? "—",
          hacia: uno<{ nombre: string }>(e.destino as never)?.nombre ?? "—",
          enviada: Number(e.enviada),
          recibida: e.recibida === null ? null : Number(e.recibida),
          estado: e.estado as EnvioDropi["estado"],
          referencia: (e.referencia as string | null) ?? null,
          motivo: (e.motivo_diferencia as string | null) ?? null,
        })),
    cajas: cajasRes.error
      ? []
      : (cajasRes.data ?? [])
          .map((c) => {
            const u = uno<{ codigo: string; notas: string | null }>(c.wms_ubicaciones as never);
            return {
              id: c.id as string,
              bodegaId: c.bodega_id as string,
              bodega: uno<{ nombre: string }>(c.wms_bodegas as never)?.nombre ?? "—",
              ubicacion: u?.codigo ?? "—",
              lugar: u?.notas ?? null,
              cajas: Number(c.cajas),
              porCaja: Number(c.unidades_por_caja),
              observacion: (c.observacion as string | null) ?? null,
            };
          })
          .sort((a, b) => a.bodega.localeCompare(b.bodega) || a.ubicacion.localeCompare(b.ubicacion) || b.porCaja - a.porCaja),
    // El libro puede fallar sin romper la ficha (si no se pudo leer, se muestra el stock igual).
    movimientos: libro.error
      ? []
      : (libro.data ?? []).map((m) => ({
          id: m.id as string,
          creadoEn: m.creado_en as string,
          bodega: uno<{ nombre: string }>(m.wms_bodegas as never)?.nombre ?? "—",
          ubicacion: uno<{ codigo: string }>(m.wms_ubicaciones as never)?.codigo ?? null,
          tipo: m.tipo as string,
          cambios: (m.cambios ?? {}) as Record<string, number>,
          origen: m.origen as string,
          referencia: (m.referencia as string | null) ?? null,
          motivo: (m.motivo as string | null) ?? null,
          usuario: (m.usuario_id as string | null) ? (nombreDe.get(m.usuario_id as string) ?? null) : null,
        })),
  };
}

const TIPOS_MANUALES = ["entrada", "salida", "ajuste"] as const;

/**
 * Registra una entrada, una salida o un ajuste de inventario a mano. La cuenta la hace la base en una sola transacción
 * (`wms_registrar_movimiento`): un saldo puede quedar negativo (se corrige con otra entrada o un ajuste) y una bodega
 * externa no acepta movimientos a mano. Devuelve el error como valor, porque en producción Next.js oculta el mensaje de una
 * excepción.
 */
export async function registrarMovimientoStock(formData: FormData): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  const sku = texto(formData, "sku_id");
  const bodega = texto(formData, "bodega_id");
  const ubicacion = texto(formData, "ubicacion_id") || null;
  const tipo = texto(formData, "tipo");
  const cantidad = Number(texto(formData, "cantidad"));
  const referencia = texto(formData, "referencia").slice(0, 200) || null;
  const motivo = texto(formData, "motivo").slice(0, 500) || null;
  // Un producto con vencimiento se mueve por lote: entrada y ajuste nombran el lote (código y fecha si es nuevo); la salida puede no nombrarlo (sale primero lo que vence antes).
  const loteId = texto(formData, "lote_id") || null;
  // Sin código, el lote se nombra con su fecha de vencimiento (9 nov 2026: el código del lote no se pide por ahora).
  const loteCodigo = codigoLote(texto(formData, "lote_codigo"), texto(formData, "vencimiento")) || null;
  const vencimiento = texto(formData, "vencimiento") || null;

  if (!ES_ID(sku)) return { error: "SKU no válido." };
  if (!ES_ID(bodega)) return { error: "Elige la bodega." };
  if (ubicacion && !ES_ID(ubicacion)) return { error: "Ubicación no válida." };
  if (!(TIPOS_MANUALES as readonly string[]).includes(tipo)) return { error: "Tipo de movimiento no válido." };
  if (!Number.isInteger(cantidad) || cantidad === 0 || Math.abs(cantidad) > 1_000_000) return { error: "La cantidad debe ser un número entero distinto de cero." };
  if (tipo !== "ajuste" && cantidad < 0) return { error: "La cantidad debe ser positiva (para restar, usa una salida)." };
  if (tipo === "ajuste" && !motivo) return { error: "Un ajuste necesita un motivo." };
  if (loteId && !ES_ID(loteId)) return { error: "Lote no válido." };
  if (vencimiento && !/^\d{4}-\d{2}-\d{2}$/.test(vencimiento)) return { error: "La fecha de vencimiento no es válida." };

  const supabase = createServiceClient();
  if (!(await puedeVerBodega(supabase, usuario.paisesPermitidos, bodega))) return { error: "No tienes acceso al país de esa bodega." };
  const datosBodega = await leerBodega(supabase, bodega);
  if (!datosBodega) return { error: "La bodega no existe." };
  // Quien no está a cargo del inventario solo mueve la bodega de despacho (26 nov 2026).
  const bloqueo = bloqueoDeBodega(alcanceInventario(usuario), datosBodega);
  if (bloqueo) return { error: bloqueo };
  // El país de la bodega va al final del detalle de la auditoría («· Panamá»): así su actividad se filtra por país.
  const nombrePais = datosBodega.nombrePais;
  // Donde toda salida va con remisión, la salida y el ajuste a mano son de un administrador y llevan motivo (6 nov 2026, flujograma de Costa Rica).
  if (!puedeMoverAMano(tipo, datosBodega.pais, autorizadaParaSalidaManual(usuario))) return { error: SOLO_ADMIN_MOVIMIENTO };
  if (pideMotivo(tipo, datosBodega.pais) && !motivo) return { error: "Una salida a mano necesita un motivo." };
  const { data: maestro } = await supabase.from("skus_maestros").select("codigo, tipo, clase, maneja_vencimiento").eq("id", sku).maybeSingle();
  if (!maestro) return { error: "El SKU no existe." };
  if (maestro.tipo === "combo") return { error: "Un producto compuesto no guarda stock: se calcula de sus componentes." };
  if (maestro.clase === "test") return { error: "Es un producto de prueba: no tiene stock hasta que se pase a Activo." };

  if (maestro.maneja_vencimiento && tipo === "entrada" && !loteId && !(loteCodigo && vencimiento)) return { error: "Un producto con vencimiento necesita la fecha de vencimiento." };
  if (maestro.maneja_vencimiento && tipo === "ajuste" && !loteId && !loteCodigo) return { error: "Un ajuste de un producto con vencimiento necesita el lote." };
  if (!maestro.maneja_vencimiento && (loteId || loteCodigo || vencimiento)) return { error: "Este producto no maneja vencimiento." };

  // Lo que sube la existencia a mano pasa por el límite: la mercancía nueva entra por Recepción. Lo que faltó al recibir sus compras se suma sin motivo y completa la compra (27 nov 2026).
  // Las devoluciones de clientes no son mercancía nueva: suben sin límite y sin completar compras, diciendo de qué son (11 dic 2026).
  const devolucion = tipo !== "salida" && cantidad > 0 && texto(formData, "devolucion") === "si";
  if (devolucion) {
    const falta = revisarDevolucion(motivo);
    if (falta) return { error: falta };
  }
  const sube = tipo !== "salida" && cantidad > 0 && !devolucion;
  const faltantes = sube ? await faltantesDeCompras(supabase, [sku], datosBodega.paisId, datosBodega.pais) : new Map();
  if (sube) {
    const [existencias, ultimas] = await Promise.all([existenciasEnPais(supabase, [sku], datosBodega.paisId), ultimasCompras(supabase, [sku], datosBodega.paisId, datosBodega.pais)]);
    if (!existencias || !faltantes || !ultimas) return { error: NO_SE_PUDO_COMPROBAR };
    const limite = revisarLimite({ pais: datosBodega.pais, existencia: existencias.get(sku) ?? 0, aumento: cantidad, aCargo: estaACargoDelInventario(usuario), motivo, dondeVaElMotivo: "en «Motivo»", compras: comprasDe(faltantes, ultimas, sku), devoluciones: "casilla" });
    if (limite) return { error: limite };
  }

  const { error } = await supabase.rpc("wms_registrar_movimiento", {
    p_sku: sku,
    p_bodega: bodega,
    p_tipo: tipo,
    p_cantidad: cantidad,
    p_ubicacion: ubicacion,
    p_origen: "manual",
    p_referencia: devolucion ? ["Devolución", referencia].filter(Boolean).join(" · ") : referencia,
    p_motivo: motivo,
    p_usuario: usuario.id,
    p_lote: loteId,
    p_lote_codigo: loteCodigo,
    p_vencimiento: vencimiento,
  });
  if (error) return { error: error.message.length < 200 ? error.message : "No se pudo registrar el movimiento." };

  await registrarAuditoria({
    accion: "movimiento_inventario",
    entidad: "skus_maestros",
    entidadId: sku,
    detalle: `${tipo} ${cantidad} de ${maestro.codigo}${devolucion ? " por devoluciones de clientes" : ""}${loteCodigo ? ` lote ${loteCodigo}` : ""}${referencia ? ` (${referencia})` : ""}${nombrePais ? ` · ${nombrePais}` : ""}`,
  });
  if (sube && faltantes?.has(sku) && (await completarCompras(supabase, faltantes.get(sku), cantidad, "Inventario")) > 0) revalidatePath("/compras", "layout");
  revalidatePath("/inventario");
  return {};
}

/**
 * Marca unidades como defectuosas, las devuelve a disponible o las da de baja (19 nov 2026, pedido de Dinora), y las retiene mientras se reclaman (22 dic 2026, pedido de María José): ver
 * `src/lib/wms/defectuoso.ts`. Basta poder modificar Inventario; lo que sale del inventario pide, donde la salida a mano está restringida (Costa Rica), el mismo permiso que ella. En Panamá, dar de
 * baja y pasar a merma piden origen y tienda, y llegan a Mermas y reclamos (migración 1072). Devuelve el error como valor, porque en producción Next.js oculta el mensaje de una excepción.
 */
export async function marcarDefectuoso(d: { skuId: string; bodegaId: string; accion: string; cantidad: unknown; motivo: unknown; origen?: unknown; tienda?: unknown }): Promise<{ error?: string; aviso?: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  if (!ES_ID(String(d?.skuId ?? ""))) return { error: "SKU no válido." };
  if (!ES_ID(String(d?.bodegaId ?? ""))) return { error: "Elige la bodega." };
  const supabase = createServiceClient();
  const permiso = await revisarMovimiento(supabase, usuario, { skuId: d.skuId, bodegaId: d.bodegaId, salida: d.accion === "baja" || d.accion === "merma" });
  if ("error" in permiso) return permiso;
  const { bodega, maestro } = permiso;
  const enPanama = bodega.pais === "PA";

  // Lo que hay ahora en esa bodega, para revisar la cantidad con los mismos números que la base.
  const { data: fila } = await supabase.from("wms_stock").select("*").eq("sku_maestro_id", d.skuId).eq("bodega_id", d.bodegaId).maybeSingle();
  const r = revisarDefectuoso({ accion: d.accion, cantidad: d.cantidad, motivo: d.motivo, disponible: Number(fila?.disponible ?? 0), danado: Number(fila?.danado ?? 0), retenido: Number(fila?.retenido ?? 0) });
  if ("error" in r) return r;
  if (!enPanama && ACCIONES_RETENIDO.includes(r.accion)) return { error: "Retener unidades solo está en Panamá." };

  let aviso: string | undefined;
  let registro = "";
  if (enPanama && llegaAFinanzas(r.accion)) {
    const m = leerMerma({ origen: d.origen, tienda: d.tienda, nota: r.motivo });
    if ("error" in m) return m;
    const g = await guardarPerdida(supabase, usuario, {
      skuId: d.skuId,
      bodegaId: d.bodegaId,
      unidades: r.cantidad,
      desde: r.accion === "baja" ? "danado" : "retenido",
      hacia: r.accion === "baja" || saleDelFisico(m.origen) ? "fuera" : "danado",
      nota: m.nota,
      paisId: bodega.paisId,
      origen: m.origen,
      motivo: m.motivo,
      tienda: m.asume,
      asume: m.asume,
      producto: maestro,
    });
    if ("error" in g) return g;
    const ya = g.unidades - g.registradas;
    registro = g.numero === null ? "" : ` · ${numeroDiferencia(g.numero)}`;
    aviso = [g.numero === null ? "" : `${numeroDiferencia(g.numero)} llegó a Finanzas con ${g.registradas} u.`, ya > 0 ? `${ya} ya estaban registradas: no se enviaron otra vez.` : ""].filter(Boolean).join(" ");
  } else if (ACCIONES_RETENIDO.includes(r.accion)) {
    const { error } = await supabase.rpc("wms_retener", { p_sku: d.skuId, p_bodega: d.bodegaId, p_accion: r.accion, p_cantidad: r.cantidad, p_motivo: r.motivo, p_usuario: usuario.id });
    if (error) return { error: errorDePerdida(error, "No se pudo guardar.") };
  } else {
    const { error } = await supabase.rpc("wms_marcar_danado", { p_sku: d.skuId, p_bodega: d.bodegaId, p_accion: r.accion, p_cantidad: r.cantidad, p_motivo: r.motivo, p_usuario: usuario.id });
    if (error) {
      if (/wms_marcar_danado|schema cache|Could not find the function/i.test(error.message)) return { error: "Falta correr la migración 0334 (productos defectuosos) en Supabase." };
      return { error: errorDeBase(error.message, "No se pudo guardar.") };
    }
    // Volvieron a disponible unidades que ya tenían su registro: Finanzas las sigue contando como pérdida hasta que se anule.
    const sinRegistro = Number(fila?.danado ?? 0) - Number(fila?.danado_registrado ?? 0);
    if (r.accion === "devolver" && r.cantidad > sinRegistro) aviso = `${r.cantidad - sinRegistro} ya estaban en Finanzas como pérdida: anula su registro en Defectuosos o avísale a Administración.`;
  }
  await registrarAuditoria({
    accion: "marcar_defectuoso_inventario",
    entidad: "skus_maestros",
    entidadId: d.skuId,
    detalle: `${ETIQUETA_ACCION_DEFECTUOSO[r.accion]}: ${r.cantidad} de ${maestro.codigo} en ${bodega.nombre} (${r.motivo})${registro}${bodega.nombrePais ? ` · ${bodega.nombrePais}` : ""}`,
  });
  revalidatePath("/inventario");
  revalidatePath("/inventario/defectuosos");
  if (registro) revalidatePath("/costos-mercancia/mermas");
  return aviso ? { aviso } : {};
}

/** El nombre del país de una bodega, para el final del detalle de la auditoría («· Panamá»). */
async function paisDeBodega(supabase: ReturnType<typeof createServiceClient>, bodega: string): Promise<string | null> {
  const { data } = await supabase.from("wms_bodegas").select("paises(nombre)").eq("id", bodega).maybeSingle();
  const p = data?.paises as { nombre: string } | { nombre: string }[] | null | undefined;
  return (Array.isArray(p) ? p[0] : p)?.nombre ?? null;
}

const errorDeBase = (mensaje: string, porDefecto: string) => (mensaje.length < 200 ? mensaje : porDefecto);

/**
 * Transferencia entre dos bodegas propias del mismo país: sale de una y entra en la otra en la misma transacción
 * (`wms_transferir`). En un producto con vencimiento pasa el lote elegido o, sin elegir, los que vencen antes.
 */
export async function transferirStock(formData: FormData): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  if (alcanceInventario(usuario) !== "total") return { error: SOLO_A_CARGO };
  const sku = texto(formData, "sku_id");
  const desde = texto(formData, "desde_id");
  const hacia = texto(formData, "hacia_id");
  const cantidad = Number(texto(formData, "cantidad"));
  const loteId = texto(formData, "lote_id") || null;
  const referencia = texto(formData, "referencia").slice(0, 200) || null;
  const motivo = texto(formData, "motivo").slice(0, 500) || null;
  if (!ES_ID(sku)) return { error: "SKU no válido." };
  if (!ES_ID(desde) || !ES_ID(hacia)) return { error: "Elige las dos bodegas." };
  if (desde === hacia) return { error: "La bodega de origen y la de destino son la misma." };
  if (!Number.isInteger(cantidad) || cantidad <= 0 || cantidad > 1_000_000) return { error: "La cantidad debe ser un número entero mayor que cero." };
  if (loteId && !ES_ID(loteId)) return { error: "Lote no válido." };

  const supabase = createServiceClient();
  if (!(await puedeVerBodega(supabase, usuario.paisesPermitidos, desde)) || !(await puedeVerBodega(supabase, usuario.paisesPermitidos, hacia))) {
    return { error: "No tienes acceso al país de esas bodegas." };
  }
  const [{ data: maestro }, { data: bodegas }] = await Promise.all([
    supabase.from("skus_maestros").select("codigo").eq("id", sku).maybeSingle(),
    supabase.from("wms_bodegas").select("id, nombre").in("id", [desde, hacia]),
  ]);
  if (!maestro) return { error: "El SKU no existe." };
  // Desde la ficha es un traslado de un solo producto: queda en la pestaña Traslados, con su número, como cualquier otro (migración 0236).
  const { error } = await supabase.rpc("wms_crear_traslado", {
    p_desde: desde,
    p_hacia: hacia,
    p_items: [{ sku, cantidad, lote: loteId }],
    p_notas: [referencia, motivo].filter(Boolean).join(" · ") || null,
    p_usuario: usuario.id,
    p_nombre: usuario.nombre || usuario.email,
  });
  if (error) {
    if (/wms_crear_traslado/.test(error.message)) return { error: "Falta correr la migración 0236 en la base." };
    return { error: errorDeBase(error.message, "No se pudo hacer la transferencia.") };
  }
  const nombre = (id: string) => (bodegas ?? []).find((b) => b.id === id)?.nombre ?? "otra bodega";
  const pais = await paisDeBodega(supabase, desde);
  await registrarAuditoria({
    accion: "movimiento_inventario",
    entidad: "skus_maestros",
    entidadId: sku,
    detalle: `transferencia ${cantidad} de ${maestro.codigo} de ${nombre(desde)} a ${nombre(hacia)}${referencia ? ` (${referencia})` : ""}${pais ? ` · ${pais}` : ""}`,
  });
  revalidatePath("/inventario");
  return {};
}

/**
 * Remisión a una bodega externa del país (Dropi, Effi, Boxfull, Dunamixfy): las unidades salen de una bodega propia y la
 * remisión queda «en camino» hasta que el tercero diga cuántas llegaron (`recibirEnvioDropi`). Lo que hay en la bodega externa
 * no se mueve aquí: lo dice el tercero (la lectura de Dropi) y las remisiones son la base para cuadrarlo.
 */
export async function remitirAExterna(formData: FormData): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  const sku = texto(formData, "sku_id");
  const desde = texto(formData, "desde_id");
  const hacia = texto(formData, "hacia_id");
  const cantidad = Number(texto(formData, "cantidad"));
  const loteId = texto(formData, "lote_id") || null;
  const referencia = texto(formData, "referencia").slice(0, 200) || null;
  if (!ES_ID(sku)) return { error: "SKU no válido." };
  if (!ES_ID(desde)) return { error: "Elige de qué bodega sale." };
  if (!ES_ID(hacia)) return { error: "Elige a qué bodega va." };
  if (!Number.isInteger(cantidad) || cantidad <= 0 || cantidad > 1_000_000) return { error: "La cantidad debe ser un número entero mayor que cero." };
  if (loteId && !ES_ID(loteId)) return { error: "Lote no válido." };

  const supabase = createServiceClient();
  if (!(await puedeVerBodega(supabase, usuario.paisesPermitidos, desde)) || !(await puedeVerBodega(supabase, usuario.paisesPermitidos, hacia))) {
    return { error: "No tienes acceso al país de esas bodegas." };
  }
  const [{ data: maestro }, { data: destino }] = await Promise.all([
    supabase.from("skus_maestros").select("codigo").eq("id", sku).maybeSingle(),
    supabase.from("wms_bodegas").select("nombre").eq("id", hacia).maybeSingle(),
  ]);
  if (!maestro) return { error: "El SKU no existe." };
  // Desde la ficha es una remisión de un solo producto, con su número y su papel como cualquier otra (migración 0233).
  const { error } = await supabase.rpc("wms_crear_remision", {
    p_desde: desde,
    p_hacia: hacia,
    p_items: [{ sku, cantidad, lote: loteId }],
    p_notas: referencia,
    p_usuario: usuario.id,
  });
  if (error) {
    if (/wms_crear_remision/.test(error.message)) return { error: "Falta correr la migración 0233 en la base." };
    return { error: errorDeBase(error.message, "No se pudo registrar la remisión.") };
  }
  const pais = await paisDeBodega(supabase, desde);
  await registrarAuditoria({
    accion: "envio_dropi_inventario",
    entidad: "skus_maestros",
    entidadId: sku,
    detalle: `Remisión a ${destino?.nombre ?? "bodega externa"}: ${cantidad} de ${maestro.codigo}${referencia ? ` (${referencia})` : ""}${pais ? ` · ${pais}` : ""}`,
  });
  revalidatePath("/inventario");
  revalidatePath("/inventario/remisiones");
  return {};
}

/** El tercero (Dropi, Effi…) confirmó una remisión: cuántas unidades dice que llegaron. Si no son las enviadas, el motivo es obligatorio. */
export async function recibirEnvioDropi(envioId: string, recibida: number, motivo: string, vencimiento?: string): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  if (!ES_ID(envioId)) return { error: "Envío no válido." };
  if (!Number.isInteger(recibida) || recibida < 0 || recibida > 1_000_000) return { error: "Escribe cuántas unidades llegaron." };
  // Solo la pide un retiro de plataforma de un producto con vencimiento (migración 0364).
  if (vencimiento && !/^\d{4}-\d{2}-\d{2}$/.test(vencimiento)) return { error: "La fecha de vencimiento no es válida." };
  const nota = motivo.trim().slice(0, 500);
  const supabase = createServiceClient();
  const { data: envio } = await supabase
    .from("wms_envios_dropi")
    .select("sku_maestro_id, bodega_origen_id, enviada, skus_maestros(codigo), origen:wms_bodegas!wms_envios_dropi_bodega_origen_id_fkey(tipo), destino:wms_bodegas!wms_envios_dropi_bodega_dropi_id_fkey(tipo, nombre)")
    .eq("id", envioId)
    .maybeSingle();
  if (!envio) return { error: "El envío no existe." };
  if (!(await puedeVerBodega(supabase, usuario.paisesPermitidos, envio.bodega_origen_id as string))) return { error: "No tienes acceso al país de ese envío." };
  const { error } = await supabase.rpc("wms_recibir_envio_dropi", { p_envio: envioId, p_recibida: recibida, p_motivo: nota || null, p_usuario: usuario.id, ...(vencimiento ? { p_vencimiento: vencimiento } : {}) });
  if (error) return { error: errorDeBase(error.message, "No se pudo guardar la recepción.") };
  const m = envio.skus_maestros as { codigo: string } | { codigo: string }[] | null;
  const codigo = (Array.isArray(m) ? m[0] : m)?.codigo ?? "";
  const pais = await paisDeBodega(supabase, envio.bodega_origen_id as string);
  const primera = <T,>(r: unknown) => (Array.isArray(r) ? (r[0] as T | undefined) : (r as T | null | undefined)) ?? null;
  const destino = primera<{ tipo: string; nombre: string }>(envio.destino);
  const retiro = esRetiroDePlataforma(primera<{ tipo: string }>(envio.origen)?.tipo, destino?.tipo);
  await registrarAuditoria({
    accion: "envio_dropi_recibido",
    entidad: "skus_maestros",
    entidadId: envio.sku_maestro_id as string,
    detalle: `Recibieron ${recibida} de ${envio.enviada} de ${codigo}${retiro && recibida > 0 ? ` (retiro de plataforma: entraron a ${destino?.nombre ?? "la bodega"})` : ""}${recibida !== envio.enviada && nota ? `: ${nota}` : ""}${pais ? ` · ${pais}` : ""}`,
  });
  revalidatePath("/inventario");
  revalidatePath("/inventario/remisiones");
  return {};
}

/**
 * Corrige el físico de un producto en una bodega propia escribiendo el valor correcto (7 nov 2026, pedido de Hernán): se guarda como ajuste por la diferencia, con la nota en el
 * motivo, en todos los países. `visto` es lo que la persona tenía en pantalla: si cambió mientras corregía, no se guarda y se le avisa, así nunca corrige sobre un número viejo.
 */
export async function corregirStock(datos: { skuId: unknown; bodegaId: unknown; loteId: unknown; visto: unknown; correcto: unknown; nota: unknown; devolucion?: unknown }): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  if (!ES_ID(datos.skuId as string)) return { error: "SKU no válido." };
  if (!ES_ID(datos.bodegaId as string)) return { error: "Bodega no válida." };
  const sku = datos.skuId as string;
  const bodega = datos.bodegaId as string;
  const lote = datos.loteId === null || datos.loteId === undefined || datos.loteId === "" ? null : (datos.loteId as string);
  if (lote && !ES_ID(lote)) return { error: "Lote no válido." };
  const visto = Number(datos.visto);
  if (!Number.isInteger(visto)) return { error: "Vuelve a abrir la corrección." };

  const supabase = createServiceClient();
  if (!(await puedeVerBodega(supabase, usuario.paisesPermitidos, bodega))) return { error: "No tienes acceso al país de esa bodega." };
  const [bodegaFila, { data: maestro }] = await Promise.all([
    leerBodega(supabase, bodega),
    supabase.from("skus_maestros").select("codigo, tipo, clase, maneja_vencimiento").eq("id", sku).maybeSingle(),
  ]);
  if (!bodegaFila) return { error: "La bodega no existe." };
  if (bodegaFila.tipo === "externa") return { error: "Esa bodega es de una plataforma: su stock no se corrige aquí." };
  const bloqueo = bloqueoDeBodega(alcanceInventario(usuario), bodegaFila);
  if (bloqueo) return { error: bloqueo };
  if (!maestro) return { error: "El SKU no existe." };
  if (maestro.tipo === "combo") return { error: "Un producto compuesto no guarda stock: se calcula de sus componentes." };
  if (maestro.clase === "test") return { error: "Es un producto de prueba: no tiene stock hasta que se pase a Activo." };
  if (maestro.maneja_vencimiento && !lote) return { error: "Elige el lote que vas a corregir." };
  if (!maestro.maneja_vencimiento && lote) return { error: "Este producto no maneja vencimiento." };

  const actual = lote
    ? Number((await supabase.from("wms_stock_lote").select("cantidad").eq("lote_id", lote).eq("bodega_id", bodega).maybeSingle()).data?.cantidad ?? 0)
    : Number((await supabase.from("wms_stock").select("fisico").eq("sku_maestro_id", sku).eq("bodega_id", bodega).maybeSingle()).data?.fisico ?? 0);
  if (actual !== visto) return { error: `Mientras corregías, el valor cambió a ${actual.toLocaleString("es-PA")}. Cierra y vuelve a abrir para corregir sobre el número de ahora.` };
  const r = revisarCorreccionStock({ actual, correcto: datos.correcto, nota: datos.nota });
  if ("error" in r) return r;

  // Lo que sube por devoluciones de clientes no pasa por el límite ni completa compras (11 dic 2026); el motivo ya es obligatorio en toda corrección.
  const devolucion = datos.devolucion === true && r.diferencia > 0;
  const sube = r.diferencia > 0 && !devolucion;
  const faltantes = sube ? await faltantesDeCompras(supabase, [sku], bodegaFila.paisId, bodegaFila.pais) : new Map();
  if (sube) {
    const [existencias, ultimas] = await Promise.all([existenciasEnPais(supabase, [sku], bodegaFila.paisId), ultimasCompras(supabase, [sku], bodegaFila.paisId, bodegaFila.pais)]);
    if (!existencias || !faltantes || !ultimas) return { error: NO_SE_PUDO_COMPROBAR };
    const limite = revisarLimite({ pais: bodegaFila.pais, existencia: existencias.get(sku) ?? 0, aumento: r.diferencia, aCargo: estaACargoDelInventario(usuario), motivo: r.motivo, compras: comprasDe(faltantes, ultimas, sku), devoluciones: "casilla" });
    if (limite) return { error: limite };
  }

  const { error } = await supabase.rpc("wms_registrar_movimiento", {
    p_sku: sku,
    p_bodega: bodega,
    p_tipo: "ajuste",
    p_cantidad: r.diferencia,
    p_origen: "manual",
    p_referencia: devolucion ? "Devolución · corrección" : "Corrección",
    p_motivo: r.motivo,
    p_usuario: usuario.id,
    p_lote: lote,
  });
  if (error) return { error: errorDeBase(error.message, "No se pudo guardar la corrección.") };

  const pais = bodegaFila.nombrePais;
  await registrarAuditoria({
    accion: "correccion_inventario",
    entidad: "skus_maestros",
    entidadId: sku,
    detalle: `${maestro.codigo} en ${bodegaFila.nombre}${devolucion ? " (devoluciones de clientes)" : ""}: ${r.motivo}${pais ? ` · ${pais}` : ""}`,
    antes: { Físico: String(actual) },
    despues: { Físico: String(actual + r.diferencia) },
  });
  if (sube && faltantes?.has(sku) && (await completarCompras(supabase, faltantes.get(sku), r.diferencia, "Inventario")) > 0) revalidatePath("/compras", "layout");
  revalidatePath("/inventario");
  return {};
}
/** Una variante (o el producto) en una bodega, con lo que saldría de ahí al dar de baja todo el stock. */
export interface LineaBajaTotal {
  skuId: string;
  codigo: string;
  /** El nombre corto de la variante («Beige / 2XL»); null si es el producto mismo. */
  variante: string | null;
  bodegaId: string;
  bodega: string;
  fisico: number;
  unidades: number;
  queda: number;
  aviso: string | null;
}

export interface ResumenBajaTotal {
  producto: { codigo: string; nombre: string; conVariantes: boolean };
  lineas: LineaBajaTotal[];
  /** Las bodegas con stock y, si esta persona no puede sacar de ahí, por qué. */
  bodegas: { bodegaId: string; nombre: string; unidades: number; sinPermiso: string | null }[];
}

type PlanDeBaja = ResumenBajaTotal & { operaciones: OperacionDeBaja[]; pais: Map<string, string | null> };

/**
 * Lo que sale y lo que queda al dar de baja todo el stock de un producto y de sus variantes, bodega por bodega (23 dic 2026, pedido de Jhokser). Se calcula siempre en el servidor, con lo que hay
 * en ese momento. Solo bodegas propias; una bodega a la que esta persona no puede sacar stock sale marcada y no se incluye en la baja.
 */
async function planearBajaTotal(supabase: ReturnType<typeof createServiceClient>, usuario: Awaited<ReturnType<typeof requireModuloEscritura>>, skuId: string): Promise<PlanDeBaja | { error: string }> {
  const { data: maestro } = await supabase.from("skus_maestros").select("id, codigo, nombre, tipo, clase, maneja_vencimiento").eq("id", skuId).maybeSingle();
  if (!maestro) return { error: "El producto no existe." };
  if (maestro.tipo === "combo") return { error: "Un producto compuesto no guarda stock: se calcula de sus componentes." };
  if (maestro.clase === "test") return { error: "Es un producto de prueba: no tiene stock hasta que se pase a Activo." };
  const { data: hijas } = await supabase.from("skus_maestros").select("id, codigo, nombre, opciones, maneja_vencimiento").eq("padre_id", skuId).order("codigo").limit(80);
  const productos = new Map<string, { codigo: string; variante: string | null; manejaVencimiento: boolean }>();
  productos.set(skuId, { codigo: maestro.codigo as string, variante: null, manejaVencimiento: !!maestro.maneja_vencimiento });
  for (const h of hijas ?? [])
    productos.set(h.id as string, {
      codigo: h.codigo as string,
      variante: etiquetaTalla(Object.values((h.opciones ?? {}) as Record<string, string>).join(" / ")) || (h.codigo as string),
      manejaVencimiento: !!h.maneja_vencimiento,
    });
  const ids = [...productos.keys()];

  const { data: filas, error } = await supabase.from("wms_stock").select("sku_maestro_id, bodega_id, fisico, reservado, danado, inspeccion, retenido").in("sku_maestro_id", ids).neq("fisico", 0).limit(2000);
  if (error) return { error: "No se pudo leer el stock." };
  const bodegaIds = [...new Set((filas ?? []).map((f) => f.bodega_id as string))];
  const [{ data: bodegasDb }, { data: lotesDb }] = await Promise.all([
    bodegaIds.length ? supabase.from("wms_bodegas").select("id, nombre, codigo, tipo, pais_id, paises(codigo, nombre)").in("id", bodegaIds) : Promise.resolve({ data: [] }),
    bodegaIds.length ? supabase.from("wms_stock_lote").select("lote_id, bodega_id, cantidad, lote:wms_lotes!inner(id, sku_maestro_id, codigo)").in("bodega_id", bodegaIds).gt("cantidad", 0).limit(3000) : Promise.resolve({ data: [] }),
  ]);
  const uno = <T,>(r: T | T[] | null | undefined): T | null => (Array.isArray(r) ? (r[0] ?? null) : (r ?? null));
  const infoBodega = new Map<string, { nombre: string; codigo: string; tipo: string; pais: string | null }>();
  for (const b of bodegasDb ?? []) infoBodega.set(b.id as string, { nombre: b.nombre as string, codigo: b.codigo as string, tipo: b.tipo as string, pais: uno(b.paises as { codigo: string } | { codigo: string }[] | null)?.codigo ?? null });
  const lotes: LoteDeBaja[] = [];
  for (const l of lotesDb ?? []) {
    const lote = uno(l.lote as { id: string; sku_maestro_id: string; codigo: string } | { id: string; sku_maestro_id: string; codigo: string }[] | null);
    if (lote) lotes.push({ skuId: lote.sku_maestro_id, bodegaId: l.bodega_id as string, loteId: l.lote_id as string, codigo: lote.codigo, cantidad: Number(l.cantidad) });
  }

  // Quién puede sacar de cada bodega: la misma regla de una salida a mano (país visible, bodega propia, alcance y, donde se pide, permiso de salida).
  const permiso = new Map<string, string | null>();
  for (const id of bodegaIds) {
    const b = infoBodega.get(id);
    if (!b) continue;
    // Una bodega de un país que la persona no ve no sale ni en la vista previa: ni su nombre ni su stock (28 dic 2026).
    if (!(await puedeVerBodega(supabase, usuario.paisesPermitidos, id))) infoBodega.delete(id);
    else if (b.tipo !== "propia") permiso.set(id, "Es una bodega de plataforma: su stock no se cambia aquí.");
    else permiso.set(id, bloqueoDeBodega(alcanceInventario(usuario), b) ?? (puedeMoverAMano("salida", b.pais, autorizadaParaSalidaManual(usuario)) ? null : SOLO_ADMIN_MOVIMIENTO));
  }

  const lineas: LineaBajaTotal[] = [];
  const operaciones: OperacionDeBaja[] = [];
  const pais = new Map<string, string | null>();
  for (const f of filas ?? []) {
    const prod = productos.get(f.sku_maestro_id as string);
    const bodega = infoBodega.get(f.bodega_id as string);
    if (!prod || !bodega) continue;
    pais.set(f.bodega_id as string, bodega.pais);
    const l = planDeBajaEnBodega(
      { skuId: f.sku_maestro_id as string, bodegaId: f.bodega_id as string, fisico: Number(f.fisico), reservado: Number(f.reservado ?? 0), danado: Number(f.danado ?? 0), inspeccion: Number(f.inspeccion ?? 0), retenido: Number(f.retenido ?? 0) },
      lotes,
      prod.manejaVencimiento,
    );
    const sinPermiso = permiso.get(l.bodegaId) ?? null;
    lineas.push({ skuId: l.skuId, codigo: prod.codigo, variante: prod.variante, bodegaId: l.bodegaId, bodega: bodega.nombre, fisico: l.fisico, unidades: sinPermiso ? 0 : l.unidades, queda: sinPermiso ? l.fisico : l.queda, aviso: sinPermiso ?? l.aviso });
    if (!sinPermiso) operaciones.push(...l.operaciones);
  }
  lineas.sort((a, b) => a.bodega.localeCompare(b.bodega) || (a.variante ?? "").localeCompare(b.variante ?? "", "es", { numeric: true }));
  const bodegas = bodegaIds
    .filter((id) => infoBodega.has(id))
    .map((id) => ({ bodegaId: id, nombre: infoBodega.get(id)!.nombre, unidades: totalDeBaja(lineas.filter((l) => l.bodegaId === id)), sinPermiso: permiso.get(id) ?? null }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
  return { producto: { codigo: maestro.codigo as string, nombre: maestro.nombre as string, conVariantes: (hijas ?? []).length > 0 }, lineas, bodegas, operaciones, pais };
}

/** La vista previa de «Dar de baja todo el stock»: qué sale y qué queda en cada variante y bodega. No cambia nada. */
export async function resumenBajaTotal(skuId: unknown): Promise<ResumenBajaTotal | { error: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  if (typeof skuId !== "string" || !ES_ID(skuId)) return { error: "SKU no válido." };
  const plan = await planearBajaTotal(createServiceClient(), usuario, skuId);
  if ("error" in plan) return plan;
  return { producto: plan.producto, lineas: plan.lineas, bodegas: plan.bodegas };
}

/**
 * Da de baja todo el stock de un producto y de sus variantes en las bodegas elegidas (23 dic 2026, pedido de Jhokser): un ajuste por variante (y lote) que deja el físico en cero, con el
 * mismo motivo en todos y una línea por variante y bodega en el registro de Defectuosos (`wms_baja_total`, migración 1215: todo o nada). Solo sale lo que no tiene otro destino (lo reservado, dañado, retenido o
 * en inspección se queda). `visto` es lo que la persona vio en la vista previa: si cambió, no se hace nada.
 */
export async function darDeBajaStockTotal(datos: { skuId: unknown; bodegaIds: unknown; motivo: unknown; visto: unknown }): Promise<{ ok: true; unidades: number; movimientos: number; registros: number } | { error: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  if (typeof datos.skuId !== "string" || !ES_ID(datos.skuId)) return { error: "SKU no válido." };
  const bodegaIds = Array.isArray(datos.bodegaIds) ? [...new Set(datos.bodegaIds.filter((b): b is string => typeof b === "string" && ES_ID(b)))] : [];
  if (!bodegaIds.length || bodegaIds.length > 20) return { error: "Elige de qué bodegas se da de baja." };
  const m = motivoDeBaja(datos.motivo);
  if ("error" in m) return m;
  const visto = Number(datos.visto);
  if (!Number.isInteger(visto) || visto <= 0) return { error: "Vuelve a abrir la baja." };

  const supabase = createServiceClient();
  const plan = await planearBajaTotal(supabase, usuario, datos.skuId);
  if ("error" in plan) return plan;
  // Una bodega elegida que esta persona no puede tocar frena todo, en vez de dejar la baja a medias.
  for (const id of bodegaIds) {
    const b = plan.bodegas.find((x) => x.bodegaId === id);
    if (!b) return { error: "Una de las bodegas ya no tiene stock de este producto: vuelve a abrir la baja." };
    if (b.sinPermiso) return { error: `${b.nombre}: ${b.sinPermiso}` };
  }
  const elegidas = new Set(bodegaIds);
  const operaciones = plan.operaciones.filter((o) => elegidas.has(o.bodegaId));
  const total = operaciones.reduce((t, o) => t + o.unidades, 0);
  if (total === 0) return { error: "No hay nada que dar de baja en esas bodegas." };
  if (total !== visto) return { error: `Mientras revisabas, el stock cambió: ahora saldrían ${total.toLocaleString("es-PA")} unidades (viste ${visto.toLocaleString("es-PA")}). Cierra y vuelve a abrir.` };

  // Un solo paso en la base: restar de cada variante (y lote) y dejar su línea en el registro de Defectuosos, todo o nada.
  const nombreDe = new Map(plan.lineas.map((l) => [l.skuId, `${l.codigo} · ${plan.producto.nombre}${l.variante ? ` · ${l.variante}` : ""}`]));
  const { data: hecho, error } = await supabase.rpc("wms_baja_total", {
    p_operaciones: operaciones.map((o) => ({ sku: o.skuId, bodega: o.bodegaId, lote: o.loteId, unidades: o.unidades, producto: nombreDe.get(o.skuId) ?? plan.producto.codigo })),
    p_motivo: m.motivo,
    p_usuario: usuario.id,
    p_nombre: usuario.nombre || usuario.email,
  });
  if (error || !hecho) {
    if (error && /schema cache|Could not find the function/i.test(error.message)) return { error: "Falta correr la migración 1215 (baja total en Defectuosos) en Supabase." };
    return { error: errorDeBase(error?.message ?? "", "No se pudo dar de baja el stock. No se movió nada.") };
  }
  const r = hecho as { registros?: number; movimientos?: number };
  const hechos = Number(r.movimientos ?? operaciones.length);
  const registros = Number(r.registros ?? 0);
  await registrarAuditoria({
    accion: "baja_total_inventario",
    entidad: "skus_maestros",
    entidadId: datos.skuId,
    detalle: `${plan.producto.codigo}: ${total.toLocaleString("es-PA")} unidades en ${hechos} movimientos (${bodegaIds.length} ${bodegaIds.length === 1 ? "bodega" : "bodegas"}), anotadas en Defectuosos: ${m.motivo}`.slice(0, 1000),
    antes: { Físico: String(plan.lineas.filter((l) => elegidas.has(l.bodegaId)).reduce((s, l) => s + l.fisico, 0)) },
    despues: { Físico: String(plan.lineas.filter((l) => elegidas.has(l.bodegaId)).reduce((s, l) => s + l.queda, 0)) },
  });
  revalidatePath("/inventario");
  revalidatePath("/inventario/defectuosos");
  return { ok: true, unidades: total, movimientos: hechos, registros };
}
