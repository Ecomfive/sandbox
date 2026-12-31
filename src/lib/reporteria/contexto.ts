// Reportería de pedidos: lo que comparten todas sus páginas: quién es, qué puede hacer, qué tiendas ve, y la tienda y el mes que se miran. Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { getUsuarioActual, requireModulo, requirePanel, type UsuarioActual } from "@/lib/auth";
import { diaEnPanama } from "@/lib/dia-panama";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { filtrarUnidades } from "@/lib/finanzas/tiendas-permitidas";
import { veCostosDeTienda } from "@/lib/permisos/costos-tienda";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { createServiceClient } from "@/lib/supabase/server";
import { esMesImportado, mesElegido, mesesDeReporteria, tiendasDeReporteria } from "./periodo";

/** Seguimiento y control: ve todo y edita a mano. */
export const MODULO_REPORTERIA = "tienda-reporteria";
/** Quien concilia: Cobros y acreditación y, en Cargas y control, el informe de pagos de Servientrega (30 dic 2026). */
export const MODULO_ACREDITAR = "tienda-reporteria-acreditar";

/** Los únicos que autorizan cambiar un pedido cerrado (23 dic 2026, María José: ella, Maryelis Torres, Gabriela y Carmen Delgado). Ser administrador no alcanza. */
export const MODULO_AUTORIZAR = "tienda-reporteria-autorizar";

export interface PermisosRep {
  editar: boolean;
  acreditar: boolean;
  /** Autoriza los cambios de un pedido cerrado. */
  autorizar: boolean;
}

const escribe = (u: UsuarioActual, m: string) => u.modulos.includes(m) && !u.modulosSoloLectura.includes(m);
export const permisosRep = (u: UsuarioActual): PermisosRep => ({
  editar: escribe(u, MODULO_REPORTERIA),
  acreditar: escribe(u, MODULO_ACREDITAR),
  autorizar: escribe(u, MODULO_AUTORIZAR),
});

export interface ContextoRep {
  supabase: SupabaseClient;
  permisos: PermisosRep;
  tiendas: { id: string; nombre: string }[];
  tienda: { id: string; nombre: string } | null;
  meses: string[];
  mes: string;
  importado: boolean;
  hoy: string;
  /** Entró por el permiso de conciliar, sin el de la Reportería completa. */
  soloConcilia: boolean;
  /** Con tiendas limitadas, o con «Costos y márgenes» oculto en sus permisos, no se muestran. */
  conCostos: boolean;
  /** Ve todas las tiendas: los informes de Servientrega traen los pagos de las tres. */
  veTodas: boolean;
}

export async function contextoReporteria(sp: Record<string, string | string[] | undefined>, pestana: "cobros" | "control" | "otra" = "otra"): Promise<ContextoRep> {
  let usuario: UsuarioActual;
  if (pestana !== "otra") {
    const u = await getUsuarioActual();
    usuario = u?.modulos.includes(MODULO_ACREDITAR) ? u : await requireModulo(MODULO_REPORTERIA);
  } else usuario = await requirePanel("/tienda-reporteria", MODULO_REPORTERIA);
  const supabase = createServiceClient();
  const hoy = diaEnPanama();
  const permitidas = await cargarTiendasPermitidas();
  // Las tres tiendas son de Panamá.
  const { data } = puedeVerPais(usuario.paisesPermitidos, "PA")
    ? await supabase.from("fin_unidades").select("id, nombre, paises!inner(codigo)").eq("clase", "tienda").eq("paises.codigo", "PA")
    : { data: [] };
  const tiendas = tiendasDeReporteria(filtrarUnidades(permitidas, (data ?? []).map((u) => ({ id: u.id as string, nombre: u.nombre as string }))));
  const mes = mesElegido(sp.mes, hoy);
  return {
    supabase,
    permisos: permisosRep(usuario),
    tiendas,
    tienda: tiendas.find((t) => t.id === sp.tienda) ?? tiendas[0] ?? null,
    meses: mesesDeReporteria(hoy),
    mes,
    importado: esMesImportado(mes),
    hoy,
    soloConcilia: !usuario.modulos.includes(MODULO_REPORTERIA),
    veTodas: permitidas === null,
    conCostos: permitidas === null && veCostosDeTienda(usuario),
  };
}
