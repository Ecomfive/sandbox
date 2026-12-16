import { EncabezadoAF4 } from "@/components/af4/encabezado-af4";
import { EstadoVacioAF4 } from "@/components/af4/estado-af4";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { UNIDAD_SIN_ASIGNAR } from "@/lib/finanzas/libro-excel";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { createServiceClient } from "@/lib/supabase/server";
import { leerFacturas, leerSuscripciones } from "../datos";
import { Bandeja } from "./bandeja";

export const metadata = { title: "Bandeja de revisión · Facturas del equipo" };
export const dynamic = "force-dynamic";

export default async function BandejaPage() {
  const usuario = await requireModulo("revisar-facturas");
  const supabase = createServiceClient();
  const [facturas, suscripciones, permitidas, unidades, tipos, cuentas] = await Promise.all([
    leerFacturas(supabase, null),
    leerSuscripciones(supabase),
    cargarTiendasPermitidas(),
    supabase.from("fin_unidades").select("id, nombre").eq("activo", true).neq("nombre", UNIDAD_SIN_ASIGNAR).order("orden"),
    supabase.from("fin_tipos").select("id, nombre, seccion").order("orden"),
    supabase.from("fin_cuentas").select("id, nombre").eq("activo", true).order("nombre"),
  ]);
  if (facturas === null || suscripciones === null) {
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-6">
        <EncabezadoAF4 titulo="Bandeja de revisión" imprimir={false} />
        <EstadoVacioAF4 titulo="Falta la base de Facturas del equipo">Correr la migración 1033 en Supabase.</EstadoVacioAF4>
      </Pagina>
    );
  }
  const tiendas = ((unidades.data ?? []) as { id: string; nombre: string }[]).filter((u) => !permitidas || puedeVerUnidad(permitidas, u.id));
  const puedeEscribir = !usuario.modulosSoloLectura.includes("revisar-facturas") && usuario.modulos.includes("libro-movimientos") && !usuario.modulosSoloLectura.includes("libro-movimientos");
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-5">
      <EncabezadoAF4 titulo="Bandeja de revisión" imprimir={false} />
      <Bandeja
        facturas={facturas}
        suscripciones={suscripciones.map((s) => ({ id: s.id, unidadId: s.unidadId, tipoId: s.tipoId, cuentaId: s.cuentaId, enEerr: s.enEerr, enFlujo: s.enFlujo, registrarSolo: s.registrarSolo, correoCuenta: s.correoCuenta }))}
        tiendas={tiendas}
        tipos={((tipos.data ?? []) as { id: string; nombre: string; seccion: string | null }[]).map((t) => ({ id: t.id, nombre: t.seccion ? `${t.nombre} · ${t.seccion}` : t.nombre }))}
        cuentas={(cuentas.data ?? []) as { id: string; nombre: string }[]}
        puedeEscribir={puedeEscribir}
      />
    </Pagina>
  );
}
