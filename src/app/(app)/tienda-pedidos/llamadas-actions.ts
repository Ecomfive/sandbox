"use server";

import { after } from "next/server";
import { getUsuarioActual, type UsuarioActual } from "@/lib/auth";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { cola8, completarLlamadas, faltaTablaLlamadas, pedidoDeLlamada, pedidosPorTelefono, SIN_MIGRACION_LLAMADAS, type PedidoDeTelefono } from "@/lib/llamadas/servidor";
import { apiZadarma, cuentaZadarma, ErrorZadarma, numeroEscrito, numeroParaLlamar, numeroPermitido, PAIS_NO_PERMITIDO, type CuentaZadarma } from "@/lib/llamadas/zadarma";
import { getPaisActual } from "@/lib/pais";
import { esAdministrador } from "@/lib/permisos/acceso";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { claveLimite, limitar, LIMITES } from "@/lib/seguridad/limite";
import { createServiceClient } from "@/lib/supabase/server";
import { mismaTiendaUnidad } from "@/lib/tienda/ordenes-finanzas";

// «Llamar» (19 dic 2026, pedido de Hernán): llama al cliente de un pedido con Zadarma. Dos formas:
// - Por la web (la de siempre en Costa Rica y Panamá: las asesoras llaman desde el teléfono web de Zadarma, my.zadarma.com/connect): el sistema anota la llamada y el navegador
//   la marca en ese teléfono web (con la extensión, o abriéndolo con el número escrito). No necesita las claves de Zadarma.
// - Por teléfono (para quien usa Zadarma en su teléfono): Zadarma hace sonar primero la SIP y, al contestar, marca al cliente (necesita las claves y la SIP del país).
// En las dos, el historial de Zadarma completa cuánto duró y si contestó, y queda quién pulsó.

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
  /** La SIP desde la que salió (las del teléfono web de Zadarma no tienen `quien`). */
  sip: string | null;
  solicitadaEn: string;
  estado: "solicitada" | "error";
  error: string | null;
  inicio: string | null;
  duracion: number | null;
  disposicion: string | null;
}

