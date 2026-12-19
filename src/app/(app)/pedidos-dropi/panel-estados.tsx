import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { toneEstadoPedido } from "@/lib/estados-pedido";
import { agruparEstados } from "@/lib/dropi/estados-grupos";

/**
 * La lista de estados de la izquierda de Pedidos Dropi: agrupados (Terminados, Decides tú, En camino, No cuentan, Por revisar), con
 * cuántas órdenes tiene cada uno. Cada estado es un enlace que suma o quita ese estado del filtro de la tabla (las direcciones las
 * arma el servidor). Pulsar el título «Todos» quita el filtro.
 */
export function PanelEstados({
  estados,
  elegidos,
  total,
  hrefTodos,
  hrefDe,
  alertas,
}: {
  estados: { estado: string; cantidad: number }[];
  elegidos: string[];
  total: number;
  hrefTodos: string;
  hrefDe: Record<string, string>;
  /** «Liquidado sin marcar entregado»: cuántas hay y si está elegido. */
  alertas?: { cantidad: number; activa: boolean; href: string };
}) {
  const grupos = agruparEstados(estados);
  const fila = "flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted";
  return (
    <nav aria-label="Estados de los pedidos" className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3">
      <Link href={hrefTodos} scroll={false} aria-current={elegidos.length === 0 && !alertas?.activa ? "true" : undefined} className={`${fila} font-medium ${elegidos.length === 0 && !alertas?.activa ? "bg-accent text-accent-foreground hover:bg-accent" : ""}`}>
        <span>Todas las órdenes</span>
        <span className="tabular-nums">{total.toLocaleString("es")}</span>
      </Link>
      {grupos.map(({ grupo, estados: lista, cantidad }) => (
        <section key={grupo.id} aria-label={grupo.titulo} className="flex flex-col gap-0.5">
          <h3 title={grupo.ayuda} className="flex items-center justify-between px-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <span>{grupo.titulo}</span>
            <span className="tabular-nums font-normal">{cantidad.toLocaleString("es")}</span>
          </h3>
          {lista.map((e) => {
            const activo = elegidos.includes(e.estado);
            return (
              <Link
                key={e.estado}
                href={hrefDe[e.estado] ?? hrefTodos}
                scroll={false}
                aria-current={activo ? "true" : undefined}
                className={`${fila} ${activo ? "bg-accent text-accent-foreground hover:bg-accent" : ""}`}
              >
                <span className="min-w-0 truncate">{activo ? e.estado : <Badge tone={toneEstadoPedido(e.estado)}>{e.estado}</Badge>}</span>
                <span className="tabular-nums">{e.cantidad.toLocaleString("es")}</span>
              </Link>
            );
          })}
        </section>
      ))}
      {alertas && (alertas.cantidad > 0 || alertas.activa) && (
        <section aria-label="Alertas" className="flex flex-col gap-0.5 border-t border-border pt-3">
          <Link href={alertas.href} scroll={false} aria-current={alertas.activa ? "true" : undefined} className={`${fila} ${alertas.activa ? "bg-accent text-accent-foreground hover:bg-accent" : ""}`}>
            <span className="flex items-center gap-2">
              <span aria-hidden="true" className="inline-block h-2 w-2 rounded-full bg-destructive" />
              Pagada sin marcar entregada
            </span>
            <span className="tabular-nums">{alertas.cantidad.toLocaleString("es")}</span>
          </Link>
        </section>
      )}
    </nav>
  );
}
