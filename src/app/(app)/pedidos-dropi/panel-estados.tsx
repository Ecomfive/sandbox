import Link from "next/link";
import { claseTono, type Tone } from "@/components/ui/badge";
import { toneEstadoPedido } from "@/lib/estados-pedido";
import { agruparEstados, type GrupoEstadoId } from "@/lib/dropi/estados-grupos";
import type { ItemRevision } from "@/lib/dropi/revision-pedidos";

/** El color de cada grupo: solo lo lleva la franja de su título (21 dic 2026, pedido de María José); los estados llevan un punto y texto normal. */
const TONO_GRUPO: Record<GrupoEstadoId, Tone> = { terminados: "success", decides: "destructive", en_camino: "azul", no_cuentan: "neutral", revisar: "warning" };
const PUNTO: Record<string, string> = { success: "bg-success", warning: "bg-warning", destructive: "bg-destructive", neutral: "bg-muted-foreground", info: "bg-primario", azul: "bg-azul" };
const PUNTO_GRAVEDAD: Record<ItemRevision["gravedad"], string> = { destructive: "bg-destructive", warning: "bg-warning", info: "bg-muted-foreground" };

/**
 * La lista de estados de la izquierda de Pedidos Dropi: agrupados (Terminados, Decides tú, En camino, No cuentan), con cuántas órdenes
 * tiene cada uno. Cada estado lleva un punto de color y su nombre en texto normal; el color de cada grupo está en la franja de su título,
 * con el total. Cada estado es un enlace que suma o quita ese estado del filtro de la tabla (las direcciones las arma el servidor).
 * Debajo, «Por revisar»: todas las alertas del Seguimiento de guías con su número (las que no filtran la tabla llevan a su propia pantalla).
 */
export function PanelEstados({
  estados,
  elegidos,
  total,
  hrefTodos,
  hrefDe,
  revision,
}: {
  estados: { estado: string; cantidad: number }[];
  elegidos: string[];
  total: number;
  hrefTodos: string;
  hrefDe: Record<string, string>;
  revision?: { items: ItemRevision[]; elegida: string | null; hrefDe: Record<string, string> };
}) {
  const grupos = agruparEstados(estados);
  const fila = "flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted";
  const sinFiltro = elegidos.length === 0 && !revision?.elegida;
  return (
    <nav aria-label="Estados de los pedidos" className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3">
      <Link href={hrefTodos} scroll={false} aria-current={sinFiltro ? "true" : undefined} className={`${fila} font-medium ${sinFiltro ? "bg-accent text-accent-foreground hover:bg-accent" : ""}`}>
        <span>Todas las órdenes</span>
        <span className="tabular-nums">{total.toLocaleString("es")}</span>
      </Link>
      {grupos.map(({ grupo, estados: lista, cantidad }) => (
        <section key={grupo.id} aria-label={grupo.titulo} className="flex flex-col gap-0.5">
          <h3 title={grupo.ayuda} className={`flex items-center justify-between rounded-md px-2 py-1 text-xs font-semibold uppercase tracking-wide ${claseTono(TONO_GRUPO[grupo.id])}`}>
            <span>{grupo.titulo}</span>
            <span className="tabular-nums">{cantidad.toLocaleString("es")}</span>
          </h3>
          {lista.map((e) => {
            const activo = elegidos.includes(e.estado);
            return (
              <Link
                key={e.estado}
                href={hrefDe[e.estado] ?? hrefTodos}
                scroll={false}
                aria-current={activo ? "true" : undefined}
                className={`${fila} ${activo ? "bg-accent font-medium text-accent-foreground hover:bg-accent" : ""}`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span aria-hidden="true" className={`inline-block h-2 w-2 shrink-0 rounded-full ${PUNTO[toneEstadoPedido(e.estado)]}`} />
                  <span className="min-w-0 truncate">{e.estado}</span>
                </span>
                <span className="tabular-nums">{e.cantidad.toLocaleString("es")}</span>
              </Link>
            );
          })}
        </section>
      ))}
      {revision && revision.items.length > 0 && (
        <section aria-label="Por revisar" className="flex flex-col gap-0.5">
          <h3 className={`flex items-center justify-between rounded-md px-2 py-1 text-xs font-semibold uppercase tracking-wide ${claseTono("warning")}`}>
            <span>Por revisar</span>
            <span className="tabular-nums">{revision.items.reduce((s, i) => s + i.cantidad, 0).toLocaleString("es")}</span>
          </h3>
          {revision.items.map((i) => {
            const activo = revision.elegida === i.id;
            const vacio = i.cantidad === 0;
            return (
              <Link
                key={i.id}
                href={i.hrefPropio ?? revision.hrefDe[i.id] ?? hrefTodos}
                scroll={false}
                title={i.ayuda}
                aria-current={activo ? "true" : undefined}
                className={`${fila} ${activo ? "bg-accent font-medium text-accent-foreground hover:bg-accent" : ""} ${vacio && !activo ? "text-muted-foreground" : ""}`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span aria-hidden="true" className={`inline-block h-2 w-2 shrink-0 rounded-full ${vacio ? "bg-border" : PUNTO_GRAVEDAD[i.gravedad]}`} />
                  <span className="min-w-0">{i.titulo}</span>
                </span>
                <span className="tabular-nums">{i.cantidad.toLocaleString("es")}</span>
              </Link>
            );
          })}
        </section>
      )}
    </nav>
  );
}
