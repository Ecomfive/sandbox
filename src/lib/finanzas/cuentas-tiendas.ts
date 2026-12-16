// Cuentas entre tiendas de una misma empresa (16 dic 2026, pedido de María José; migración 1036). Cuando una tienda paga
// algo de otra de la misma empresa (Kenku un gasto de Oferfy), la segunda le queda debiendo. Se ve el saldo de cada par,
// se compensa si las dos se deben y lo que quede se salda con una transferencia real entre sus cuentas, que se concilia
// con el banco como cualquier movimiento del libro. Sin interés y en dólares.

export const TIPOS_CUENTA_TIENDAS = ["cargo", "compensacion", "transferencia", "ajuste"] as const;
export type TipoCuentaTiendas = (typeof TIPOS_CUENTA_TIENDAS)[number];

export const ETIQUETA_TIPO_TIENDAS: Record<TipoCuentaTiendas, string> = {
  cargo: "Pagó por la otra",
  compensacion: "Compensación",
  transferencia: "Transferencia",
  ajuste: "Ajuste",
};

/** Los tipos del libro de una transferencia entre tiendas (migración 1036): sale de una y entra en la otra. */
export const TIPO_TRANSFERENCIA_ENVIADA = "Transferencia entre tiendas enviada";
export const TIPO_TRANSFERENCIA_RECIBIDA = "Transferencia entre tiendas recibida";
export const ORIGEN_LIBRO_TIENDAS = "cuentas_tiendas";

/**
 * Un renglón de la cuenta. Siempre se anota con el sentido de la deuda: `deudor` le debe a `acreedor`. Un cargo la sube;
 * una compensación, una transferencia o un ajuste la bajan (el deudor le pagó al acreedor).
 */
export interface MovTiendas {
  id: string;
  acreedor: string;
  deudor: string;
  tipo: TipoCuentaTiendas;
  fecha: string;
  monto: number;
  concepto: string | null;
  movimientoId: string | null;
  grupo: string | null;
}

export const esTipoTiendas = (v: unknown): v is TipoCuentaTiendas => typeof v === "string" && (TIPOS_CUENTA_TIENDAS as readonly string[]).includes(v);

const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const efecto = (m: MovTiendas) => (m.tipo === "cargo" ? m.monto : -m.monto);

/** Lo que `deudor` le debe a `acreedor`, sumando sus renglones en ese sentido. */
export function deudaDirigida(movs: MovTiendas[], deudor: string, acreedor: string): number {
  return r2(movs.filter((m) => m.deudor === deudor && m.acreedor === acreedor).reduce((a, m) => a + efecto(m), 0));
}

export interface SaldoTiendas {
  /** El par, en orden fijo (a < b). */
  a: string;
  b: string;
  /** Lo que `a` le debe a `b` y lo que `b` le debe a `a`, cada uno por su lado. */
  aDebeB: number;
  bDebeA: number;
  /** Quién debe después de cruzar las dos cuentas, y cuánto. Null si quedan en cero. */
  debe: string | null;
  aQuien: string | null;
  neto: number;
  /** Lo que se puede compensar: lo menor de las dos deudas (0 si solo una debe). */
  compensable: number;
  movimientos: number;
}

/** El saldo de cada par de tiendas con algún renglón, de mayor a menor neto. */
export function saldosEntreTiendas(movs: MovTiendas[]): SaldoTiendas[] {
  const pares = new Map<string, { a: string; b: string; n: number }>();
  for (const m of movs) {
    const [a, b] = m.acreedor < m.deudor ? [m.acreedor, m.deudor] : [m.deudor, m.acreedor];
    const k = `${a}|${b}`;
    const p = pares.get(k) ?? { a, b, n: 0 };
    p.n++;
    pares.set(k, p);
  }
  const salida: SaldoTiendas[] = [];
  for (const { a, b, n } of pares.values()) {
    const aDebeB = deudaDirigida(movs, a, b);
    const bDebeA = deudaDirigida(movs, b, a);
    const neto = r2(aDebeB - bDebeA);
    salida.push({
      a,
      b,
      aDebeB,
      bDebeA,
      debe: neto > 0 ? a : neto < 0 ? b : null,
      aQuien: neto > 0 ? b : neto < 0 ? a : null,
      neto: Math.abs(neto),
      compensable: r2(Math.max(0, Math.min(aDebeB, bDebeA))),
      movimientos: n,
    });
  }
  return salida.sort((x, y) => y.neto - x.neto || y.compensable - x.compensable);
}

