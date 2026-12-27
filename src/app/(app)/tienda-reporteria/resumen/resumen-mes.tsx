"use client";

import type { ReactNode } from "react";
import { Indicador, TableroIndicadores } from "@/components/panel/piezas-panel";
import { ExtractoIcon, MargenIcon, PedidoIcon } from "@/lib/nav-icons";
import type { PermisosRep } from "@/lib/reporteria/contexto";
import { Badge } from "@/components/ui/badge";
import { costoProductos, enRentabilidad, margenDe, reembolsosDe, rentaPorProducto, repartidosPorUnidades, type Facturacion, type PorCourier, type Rentabilidad } from "@/lib/reporteria/resumen";
import type { PedidoRep } from "@/lib/reporteria/tipos";
import { useFichaRep } from "../ficha";
import { cuantos, dinero, porciento, EnlacePedido, TablaRep } from "../tabla-rep";

const Titulo = ({ children }: { children: ReactNode }) => <h2 className="m-0 text-sm font-semibold">{children}</h2>;

const alertaDe = (p: PedidoRep) => ((margenDe(p) ?? 0) < 0 ? "Pérdida" : p.salidas.length > 1 ? "Más de una salida" : null);

export function ResumenMes(p: {
  marca: string;
  listos: number;
  ciclos: { cerrado: number; falta: number; enCamino: number; revisar: number };
  porTienda: ReactNode;
  enCierre: number;
  cerrar: ReactNode;
  courier: PorCourier[];
  rentabilidad: Rentabilidad | null;
  motivos: { motivo: string; anulados: number; devueltos: number }[];
  facturacion: Facturacion;
  pedidos: PedidoRep[];
  permisos: PermisosRep;
}) {
  const r = p.rentabilidad;
  const f = p.facturacion;
  const porUnidades = repartidosPorUnidades(p.pedidos);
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
            { t: "Ciclo cerrado", n: p.ciclos.cerrado, d: p.listos < p.ciclos.cerrado ? `${p.ciclos.cerrado - p.listos} con observación abierta no entran` : "entran a este cierre" },
            { t: "Falta un paso", n: p.ciclos.falta, d: "por acreditar o sin recibir" },
            { t: "En camino", n: p.ciclos.enCamino, d: "pasan al próximo cierre" },
            ...(p.ciclos.revisar ? [{ t: "El reparto dice otra cosa", n: p.ciclos.revisar, d: "revisar antes de cerrar" }] : []),
            { t: "Ya en un cierre", n: p.enCierre, d: "de este mes" },
          ].map(({ t, n, d }) => (
            <div key={t}>
              <dt className="text-xs text-muted-foreground">{t}</dt>
              <dd className="m-0">
                <span className="block text-xl font-semibold tabular-nums">{n}</span>
                <span className="text-xs text-muted-foreground">{d}</span>
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {p.porTienda}

      <TableroIndicadores etiqueta="Resultado del mes">
        {r && (
          <>
            <Indicador titulo="Ventas entregadas" icono={PedidoIcon} valor={dinero(r.venta)} detalle={`${cuantos(r.pedidos)}${r.sinCosto ? `, ${r.sinCosto} fuera por falta de costo` : ""}`} />
            <Indicador titulo="Costo de productos" color="ambar" valor={dinero(r.productos)} detalle={r.venta ? `${Math.round((r.productos / r.venta) * 100)} % de la venta` : "—"} />
            <Indicador titulo="Envíos" color="azul" valor={dinero(r.envios)} detalle={r.enviosFuera ? `${dinero(r.enviosFuera)} son de pedidos anulados o en camino` : "también los que volvieron"} />
            <Indicador titulo="Margen" icono={MargenIcon} punto={r.margen < 0 ? "peligro" : "exito"} valor={dinero(r.margen)} detalle={r.venta ? `${Math.round((r.margen / r.venta) * 100)} % de la venta${r.reembolsos ? `, menos ${dinero(r.reembolsos)} de reembolsos` : ""}, sin publicidad ni gastos` : "—"} />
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
          ...(r ? [{ id: "costo", titulo: "Costo", valor: (c: PorCourier) => c.costo, celda: (c: PorCourier) => <CostoCourier c={c} />, derecha: true }] : []),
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
              { id: "estado", titulo: "Estado", valor: (x) => (x.estado === "entregada" ? "Entregado" : x.ciclo.paso) },
              { id: "venta", titulo: "Venta entregada", valor: (x) => (x.estado === "entregada" ? x.total : 0), celda: (x) => dinero(x.estado === "entregada" ? x.total : 0), derecha: true },
              { id: "costo", titulo: "Productos", valor: costoProductos, celda: (x) => (costoProductos(x) === null ? "Sin costo" : dinero(costoProductos(x))), derecha: true },
              { id: "salidas", titulo: "Salidas", valor: (x) => x.salidas.length, derecha: true },
              { id: "envios", titulo: "Envíos", valor: (x) => x.costoEnvios, celda: (x) => dinero(x.costoEnvios), derecha: true },
              {
                id: "reembolsos",
                titulo: "Reembolsos fuera de Shopify",
                valor: reembolsosDe,
                celda: (x) => dinero(reembolsosDe(x)),
                derecha: true,
              },
              {
                id: "margen",
                titulo: "Resultado",
                valor: margenDe,
                celda: (x) => <span className={(margenDe(x) ?? 0) < 0 ? "font-semibold text-destructive" : "font-semibold"}>{dinero(margenDe(x))}</span>,
                derecha: true,
              },
              { id: "pct", titulo: "Margen", valor: (x) => (x.estado === "entregada" && margenDe(x) !== null ? porciento(margenDe(x)!, x.total) : null), derecha: true },
              { id: "alerta", titulo: "Alerta", valor: alertaDe, celda: (x) => (alertaDe(x) ? <Badge tone={(margenDe(x) ?? 0) < 0 ? "destructive" : "warning"}>{alertaDe(x)}</Badge> : "—") },
            ]}
          />
          <TablaRep
            extra={<Titulo>Rentabilidad por producto</Titulo>}
            clave="reporteria-rentabilidad-producto"
            etiqueta="Rentabilidad por producto"
            filas={rentaPorProducto(p.pedidos)}
            llave={(x) => x.clave}
            vacio="No hay pedidos terminados en este mes."
            columnas={[
              { id: "producto", titulo: "Producto", valor: (x) => x.producto },
              { id: "pedidos", titulo: "Pedidos terminados", valor: (x) => x.pedidos, derecha: true },
              { id: "entrega", titulo: "% de entrega", valor: (x) => porciento(x.entregados, x.pedidos), derecha: true },
              { id: "venta", titulo: "Venta", valor: (x) => x.venta, celda: (x) => dinero(x.venta), derecha: true },
              { id: "costo", titulo: "Costo", valor: (x) => x.costo, celda: (x) => (x.costo === null ? "Sin costo" : dinero(x.costo)), derecha: true },
              { id: "envios", titulo: "Envío asignado", valor: (x) => x.envios, celda: (x) => dinero(x.envios), derecha: true },
              { id: "margen", titulo: "Resultado", valor: (x) => x.margen, celda: (x) => <span className={(x.margen ?? 0) < 0 ? "font-semibold text-destructive" : "font-semibold"}>{dinero(x.margen)}</span>, derecha: true },
              { id: "pct", titulo: "Margen", valor: (x) => (x.margen !== null && x.venta ? porciento(x.margen, x.venta) : null), derecha: true },
            ]}
          />
          {porUnidades > 0 && (
            <p className="m-0 flex items-start gap-2 text-sm">
              <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-warning" />
              Aproximado en {porUnidades} {porUnidades === 1 ? "pedido con varios productos: no tiene" : "pedidos con varios productos: no tienen"} el precio de cada uno y la venta se repartió por unidades.
            </p>
          )}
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
          { id: "anulados", titulo: "Anulados", valor: (m) => m.anulados, derecha: true },
          { id: "devueltos", titulo: "Devueltos", valor: (m) => m.devueltos, derecha: true },
        ]}
      />
      {ficha}
    </>
  );
}

/** Lo que costó el courier; con guías que no están en ninguna prefactura lo dice en vez de sumar cero. */
function CostoCourier({ c }: { c: PorCourier }) {
  return (
    <span className="flex flex-col items-end">
      {c.costo !== null && <span>{dinero(c.costo)}</span>}
      {c.sinPrefactura > 0 && <span className="text-xs text-muted-foreground">{c.sinPrefactura === 1 ? "1 guía" : `${c.sinPrefactura} guías`} sin prefactura</span>}
      {c.costo === null && !c.sinPrefactura && "—"}
    </span>
  );
}
