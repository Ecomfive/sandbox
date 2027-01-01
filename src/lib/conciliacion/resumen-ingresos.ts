// Conciliación bancaria › Resumen de ingresos (26 dic 2026): lo que el banco ya respaldó de cada tienda en un mes, al lado de lo que dice la Reportería.
// No va al libro: sirve para comparar en el cierre. Sin base ni React. Prueba en `resumen-ingresos.test.ts`.

import { NOMBRE_METODO, type Metodo } from "./cobros-tiendas";

const r2 = (n: number) => Math.round(n * 100) / 100;
export const METODOS_RESUMEN: readonly Metodo[] = ["cierre", "servientrega", "yappy", "mipos", "transferencia", "a_mano"];

export interface PedidoResumen {
  tienda: string;
  metodo: Metodo | null;
  cobrado: number;
  /** Lo que el cliente pagó de más para el repartidor: entra al banco, pero no es venta. */
  propina?: number;
  /** Un pedido puede tener varios pagos: se cuenta una vez. */
  orden?: string;
}
export interface LineaResumen {
  estado: "conciliado" | "otro_ingreso";
  monto: number;
  tienda: string | null;
  tipoIngreso: string | null;
}
/** Un pedido acreditado en el mes, según la Reportería. */
export interface AcreditadoResumen {
  tienda: string;
  total: number;
  entregado: boolean;
}

export interface TiendaResumen {
  tienda: string;
  metodos: { metodo: Metodo; nombre: string; monto: number; pedidos: number }[];
  pedidos: number;
  /** Lo cobrado de sus pedidos. */
  ventas: number;
  externas: number;
  otros: number;
  banco: number;
  /** Lo que da la Reportería: entregado y acreditado, más lo mismo que se anotó aquí como venta externa y otros ingresos. */
  entregado: number;
  reporteria: number;
  /** Cobrado por adelantado: ya entró, pero el pedido no se ha entregado. */
  sinEntregar: number;
  diferencia: number;
}

export interface ResumenIngresos {
  tiendas: TiendaResumen[];
  /** Lo que entró al banco y ya se concilió, frente a lo que se repartió entre las tiendas. */
  conciliado: number;
  repartido: number;
  /** Propinas de los repartidores que entraron con el pago del pedido. No son de ninguna tienda. */
  propinas: number;
  /** Cobros de Yappy y MiPOS cuyo pedido todavía no se sabe, comisiones y ajustes. */
  sinRepartir: number;
}

const cuantos = (xs: readonly PedidoResumen[]) => new Set(xs.map((p, i) => p.orden ?? i)).size;

export function resumirIngresos(tiendas: readonly string[], pedidos: readonly PedidoResumen[], lineas: readonly LineaResumen[], acreditados: readonly AcreditadoResumen[]): ResumenIngresos {
  const suma = <T>(xs: readonly T[], f: (x: T) => number) => r2(xs.reduce((t, x) => t + f(x), 0));
  const filas = tiendas.map((tienda): TiendaResumen => {
    const suyos = pedidos.filter((p) => p.tienda === tienda);
    const ingresos = lineas.filter((l) => l.estado === "otro_ingreso" && l.tienda === tienda);
    const externas = suma(ingresos.filter((l) => l.tipoIngreso === "Venta externa"), (l) => l.monto);
    const otros = suma(ingresos.filter((l) => l.tipoIngreso !== "Venta externa"), (l) => l.monto);
    const ventas = suma(suyos, (p) => p.cobrado);
    const deRep = acreditados.filter((a) => a.tienda === tienda);
    const entregado = suma(deRep.filter((a) => a.entregado), (a) => a.total);
    const banco = r2(ventas + externas + otros);
    const reporteria = r2(entregado + externas + otros);
    return {
      tienda,
      metodos: METODOS_RESUMEN.map((metodo) => {
        const con = suyos.filter((p) => (p.metodo ?? "a_mano") === metodo);
        return { metodo, nombre: NOMBRE_METODO[metodo], monto: suma(con, (p) => p.cobrado), pedidos: cuantos(con) };
      }),
      pedidos: cuantos(suyos),
      ventas,
      externas,
      otros,
      banco,
      entregado,
      reporteria,
      sinEntregar: suma(deRep.filter((a) => !a.entregado), (a) => a.total),
      diferencia: r2(banco - reporteria),
    };
  });
  const conciliado = suma(lineas, (l) => l.monto);
  const repartido = suma(filas, (f) => f.banco);
  const propinas = suma(pedidos, (p) => p.propina ?? 0);
  return { tiendas: filas, conciliado, repartido, propinas, sinRepartir: r2(conciliado - repartido - propinas) };
}
