import { dolares } from "@/lib/meta-ads/metricas";
import { margenBruto, NOMBRE_FUENTE } from "@/lib/meta-ads/rentabilidad";
import type { CampanaVista } from "@/lib/meta-ads/vistas";

export const conSigno = (n: number | null) => (n === null ? "—" : `${n < 0 ? "−" : ""}${dolares(Math.abs(n))}`);
const pct = (n: number) => `${Math.round(n * 100)}\u00a0%`;
/** Lo que se resta va con su signo menos. */
const resta = (n: number | null) => (n === null ? "—" : `−${dolares(n)}`);

/**
 * Lo que deja una campaña con su producto (3 dic 2026): la venta menos el producto, los envíos y el operativo da la utilidad bruta; menos los anuncios, la ganancia. Por cada venta entregada y en el periodo, con las reglas de
 * producto que no cumple.
 */
export function GananciaCampana({ ganancia, compras }: { ganancia: CampanaVista["ganancia"]; compras: number }) {
  if (!ganancia) return null;
  if ("falta" in ganancia) return <p className="m-0 text-sm text-muted-foreground">{ganancia.falta}</p>;
  const { limite: l, cuenta: c, incumple } = ganancia;
  const filas: { nombre: string; venta: string; periodo: string; total?: boolean; malo?: [boolean, boolean] }[] = [
    { nombre: "Venta", venta: dolares(l.venta), periodo: dolares(c.ingresos) },
    { nombre: "Producto", venta: resta(l.producto), periodo: resta(c.costoProducto) },
    { nombre: "Envíos", venta: resta(c.envios), periodo: resta(c.costoEnvios) },
    { nombre: "Operativo", venta: resta(c.operativo), periodo: resta(c.costoOperativo) },
    { nombre: `Utilidad bruta (${pct(margenBruto(l))})`, venta: conSigno(l.paraAnuncios), periodo: conSigno(c.utilidadBruta), total: true, malo: [l.paraAnuncios < 0, c.utilidadBruta < 0] },
    { nombre: "Anuncios (CPA real)", venta: resta(c.cpaReal), periodo: resta(c.anuncios) },
    { nombre: "Ganancia", venta: conSigno(c.gananciaPorVenta), periodo: conSigno(c.ganancia), total: true, malo: [(c.gananciaPorVenta ?? 0) < 0, c.ganancia < 0] },
  ];
  return (
    <div className="flex flex-col gap-3">
      {incumple.length ? (
        <div className="rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive">
          <p className="m-0 font-semibold">No cumple las reglas de producto</p>
          <ul className="m-0 mt-1 list-disc pl-5 text-xs leading-relaxed">
            {incumple.map((x) => (
              <li key={x}>{x.charAt(0).toUpperCase() + x.slice(1)}.</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="m-0 rounded-md bg-success-soft px-3 py-2 text-sm font-medium text-success">Cumple las 4 reglas de producto.</p>
      )}
      <div className="overflow-hidden rounded-lg border border-border">
        <table className="w-full border-collapse text-sm tabular-nums">
          <caption className="sr-only">Ganancia con este producto, por venta entregada y en el periodo</caption>
          <thead>
            <tr className="border-b border-border bg-muted text-xs text-muted-foreground">
              <th scope="col" className="px-3 py-2 text-left font-medium">Concepto</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Por venta entregada</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">En el periodo</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filas.map((f) => (
              <tr key={f.nombre} className={f.total ? "font-semibold" : ""}>
                <th scope="row" className={`px-3 py-1.5 text-left ${f.total ? "font-semibold" : "font-normal"}`}>{f.nombre}</th>
                <td className={`px-3 py-1.5 text-right ${f.malo?.[0] ? "text-destructive" : ""}`}>{f.venta}</td>
                <td className={`px-3 py-1.5 text-right ${f.malo?.[1] ? "text-destructive" : ""}`}>{f.periodo}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="m-0 grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-x-4 gap-y-2 text-sm tabular-nums">
        {[
          ["% de envío", pct(l.envio)],
          ["% de entrega", pct(l.entrega)],
          ["Ventas entregadas", `${Math.round(c.entregadas)} de ${compras} compras (estimado)`],
          ["CPA para no perder", dolares(l.cpaParaNoPerder)],
        ].map(([nombre, valor]) => (
          <div key={nombre}>
            <dt className="text-xs text-muted-foreground">{nombre}</dt>
            <dd className="m-0 font-semibold">{valor}</dd>
          </div>
        ))}
      </dl>
      <p className="m-0 text-xs text-muted-foreground">
        Venta: promedio cobrado por pedido entregado{l.fuente ? `. Producto: ${NOMBRE_FUENTE[l.fuente]}` : ""}. Sin flete ni IVA.
      </p>
    </div>
  );
}