const COLUMNAS = "id, orden_id, numero_pedido, telefono, usuario_nombre, sip, solicitada_en, estado, error, inicio, duracion, disposicion";
const aLlamada = (f: Record<string, unknown>): Llamada => ({
  id: f.id as string,
  ordenId: (f.orden_id as string | null) ?? null,
  numeroPedido: (f.numero_pedido as string | null) ?? null,
  telefono: String(f.telefono ?? ""),
  quien: (f.usuario_nombre as string | null) ?? null,
  sip: (f.sip as string | null) ?? null,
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

/** Los países que llaman con Zadarma (por la web no hacen falta las claves), para mostrar «Llamar» solo ahí. */
const PAISES_ZADARMA = ["CR", "PA"];
export async function paisesConZadarma(): Promise<string[]> {
  const usuario = await getUsuarioActual();
  if (!usuario || !edita(usuario)) return [];
  return PAISES_ZADARMA;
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
/**
 * Lo que dice Zadarma de las llamadas (duración, grabación) se espera como mucho 1,5 s (21 dic 2026, velocidad: antes hasta 20 s y la ficha se quedaba esperando). Si
 * tarda más, se termina después de responder y aparece en la siguiente lectura.
 */
async function completarSinTrabar(supabase: ReturnType<typeof createServiceClient>, cuenta: CuentaZadarma) {
  const tarea = completarLlamadas(supabase, cuenta).catch(() => undefined);
  const listo = await Promise.race([tarea.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 1_500))]);
  if (!listo) {
    try {
      after(() => tarea);
    } catch {
      // fuera de una petición: la tarea sigue sola
    }
  }
}

export async function llamadasDelPedido(ordenId: string): Promise<LlamadasDelPedido> {
  const usuario = await getUsuarioActual();
  if (!usuario || !ve(usuario)) return { disponible: false, motivo: "Sin acceso.", puedeLlamar: false, llamadas: [] };
  const p = await pedidoParaLlamar(usuario, ordenId);
  if (!p) return { disponible: false, motivo: "No se encontró el pedido.", puedeLlamar: false, llamadas: [] };
  const cuenta = await cuentaZadarma(p.codigoPais);
  const supabase = createServiceClient();
  if (cuenta) await completarSinTrabar(supabase, cuenta);
  // Las del pedido y las que se le hicieron a su teléfono (también desde el teléfono web de Zadarma, aunque no se sepa de qué pedido eran).
  const c = cola8(p.telefono);
  const filtro = c.length === 8 ? `orden_id.eq.${p.id},telefono.like.*${c}` : `orden_id.eq.${p.id}`;
  const { data, error } = await supabase.from("ven_llamadas").select(`${COLUMNAS}, ven_ordenes(unidad_id)`).eq("pais_codigo", p.codigoPais).or(filtro).order("solicitada_en", { ascending: false }).limit(50);
  if (error) return { disponible: !!cuenta, puedeLlamar: false, llamadas: [], sinMigracion: faltaTablaLlamadas(error.message), motivo: faltaTablaLlamadas(error.message) ? SIN_MIGRACION_LLAMADAS : error.message };
  // El teléfono puede ser de un cliente que también compró en otra tienda: esas llamadas solo las ve quien ve esa tienda (28 dic 2026).
  const permitidas = await cargarTiendasPermitidas();
  const visibles = (data ?? []).filter((f) => {
    const o = (Array.isArray(f.ven_ordenes) ? f.ven_ordenes[0] : f.ven_ordenes) as { unidad_id?: string | null } | null;
    return permitidas === null || f.orden_id === p.id || puedeVerUnidad(permitidas, o?.unidad_id ?? null);
  });
  const zadarma = PAISES_ZADARMA.includes(p.codigoPais);
  return {
    disponible: zadarma,
    motivo: !zadarma ? `${p.paisNombre} todavía no llama con Zadarma.` : cuenta ? undefined : `Las llamadas se anotan; cuánto duraron y si contestaron llega cuando se pongan las claves de Zadarma de ${p.paisNombre}.`,
    puedeLlamar: zadarma && edita(usuario),
    llamadas: visibles.map((f) => aLlamada(f)),
  };
}

/** Por qué no se puede llamar a ese número ahora: país no permitido (salvo administradores) o demasiadas llamadas de esta persona. null si se puede. Suma la llamada. */
async function frenoDeLlamada(usuario: UsuarioActual, numero: string): Promise<string | null> {
  if (!numeroPermitido(numero) && !esAdministrador(usuario)) return PAIS_NO_PERMITIDO;
  if (!(await limitar(claveLimite("llamar-hora", usuario.id), LIMITES.llamarHora))) return "Llegaste al tope de llamadas por hora. Espera un rato y vuelve a llamar.";
  if (!(await limitar(claveLimite("llamar-dia", usuario.id), LIMITES.llamarDia))) return "Llegaste al tope de llamadas de hoy. Si hace falta seguir, avísale a un administrador.";
  return null;
}

/** Pide la llamada a Zadarma y la anota. `primeroElNumero`: suena primero el número llamado (la llamada de prueba); si no, primero la SIP de las asesoras. */
async function pedirLlamada(
  usuario: UsuarioActual,
  cuenta: CuentaZadarma & { sip: string },
  numero: string,
  pedido: { id: string; numero: string; tiendaId: string | null } | null,
  primeroElNumero = false,
): Promise<{ ok: true; texto: string } | { error: string }> {
  const freno = await frenoDeLlamada(usuario, numero);
  if (freno) return { error: freno };
  const supabase = createServiceClient();
  let error: string | null = null;
  try {
    // `to` con «+»: sin él, Zadarma le pone el código del país de la cuenta (Panamá) y marca otro número (prueba del 19 dic 2026: 507 584…).
    await apiZadarma(cuenta, "/v1/request/callback/", { from: cuenta.sip, to: `+${numero}`, sip: cuenta.sip, ...(primeroElNumero ? { predicted: "1" } : {}) });
  } catch (e) {
    error = e instanceof ErrorZadarma ? e.message : `No se pudo llamar (${e instanceof Error ? e.message : String(e)}).`;
  }
  const { error: eLog } = await supabase.from("ven_llamadas").insert({
    pais_codigo: cuenta.pais,
    orden_id: pedido?.id ?? null,
    tienda_id: pedido?.tiendaId ?? null,
    numero_pedido: pedido?.numero ?? null,
    telefono: numero,
    sip: cuenta.sip,
    usuario_id: usuario.id,
    usuario_nombre: (usuario.nombre || usuario.email || "").trim() || null,
    estado: error ? "error" : "solicitada",
    error,
  });
  if (error) return { error };
  const sinRegistro = eLog && faltaTablaLlamadas(eLog.message) ? " Ojo: la llamada no quedó en el registro (falta la migración 1056)." : "";
  return {
    ok: true,
    texto: primeroElNumero
      ? `Zadarma está llamando a +${numero}: al contestar, pasa a la SIP ${cuenta.sip}.${sinRegistro}`
      : `Contesta en el teléfono de Zadarma (SIP ${cuenta.sip}): primero suena el tuyo y, al contestar, Zadarma llama al cliente.${sinRegistro}`,
  };
}

/** Llama al cliente del pedido: suena primero la SIP de las asesoras y, al contestar, Zadarma marca al cliente. */
export async function llamarCliente(ordenId: string): Promise<{ ok: true; texto: string } | { error: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !edita(usuario)) return { error: "No tienes permiso para llamar desde los pedidos." };
  const p = await pedidoParaLlamar(usuario, ordenId);
  if (!p) return { error: "No se encontró el pedido." };
  const cuenta = await cuentaZadarma(p.codigoPais);
  if (!cuenta) return { error: `${p.paisNombre} todavía no tiene Zadarma conectado.` };
  if (!cuenta.sip) return { error: `Falta elegir la SIP con que se llama en ${p.paisNombre}.` };
  const numero = numeroParaLlamar(p.telefono ?? "", p.codigoPais);
  if (!numero) return { error: "El pedido no tiene un teléfono válido para llamar." };
  return pedirLlamada(usuario, { ...cuenta, sip: cuenta.sip }, numero, { id: p.id, numero: p.numero, tiendaId: p.tiendaId });
}

