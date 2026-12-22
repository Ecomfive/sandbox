"use client";

import { useRouter } from "next/navigation";
import { ContenedorTabla } from "@/components/tabla/contenedor-tabla";
import { claseCeldaColumna, claseEncabezadoColumna, claseFilaEncabezado } from "@/components/tabla/estilos-tabla";
import { formatearFecha } from "@/lib/formato";
import { PanelDefectuoso } from "../defectuoso";
import type { FilaRetenido } from "./def-defectuosos";

/** Lo retenido (22 dic 2026, pedido de María José): sigue en la bodega, pero no se vende mientras se reclama. Solo sale si hay algo. */
export function Retenidos({ filas }: { filas: FilaRetenido[] }) {
  const router = useRouter();
  if (!filas.length) return null;
  return (
    <section aria-labelledby="titulo-retenidos" className="flex flex-col gap-3">
      <h2 id="titulo-retenidos" className="m-0 text-base font-semibold">
        Retenido · {filas.reduce((t, f) => t + f.retenido, 0).toLocaleString("es-PA")} u.
      </h2>
      <ContenedorTabla ariaLabel="Unidades retenidas">
        <table className="tabla-datos w-full min-w-[44rem] border-collapse text-sm">
          <thead>
            <tr className={claseFilaEncabezado}>
              <th scope="col" className={claseEncabezadoColumna}>Producto</th>
              <th scope="col" className={claseEncabezadoColumna}>Bodega</th>
              <th scope="col" className={`${claseEncabezadoColumna} text-right`}>Unidades</th>
              <th scope="col" className={claseEncabezadoColumna}>Desde</th>
              <th scope="col" className={claseEncabezadoColumna}>Por qué</th>
              <th scope="col" className={claseEncabezadoColumna}>
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.id} className="border-b border-border align-top">
                <td className={claseCeldaColumna}>
                  <span className="block font-medium">{f.producto}</span>
                  <span className="block text-xs text-muted-foreground">{f.sku}</span>
                </td>
                <td className={claseCeldaColumna}>{f.bodega}</td>
                <td className={`${claseCeldaColumna} text-right font-semibold tabular-nums`}>{f.retenido.toLocaleString("es-PA")}</td>
                <td className={`${claseCeldaColumna} whitespace-nowrap`}>{f.desde ? formatearFecha(f.desde) : "—"}</td>
                <td className={claseCeldaColumna}>
                  {f.motivo ?? "—"}
                  {f.por && <span className="block text-xs text-muted-foreground">{f.por}</span>}
                </td>
                <td className={claseCeldaColumna}>
                  {f.puedeResolver && (
                    <PanelDefectuoso
                      enLinea
                      soloRetenidas
                      conFinanzas
                      puedeBaja
                      nombre={f.producto}
                      opciones={[{ skuId: f.skuId, nombre: f.producto, bodegas: [{ bodegaId: f.bodegaId, nombre: f.bodega, disponible: 0, danado: 0, retenido: f.retenido }] }]}
                      alGuardar={() => router.refresh()}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ContenedorTabla>
    </section>
  );
}
