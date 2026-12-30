// Quién puede abrir las pantallas de los bancos (30 dic 2026): por rol y por permiso propio. Lo usan Control (la lista de personas) y el aviso (a quién y a qué página lo lleva).

import type { SupabaseClient } from "@supabase/supabase-js";
import { armarPersonasConAcceso, type PerfilConRol } from "@/lib/acceso-seccion";

export const MODULO_CONTROL = "bancos-control";
export const MODULOS_BANCOS = ["conciliacion-bancaria", "cobros-tiendas", "extractos", MODULO_CONTROL] as const;
export type ModuloBanco = (typeof MODULOS_BANCOS)[number];

export interface PersonaBanco {
  id: string;
  nombre: string;
  rol: string;
  /** Qué abre y si solo mira. */
  modulos: Partial<Record<ModuloBanco, "lectura" | "edicion">>;
}

export async function personasDeBancos(supabase: SupabaseClient): Promise<PersonaBanco[]> {
  const [perfiles, roles, deRol, propios] = await Promise.all([
    supabase.from("perfiles").select("id, nombre, email, avatar_url, rol_id, activo").eq("activo", true),
    supabase.from("roles").select("id, nombre"),
    supabase.from("permisos_rol").select("rol_id, modulo, solo_lectura").in("modulo", [...MODULOS_BANCOS]),
    supabase.from("permisos_persona").select("perfil_id, modulo, nivel").in("modulo", [...MODULOS_BANCOS]),
  ]);
  for (const r of [perfiles, roles, deRol, propios]) if (r.error) throw new Error(r.error.message);
  const nombres = new Map((roles.data ?? []).map((r) => [r.id as string, r.nombre as string]));
  const personas = new Map<string, PersonaBanco>();
  for (const m of MODULOS_BANCOS) {
    const lista = armarPersonasConAcceso(
      (perfiles.data ?? []) as PerfilConRol[],
      (deRol.data ?? []).filter((x) => x.modulo === m).map((x) => ({ rol_id: x.rol_id as string, rol: nombres.get(x.rol_id as string) ?? "Sin rol", solo_lectura: !!x.solo_lectura })),
      (propios.data ?? []).filter((x) => x.modulo === m).map((x) => ({ perfil_id: x.perfil_id as string, nivel: x.nivel })) as Parameters<typeof armarPersonasConAcceso>[2],
      nombres,
    );
    for (const p of lista) {
      const ya = personas.get(p.id) ?? { id: p.id, nombre: p.nombre || p.email || "Sin nombre", rol: p.rol, modulos: {} };
      ya.modulos[m] = p.soloLectura ? "lectura" : "edicion";
      personas.set(p.id, ya);
    }
  }
  return [...personas.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}
