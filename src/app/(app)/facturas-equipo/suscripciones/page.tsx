import { EncabezadoAF4 } from "@/components/af4/encabezado-af4";
import { EstadoVacioAF4 } from "@/components/af4/estado-af4";
import { Pagina } from "@/components/ui/pagina";
import { hoyPanama } from "@/lib/af4/fecha";
import { requireModulo } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { leerSuscripciones } from "../datos";
import { TablaSuscripciones } from "./tabla-suscripciones";

export const metadata = { title: "Suscripciones · Facturas del equipo" };
export const dynamic = "force-dynamic";

/** Las apps y servicios que nos cobran: cada servicio en cada correo, con su día de cobro y el próximo. Quien no revisa ve solo las suyas. */
export default async function SuscripcionesPage() {
  const usuario = await requireModulo("facturas-equipo");
  const revisa = usuario.modulos.includes("revisar-facturas");
  const supabase = createServiceClient();
  const [todas, unidades, tipos] = await Promise.all([
    leerSuscripciones(supabase),
    supabase.from("fin_unidades").select("id, nombre"),
    supabase.from("fin_tipos").select("id, nombre"),
  ]);
  if (todas === null) {
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-6">
        <EncabezadoAF4 titulo="Suscripciones" imprimir={false} />
        <EstadoVacioAF4 titulo="Falta la base de Facturas del equipo">Correr la migración 1033 en Supabase.</EstadoVacioAF4>
      </Pagina>
    );
  }
  const filas = revisa ? todas : todas.filter((s) => s.responsableId === usuario.id);
  const nombres = (d: { id: string; nombre: string }[] | null) => Object.fromEntries((d ?? []).map((x) => [x.id, x.nombre]));
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-5">
      <EncabezadoAF4 titulo="Suscripciones" imprimir={false} />
      <TablaSuscripciones
        filas={filas}
        hoy={hoyPanama()}
        tiendas={nombres(unidades.data as { id: string; nombre: string }[] | null)}
        tipos={nombres(tipos.data as { id: string; nombre: string }[] | null)}
        puedeEscribir={revisa && !usuario.modulosSoloLectura.includes("revisar-facturas")}
      />
    </Pagina>
  );
}
