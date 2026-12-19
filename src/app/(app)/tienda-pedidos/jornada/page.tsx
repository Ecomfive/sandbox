import { FaltaMigracionTienda, SinTiendas } from "@/components/tienda/barra-tienda";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { esAdministrador } from "@/lib/permisos/acceso";
import { cargarJornada } from "@/lib/jornada/datos";
import { getPaisActual } from "@/lib/pais";
import { createServiceClient } from "@/lib/supabase/server";
import { tiendasDeLaPersona } from "@/lib/tienda/acceso";
import { zonaElegida } from "@/lib/zona-horaria";
import { PanelJornada } from "./panel-jornada";

export const metadata = { title: "Jornada de asesores" };

export const dynamic = "force-dynamic";

const texto = (x: string | string[] | undefined) => (typeof x === "string" && x ? x : null);

/**
 * Pedidos de tienda › Jornada de asesores (14 dic 2026, pedido de Beatriz; prototipo aprobado). Compara el horario de cada asesor con el tiempo que de verdad estuvo
 * en el sistema (`actividad_minutos`, la medida de Rendimiento). Los horarios están en hora de Venezuela (o la que se elija en «Horarios y reglas») y el sistema mide en
 * hora de Panamá: todo se pasa a una sola hora. Módulo «tienda-jornada»: Beatriz y quien tiene Rendimiento. Cada persona ve solo sus tiendas.
 */
export default async function JornadaAsesoresPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const usuario = await requireModulo("tienda-jornada");
  const sp = await searchParams;
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const { tiendas, faltaMigracion } = await tiendasDeLaPersona(supabase, pais.id, undefined);
  if (faltaMigracion || !tiendas.length)
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-5">
        <EncabezadoPagina titulo="Jornada de asesores" oculto />
        {faltaMigracion ? <FaltaMigracionTienda /> : <SinTiendas pais={pais.nombre} />}
      </Pagina>
    );
  const puedeEditar = !usuario.modulosSoloLectura.includes("tienda-jornada");
  const datos = await cargarJornada(supabase, tiendas.map((t) => ({ id: t.id, nombre: t.nombre })), texto(sp.semana), await zonaElegida());
  if (!datos)
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-5">
        <EncabezadoPagina titulo="Jornada de asesores" oculto />
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">Falta correr la migración 1023 (Jornada de asesores) en Supabase.</p>
      </Pagina>
    );
  // Quien no es administrador solo puede agregar a gente de tienda (la acción lo vuelve a revisar): la lista no trae a los demás.
  const admin = esAdministrador(usuario);
  const { data: perfiles } = puedeEditar
    ? await (admin ? supabase.from("perfiles").select("id, nombre, email").eq("activo", true) : supabase.from("perfiles").select("id, nombre, email").eq("activo", true).not("tiendas_permitidas", "is", null)).order("nombre")
    : { data: [] };
  const candidatos = (perfiles ?? []).map((p) => ({ id: p.id as string, nombre: ((p.nombre as string | null) || (p.email as string)) ?? "" }));

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-5">
      <EncabezadoPagina titulo="Jornada de asesores" oculto />
      <PanelJornada datos={datos} candidatos={candidatos} puedeEditar={puedeEditar} />
    </Pagina>
  );
}
