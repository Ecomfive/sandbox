import { notFound } from "next/navigation";
import { requireAlgunModulo } from "@/lib/auth";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { createServiceClient } from "@/lib/supabase/server";
import { textoMotivo, type MotivoCambio } from "@/lib/tienda/cambios-producto";
import { svgCode128 } from "@/lib/tienda/codigo-128";
import { BotonImprimir } from "../../remision/[id]/boton-imprimir";

export const metadata = { title: "Ticket del cambio" };
export const dynamic = "force-dynamic";

const plata = (n: number) => `$${n.toFixed(2)}`;
const MODULOS = ["tienda-pedidos", "tienda-confirmacion", "despacho-cambios", "despacho-ciudad", "tienda-logistica"];

/**
 * El ticket del pedido de cambio (2 dic 2026, pregunta del chat: «¿se verá el número de orden del cambio?»). El cambio no está en Shopify, así que el
 * ticket lo imprime el sistema: el número #1987-C1 grande con su código de barras, el cliente, qué entregar, qué retirar y cuánto cobrar. Fuera del menú
 * para que salga limpio, del ancho de un ticket.
 */
export default async function TicketCambioPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAlgunModulo(MODULOS);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = createServiceClient();
  const { data: c } = await supabase
    .from("ven_cambios")
    .select("id, orden_id, unidad_id, numero, tipo, motivo, original_producto, original_cantidad, nuevo_producto, nuevo_cantidad, retira, abierto, zona, cobro_envio, cobro_abierto, nota, estado, ven_ordenes(numero, fin_unidades(nombre))")
    .eq("id", id)
    .maybeSingle();
  if (!c || c.estado === "cancelado" || !puedeVerUnidad(await cargarTiendasPermitidas(), (c.unidad_id as string | null) ?? null)) notFound();
  const { data: cli } = await supabase.from("ven_ordenes_clientes").select("nombre, telefono, direccion, corregimiento, notas").eq("orden_id", c.orden_id as string).maybeSingle();
  const orden = c.ven_ordenes as unknown as { numero: string; fin_unidades: { nombre: string } | { nombre: string }[] | null } | null;
  const unidad = orden?.fin_unidades;
  const tienda = (Array.isArray(unidad) ? unidad[0]?.nombre : unidad?.nombre) ?? "";
  const numero = String(c.numero);
  const cobro = (Number(c.cobro_envio) || 0) + (Number(c.cobro_abierto) || 0);
  const svg = svgCode128(numero.replace(/^#/, ""), { modulo: 2, alto: 60 });
  const impreso = new Date().toLocaleString("es-PA", { timeZone: "America/Panama", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const caja = "rounded border-2 border-black px-2.5 py-2";
  const linea = "border-t border-dashed border-black pt-2";

  return (
    <div className="min-h-screen bg-neutral-200 py-6 text-black print:bg-white print:py-0" style={{ colorScheme: "light" }}>
      <style>{"@page { margin: 4mm; }"}</style>
      <div className="mx-auto mb-4 flex w-[80mm] justify-end print:hidden">
        <BotonImprimir />
      </div>
      <main className="mx-auto flex w-[80mm] flex-col gap-2.5 bg-white p-4 text-[13px] leading-snug shadow print:p-0 print:shadow-none">
        <div className="flex items-baseline justify-between">
          <b className="text-[15px] uppercase">{tienda}</b>
          <span className="text-xs">Impreso {impreso}</span>
        </div>
        <div className={`${caja} flex flex-col items-center gap-0.5 text-center`}>
          <span className="text-xs font-bold tracking-[0.12em]">PEDIDO DE CAMBIO</span>
          <span className="text-[30px] leading-tight font-bold">{numero}</span>
          <span className="text-xs">
            del pedido {orden?.numero ?? ""} · {textoMotivo(c.motivo as MotivoCambio).toLowerCase()}
          </span>
        </div>
        {svg && (
          <div className="flex flex-col items-center gap-0.5">
            {/* El SVG lo arma el sistema con el número del cambio (solo letras, números y guion). */}
            <div className="max-w-full [&>svg]:h-auto [&>svg]:max-w-full" dangerouslySetInnerHTML={{ __html: svg }} />
            <span className="text-xs tracking-[0.2em]">{numero.replace(/^#/, "")}</span>
          </div>
        )}
        <div className={`${linea} flex flex-col gap-0.5`}>
          <span>
            <b>Cliente:</b> {cli?.nombre ?? "—"}
            {cli?.telefono ? ` · ${cli.telefono}` : ""}
          </span>
          <span>
            <b>Zona:</b> {c.zona === "interior" ? "INTERIOR" : c.zona === "ciudad" ? "CIUDAD" : "—"}
            {cli?.corregimiento ? ` · ${cli.corregimiento}` : ""}
          </span>
          {cli?.direccion && <span>{cli.direccion}</span>}
        </div>
        <div className={`${linea} flex flex-col gap-1`}>
          <b>ENTREGAR</b>
          <span>
            {Number(c.nuevo_cantidad)} × {String(c.nuevo_producto)}
          </span>
          <b className="mt-1">{c.retira ? "RETIRAR (se lo lleva el repartidor)" : "RETIRAR"}</b>
          <span>{c.retira ? `${Number(c.original_cantidad)} × ${String(c.original_producto)}` : "Nada: no se retira"}</span>
        </div>
        <div className={`${caja} flex items-center justify-between`}>
          <b>COBRAR AL ENTREGAR</b>
          <span className="text-xl font-bold">{cobro ? plata(cobro) : "$0.00"}</span>
        </div>
        <span className="-mt-1 text-xs">
          {cobro
            ? [Number(c.cobro_envio) ? `envío del cambio ${plata(Number(c.cobro_envio))}` : null, Number(c.cobro_abierto) ? `producto abierto ${plata(Number(c.cobro_abierto))}` : null].filter(Boolean).join(" + ")
            : "No cobrar: lo cubre la tienda."}
        </span>
        <div className={`${linea} flex flex-col gap-0.5 text-xs`}>
          {c.nota && (
            <span>
              <b>Nota:</b> {String(c.nota)}
            </span>
          )}
          <span>El cambio no se vuelve a cobrar: la venta es la del pedido {orden?.numero ?? ""}.</span>
        </div>
      </main>
    </div>
  );
}
