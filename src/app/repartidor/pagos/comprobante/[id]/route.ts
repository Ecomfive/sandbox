import { NextResponse } from "next/server";
import { abrirComprobantePago } from "@/lib/despacho/comprobantes-pago-servidor";
import { deliveryDeCourier } from "@/lib/despacho/datos-control";
import { cuentaRepartidorActual } from "@/lib/despacho/sesion-repartidor";
import { esUuid } from "@/lib/seguridad/ruta-almacen";
import { createServiceClient } from "@/lib/supabase/server";

/** App del delivery › Mis pagos › «Ver comprobante de pago» (31 dic 2026), `?n=` cuál: solo los de sus semanas. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const cuenta = await cuentaRepartidorActual();
  if (!cuenta) return new NextResponse("Tu sesión terminó.", { status: 401 });
  if (!esUuid(id)) return new NextResponse("No encontrado", { status: 404 });
  const supabase = createServiceClient();
  const delivery = await deliveryDeCourier(supabase, cuenta.courier);
  if (!delivery) return new NextResponse("No encontrado", { status: 404 });
  return abrirComprobantePago(supabase, id, new URL(req.url).searchParams.get("n"), delivery.id);
}
