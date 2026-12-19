"use server";

import { getUsuarioActual, type UsuarioActual } from "@/lib/auth";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { completarLlamadas, faltaTablaLlamadas, SIN_MIGRACION_LLAMADAS } from "@/lib/llamadas/servidor";
import { apiZadarma, cuentaZadarma, ErrorZadarma, numeroParaLlamar } from "@/lib/llamadas/zadarma";
import { getPaisActual } from "@/lib/pais";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { createServiceClient } from "@/lib/supabase/server";
import { mismaTiendaUnidad } from "@/lib/tienda/ordenes-finanzas";

// «Llamar» (19 dic 2026, pedido de Hernán): llama al cliente de un pedido con la central de Zadarma del país. Zadarma primero hace sonar la SIP de las asesoras (en Costa Rica, la
// 62833, la de su teléfono web) y, cuando contestan, marca al cliente. El sistema anota quién pulsó y el historial de Zadarma completa cuánto duró y si contestó.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODULOS = ["tienda-pedidos", "tienda-confirmacion", "tienda-logistica"];
const edita = (u: UsuarioActual) => MODULOS.some((m) => u.modulos.includes(m) && !u.modulosSoloLectura.includes(m));
const ve = (u: UsuarioActual) => MODULOS.some((m) => u.modulos.includes(m));

export interface Llamada {
  id: string;
  ordenId: string | null;
  numeroPedido: string | null;
  telefono: string;
  quien: string | null;
  solicitadaEn: string;
  estado: "solicitada" | "error";
  error: string | null;
  inicio: string | null;
  duracion: number | null;
  disposicion: string | null;
}

const COLUMNAS = "id, orden_id, numero_pedido, telefono, usuario_nombre, solicitada_en, estado, error, inicio, duracion, disposicion";
const aLlamada = (f: Record<string, unknown>): Llamada => ({
  id: f.id as string,
  ordenId: (f.orden_id as string | null) ?? null,
  numeroPedido: (f.numero_pedido as string | null) ?? null,
  telefono: String(f.telefono ?? ""),
  quien: (f.usuario_nombre as string | null) ?? null,
  solicitadaEn: f.solicitada_en as string,
  estado: f.estado === "error" ? "error" : "solicitada",
  error: (f.error as string | null) ?? null,
  inicio: (f.inicio as string | null) ?? null,
  duracion: f.duracion === null || f.duracion === undefined ? null : Number(f.duracion),
  disposicion: (f.disposicion as string | null) ?? null,
});

