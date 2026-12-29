import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { puedeVerBodega } from "@/lib/seguridad/pais-acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { DIAS_ALERTA, RANGOS, resumirTransito } from "@/lib/wms/en-transito";
import { cargarTransito } from "@/lib/wms/en-transito-datos";
import { cargarProductos, lineasDe, tiendasConBodega } from "@/lib/wms/salidas-venta-servidor";
import { diaPanama, repartirEnProductos, type UnidadProducto } from "@/lib/wms/salidas-venta";

export const metadata = { title: "En tránsito" };

export const dynamic = "force-dynamic";

const num = (n: number) => n.toLocaleString("es-PA");
const dolares = (n: number) => `$${Math.round(n).toLocaleString("es-PA")}`;

/**
 * Inventario › En tránsito (22 dic 2026, pedido de Hernán): lo que ya salió de la bodega y todavía no se entrega ni se devuelve (un ticket impreso no
 * cuenta, 29 dic 2026); aquí se ve cuánto está «en la calle», de qué productos y hace cuántos días. El pago no cambia nada de esto: es cuentas por cobrar
 * y lo lleva Finanzas aparte. Solo lectura.
 */
export default async function EnTransitoPage() {
  const usuario = await requireModulo("inventario");
  const supabase = createServiceClient();

  const todas = await tiendasConBodega(supabase);
  const visibles: typeof todas = [];
  for (const t of todas) if (puedeVerUnidad(usuario.tiendasPermitidas, t.unidadId) && (await puedeVerBodega(supabase, usuario.paisesPermitidos, t.bodegaId))) visibles.push(t);
  const nombreTienda = new Map(visibles.map((t) => [t.unidadId, t.nombre]));

  const { ordenes, fuera } = await cargarTransito(supabase, visibles);
  const sinContar = fuera.guia_sin_recoger + fuera.sin_registro + fuera.volvio;

  const lineas = await lineasDe(supabase, ordenes.map((o) => o.id));
  const { maestros, componentes } = await cargarProductos(supabase, [...lineas.values()].flat());
  const unidadesDe = new Map<string, UnidadProducto[]>();
  for (const o of ordenes) unidadesDe.set(o.id, repartirEnProductos(lineas.get(o.id) ?? [], maestros, componentes));

  const hoy = diaPanama(new Date().toISOString()) ?? "";
  const r = resumirTransito(ordenes, unidadesDe, hoy);
  const producto = (id: string) => maestros.get(id);
  const tarjeta = "rounded-lg border border-border px-4 py-3";

  return (
    <Pagina>
      <EncabezadoPagina titulo="En tránsito" oculto>
        Lo que ya salió de la bodega y todavía no se entrega ni se devuelve: lo que cargó el delivery, lo que Servientrega recogió o lo que su rastreo ya muestra con ellos. Un ticket impreso no cuenta.
      </EncabezadoPagina>
      <div className="space-y-4">
        {visibles.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">Ninguna tienda tiene todavía una bodega en el WMS.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <div className={tarjeta}>
                <p className="text-xs text-muted-foreground">Pedidos en la calle</p>
                <p className="text-xl font-semibold">{num(r.pedidos)}</p>
              </div>
              <div className={tarjeta}>
                <p className="text-xs text-muted-foreground">Unidades en tránsito</p>
                <p className="text-xl font-semibold">{num(r.unidades)}</p>
              </div>
              <div className={tarjeta}>
                <p className="text-xs text-muted-foreground">Ventas en la calle</p>
                <p className="text-xl font-semibold">{dolares(r.ventas)}</p>
              </div>
              <div className={tarjeta}>
                <p className="text-xs text-muted-foreground">Más de {DIAS_ALERTA} días sin entrega</p>
                <p className={`text-xl font-semibold ${r.alertas ? "text-destructive" : ""}`}>{num(r.alertas)}</p>
              </div>
            </div>

            {sinContar > 0 && (
              <p className={`${tarjeta} flex flex-wrap items-baseline gap-x-6 gap-y-1 text-sm`}>
                <span className="text-xs text-muted-foreground">Marcados como despachados que no se cuentan:</span>
                <span>
                  <b>{num(fuera.guia_sin_recoger)}</b> <span className="text-muted-foreground">con guía que Servientrega todavía no muestra recogida</span>
                </span>
                <span>
                  <b>{num(fuera.sin_registro)}</b> <span className="text-muted-foreground">sin guía ni carga de delivery</span>
                </span>
                {fuera.volvio > 0 && (
                  <span>
                    <b>{num(fuera.volvio)}</b> <span className="text-muted-foreground">que ya volvieron a bodega</span>
                  </span>
                )}
              </p>
            )}

            <div className={`${tarjeta} text-sm`}>
              <p className="mb-1 text-xs text-muted-foreground">Días en la calle (pedidos)</p>
              <p className="flex flex-wrap gap-x-6 gap-y-1">
                {RANGOS.map((g) => (
                  <span key={g}>
                    <b>{num(r.porRango[g])}</b> <span className="text-muted-foreground">{g === "15+" ? "más de 15" : g} días</span>
                  </span>
                ))}
              </p>
              <p className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
                {visibles.map((t) => {
                  const x = r.porTienda[t.unidadId];
                  return (
                    <span key={t.unidadId}>
                      {t.nombre}: {num(x?.pedidos ?? 0)} pedidos · {num(x?.unidades ?? 0)} unidades · {dolares(x?.ventas ?? 0)}
                    </span>
                  );
                })}
              </p>
            </div>

            <h2 className="text-sm font-semibold">Por producto</h2>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Producto</th>
                    <th className="px-3 py-2 text-right font-medium">Unidades</th>
                    <th className="px-3 py-2 text-right font-medium">Pedidos</th>
                    <th className="px-3 py-2 text-right font-medium">Más viejo (días)</th>
                    <th className="px-3 py-2 font-medium">Por tienda</th>
                  </tr>
                </thead>
                <tbody>
                  {r.productos.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">
                        No hay pedidos en la calle.
                      </td>
                    </tr>
                  )}
                  {r.productos.slice(0, 300).map((p) => (
                    <tr key={p.productoId} className="border-t border-border">
                      <td className="px-3 py-2">
                        <span className="font-medium">{producto(p.productoId)?.nombre ?? "Producto"}</span> <span className="text-xs text-muted-foreground">{producto(p.productoId)?.codigo}</span>
                      </td>
                      <td className="px-3 py-2 text-right font-medium">{num(p.unidades)}</td>
                      <td className="px-3 py-2 text-right">{num(p.pedidos)}</td>
                      <td className={`px-3 py-2 text-right ${p.masAntiguo > DIAS_ALERTA ? "font-medium text-destructive" : ""}`}>{num(p.masAntiguo)}</td>
                      <td className="px-3 py-2 text-xs text-muted-foreground">
                        {Object.entries(p.porTienda)
                          .map(([u, n]) => `${nombreTienda.get(u) ?? "Tienda"}: ${num(n)}`)
                          .join(" · ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h2 className="text-sm font-semibold">Pedidos con más de {DIAS_ALERTA} días sin entrega</h2>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Pedido</th>
                    <th className="px-3 py-2 font-medium">Tienda</th>
                    <th className="px-3 py-2 font-medium">Transportista</th>
                    <th className="px-3 py-2 text-right font-medium">Días</th>
                    <th className="px-3 py-2 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {r.demorados.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">
                        Ningún pedido pasa de {DIAS_ALERTA} días.
                      </td>
                    </tr>
                  )}
                  {r.demorados.slice(0, 200).map((d) => (
                    <tr key={d.orden.id} className="border-t border-border">
                      <td className="px-3 py-2 font-medium">{d.orden.numero}</td>
                      <td className="px-3 py-2">{nombreTienda.get(d.orden.unidadId) ?? "Tienda"}</td>
                      <td className="px-3 py-2 text-muted-foreground">{d.orden.transportista ?? "—"}</td>
                      <td className="px-3 py-2 text-right font-medium text-destructive">{num(d.dias)}</td>
                      <td className="px-3 py-2 text-right">{d.orden.total === null ? "—" : dolares(d.orden.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Pagina>
  );
}
