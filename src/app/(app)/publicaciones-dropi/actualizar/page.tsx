import { notFound } from "next/navigation";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { AUTO_DROPI, LECTORES_PAIS, paisesDropiDe, puedeActualizarDropi } from "@/lib/dropi-actualizar/partes";
import { createServiceClient } from "@/lib/supabase/server";
import { cargarPanel } from "./datos";
import { PanelActualizarDropi } from "./panel-actualizar";

export const metadata = { title: "Actualizar datos" };

export const dynamic = "force-dynamic";
// Procesar los pedidos o las ventas de Dropi (acciones de esta página) puede tardar unos minutos.
export const maxDuration = 300;

/**
 * Gestión de IDs Dropi › «Actualizar Dropi» (pedido de Hernán, 26 oct 2026; migración 0154): con la extensión de Chrome
 * «Ecomfive · Dropi», trae de Dropi pedidos, cartera, retiros, stock y ventas. Desde el 11 dic 2026, para quien edita Gestión de IDs Dropi (solo sus países).
 * `?auto=pa` (16 dic 2026): la abre la extensión sola en una pestaña de fondo para la actualización automática de Dropi Panamá.
 */
export default async function ActualizarDropiPage({ searchParams }: { searchParams: Promise<{ auto?: string }> }) {
  const usuario = await requireModulo("publicaciones-dropi");
  if (!puedeActualizarDropi(usuario) || usuario.modulosSoloLectura.includes("publicaciones-dropi")) notFound();
  const paises = paisesDropiDe(usuario.paisesPermitidos);
  const panel = await cargarPanel(createServiceClient(), usuario.id, usuario.paisesPermitidos === null ? null : paises);
  const automatica = (await searchParams).auto === AUTO_DROPI.pais && paises.includes(AUTO_DROPI.pais);
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-6">
      <EncabezadoPagina titulo="Actualizar datos" oculto />
      <PanelActualizarDropi {...panel} paises={paises} automatica={automatica} iniciar={automatica ? LECTORES_PAIS[AUTO_DROPI.pais] : null} />
    </Pagina>
  );
}
