import Link from "next/link";
import { createServiceClient } from "@/lib/supabase/server";
import { entregadosEnIcomflySinMarcar } from "@/lib/tienda/entregados-icomfly";

const FASES: Record<string, string> = { despachada: "En camino", confirmada: "Confirmado", por_confirmar: "Por confirmar", fallida: "Fallido" };

/**
 * Costa Rica (16 dic 2026): lo que iComfly (Drop) ya da por entregado y todavía no está entregado en Shopify, para que la coordinadora logística los marque allá todos juntos
 * (hoy los revisa uno por uno). Solo lectura. Se carga aparte de la lista para no hacerla esperar.
 */
export async function EntregadosIcomfly({ tiendaId, unidadId }: { tiendaId: string; unidadId: string }) {
  const r = await entregadosEnIcomflySinMarcar(createServiceClient(), tiendaId, unidadId).catch(() => ({ error: "No se pudo leer iComfly." }));
  if ("error" in r) return <p className="m-0 rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground">Entregados en iComfly: {r.error}</p>;
  if (!r.pedidos.length)
    return (
      <p className="m-0 flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-success" />
        Todo lo que iComfly da por entregado ya está entregado en Shopify ({r.revisados} revisados).
      </p>
    );
  return (
    <details className="rounded-lg border border-border bg-card">
      <summary className="flex min-h-10 cursor-pointer items-center gap-2 px-3 py-2 text-sm font-medium">
        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-warning" />
        Entregados en iComfly sin marcar en Shopify
        <span className="tabular-nums text-warning">{r.pedidos.length}</span>
        <span className="text-xs font-normal text-muted-foreground">· del más antiguo al más nuevo</span>
      </summary>
      <ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-1 border-t border-border p-3 text-sm sm:grid-cols-3 lg:grid-cols-5">
        {r.pedidos.map((p) => (
          <li key={p.id}>
            <Link href={`/tienda-pedidos?pedido=${p.id}`} className="font-semibold text-primario underline-offset-2 hover:underline">
              {p.numero}
            </Link>
            <span className="ml-1.5 text-xs text-muted-foreground">{p.fase ? (FASES[p.fase] ?? p.fase) : ""}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
