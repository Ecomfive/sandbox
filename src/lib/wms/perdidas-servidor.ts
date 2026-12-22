// Las pérdidas de inventario que llegan a Finanzas (migración 1072): lo que comparten la ficha del producto, «Registrar» y «Pasar a Finanzas». Solo se usa en el servidor.

import type { UsuarioActual } from "@/lib/auth";
import { alcanceInventario, bloqueoDeBodega } from "@/lib/permisos/inventario";
import { autorizadaParaSalidaManual } from "@/lib/permisos/salida-manual";
import { puedeVerBodega } from "@/lib/seguridad/pais-acceso";
import type { createServiceClient } from "@/lib/supabase/server";
import type { Motivo, Origen, Tienda } from "./diferencias";
import type { Prueba } from "./diferencias-servidor";
import { leerBodega, type BodegaDeInventario } from "./existencia-servidor";
import { puedeMoverAMano, SOLO_ADMIN_MOVIMIENTO } from "./recepcion";

type Supabase = ReturnType<typeof createServiceClient>;

export const SIN_MIGRACION_1072 = "Falta correr la migración 1072 (pérdidas al libro) en Supabase.";

export interface ProductoConStock {
  codigo: string;
  nombre: string;
}

/** Finanzas trabaja las mermas y también puede enviarle las dañadas de antes, en cualquier bodega. */
export const trabajaMermas = (u: { modulos: readonly string[]; modulosSoloLectura: readonly string[] }) => u.modulos.includes("costos-mercancia") && !u.modulosSoloLectura.includes("costos-mercancia");

/** Si esa persona puede mover a mano ese producto en esa bodega. `salida`: las unidades salen del inventario (en Costa Rica pide su permiso). */
export async function revisarMovimiento(
  supabase: Supabase,
  usuario: UsuarioActual,
  d: { skuId: string; bodegaId: string; salida: boolean; soloEnviar?: boolean },
): Promise<{ bodega: BodegaDeInventario; maestro: ProductoConStock } | { error: string }> {
  if (!(await puedeVerBodega(supabase, usuario.paisesPermitidos, d.bodegaId))) return { error: "No tienes acceso al país de esa bodega." };
  const bodega = await leerBodega(supabase, d.bodegaId);
  if (!bodega) return { error: "La bodega no existe." };
  if (bodega.tipo !== "propia") return { error: "Esta bodega es externa: su stock solo lo cambia la sincronización." };
  const bloqueo = d.soloEnviar && trabajaMermas(usuario) ? null : bloqueoDeBodega(alcanceInventario(usuario), bodega);
  if (bloqueo) return { error: bloqueo };
  if (d.salida && !puedeMoverAMano("salida", bodega.pais, autorizadaParaSalidaManual(usuario))) return { error: SOLO_ADMIN_MOVIMIENTO };
  const { data: maestro } = await supabase.from("skus_maestros").select("codigo, nombre, tipo, clase, maneja_vencimiento").eq("id", d.skuId).maybeSingle();
  if (!maestro) return { error: "El SKU no existe." };
  if (maestro.tipo === "combo") return { error: "Un producto compuesto no guarda stock: se calcula de sus componentes." };
  if (maestro.clase === "test") return { error: "Es un producto de prueba: no tiene stock hasta que se pase a Activo." };
  if (maestro.maneja_vencimiento) return { error: "Este producto maneja vencimiento: márcalo con una salida o un ajuste por lote." };
  return { bodega, maestro: { codigo: maestro.codigo as string, nombre: maestro.nombre as string } };
}

export interface Perdida {
  skuId: string;
  bodegaId: string | null;
  /** null: todas las dañadas que falten por enviar. */
  unidades: number | null;
  desde: "disponible" | "retenido" | "danado" | "nada";
  hacia: "danado" | "fuera" | "igual";
  nota: string;
  paisId: string;
  origen: Origen;
  motivo: Motivo;
  tienda: Tienda;
  asume: Tienda | null;
  producto: ProductoConStock;
  pruebas?: Prueba[];
  pedido?: string | null;
  guia?: string | null;
  transportista?: string | null;
  fechaDevolucion?: string | null;
  culpaNuestra?: boolean;
}

export interface PerdidaGuardada {
  id: string | null;
  /** El número DIF; null si esas unidades ya tenían su registro. */
  numero: number | null;
  /** Cuántas quedaron en el registro nuevo, y cuántas se movieron. */
  registradas: number;
  unidades: number;
}

/** Mueve las unidades y guarda su registro, todo o nada (`wms_registrar_perdida`). */
export async function guardarPerdida(supabase: Supabase, usuario: UsuarioActual, p: Perdida): Promise<PerdidaGuardada | { error: string }> {
  const { data, error } = await supabase.rpc("wms_registrar_perdida", {
    p_sku: p.skuId,
    p_bodega: p.bodegaId,
    p_unidades: p.unidades,
    p_desde: p.desde,
    p_hacia: p.hacia,
    p_nota: p.nota,
    p_usuario: usuario.id,
    p_registro: {
      pais_id: p.paisId,
      origen: p.origen,
      motivo: p.motivo,
      tienda: p.tienda,
      asume: p.asume,
      producto: `${p.producto.codigo} · ${p.producto.nombre}`.slice(0, 300),
      pruebas: p.pruebas ?? [],
      pedido: p.pedido ?? null,
      guia: p.guia ?? null,
      transportista: p.transportista ?? null,
      fecha_devolucion: p.fechaDevolucion ?? null,
      culpa_nuestra: p.culpaNuestra ?? false,
      creado_por_nombre: usuario.nombre || usuario.email,
    },
  });
  if (error || !data) return { error: errorDePerdida(error, "No se pudo guardar el registro.") };
  const r = data as Record<string, unknown>;
  return { id: (r.id as string | null) ?? null, numero: r.numero === null || r.numero === undefined ? null : Number(r.numero), registradas: Number(r.registradas), unidades: Number(r.unidades) };
}

/** El error de la base en palabras: los que escriben las funciones se muestran; los internos, no. */
export function errorDePerdida(error: { message: string; code?: string } | null, porDefecto: string): string {
  if (!error) return porDefecto;
  if (/schema cache|Could not find the function/i.test(error.message)) return SIN_MIGRACION_1072;
  return error.code === "P0001" && error.message.length < 200 ? error.message : porDefecto;
}
