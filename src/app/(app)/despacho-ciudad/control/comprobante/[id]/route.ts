import { NextResponse } from "next/server";
import { getUsuarioActual } from "@/lib/auth";
import { abrirComprobantePago } from "@/lib/despacho/comprobantes-pago-servidor";
import { SOLO_TODA_LA_EMPRESA } from "@/lib/finanzas/acceso-tienda";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { esUuid } from "@/lib/seguridad/ruta-almacen";
import { createServiceClient } from "@/lib/supabase/server";

/** Envíos Delivery › Control de envíos › el comprobante de un pago semanal (31 dic 2026), `?n=` cuál. Solo con Control de envíos y todas las tiendas. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const usuario = await getUsuarioActual();
  if (!usuario || !usuario.modulos.includes("despacho-ciudad-control")) return new NextResponse("No autorizado", { status: 403 });
  if (await cargarTiendasPermitidas()) return new NextResponse(SOLO_TODA_LA_EMPRESA, { status: 403 });
  const { id } = await params;
  if (!esUuid(id)) return new NextResponse("No encontrado", { status: 404 });
  return abrirComprobantePago(createServiceClient(), id, new URL(req.url).searchParams.get("n"));
}
