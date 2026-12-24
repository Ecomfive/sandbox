"use client";

import { useState } from "react";
import { Indicador, TableroIndicadores } from "@/components/panel/piezas-panel";
import { MargenIcon } from "@/lib/nav-icons";
import { costoProductos } from "@/lib/reporteria/resumen";
import { Badge, type Tone } from "@/components/ui/badge";
import { anilloFoco } from "@/components/ui/field";
import type { PermisosRep } from "@/lib/reporteria/contexto";
import type { CostoDeProducto } from "@/lib/reporteria/resumen";
import type { PedidoRep } from "@/lib/reporteria/tipos";
import { useFichaRep } from "../ficha";
import { cuantos, dinero, porciento, EnlacePedido, TablaRep, type ColumnaRep } from "../tabla-rep";

const ESTADO: Record<CostoDeProducto["estado"], [string, Tone]> = { con_costo: ["Con costo", "success"], sin_costo: ["Sin costo", "warning"], sin_vincular: ["Sin vincular con Producto", "destructive"], cargo: ["Cargo, no producto", "neutral"] };

export function CostosReporteria({ productos, pedidos, permisos }: { productos: CostoDeProducto[]; pedidos: PedidoRep[]; permisos: PermisosRep }) {
  const [abierto, setAbierto] = useState<string | null>(null);
  const { abrir, ficha } = useFichaRep(pedidos, permisos, true);
  const mercancia = productos.filter((p) => p.estado !== "cargo");
  const total = mercancia.reduce((a, p) => a + p.total, 0);
  const entregados = pedidos.filter((p) => p.estado === "entregada");
  const ventas = entregados.reduce((a, p) => a + p.total, 0);
  const conCosto = entregados.map(costoProductos).filter((c) => c !== null);
  const promedio = conCosto.length ? conCosto.reduce((a, c) => a + c, 0) / conCosto.length : null;
  const sinCosto = productos.filter((p) => p.sinCosto > 0);
  const columnas: ColumnaRep<CostoDeProducto>[] = [
    {
      id: "producto",
      titulo: "Producto",
      valor: (p) => p.producto,
      celda: (p) => (
        <span className="flex min-w-56 flex-col items-start gap-1">
          <span className="font-medium">{p.producto}</span>
          {p.codigo && <span className="text-xs text-muted-foreground">{p.codigo}</span>}
          <button type="button" aria-expanded={abierto === p.clave} onClick={() => setAbierto(abierto === p.clave ? null : p.clave)} className={`rounded text-xs text-primario hover:underline ${anilloFoco}`}>
            {abierto === p.clave ? "Ocultar pedidos" : `${p.pedidos.length} ${p.pedidos.length === 1 ? "pedido" : "pedidos"}`}
          </button>
          {abierto === p.clave && (
            <span className="flex max-w-xl flex-wrap gap-x-4 gap-y-1 text-xs">
              {p.pedidos.map((x, i) => (
                <span key={i} className="whitespace-nowrap">
                  <EnlacePedido numero={x.numero} alAbrir={() => abrir(x.id)} /> {x.unidades} × {dinero(x.unitario)}
                </span>
              ))}
            </span>
          )}
        </span>
      ),
    },
    { id: "sku", titulo: "SKU de Shopify", valor: (p) => p.sku },
    { id: "unidades", titulo: "Unidades entregadas", valor: (p) => p.unidades, derecha: true },
    { id: "unitario", titulo: "Costo por unidad", valor: (p) => p.unitario, celda: (p) => dinero(p.unitario), derecha: true },
    { id: "total", titulo: "Total", valor: (p) => p.total, celda: (p) => (p.estado === "cargo" ? "—" : dinero(p.total)), derecha: true },
    { id: "estado", titulo: "Estado", valor: (p) => ESTADO[p.estado][0], celda: (p) => <Badge tone={ESTADO[p.estado][1]}>{ESTADO[p.estado][0]}</Badge> },
    { id: "sin", titulo: "Unidades sin costo", valor: (p) => p.sinCosto || null, derecha: true },
  ];
  return (
    <>
      <TableroIndicadores etiqueta="Costos del mes">
        <Indicador titulo="Costo de lo entregado" valor={dinero(total)} detalle={`${mercancia.reduce((a, p) => a + p.unidades, 0)} unidades en ${cuantos(entregados.length)}`} />
        <Indicador titulo="% de la venta" icono={MargenIcon} valor={porciento(total, ventas)} detalle={sinCosto.length ? "Bajo de lo real: faltan costos" : `de ${dinero(ventas)}`} />
        <Indicador titulo="Costo por pedido entregado" valor={dinero(promedio)} detalle={`promedio de ${cuantos(conCosto.length)} con costo`} />
        <Indicador titulo="Productos sin costo" punto={sinCosto.length ? "aviso" : "exito"} valor={String(sinCosto.length)} detalle={`${sinCosto.reduce((a, p) => a + p.sinCosto, 0)} unidades`} />
      </TableroIndicadores>
      <TablaRep clave="reporteria-costos" etiqueta="Costo por producto" filas={productos} columnas={columnas} llave={(p) => p.clave} vacio="No hay pedidos entregados en este mes." />
      {ficha}
    </>
  );
}
