"use client";

import { anilloFoco } from "@/components/ui/field";

export type Bandeja = "adelantados" | "por_revisar" | "incompletos" | "pendientes" | "pagado" | "conciliado" | "todas";

/** En el orden en que se trabajan. Cada uno con su color y, al elegirlo, qué es en una línea (30 dic 2026, pedido de María José). */
const FILTROS: { id: Bandeja; texto: string; que: string; punto: string; activo: string }[] = [
  { id: "adelantados", texto: "Por adelantado, en espera", que: "Pedidos que el cliente ya pagó y que no salen hasta que acredites su dinero. Es lo primero de cada día.", punto: "bg-destructive", activo: "border-destructive bg-destructive-soft" },
  { id: "por_revisar", texto: "Por revisar", que: "Movimientos sin conciliar.", punto: "bg-warning", activo: "border-warning bg-warning-soft" },
  { id: "incompletos", texto: "Pago incompleto", que: "Pedidos a los que ya les entró un pago y todavía les falta dinero.", punto: "bg-warning", activo: "border-warning bg-warning-soft" },
  { id: "pendientes", texto: "Pendientes de cobro", que: "Pedidos entregados hace más de dos días cuyo dinero no aparece.", punto: "bg-privado", activo: "border-privado bg-privado/10" },
  { id: "pagado", texto: "Por marcar «Pagado»", que: "Pedidos acreditados que faltan marcar «Pagado» en Shopify.", punto: "bg-azul", activo: "border-azul bg-azul-soft" },
  { id: "conciliado", texto: "Conciliado", que: "Movimientos ya conciliados, por el sistema o a mano.", punto: "bg-success", activo: "border-success bg-success-soft" },
  { id: "todas", texto: "Todas", que: "Todo lo que entró en el mes: el banco, Yappy y MiPOS.", punto: "bg-muted-foreground", activo: "border-foreground bg-muted" },
];

export function Filtros({ elegida, cuantas, alElegir }: { elegida: Bandeja; cuantas: Record<Bandeja, number>; alElegir: (b: Bandeja) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <div role="group" aria-label="Filtros" className="flex flex-wrap gap-2">
        {FILTROS.map((f) => {
          const urge = f.id === "adelantados" && cuantas.adelantados > 0;
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={elegida === f.id}
              onClick={() => alElegir(f.id)}
              className={`flex min-h-10 items-center gap-2 rounded-md border px-3 text-[13px] ${elegida === f.id ? `${f.activo} font-semibold` : urge ? "border-destructive bg-card font-semibold text-destructive hover:bg-destructive-soft" : "border-border-control bg-card font-medium hover:bg-muted"} ${anilloFoco}`}
            >
              <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${f.punto}`} />
              {f.texto} <span className="tabular-nums">{cuantas[f.id]}</span>
            </button>
          );
        })}
      </div>
      <p aria-live="polite" className="m-0 text-sm text-muted-foreground">{FILTROS.find((f) => f.id === elegida)!.que}</p>
    </div>
  );
}