/** El número escrito, el país de la pantalla y el pedido de ese número (si lo hay). Por teléfono (`conSip`) hace falta además la cuenta de Zadarma con su SIP. */
async function numeroDelPais(texto: string, conSip = true) {
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const cuenta = await cuentaZadarma(pais.codigo);
  if (!PAISES_ZADARMA.includes(pais.codigo)) return { error: `${pais.nombre} todavía no llama con Zadarma.` } as const;
  if (conSip && (!cuenta || !cuenta.sip)) return { error: `${pais.nombre} todavía no tiene Zadarma conectado para llamar por teléfono: llama por la web.` } as const;
  const numero = numeroEscrito(texto, pais.codigo);
  if (!numero) return { error: "Ese número no se entiende: escríbelo como en el ejemplo." } as const;
  const pedidos = await pedidosPorTelefono(supabase, pais.codigo, new Set([cola8(numero)])).catch(() => new Map<string, PedidoDeTelefono[]>());
  const permitidas = await cargarTiendasPermitidas();
  const p = pedidoDeLlamada(pedidos.get(cola8(numero))?.filter((x) => permitidas === null || puedeVerUnidad(permitidas, x.unidadId ?? null)), Date.now());
  return { pais: pais.codigo, cuenta: cuenta && cuenta.sip ? { ...cuenta, sip: cuenta.sip } : null, numero, pedido: p ? { id: p.id, numero: p.numero, tiendaId: null } : null } as const;
}

/** «Llamar» de Gestión de tienda: a un número escrito (del país de la pantalla, o de otro con + y su código). Si el número es de un pedido, queda en su ficha. */
export async function llamarNumero(texto: string): Promise<{ ok: true; texto: string } | { error: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !edita(usuario)) return { error: "No tienes permiso para llamar desde Gestión de tienda." };
  const r = await numeroDelPais(String(texto ?? "").slice(0, 40));
  if ("error" in r) return { error: r.error ?? "No se pudo llamar." };
  if (!r.cuenta) return { error: "Falta la cuenta de Zadarma del país." };
  const x = await pedirLlamada(usuario, r.cuenta, r.numero, r.pedido);
  return "ok" in x && r.pedido ? { ok: true, texto: `${x.texto} (Es del pedido ${r.pedido.numero}: queda en su ficha.)` } : x;
}

