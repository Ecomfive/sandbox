// Pedidos de tienda › Jornada de asesores: cuando a un asesor le cambian los permisos de tienda, su Jornada se mueve con él (28 dic 2026, pedido de Jhokser). Lo de antes se queda en la
// tienda anterior y lo que haga desde el cambio cuenta en la nueva; con permisos de varias tiendas sale en todas. Lo llaman la ficha de permisos (en el momento del cambio) y la revisión
// automática de asesores (por si los permisos se cambiaron por otro camino). Solo servidor; nunca lanza.

import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarAuditoria } from "@/lib/auditoria";
import { hayCambioDeTiendas, planDeTiendas, primerDiaDeLaTiendaNueva, tiendasDeUnidades, type Ventana } from "./tiendas";
import { esZona, fechaEnZona, inicioDelDia, ZONA_POR_DEFECTO } from "./zona";

export interface TiendaBasica {
  id: string;
  nombre: string;
}

/**
 * Pone las temporadas abiertas del asesor al día con las tiendas de sus permisos (`deseadas`). Devuelve true si cambió algo. No hace nada si la persona no está en la Jornada, si no hay
 * tiendas que poner o si falta la migración 1240. El día en que empieza la tienda nueva es el del cambio si la persona todavía no había trabajado ese día; si ya había trabajado, el siguiente.
 */
export async function aplicarCambioDeTiendas(supabase: SupabaseClient, usuarioId: string, deseadas: string[], tiendas: TiendaBasica[], cuando: Date = new Date(), nombre?: string | null): Promise<boolean> {
  try {
    if (!deseadas.length) return false;
    const [fila, abiertasRes] = await Promise.all([
      supabase.from("jornada_asesores").select("usuario_id").eq("usuario_id", usuarioId).maybeSingle(),
      supabase.from("jornada_tiendas").select("id, tienda_id, desde").eq("usuario_id", usuarioId).is("hasta", null),
    ]);
    if (fila.error || abiertasRes.error || !fila.data) return false;
    const abiertas = (abiertasRes.data ?? []).map((v) => ({ id: v.id as string, tiendaId: v.tienda_id as string, desde: v.desde as string, hasta: null }) satisfies Ventana & { id: string });
    if (!hayCambioDeTiendas(abiertas.map((v) => v.tiendaId), deseadas)) return false;

    const { data: reglas } = await supabase.from("jornada_reglas").select("zona").eq("id", 1).maybeSingle();
    const zona = esZona(reglas?.zona) ? reglas.zona : ZONA_POR_DEFECTO;
    const dia = fechaEnZona(cuando, zona);
    const { count } = await supabase
      .from("actividad_minutos")
      .select("minuto", { count: "exact", head: true })
      .eq("usuario_id", usuarioId)
      .gte("minuto", new Date(inicioDelDia(dia, zona)).toISOString())
      .lt("minuto", cuando.toISOString());
    const primero = primerDiaDeLaTiendaNueva(dia, (count ?? 0) > 0);
    const plan = planDeTiendas(abiertas, deseadas, primero);

    const idDe = (tiendaId: string) => abiertas.find((v) => v.tiendaId === tiendaId)?.id;
    const quitar = plan.quitar.map(idDe).filter((x): x is string => !!x);
    if (quitar.length) await supabase.from("jornada_tiendas").delete().in("id", quitar);
    for (const c of plan.cerrar) {
      const id = idDe(c.tiendaId);
      if (id) await supabase.from("jornada_tiendas").update({ hasta: c.hasta }).eq("id", id);
    }
    // Si dos personas la revisan a la vez, el índice único deja pasar solo una: el error de la otra se ignora.
    if (plan.abrir.length) await supabase.from("jornada_tiendas").insert(plan.abrir.map((a) => ({ usuario_id: usuarioId, tienda_id: a.tiendaId, desde: a.desde })));
    // La tienda principal de la persona (la que ordena y la que usan las demás pantallas) es la primera de sus permisos.
    await supabase.from("jornada_asesores").update({ tienda_id: deseadas[0] }).eq("usuario_id", usuarioId);

    const nombreDe = (id: string) => tiendas.find((t) => t.id === id)?.nombre ?? "otra tienda";
    const antes = abiertas.map((v) => nombreDe(v.tiendaId)).join(", ") || "ninguna";
    await registrarAuditoria({
      accion: "cambiar_tienda_jornada",
      entidad: "jornada_asesores",
      entidadId: usuarioId,
      detalle: `${nombre ?? "Un asesor"}: de ${antes} a ${deseadas.map(nombreDe).join(", ")} en la jornada, desde el ${primero}`,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Lo que se llama al cambiar los permisos de una persona (ficha de Usuarios y roles): busca las tiendas de sus unidades y le mueve la Jornada. Si quedó sin límite de tiendas (null o vacío) no
 * hace nada. Devuelve true si cambió algo.
 */
export async function seguirLosPermisosDeTienda(supabase: SupabaseClient, usuarioId: string, unidades: string[] | null): Promise<boolean> {
  try {
    if (!unidades?.length) return false;
    const [u, t, p] = await Promise.all([
      supabase.from("fin_unidades").select("nombre").in("id", unidades),
      supabase.from("tiendas").select("id, nombre").order("orden"),
      supabase.from("perfiles").select("nombre").eq("id", usuarioId).maybeSingle(),
    ]);
    if (u.error || t.error) return false;
    const tiendas = (t.data ?? []).map((x) => ({ id: x.id as string, nombre: x.nombre as string }));
    const deseadas = tiendasDeUnidades((u.data ?? []).map((x) => ({ nombre: x.nombre as string })), tiendas);
    return await aplicarCambioDeTiendas(supabase, usuarioId, deseadas, tiendas, new Date(), (p.data?.nombre as string | null) ?? null);
  } catch {
    return false;
  }
}
