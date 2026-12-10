import { dolares } from "@/lib/meta-ads/metricas";
import { margenBruto, NOMBRE_FUENTE } from "@/lib/meta-ads/rentabilidad";
import type { CampanaVista, OrigenGanancia } from "@/lib/meta-ads/vistas";

export const conSigno = (n: number | null) => (n === null ? "—" : `${n < 0 ? "−" : ""}${dolares(Math.abs(n))}`);
const pct = (n: number) => `${Math.round(n * 100)}\u00a0%`;
/** Lo que se resta va con su signo menos. */
const resta = (n: number | null) => (n === null ? "—" : `−${dolares(n)}`);

const dia = (f: string) => new Date(`${f.slice(0, 10)}T12:00:00Z`).toLocaleDateString("es-PA", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** De qué pedidos salen las cifras: cuántos, cuántos entregados y de qué fechas. */
function textoDePedidos(o: OrigenGanancia) {
  const fechas = o.desde && o.hasta ? ` del ${dia(o.desde)} al ${dia(o.hasta)}` : "";
  return o.conPendientes
    ? `${o.pedidos} ${o.pedidos === 1 ? "pedido" : "pedidos"}${fechas}; ${o.entregados} ${o.entregados === 1 ? "entregado" : "entregados"} todavía, así que cuentan también los que siguen en camino`
    : `${o.pedidos} pedidos entregados${fechas}`;
}

function Datos({ pares }: { pares: string[][] }) {
  return (
    <dl className="m-0 grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-x-4 gap-y-2 text-sm tabular-nums">
      {pares.map(([nombre, valor]) => (
        <div key={nombre}>
          <dt className="text-xs text-muted-foreground">{nombre}</dt>
          <dd className="m-0 font-semibold">{valor}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Lo que deja una campaña con su producto (3 dic 2026): la venta menos el producto, los envíos y el operativo da la utilidad bruta; menos los anuncios, la ganancia. Por cada venta entregada y en el periodo, con las reglas de
 * producto que no cumple.
 */
export function GananciaCampana({ ganancia, compras }: { ganancia: CampanaVista["ganancia"]; compras: number }) {
  if (!ganancia) return null;
  if ("falta" in ganancia) {
    const o = ganancia.origen;
    return (
      <div className="flex flex-col gap-3">
        <p className="m-0 text-sm text-muted-foreground">{ganancia.falta}</p>
        {o && (
          <>
            <Datos
              pares={[
                ["Costo por unidad", o.costoUnitario === null ? "Sin costo" : dolares(o.costoUnitario)],
                o.pedidos === 0 ? ["Precio en la tienda", o.precioCatalogo === null ? "—" : dolares(o.precioCatalogo)] : ["Venta por pedido", o.venta === null ? "—" : dolares(o.venta)],
                ["Pedidos", String(o.pedidos)],
                ["Entregados", String(o.entregados)],
              ]}
            />
            {o.pedidos > 0 && <p className="m-0 text-xs text-muted-foreground">De {textoDePedidos(o)}.</p>}
          </>
        )}
      </div>
    );
  }
  const { limite: l, cuenta: c, incumple, origen, envioDeLaTienda, entregaDeLaTienda } = ganancia;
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
      <Datos
        pares={[
          ["% de envío", `${pct(l.envio)}${envioDeLaTienda ? " (de la tienda)" : ""}`],
          ["% de entrega", `${pct(l.entrega)}${entregaDeLaTienda ? " (de la tienda)" : ""}`],
          ["Costo por unidad", origen?.costoUnitario == null ? "—" : dolares(origen.costoUnitario)],
          ["Ventas entregadas", `${Math.round(c.entregadas)} de ${compras} compras (estimado)`],
          ["CPA para no perder", dolares(l.cpaParaNoPerder)],
          ...(l.cpaMaximo !== undefined ? [["CPA máximo (con la utilidad mínima)", dolares(l.cpaMaximo)] as [string, string]] : []),
        ]}
      />
      <p className="m-0 text-xs text-muted-foreground">
        {origen ? `Venta: promedio de ${textoDePedidos(origen)}` : "Venta: promedio cobrado por pedido entregado"}
        {l.fuente ? `. Producto: ${NOMBRE_FUENTE[l.fuente]}` : ""}.
      </p>
    </div>
  );
}
