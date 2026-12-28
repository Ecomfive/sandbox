import Link from "next/link";
import { Pastilla } from "@/components/panel/piezas-panel";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { EstadoVacio } from "@/components/ui/estado-vacio";
import { linkClass } from "@/components/ui/link";
import { fechaCorta } from "@/lib/af4/fecha";
import { requireModulo } from "@/lib/auth";
import { tiendasVisibles } from "@/lib/confirmacion-ia/acceso";
import { getPaisActual } from "@/lib/pais";
import { esAdministrador } from "@/lib/permisos/acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { unidadesDeClientes } from "@/lib/tienda/clientes-fulfillment";
import { mismaTiendaUnidad } from "@/lib/tienda/ordenes-finanzas";
import { appDeTienda } from "@/lib/tienda/shopify-app";
import { ConectarTienda } from "../tienda-tiendas/conectar-tienda";
import { SubirPedidos } from "./subir-pedidos";

export const metadata = { title: "Clientes de fulfillment" };

export const dynamic = "force-dynamic";
// Conectar la tienda del cliente o subir sus pedidos (las acciones corren en esta página) puede tardar.
export const maxDuration = 60;

const ESTADO = {
  conectada: { texto: "Shopify conectado", tono: "exito" },
  por_conectar: { texto: "Shopify por conectar", tono: "aviso" },
  pausada: { texto: "Shopify en pausa", tono: "neutro" },
} as const;

/**
 * Operación › Clientes de fulfillment (24 dic 2026, pedido de María José y Hernán): las cuentas a las que les guardamos, despachamos y
 * entregamos (ClickSi primero). No son tiendas nuestras: no salen en Gestión de tienda ni suman en ventas; desde aquí se abre lo suyo.
 */
export default async function ClientesFulfillmentPage() {
  const usuario = await requireModulo("clientes-fulfillment");
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const [{ tiendas }, unidades] = await Promise.all([tiendasVisibles(supabase, pais.id, true), unidadesDeClientes(supabase)]);
  const admin = esAdministrador(usuario) && !usuario.modulosSoloLectura.includes("tienda-tiendas");
  const puedeSubir = !usuario.modulosSoloLectura.includes("clientes-fulfillment");
  const clientes = await Promise.all(
    tiendas
      .filter((t) => t.cliente)
      .map(async (t) => {
        const ids = unidades.filter((u) => mismaTiendaUnidad(t.nombre, u.nombre)).map((u) => u.id);
        const { data, count } = await supabase.from("ven_ordenes").select("fecha", { count: "exact" }).in("unidad_id", ids).order("fecha", { ascending: false }).limit(1);
        return { ...t, pedidos: count ?? 0, ultimo: (data?.[0]?.fecha as string | undefined) ?? null, hayClaves: admin && !!(await appDeTienda(t.nombre)) };
      }),
  );
  const accesos = (id: string) =>
    [
      { modulo: "tienda-logistica", href: `/tienda-pedidos/logistica?tienda=${id}`, texto: "Envíos y entregas" },
      { modulo: "tienda-pedidos", href: `/tienda-pedidos?tienda=${id}`, texto: "Todos sus pedidos" },
      { modulo: "tienda-productos", href: `/tienda-tiendas/productos?tienda=${id}`, texto: "Vincular sus productos" },
      { modulo: "costos-mercancia", href: "/costos-mercancia", texto: "Precio por producto" },
    ].filter((a) => usuario.modulos.includes(a.modulo));
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-5">
      <EncabezadoPagina titulo="Clientes de fulfillment" oculto>
        Las cuentas a las que les guardamos, despachamos y entregamos en {pais.nombre}. No son tiendas nuestras.
      </EncabezadoPagina>
      {!clientes.length ? (
        <EstadoVacio mensaje={`No hay clientes de fulfillment en ${pais.nombre}.`} />
      ) : (
        clientes.map((c) => (
          <section key={c.id} aria-label={c.nombre} className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="m-0 text-lg font-semibold">{c.nombre}</h2>
              <Pastilla tono={ESTADO[c.estado].tono}>{ESTADO[c.estado].texto}</Pastilla>
              <span className="text-sm text-muted-foreground">
                {c.pedidos ? `${c.pedidos.toLocaleString("es-PA")} pedidos en el sistema${c.ultimo ? ` · el último del ${fechaCorta(c.ultimo)}` : ""}` : "Sin pedidos en el sistema"}
              </span>
              {puedeSubir && c.estado !== "conectada" && (
                <span className="ml-auto">
                  <SubirPedidos tiendaId={c.id} cliente={c.nombre} />
                </span>
              )}
              {admin && (
                <span className={c.estado === "conectada" ? "ml-auto" : ""}>
                  {c.hayClaves ? <ConectarTienda tiendaId={c.id} conectada={c.estado === "conectada"} /> : <span className="text-xs text-muted-foreground">Faltan sus claves de Shopify en Vercel</span>}
                </span>
              )}
            </div>
            {c.estado !== "conectada" && <p className="m-0 text-sm text-muted-foreground">Mientras no se conecte su Shopify (solo lectura), sus pedidos entran subiendo el archivo que se exporta allá.</p>}
            <nav aria-label={`Lo de ${c.nombre}`} className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
              {accesos(c.id).map((a) => (
                <Link key={a.href} href={a.href} className={linkClass}>
                  {a.texto}
                </Link>
              ))}
            </nav>
          </section>
        ))
      )}
    </Pagina>
  );
}
