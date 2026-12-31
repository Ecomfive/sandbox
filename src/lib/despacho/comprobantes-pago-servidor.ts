import "server-only";
// Abre un comprobante del pago semanal (31 dic 2026). Quien llama ya revisó la sesión; con `deliveryId`, solo si la semana es de ese delivery.

import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BUCKET_COMPROBANTES_PAGO, comprobantesPago } from "./comprobantes-pago";

const TIPOS: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", pdf: "application/pdf" };

export async function abrirComprobantePago(supabase: SupabaseClient, semanaId: string, n: string | null, deliveryId?: string): Promise<NextResponse> {
  const noEsta = () => new NextResponse("No encontrado", { status: 404 });
  const { data: s } = await supabase.from("despacho_semanas").select("*").eq("id", semanaId).maybeSingle();
  if (!s || (deliveryId && s.delivery_id !== deliveryId)) return noEsta();
  const c = /^\d$/.test(n ?? "0") ? comprobantesPago(s.comprobantes_pago)[Number(n ?? 0)] : undefined;
  if (!c) return noEsta();
  const { data: archivo } = await supabase.storage.from(BUCKET_COMPROBANTES_PAGO).download(c.ruta);
  if (!archivo) return new NextResponse("No se pudo abrir el comprobante.", { status: 500 });
  const ext = c.ruta.split(".").pop() ?? "jpg";
  return new NextResponse(new Uint8Array(await archivo.arrayBuffer()), {
    headers: {
      "Content-Type": TIPOS[ext] ?? "application/octet-stream",
      "Content-Disposition": `inline; filename="comprobante-${s.semana}.${ext}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
