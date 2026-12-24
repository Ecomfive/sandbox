"use client";

import type { FilaTienda } from "@/lib/reporteria/resumen";
import { dinero, porciento, TablaRep, type ColumnaRep } from "../tabla-rep";

const Titulo = ({ children }: { children: string }) => <h2 className="m-0 text-sm font-semibold">{children}</h2>;
const n = (id: string, titulo: string, de: (f: FilaTienda) => number): ColumnaRep<FilaTienda> => ({ id, titulo, valor: de, derecha: true });
const plata = (id: string, titulo: string, de: (f: FilaTienda) => number | null): ColumnaRep<FilaTienda> => ({ id, titulo, valor: de, celda: (f) => dinero(de(f)), derecha: true });
const tienda: ColumnaRep<FilaTienda> = { id: "tienda", titulo: "Tienda", valor: (f) => f.tienda, celda: (f) => <span className="font-semibold">{f.tienda}</span> };

/** Las tres tiendas lado a lado, con su total. */
export function PorTienda({ filas, conCostos, incompleto }: { filas: FilaTienda[]; conCostos: boolean; incompleto: boolean }) {
  const sinCosto = filas.at(-1)?.dinero?.sinCosto ?? 0;
  const llevo = (clave: string, titulo: string, k: "entregadosPor" | "devueltosPor") => (
    <TablaRep
      clave={clave}
      etiqueta={titulo}
      filas={filas}
      llave={(f) => f.tienda}
      vacio=""
      extra={<Titulo>{titulo}</Titulo>}
      columnas={[
        tienda,
        n("ciudad", "Delivery ciudad", (f) => f[k].ciudad),
        n("se", "Servientrega", (f) => f[k].servientrega),
        ...(filas.some((f) => f[k].sinRegistro) ? [n("sin", "Sin registro", (f) => f[k].sinRegistro)] : []),
        n("total", "Total", (f) => f[k].ciudad + f[k].servientrega + f[k].sinRegistro),
      ]}
    />
  );
  return (
    <>
      {incompleto && (
        <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
          Una tienda no se pudo leer completa: vuelve a cargar la página antes de usar estos totales.
        </p>
      )}
      <TablaRep
        clave="reporteria-pedidos-por-tienda"
        etiqueta="Pedidos por tienda"
        filas={filas}
        llave={(f) => f.tienda}
        vacio=""
        extra={<Titulo>Pedidos por tienda</Titulo>}
        columnas={[
          tienda,
          n("pedidos", "Pedidos", (f) => f.pedidos),
          n("entregados", "Entregados", (f) => f.entregados),
          n("devueltos", "Devueltos", (f) => f.devueltos),
          n("anulados", "Anulados", (f) => f.anulados),
          n("no", "No gestionados", (f) => f.noGestionados),
          n("abiertos", "En camino", (f) => f.abiertos),
          { id: "entrega", titulo: "% de entrega", valor: (f) => porciento(f.entregados, f.pedidos), derecha: true },
        ]}
      />
      <TablaRep
        clave="reporteria-dinero-por-tienda"
        etiqueta="Dinero por tienda"
        filas={filas}
        llave={(f) => f.tienda}
        vacio=""
        extra={<Titulo>Dinero por tienda</Titulo>}
        columnas={[
          tienda,
          plata("ventas", "Ventas entregadas", (f) => f.ventas),
          ...(conCostos
            ? [
                plata("costo", "Costo producto", (f) => f.dinero?.productos ?? null),
                plata("envio", "Envío", (f) => f.dinero?.envios ?? null),
                plata("reembolsos", "Reembolsos fuera de Shopify", (f) => f.dinero?.reembolsos ?? null),
                plata("margen", "Margen", (f) => f.dinero?.margen ?? null),
              ]
            : []),
          plata("acreditado", "Acreditado", (f) => f.acreditado),
        ]}
      />
      {conCostos && sinCosto > 0 && (
        <p className="m-0 flex items-start gap-2 text-sm">
          <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-warning" />
          Costo, envío, reembolsos y margen dejan fuera {sinCosto} {sinCosto === 1 ? "pedido entregado que no tiene" : "pedidos entregados que no tienen"} costo de producto.
        </p>
      )}
      <div className="grid gap-5 xl:grid-cols-3">
        {llevo("reporteria-entregados-por", "Entregados por quién los llevó", "entregadosPor")}
        {llevo("reporteria-devueltos-por", "Devoluciones por quién las llevó", "devueltosPor")}
        <TablaRep
          clave="reporteria-facturacion"
          etiqueta="Facturación de entregados"
          filas={filas}
          llave={(f) => f.tienda}
          vacio=""
          extra={<Titulo>Facturación de entregados</Titulo>}
          columnas={[tienda, n("ent", "Entregados", (f) => f.entregados), n("fac", "Facturados", (f) => f.facturados), n("por", "Por facturar", (f) => f.entregados - f.facturados)]}
        />
      </div>
    </>
  );
}