/** El pedido, si la persona lo puede ver: su país, su tienda y el teléfono del cliente. */
async function pedidoParaLlamar(usuario: UsuarioActual, ordenId: string) {
  if (!UUID.test(String(ordenId ?? ""))) return null;
  const supabase = createServiceClient();
  const { data: o } = await supabase.from("ven_ordenes").select("id, numero, unidad_id, fin_unidades(nombre, pais_id, clase), ven_ordenes_clientes(telefono)").eq("id", ordenId).maybeSingle();
  const unidad = (o ? (Array.isArray(o.fin_unidades) ? o.fin_unidades[0] : o.fin_unidades) : null) as { nombre: string; pais_id: string; clase: string } | null;
  if (!o || !unidad || unidad.clase !== "tienda") return null;
  if (!puedeVerUnidad(await cargarTiendasPermitidas(), (o.unidad_id as string | null) ?? null)) return null;
  const [{ data: pais }, { data: tiendas }] = await Promise.all([
    supabase.from("paises").select("codigo, nombre").eq("id", unidad.pais_id).maybeSingle(),
    supabase.from("tiendas").select("id, nombre").eq("pais_id", unidad.pais_id),
  ]);
  const codigo = String(pais?.codigo ?? "");
  if (usuario.paisesPermitidos !== null && !puedeVerPais(usuario.paisesPermitidos, codigo || null)) return null;
  const cliente = (Array.isArray(o.ven_ordenes_clientes) ? o.ven_ordenes_clientes[0] : o.ven_ordenes_clientes) as { telefono?: string | null } | null;
  return {
    id: o.id as string,
    numero: String(o.numero ?? "").replace(/^#+/, ""),
    codigoPais: codigo,
    paisNombre: String(pais?.nombre ?? ""),
    tiendaId: ((tiendas ?? []).find((t) => mismaTiendaUnidad(t.nombre as string, unidad.nombre))?.id as string | undefined) ?? null,
    telefono: cliente?.telefono ?? null,
  };
}

/** Los países con Zadarma conectado (sus claves en Vercel), para mostrar «Llamar» solo donde se puede. */
export async function paisesConZadarma(): Promise<string[]> {
  const usuario = await getUsuarioActual();
  if (!usuario || !edita(usuario)) return [];
  return ["CR", "PA"].filter((c) => cuentaZadarma(c)?.sip);
}

export interface LlamadasDelPedido {
  /** Si el país tiene Zadarma conectado; si no, `motivo`. */
  disponible: boolean;
  motivo?: string;
  puedeLlamar: boolean;
  llamadas: Llamada[];
  sinMigracion?: boolean;
}

/** Las llamadas de un pedido (las más nuevas primero), completadas con el historial de Zadarma. */
export async function llamadasDelPedido(ordenId: string): Promise<LlamadasDelPedido> {
  const usuario = await getUsuarioActual();
  if (!usuario || !ve(usuario)) return { disponible: false, motivo: "Sin acceso.", puedeLlamar: false, llamadas: [] };
  const p = await pedidoParaLlamar(usuario, ordenId);
  if (!p) return { disponible: false, motivo: "No se encontró el pedido.", puedeLlamar: false, llamadas: [] };
  const cuenta = cuentaZadarma(p.codigoPais);
  const supabase = createServiceClient();
  if (cuenta) await completarLlamadas(supabase, cuenta);
  const { data, error } = await supabase.from("ven_llamadas").select(COLUMNAS).eq("orden_id", p.id).order("solicitada_en", { ascending: false }).limit(50);
  if (error) return { disponible: !!cuenta, puedeLlamar: false, llamadas: [], sinMigracion: faltaTablaLlamadas(error.message), motivo: faltaTablaLlamadas(error.message) ? SIN_MIGRACION_LLAMADAS : error.message };
  return {
    disponible: !!cuenta,
    motivo: cuenta ? undefined : `${p.paisNombre} todavía no tiene Zadarma conectado.`,
    puedeLlamar: !!cuenta && !!cuenta.sip && edita(usuario),
    llamadas: (data ?? []).map((f) => aLlamada(f)),
  };
}

/** Llama al cliente del pedido: suena primero la SIP de las asesoras y, al contestar, Zadarma marca al cliente. */
export async function llamarCliente(ordenId: string): Promise<{ ok: true; texto: string } | { error: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !edita(usuario)) return { error: "No tienes permiso para llamar desde los pedidos." };
  const p = await pedidoParaLlamar(usuario, ordenId);
  if (!p) return { error: "No se encontró el pedido." };
  const cuenta = cuentaZadarma(p.codigoPais);
  if (!cuenta) return { error: `${p.paisNombre} todavía no tiene Zadarma conectado.` };
  if (!cuenta.sip) return { error: `Falta elegir la SIP con que se llama en ${p.paisNombre}.` };
  const numero = numeroParaLlamar(p.telefono ?? "", p.codigoPais);
  if (!numero) return { error: "El pedido no tiene un teléfono válido para llamar." };
  const supabase = createServiceClient();
  const fila = {
    pais_codigo: cuenta.pais,
    orden_id: p.id,
    tienda_id: p.tiendaId,
    numero_pedido: p.numero,
    telefono: numero,
    sip: cuenta.sip,
    usuario_id: usuario.id,
    usuario_nombre: (usuario.nombre || usuario.email || "").trim() || null,
  };
  let error: string | null = null;
  try {
    await apiZadarma(cuenta, "/v1/request/callback/", { from: cuenta.sip, to: numero, sip: cuenta.sip });
  } catch (e) {
    error = e instanceof ErrorZadarma ? e.message : `No se pudo llamar (${e instanceof Error ? e.message : String(e)}).`;
  }
  const { error: eLog } = await supabase.from("ven_llamadas").insert({ ...fila, estado: error ? "error" : "solicitada", error });
  if (error) return { error };
  return {
    ok: true,
    texto: `Contesta en el teléfono de Zadarma (SIP ${cuenta.sip}): primero suena el tuyo y, al contestar, Zadarma llama al cliente.${eLog && faltaTablaLlamadas(eLog.message) ? " Ojo: la llamada no quedó en el registro (falta la migración 1056)." : ""}`,
  };
}

export interface RegistroLlamadas {
  pais: string;
  disponible: boolean;
  llamadas: Llamada[];
  motivo?: string;
}

/** Las últimas llamadas del país (pestaña «Llamadas»), solo de las tiendas que la persona puede ver. */
export async function registroLlamadas(): Promise<RegistroLlamadas> {
  const usuario = await getUsuarioActual();
  if (!usuario || !ve(usuario)) return { pais: "", disponible: false, llamadas: [], motivo: "Sin acceso." };
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const cuenta = cuentaZadarma(pais.codigo);
  if (cuenta) await completarLlamadas(supabase, cuenta);
  const { data, error } = await supabase
    .from("ven_llamadas")
    .select(`${COLUMNAS}, ven_ordenes(unidad_id)`)
    .eq("pais_codigo", pais.codigo)
    .order("solicitada_en", { ascending: false })
    .limit(300);
  if (error) return { pais: pais.nombre, disponible: !!cuenta, llamadas: [], motivo: faltaTablaLlamadas(error.message) ? SIN_MIGRACION_LLAMADAS : error.message };
  const permitidas = await cargarTiendasPermitidas();
  const visibles = (data ?? []).filter((f) => {
    const o = (Array.isArray(f.ven_ordenes) ? f.ven_ordenes[0] : f.ven_ordenes) as { unidad_id?: string | null } | null;
    return permitidas === null || puedeVerUnidad(permitidas, o?.unidad_id ?? null);
  });
  return { pais: pais.nombre, disponible: !!cuenta, llamadas: visibles.map((f) => aLlamada(f)) };
}
