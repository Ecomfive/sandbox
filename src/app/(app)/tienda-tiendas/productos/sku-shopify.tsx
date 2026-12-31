"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { claseTdLista, claseThLista, MarcoTabla, Pastilla } from "@/components/panel/piezas-panel";
import { Button } from "@/components/ui/button";
import { useMomento } from "@/components/ui/fecha-hora";
import { FotoAmpliable } from "@/components/ui/foto-ampliable";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import type { CambioSku } from "@/lib/tienda/sku-shopify";
import type { CambioAnotado, UnionAutomatica } from "@/lib/tienda/sku-shopify-datos";
import { aplicarSkuShopify, cambiarSkuAutomatico, confirmarUniones, deshacerSkuShopify, revisarSkuShopify, vincularVariante } from "./actions";

/** «Antes → después» de un dato; si no cambia, solo el dato. */
function Cambio({ antes, despues }: { antes: string | null; despues: string | null }) {
  if (despues === null || antes === despues) return <span className="font-mono text-[11px] text-muted-foreground">{antes || "—"}</span>;
  return (
    <span className="flex flex-col gap-0.5 font-mono text-[11px]">
      <span className="text-muted-foreground line-through">{antes || "vacío"}</span>
      <span>{despues}</span>
    </span>
  );
}

/**
 * «SKU y código de barras en Shopify» de una tienda (22 dic 2026): revisar lo que falta, escribir lo marcado, deshacer y dejarlo automático. Solo un
 * administrador escribe. El nombre y la foto de Shopify no se tocan.
 */
