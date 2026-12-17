// Carga de datos de servidor para «El equipo» y «Ritmo de confirmación» en Confirmación de tienda (1 dic 2026).

import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { cambioDeTexto, type EventoEtiqueta } from "./asesores";
import { resumirEquipoConfirmacion, type FilaEquipoConfirmacion, type PerfilEquipoConfirmacion } from "./confirmacion-equipo";
import type { Tienda } from "./datos";
import { sumarDias } from "./rango";

type FilaEvento = {
  orden_id: string;
  usuario: string | null;
  usuario_id?: string | null;
  creado_en: string;
  agregadas?: string[] | null;
  quitadas?: string[] | null;
  detalle: string | null;
};

/** Carga las filas de «El equipo» para las tiendas miradas en el rango `[desde, hasta]` (días de Panamá). */
export async function cargarEquipoConfirmacion({
  supabase,
  miradas,
  unidadDe,
  desde,
  hasta,
  ahora,
  programadosIds,
}: {
  supabase: SupabaseClient;
  miradas: Tienda[];
  unidadDe: Map<string, string>;
  desde: string;
  hasta: string;
  ahora: number;
  /** Puede venir todavía en camino: así esto se lee a la vez que los pedidos. */
  programadosIds: Set<string> | Promise<Set<string>>;
}): Promise<FilaEquipoConfirmacion[]> {
  if (!miradas.length) return [];

  const unidadesMiradas = new Set<string>();
  for (const t of miradas) {
    const u = unidadDe.get(t.id);
    if (u) unidadesMiradas.add(u);
  }
  if (!unidadesMiradas.size) return [];

  const leer = (de: string, a: string, columnas: string) =>
    traerTodasLasFilas<FilaEvento>((d, h) =>
      supabase
        .from("ven_orden_eventos")
        .select(columnas)
        .eq("tipo", "etiqueta")
        .gte("creado_en", `${de}T00:00:00-05:00`)
        .lt("creado_en", `${a}T00:00:00-05:00`)
        .order("creado_en")
        .range(d, h) as unknown as PromiseLike<{ data: FilaEvento[] | null; error: unknown }>,
    );
  const leerConViejo = (de: string, a: string) =>
    leer(de, a, "orden_id, usuario, usuario_id, creado_en, agregadas, quitadas, detalle").catch(() =>
      leer(de, a, "orden_id, usuario, creado_en, detalle").catch(() => [] as FilaEvento[]),
    );

  const finExclusivo = sumarDias(hasta, 1);
  const hace30 = sumarDias(hasta, -30);

  // Eventos del rango elegido + muestra reciente de 30 días para incluir asesoras habituales aunque hoy lleven 0.
  const [filas, recientesRes, perfilesRes] = await Promise.all([
    leerConViejo(desde, finExclusivo),
    supabase
      .from("ven_orden_eventos")
      .select("orden_id, usuario_id")
      .eq("tipo", "etiqueta")
      .gte("creado_en", `${hace30}T00:00:00-05:00`)
      .not("usuario_id", "is", null)
      .order("creado_en", { ascending: false })
      .limit(1000),
    supabase.from("perfiles").select("id, nombre, email, avatar_url, ultima_actividad_en, tiendas_permitidas, rol_id").eq("activo", true),
  ]);
  // Solo quienes pueden modificar Pedidos o Confirmación de tienda (16 dic 2026: salía una persona de marketing que no confirma pedidos). Sin los permisos legibles, no se filtra.
  const editan = await quienesEditanConfirmacion(supabase);

  const recientes = (recientesRes.data ?? []) as { orden_id: string; usuario_id: string | null }[];
  const todosOrdenIds = [...new Set([...filas.map((f) => f.orden_id), ...recientes.map((r) => r.orden_id)])];
  const ordenesMiradas = new Set<string>();
  const tandas: string[][] = [];
  for (let i = 0; i < todosOrdenIds.length; i += 300) tandas.push(todosOrdenIds.slice(i, i + 300));
  const encontradas = await Promise.all(tandas.map((tanda) => supabase.from("ven_ordenes").select("id, unidad_id").in("id", tanda)));
  for (const { data: ordenes } of encontradas)
    for (const o of ordenes ?? []) {
      if (unidadesMiradas.has(o.unidad_id as string)) ordenesMiradas.add(o.id as string);
    }

  // Quiénes gestionan estas tiendas: quienes tocaron pedidos de estas tiendas en el rango o últimos 30 días, o tienen su unidad asignada en tiendas_permitidas.
  const usuariosEquipo = new Set<string>();
  for (const f of filas) if (f.usuario_id && ordenesMiradas.has(f.orden_id)) usuariosEquipo.add(f.usuario_id);
  for (const r of recientes) if (r.usuario_id && ordenesMiradas.has(r.orden_id)) usuariosEquipo.add(r.usuario_id);

  const perfiles = new Map<string, PerfilEquipoConfirmacion>();
  for (const p of (perfilesRes.data ?? []) as {
    id: string;
    nombre: string | null;
    email: string;
    avatar_url: string | null;
    ultima_actividad_en: string | null;
    tiendas_permitidas: string[] | null;
    rol_id?: string | null;
  }[]) {
    if (editan && !editan(p.id, p.rol_id ?? null)) continue;
    const asignadaAqui = Array.isArray(p.tiendas_permitidas) && p.tiendas_permitidas.some((u) => unidadesMiradas.has(u));
    if (!usuariosEquipo.has(p.id) && !asignadaAqui) continue;
    perfiles.set(p.id, {
      id: p.id,
      nombre: ((p.nombre ?? "").trim() || p.email).trim(),
      email: p.email,
      avatarUrl: p.avatar_url ?? null,
      ultimaActividadEn: p.ultima_actividad_en ?? null,
    });
  }

  // Minutos activos en el sistema dentro del rango elegido para las personas del equipo.
  const idsParaMinutos = [...perfiles.keys()];
  const minutosPorUsuario = new Map<string, number>();
  if (idsParaMinutos.length) {
    const filasMinutos = await traerTodasLasFilas<{ usuario_id: string; minuto: string }>((d, h) =>
      supabase
        .from("actividad_minutos")
        .select("usuario_id, minuto")
        .in("usuario_id", idsParaMinutos)
        .gte("minuto", `${desde}T00:00:00-05:00`)
        .lt("minuto", `${finExclusivo}T00:00:00-05:00`)
        .order("minuto")
        .range(d, h) as unknown as PromiseLike<{ data: { usuario_id: string; minuto: string }[] | null; error: unknown }>,
    ).catch(() => []);
    for (const m of filasMinutos) {
      minutosPorUsuario.set(m.usuario_id, (minutosPorUsuario.get(m.usuario_id) ?? 0) + 1);
    }
  }

  const eventos: EventoEtiqueta[] = filas.map((f) => {
    const viejo = Array.isArray(f.agregadas) ? null : cambioDeTexto(f.detalle);
    return {
      ordenId: f.orden_id,
      usuarioId: f.usuario_id ?? null,
      usuario: f.usuario,
      creadoEn: f.creado_en,
      agregadas: viejo ? viejo.agregadas : (f.agregadas ?? []),
      quitadas: viejo ? viejo.quitadas : (f.quitadas ?? []),
    };
  });

  return resumirEquipoConfirmacion({
    eventos,
    ordenesMiradas,
    programadosIds: await programadosIds,
    perfiles,
    minutosPorUsuario,
    ahora,
  });
}


