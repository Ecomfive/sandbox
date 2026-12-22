import { notFound } from "next/navigation";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { getUsuarioActual } from "@/lib/auth";
import { createServiceClientGlobal } from "@/lib/supabase/server";
import { ESPACIO_1_ID, creacionActiva } from "@/lib/espacios/constantes";
import { PanelEspacios, type EspacioFila, type PersonaFila } from "./panel-espacios";

export const metadata = { title: "Espacios" };
export const dynamic = "force-dynamic";

/**
 * Ajustes › Espacios (solo quien administra la plataforma). Un espacio es una operación aparte: sus tiendas, su gente, sus roles, sus datos. Quien está en uno
 * no ve nada del otro. Para cualquier otra persona esta página «no existe» (404), igual que una dirección inventada.
 */
export default async function EspaciosPage() {
  const usuario = await getUsuarioActual();
  if (!usuario?.espacio?.adminPlataforma) notFound();

  // Esta pantalla cruza espacios a propósito: usa el cliente sin filtro.
  const db = createServiceClientGlobal();
  const [espacios, miembros, personas, roles, tiendas] = await Promise.all([
    db.from("workspaces").select("id, nombre, activo, creado_en").order("creado_en"),
    db.from("workspace_miembros").select("workspace_id, perfil_id, rol_id, activo"),
    db.from("perfiles").select("id, nombre, email, activo").eq("activo", true).order("nombre"),
    db.from("roles").select("id, nombre, workspace_id").order("nombre"),
    db.from("fin_unidades").select("workspace_id, id").limit(5000),
  ]);
  if (espacios.error || miembros.error || personas.error || roles.error) throw new Error("No se pudo leer la lista de espacios.");

  const tiendasPorEspacio = new Map<string, number>();
  for (const t of (tiendas.data ?? []) as { workspace_id: string }[]) tiendasPorEspacio.set(t.workspace_id, (tiendasPorEspacio.get(t.workspace_id) ?? 0) + 1);

  const filas: EspacioFila[] = (espacios.data ?? []).map((e) => ({
    id: e.id as string,
    nombre: e.nombre as string,
    esPrimero: e.id === ESPACIO_1_ID,
    tiendas: tiendasPorEspacio.get(e.id as string) ?? 0,
    roles: (roles.data ?? []).filter((r) => r.workspace_id === e.id).map((r) => ({ id: r.id as string, nombre: r.nombre as string })),
    miembros: (miembros.data ?? []).filter((m) => m.workspace_id === e.id).map((m) => ({ perfilId: m.perfil_id as string, rolId: (m.rol_id as string | null) ?? null, activo: !!m.activo })),
  }));
  const gente: PersonaFila[] = (personas.data ?? []).map((p) => ({ id: p.id as string, nombre: (p.nombre as string | null) || (p.email as string), email: p.email as string }));

  return (
    <Pagina ancho="media">
      <EncabezadoPagina titulo="Espacios">Operaciones que no se mezclan: cada una con sus tiendas y su gente. Quien está dentro de una no ve nada de la otra.</EncabezadoPagina>
      <PanelEspacios espacios={filas} personas={gente} puedeCrear={creacionActiva()} />
    </Pagina>
  );
}