export function SkuShopify({
  tiendaId,
  automatico,
  historial,
  uniones,
  administra,
  revisarAlAbrir = false,
  resaltar = [],
}: {
  tiendaId: string;
  automatico: boolean;
  historial: CambioAnotado[] | null;
  uniones: UnionAutomatica[];
  administra: boolean;
  /** Llegó desde un aviso con algo en rojo: «Revisar» corre sola para ver qué le pasa. */
  revisarAlAbrir?: boolean;
  /** Los ids de Shopify de los productos del aviso: salen primero y resaltados. */
  resaltar?: number[];
}) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const momento = useMomento();
  const [pendiente, empezar] = useTransition();
  const [revision, setRevision] = useState<{ cambios: CambioSku[]; activas: number; sinUnir: number; puedeEscribir: boolean } | null>(null);
  const [marcadas, setMarcadas] = useState<Set<number>>(new Set());
  const yaRevisadoAlAbrir = useRef(false);

  const revisar = () =>
    empezar(async () => {
      const r = await revisarSkuShopify(tiendaId);
      if (r.error || !r.cambios) {
        mostrarToast(r.error ?? "No se pudo revisar.", "destructive");
        return;
      }
      setRevision({ cambios: r.cambios, activas: r.activas ?? 0, sinUnir: r.sinUnir ?? 0, puedeEscribir: !!r.puedeEscribir });
      setMarcadas(new Set(r.cambios.filter((c) => !c.revisar).map((c) => c.varianteId)));
    });

  useEffect(() => {
    if (!revisarAlAbrir || yaRevisadoAlAbrir.current) return;
    yaRevisadoAlAbrir.current = true;
    revisar();
    // Una sola vez, al llegar desde el aviso.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revisarAlAbrir]);

  const hacer = (accion: () => Promise<{ error?: string; resumen?: string }>, despues?: () => void) =>
    empezar(async () => {
      const r = await accion();
      if (r.error) mostrarToast(r.error, "destructive");
      else {
        mostrarToast(r.resumen ?? "Listo.", "success");
        despues?.();
        router.refresh();
      }
    });

  const marcar = (id: number) =>
    setMarcadas((m) => {
      const n = new Set(m);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  const escribe = administra && !!revision?.puedeEscribir && historial !== null;

  return (
    <section aria-label="SKU y código de barras en Shopify" className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-sm font-semibold">SKU y código de barras en Shopify</h2>
        <Button type="button" variant="secondary" disabled={pendiente} aria-busy={pendiente} onClick={revisar}>
          {pendiente ? "Un momento…" : "Revisar"}
        </Button>
        {administra && historial !== null && (
          <label className="flex items-center gap-1.5 text-sm">
            <input type="checkbox" checked={automatico} disabled={pendiente} onChange={(e) => hacer(() => cambiarSkuAutomatico(tiendaId, e.target.checked))} />
            Actualizar solo
          </label>
        )}
      </div>

      {historial === null && <p className="text-sm text-muted-foreground">Falta correr en Supabase la migración 1068.</p>}

      {revision && (
        <div className="flex flex-col gap-3">
          <p className="text-sm" role="status">
            {revision.activas} variantes activas · <strong>{revision.cambios.length}</strong> por actualizar · {revision.sinUnir} sin unir a un producto
          </p>
          {!revision.puedeEscribir && <p className="text-sm">La app de esta tienda todavía no tiene el permiso write_products.</p>}
          {revision.cambios.length > 0 && (
            <>
              <MarcoTabla ariaLabel="Cambios de SKU y código de barras">
                <table className="w-full min-w-[720px]">
                  <thead>
                    <tr>
                      {escribe && (
                        <th className={claseThLista}>
                          <span className="sr-only">Marcar</span>
                        </th>
                      )}
                      <th className={claseThLista}>Producto en Shopify</th>
                      <th className={claseThLista}>SKU</th>
                      <th className={claseThLista}>Código de barras</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...revision.cambios].sort((a, b) => Number(resaltar.includes(b.varianteId)) - Number(resaltar.includes(a.varianteId))).map((c) => (
                      <tr key={c.varianteId} className={resaltar.includes(c.varianteId) ? "bg-accent" : undefined}>
                        {escribe && (
                          <td className={claseTdLista}>
                            <input type="checkbox" aria-label={`Actualizar ${c.nombre}`} checked={marcadas.has(c.varianteId)} onChange={() => marcar(c.varianteId)} />
                          </td>
                        )}
                        <td className={claseTdLista}>
                          <span className="line-clamp-2 leading-snug">{c.nombre}</span>
                          {c.revisar && <span className="block text-xs text-destructive">{c.revisar}</span>}
                        </td>
                        <td className={claseTdLista}>
                          <Cambio antes={c.skuAntes} despues={c.skuDespues} />
                        </td>
                        <td className={claseTdLista}>
                          <Cambio antes={c.barrasAntes} despues={c.barrasDespues} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </MarcoTabla>
              {escribe && (
                <div>
                  <Button type="button" disabled={pendiente || !marcadas.size} onClick={() => hacer(() => aplicarSkuShopify(tiendaId, [...marcadas]), () => setRevision(null))}>
                    Actualizar {marcadas.size} en Shopify
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {uniones.length > 0 && (
        <details open>
          <summary className={`cursor-pointer text-sm font-medium ${anilloFoco}`}>Unidos solos sin SKU ({uniones.length})</summary>
          <ul className="mt-2 flex flex-col divide-y divide-border">
            {uniones.map((u) => (
              <li key={u.varianteId} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <span className="flex min-w-0 items-center gap-3">
                  {u.foto ? <FotoAmpliable src={u.foto} alt="" className="h-10 w-10 shrink-0 rounded-md border border-border object-cover" /> : <span className="h-10 w-10 shrink-0 rounded-md border border-border bg-muted" aria-hidden />}
                  <span className="flex min-w-0 flex-col">
                    <span className="line-clamp-2 text-sm leading-snug">{u.nombre}</span>
                    <span className="text-xs text-muted-foreground">
                      Quedó unido a <span className="font-mono">{u.codigo}</span> · {u.productoNombre}
                    </span>
                    <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <Pastilla tono={u.metodo === "nombre" ? "neutro" : u.metodo === "foto" ? "exito" : "aviso"}>{u.metodo === "nombre" ? "Nombre igual" : u.metodo === "foto" ? "Nombre y foto" : u.metodo === "palabras" ? "Palabras y medida" : "La IA vio las fotos"}</Pastilla>
                      {momento(new Date(u.en).toISOString())}
                    </span>
                  </span>
                </span>
                <span className="flex gap-2">
                  <Button type="button" variant="secondary" disabled={pendiente} onClick={() => hacer(() => confirmarUniones(tiendaId, [u.varianteId]))}>
                    Está bien
                  </Button>
                  <Button type="button" variant="secondary" disabled={pendiente} onClick={() => hacer(() => vincularVariante(u.varianteId, null))}>
                    Quitar unión
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {!!historial?.length && (
        <details>
          <summary className={`cursor-pointer text-sm font-medium ${anilloFoco}`}>Últimos cambios ({historial.length})</summary>
          <ul className="mt-2 flex flex-col divide-y divide-border">
            {historial.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="flex min-w-0 flex-col">
                  <span className="text-sm leading-snug">{h.nombre}</span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {h.skuAntes || "vacío"} → {h.skuDespues}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {momento(h.cuando)} · {h.automatico ? "Automático" : h.quien}
                    {h.deshecho ? " · deshecho" : ""}
                  </span>
                  {h.error && <span className="text-xs text-destructive">No se escribió: {h.error}</span>}
                </span>
                {administra && !h.deshecho && !h.error && (
                  <Button type="button" variant="secondary" disabled={pendiente} onClick={() => hacer(() => deshacerSkuShopify(tiendaId, h.id))}>
                    Deshacer
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
