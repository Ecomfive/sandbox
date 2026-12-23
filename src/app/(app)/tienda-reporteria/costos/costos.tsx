"use client";

import { useState } from "react";
import { Indicador, TableroIndicadores } from "@/components/panel/piezas-panel";
import { anilloFoco } from "@/components/ui/field";
import type { PermisosRep } from "@/lib/reporteria/contexto";
import type { CostoDeProducto } from "@/lib/reporteria/resumen";
import type { PedidoRep } from "@/lib/reporteria/tipos";
import { useFichaRep } from "../ficha";
import { dinero, EnlacePedido, TablaRep, type ColumnaRep } from "../tabla-rep";

export function CostosReporteria({ productos, pedidos, permisos }: { productos: CostoDeProducto[]; pedidos: PedidoRep[]; permisos: PermisosRep }) {
  const [abierto, setAbierto] = useState<string | null>(null);
  const { abrir, ficha } = useFichaRep(pedidos, permisos, true);
  const sinCosto = productos.filter((p) => p.sinCosto > 0);
  const columnas: ColumnaRep<CostoDeProducto>[] = [
    {
      id: "producto",
      titulo: "Producto",
      valor: (p) => p.producto,
      celda: (p) => (
        <span className="flex min-w-56 flex-col items-start gap-1">
          <span className="font-medium">{p.producto}</span>
          <span className="text-xs text-muted-foreground">{p.codigo ?? "Sin vincular con Producto"}</span>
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
    { id: "unidades", titulo: "Unidades", valor: (p) => p.unidades, derecha: true },
    { id: "unitario", titulo: "Costo por unidad", valor: (p) => p.unitario, celda: (p) => (p.unitario === null ? "Sin costo" : dinero(p.unitario)), derecha: true },
    { id: "total", titulo: "Total", valor: (p) => p.total, celda: (p) => dinero(p.total), derecha: true },
    { id: "sin", titulo: "Unidades sin costo", valor: (p) => p.sinCosto || null, derecha: true },
  ];
  return (
    <>
      <TableroIndicadores etiqueta="Costos del mes">
        <Indicador titulo="Costo de lo entregado" valor={dinero(productos.reduce((a, p) => a + p.total, 0))} detalle={`${productos.reduce((a, p) => a + p.unidades, 0)} unidades`} />
        <Indicador titulo="Productos sin costo" punto={sinCosto.length ? "aviso" : "exito"} valor={String(sinCosto.length)} detalle={`${sinCosto.reduce((a, p) => a + p.sinCosto, 0)} unidades`} />
      </TableroIndicadores>
      <TablaRep clave="reporteria-costos" etiqueta="Costo por producto" filas={productos} columnas={columnas} llave={(p) => p.clave} vacio="No hay pedidos entregados en este mes." />
      {ficha}
    </>
  );
}