/** El saldo del par de esas dos tiendas (en cualquier orden), o uno vacío. */
export function saldoDelPar(movs: MovTiendas[], x: string, y: string): SaldoTiendas {
  const [a, b] = x < y ? [x, y] : [y, x];
  return (
    saldosEntreTiendas(movs.filter((m) => (m.acreedor === a && m.deudor === b) || (m.acreedor === b && m.deudor === a)))[0] ?? {
      a,
      b,
      aDebeB: 0,
      bDebeA: 0,
      debe: null,
      aQuien: null,
      neto: 0,
      compensable: 0,
      movimientos: 0,
    }
  );
}

/** Los dos renglones que cruzan las deudas de un par (uno en cada sentido, por lo compensable). Vacío si no hay qué cruzar. */
export function renglonesCompensacion(s: SaldoTiendas): { acreedor: string; deudor: string; monto: number }[] {
  if (s.compensable <= 0) return [];
  return [
    { acreedor: s.b, deudor: s.a, monto: s.compensable },
    { acreedor: s.a, deudor: s.b, monto: s.compensable },
  ];
}

/** Revisa una transferencia para saldar: positiva, a 2 decimales y sin pasar de lo que se debe después de compensar. */
export function revisarTransferencia(s: SaldoTiendas, monto: unknown, cuentaSale: unknown, cuentaEntra: unknown): { monto: number } | { error: string } {
  const n = typeof monto === "number" ? monto : Number(String(monto ?? "").replace(",", "."));
  if (!Number.isFinite(n) || n <= 0) return { error: "El monto de la transferencia debe ser mayor que cero." };
  if (Math.abs(r2(n) - n) > 1e-9) return { error: "El monto va con 2 decimales como mucho." };
  if (!s.debe) return { error: "Estas tiendas no se deben nada." };
  if (r2(n) > s.neto + 0.001) return { error: `Pasa de lo que se debe (${s.neto.toFixed(2)}).` };
  if (typeof cuentaSale !== "string" || !cuentaSale || typeof cuentaEntra !== "string" || !cuentaEntra) return { error: "Elige la cuenta de la que sale y la cuenta a la que entra." };
  if (cuentaSale === cuentaEntra) return { error: "Una transferencia real sale de una cuenta y entra en otra: elige cuentas distintas." };
  return { monto: r2(n) };
}

/** Revisa un cargo a mano: dos tiendas distintas, monto positivo con 2 decimales y un concepto. */
export function revisarCargo(acreedor: unknown, deudor: unknown, monto: unknown, concepto: unknown): { monto: number; concepto: string } | { error: string } {
  if (typeof acreedor !== "string" || typeof deudor !== "string" || !acreedor || !deudor) return { error: "Elige qué tienda pagó y de qué tienda era." };
  if (acreedor === deudor) return { error: "Elige dos tiendas distintas." };
  const n = typeof monto === "number" ? monto : Number(String(monto ?? "").replace(",", "."));
  if (!Number.isFinite(n) || n <= 0) return { error: "El monto debe ser mayor que cero." };
  if (Math.abs(r2(n) - n) > 1e-9) return { error: "El monto va con 2 decimales como mucho." };
  const texto = String(concepto ?? "").trim();
  if (texto.length < 3) return { error: "Escribe qué se pagó." };
  return { monto: r2(n), concepto: texto.slice(0, 300) };
}
