import { FechaHora } from "@/components/ui/fecha-hora";
import { DIAS_DE_VENTAS, type Pista } from "@/lib/videos/aprendido";
import { Titulo } from "../piezas";

export interface VentasVista {
  pais: string;
  al: string;
  videos: number;
  vendieron: number;
  guiones: number;
  funciona: Pista[];
  noFunciona: Pista[];
}

const A_LA_VISTA = 6;

function comparado(costo: number | null): string {
  if (costo === null) return "sin ventas";
  if (costo >= 2) return `cada venta cuesta ${costo.toLocaleString("es-PA", { maximumFractionDigits: 1 })} veces lo de los demás`;
  const pct = Math.round(Math.abs(1 - costo) * 100);
  return `cada venta cuesta ${pct} % ${costo < 1 ? "menos" : "más"}`;
}

function Lista({ titulo, pistas, tono }: { titulo: string; pistas: Pista[]; tono: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 px-4 py-3">
      <h3 className={`text-sm font-semibold ${tono}`}>{titulo}</h3>
      {pistas.length ? (
        <ul className="flex flex-col gap-2.5 text-sm">
          {pistas.map((p) => (
            <li key={`${p.dimension}:${p.valor}`} className="min-w-0">
              <span className="font-medium break-words">{p.valor}</span>
              <span className="block text-muted-foreground tabular-nums">
                {p.dimension}, {p.videos} videos: {comparado(p.costo)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Nada claro todavía.</p>
      )}
    </div>
  );
}

/** Lo que las ideas nuevas toman de Anuncios Meta. Sin montos: esta página la ve también quien no tiene ese módulo. */
export function DeTusAnuncios({ v }: { v: VentasVista }) {
  return (
    <section aria-labelledby="titulo-ventas" className="flex flex-col gap-3">
      <Titulo id="titulo-ventas" texto={`Lo que vende en ${v.pais}`} nota="Se aprende solo de Anuncios Meta y se usa en las ideas nuevas." />
      {v.videos ? (
        <>
          <div className="grid divide-y divide-border rounded-xl border border-border bg-card sm:grid-cols-2 sm:divide-x sm:divide-y-0">
            <Lista titulo="Funciona" pistas={[...v.funciona].sort((a, b) => (a.costo ?? 9) - (b.costo ?? 9)).slice(0, A_LA_VISTA)} tono="text-success" />
            <Lista titulo="No funciona" pistas={[...v.noFunciona].sort((a, b) => (b.costo ?? 99) - (a.costo ?? 99)).slice(0, A_LA_VISTA)} tono="text-destructive" />
          </div>
          <p className="text-sm text-muted-foreground tabular-nums">
            {v.vendieron} de {v.videos} videos vendieron dentro de su tope en los últimos {DIAS_DE_VENTAS} días. De los {v.guiones} guiones que más vendieron, cada pedido lee los 3 que más le sirven. Actualizado: <FechaHora iso={v.al} />
          </p>
        </>
      ) : (
        <p className="rounded-xl border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">Todavía no hay videos analizados con gasto suficiente en {v.pais}.</p>
      )}
    </section>
  );
}
