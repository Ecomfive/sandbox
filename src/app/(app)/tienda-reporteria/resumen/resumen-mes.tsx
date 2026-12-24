"use client";

import type { ReactNode } from "react";
import { Indicador, TableroIndicadores } from "@/components/panel/piezas-panel";
import { ExtractoIcon, MargenIcon, PedidoIcon } from "@/lib/nav-icons";
import type { PermisosRep } from "@/lib/reporteria/contexto";
import { costoProductos, enRentabilidad, margenDe, type Facturacion, type PorCourier, type Rentabilidad } from "@/lib/reporteria/resumen";
import type { PedidoRep } from "@/lib/reporteria/tipos";
import { useFichaRep } from "../ficha";
import { cuantos, dinero, EnlacePedido, TablaRep } from "../tabla-rep";

const Titulo = ({ children }: { children: ReactNode }) => <h2 className="m-0 text-sm font-semibold">{children}</h2>;

export function ResumenMes(p: {
  marca: string;
  listos: number;
  pendientes: number;
  enCierre: number;
  cerrar: ReactNode;
  courier: PorCourier[];
  rentabilidad: Rentabilidad | null;
  motivos: { motivo: string; pedidos: number }[];
  facturacion: Facturacion;
  pedidos: PedidoRep[];
  permisos: PermisosRep;
}) {
  const r = p.rentabilidad;
  const f = p.facturacion;
  const { abrir, ficha } = useFichaRep(p.pedidos, p.permisos, r !== null);
  return (
    <>
      <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Titulo>{p.marca}</Titulo>
          {p.cerrar}
        </div>
        <dl className="m-0 flex flex-wrap gap-x-8 gap-y-2 text-sm">
          {[
            ["Listos para cerrar", p.listos],
            ["Esperan al próximo cierre", p.pendientes],
            ["De este mes, ya en un cierre", p.enCierre],
          ].map(([t, n]) => (
            <div key={t}>
              <dt className="text-xs text-muted-foreground">{t}</dt>
              <dd className="m-0 text-xl font-semibold tabular-nums">{n}</dd>
            </div>
          ))}
        </dl>
      </section>

      <TableroIndicadores etiqueta="Resultado del mes">
        {r && (
          <>
            <Indicador titulo="Ventas entregadas" icono={PedidoIcon} valor={dinero(r.venta)} detalle={`${cuantos(r.pedidos)}${r.sinCosto ? `, ${r.sinCosto} fuera por falta de costo` : ""}`} />
            <Indicador titulo="Costo de productos" color="ambar" valor={dinero(r.productos)} detalle={r.venta ? `${Math.round((r.productos / r.venta) * 100)} % de la venta` : "—"} />
            <Indicador titulo="Envíos" color="azul" valor={dinero(r.envios)} detalle={r.enviosFuera ? `${dinero(r.enviosFuera)} son de pedidos anulados o en camino` : "también los que volvieron"} />
            <Indicador titulo="Margen" icono={MargenIcon} punto={r.margen < 0 ? "peligro" : "exito"} valor={dinero(r.margen)} detalle={r.venta ? `${Math.round((r.margen / r.venta) * 100)} % de la venta, sin publicidad ni gastos` : "—"} />
          </>
        )}
        <Indicador titulo="Facturado" icono={ExtractoIcon} valor={dinero(f.montoFacturado)} detalle={cuantos(f.facturados)} />
        <Indicador titulo="Entregado sin facturar" icono={ExtractoIcon} punto={f.sinFacturar ? "aviso" : "exito"} valor={dinero(f.montoSinFacturar)} detalle={cuantos(f.sinFacturar)} />
      </TableroIndicadores>

      <TablaRep
        extra={<Titulo>Entregas y devoluciones por courier</Titulo>}
        clave="reporteria-courier"
        etiqueta="Por courier"
        filas={p.courier}
        llave={(c) => c.courier}
        vacio="No hay salidas en este mes."
        columnas={[
          { id: "courier", titulo: "Courier", valor: (c) => c.courier },
          { id: "salidas", titulo: "Salidas", valor: (c) => c.salidas, derecha: true },
          { id: "entregadas", titulo: "Entregadas", valor: (c) => c.entregadas, derecha: true },
          { id: "devueltas", titulo: "Devueltas", valor: (c) => c.devueltas, derecha: true },
          { id: "ruta", titulo: "En ruta", valor: (c) => c.enRuta, derecha: true },
          { id: "efectividad", titulo: "Efectividad", valor: (c) => (c.efectividad === null ? null : `${Math.round(c.efectividad * 100)} %`), derecha: true },
          ...(r ? [{ id: "costo", titulo: "Costo", valor: (c: PorCourier) => c.costo, celda: (c: PorCourier) => dinero(c.costo), derecha: true }] : []),
        ]}
      />

      {r && (
        <>

      <TablaRep
        extra={<Titulo>Rentabilidad por pedido</Titulo>}
            clave="reporteria-rentabilidad"
            etiqueta="Rentabilidad por pedido"
            // Primero los que menos dejan; al final, los que no se pueden calcular.
            filas={p.pedidos.filter(enRentabilidad).sort((a, b) => (margenDe(a) ?? Infinity) - (margenDe(b) ?? Infinity))}
            llave={(x) => x.id}
            vacio="No hay pedidos entregados ni devueltos en este mes."
            columnas={[
              { id: "pedido", titulo: "Pedido", valor: (x) => x.numero, celda: (x) => <EnlacePedido numero={x.numero} alAbrir={() => abrir(x.id)} /> },
              { id: "venta", titulo: "Venta", valor: (x) => (x.estado === "entregada" ? x.total : 0), celda: (x) => dinero(x.estado === "entregada" ? x.total : 0), derecha: true },
              { id: "costo", titulo: "Productos", valor: costoProductos, celda: (x) => (costoProductos(x) === null ? "Sin costo" : dinero(costoProductos(x))), derecha: true },
              { id: "envios", titulo: "Envíos", valor: (x) => x.costoEnvios, celda: (x) => dinero(x.costoEnvios), derecha: true },
              {
                id: "margen",
                titulo: "Margen",
                valor: margenDe,
                celda: (x) => <span className={(margenDe(x) ?? 0) < 0 ? "font-semibold text-destructive" : "font-semibold"}>{dinero(margenDe(x))}</span>,
                derecha: true,
              },
            ]}
          />
        </>
      )}

      <TablaRep
        extra={<Titulo>Motivos de lo anulado y devuelto</Titulo>}
        clave="reporteria-motivos"
        etiqueta="Motivos"
        filas={p.motivos}
        llave={(m) => m.motivo}
        vacio="No hay pedidos anulados ni devueltos en este mes."
        columnas={[
          { id: "motivo", titulo: "Motivo", valor: (m) => m.motivo },
          { id: "pedidos", titulo: "Pedidos", valor: (m) => m.pedidos, derecha: true },
        ]}
      />
      {ficha}
    </>
  );
}