/** La llamada de prueba (solo administradores): suena primero el número escrito y, al contestar, pasa a la SIP de las asesoras. Sirve para probar que una llamada llega. */
export async function llamadaDePrueba(texto: string): Promise<{ ok: true; texto: string } | { error: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !esAdministrador(usuario)) return { error: "La llamada de prueba es solo para administradores." };
  const r = await numeroDelPais(String(texto ?? "").slice(0, 40));
  if ("error" in r) return { error: r.error ?? "No se pudo llamar." };
  if (!r.cuenta) return { error: "Falta la cuenta de Zadarma del país." };
  return pedirLlamada(usuario, r.cuenta, r.numero, null, true);
}

/**
 * Llamar por la web (19 dic 2026): anota la llamada (de un pedido o a un número escrito) y devuelve el número para marcarlo en el teléfono web de Zadarma de este navegador.
 * El historial de Zadarma la completa (duración, si contestó) al emparejarla por el número y la hora.
 */
export async function prepararLlamadaWeb(destino: { ordenId: string } | { texto: string }): Promise<{ ok: true; id: string | null; numero: string; pedido: string | null } | { error: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !edita(usuario)) return { error: "No tienes permiso para llamar desde Gestión de tienda." };
  let pais: string;
  let numero: string;
  let pedido: { id: string; numero: string; tiendaId: string | null } | null;
  if (destino && "ordenId" in destino) {
    const p = await pedidoParaLlamar(usuario, String(destino.ordenId ?? ""));
    if (!p) return { error: "No se encontró el pedido." };
    if (!PAISES_ZADARMA.includes(p.codigoPais)) return { error: `${p.paisNombre} todavía no llama con Zadarma.` };
    const n = numeroParaLlamar(p.telefono ?? "", p.codigoPais);
    if (!n) return { error: "El pedido no tiene un teléfono válido para llamar." };
    pais = p.codigoPais;
    numero = n;
    pedido = { id: p.id, numero: p.numero, tiendaId: p.tiendaId };
  } else {
    const r = await numeroDelPais(String((destino as { texto?: unknown })?.texto ?? "").slice(0, 40), false);
    if ("error" in r) return { error: r.error ?? "No se pudo llamar." };
    pais = r.pais;
    numero = r.numero;
    pedido = r.pedido;
  }
  const freno = await frenoDeLlamada(usuario, numero);
  if (freno) return { error: freno };
  const { data, error } = await createServiceClient()
    .from("ven_llamadas")
    .insert({
      pais_codigo: pais,
      orden_id: pedido?.id ?? null,
      tienda_id: pedido?.tiendaId ?? null,
      numero_pedido: pedido?.numero ?? null,
      telefono: numero,
      sip: null,
      usuario_id: usuario.id,
      usuario_nombre: (usuario.nombre || usuario.email || "").trim() || null,
      estado: "solicitada",
    })
    .select("id")
    .maybeSingle();
  // Sin la tabla (migración 1056) igual se llama: solo no queda anotada.
  if (error && !faltaTablaLlamadas(error.message)) return { error: error.message };
  return { ok: true, id: (data?.id as string | undefined) ?? null, numero, pedido: pedido?.numero ?? null };
}

/** La llamada por la web no salió (el teléfono web estaba en otra llamada, sin sesión…): queda «No salió» con el motivo. */
export async function noSalioLlamadaWeb(id: string, motivo: string): Promise<void> {
  const usuario = await getUsuarioActual();
  if (!usuario || !edita(usuario) || !UUID.test(String(id ?? ""))) return;
  await createServiceClient()
    .from("ven_llamadas")
    .update({ estado: "error", error: String(motivo ?? "No salió.").slice(0, 300) })
    .eq("id", id)
    .eq("usuario_id", usuario.id)
    .is("zadarma_id", null);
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
  const cuenta = await cuentaZadarma(pais.codigo);
  if (cuenta) await completarSinTrabar(supabase, cuenta);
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