const MODULOS_QUE_CONFIRMAN = ["tienda-pedidos", "tienda-confirmacion"];

/**
 * Quién puede modificar Pedidos o Confirmación de tienda: su rol lo da con edición o un permiso propio de edición (que manda sobre el rol; uno de «sin acceso» o «lectura» lo quita).
 * Devuelve null si no se pudieron leer los permisos (entonces no se filtra a nadie).
 */
async function quienesEditanConfirmacion(supabase: SupabaseClient): Promise<((perfilId: string, rolId: string | null) => boolean) | null> {
  const [roles, propios] = await Promise.all([
    supabase.from("permisos_rol").select("rol_id, modulo, solo_lectura").in("modulo", MODULOS_QUE_CONFIRMAN),
    supabase.from("permisos_persona").select("perfil_id, modulo, nivel").in("modulo", MODULOS_QUE_CONFIRMAN),
  ]);
  if (roles.error) return null;
  const rolEdita = new Set(((roles.data ?? []) as { rol_id: string; modulo: string; solo_lectura: boolean }[]).filter((r) => !r.solo_lectura).map((r) => `${r.rol_id}|${r.modulo}`));
  const propio = new Map<string, string>();
  for (const p of propios.error ? [] : ((propios.data ?? []) as { perfil_id: string; modulo: string; nivel: string }[])) propio.set(`${p.perfil_id}|${p.modulo}`, p.nivel);
  // Por módulo: lo propio manda sobre el rol.
  return (perfilId, rolId) => MODULOS_QUE_CONFIRMAN.some((m) => (propio.has(`${perfilId}|${m}`) ? propio.get(`${perfilId}|${m}`) === "edicion" : rolId !== null && rolEdita.has(`${rolId}|${m}`)));
}
