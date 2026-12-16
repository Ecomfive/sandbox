"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { CorregirStock } from "@/app/(app)/inventario/corregir-stock";
import { usePuedeAbrir } from "@/components/modulos-contexto";
import { textoDescuadre, type Descuadre } from "@/lib/cuanto-hay/reglas";
import type { AlcanceInventario } from "@/lib/permisos/inventario";

/**
 * Lo que despacho contó no coincide con el inventario de la bodega Despacho (16 dic 2026, pedido de Jhokser): una respuesta nunca sube la existencia (solo la baja), así que si contaron
 * más de lo que dice el sistema, alguien tiene que corregirlo en Inventario. Solo sale si nadie movió el producto después de la respuesta. Con permiso, el botón «Corregir» abre ahí mismo el
 * diálogo de Inventario con lo contado ya escrito: bajar la existencia lo hace quien modifica Inventario y subirla, quien está a cargo (`alcance`).
 */
export function AvisoDescuadre({ descuadres, skuId, alcance }: { descuadres: Descuadre[]; skuId: string | null; alcance: AlcanceInventario }) {
  const puedeAbrir = usePuedeAbrir("inventario");
  const router = useRouter();
  if (!descuadres.length) return null;
  // Subir la existencia es de quien está a cargo; bajarla, de cualquiera con edición.
  const puede = (d: Descuadre) => !d.manejaVencimiento && (d.contado > d.inventario ? alcance === "total" : alcance !== "lectura");
  const sinCorregirAqui = descuadres.filter((d) => !puede(d));
  return (
    <div role="status" className="flex flex-col gap-1 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground">
      <span className="flex items-center gap-1.5 font-semibold">
        <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />
        No cuadra con el inventario de Despacho
      </span>
      {descuadres.map((d, i) => (
        <span key={i} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
          {textoDescuadre(d)}
          {puede(d) && (
            <CorregirStock
              enLinea
              skuId={d.skuId}
              bodegas={[{ bodegaId: d.bodegaId, nombre: d.bodegaNombre, fisico: d.inventario }]}
              lotes={[]}
              manejaVencimiento={false}
              nombre={d.variante ?? undefined}
              correctoInicial={d.contado}
              notaInicial={`Conteo de despacho en Mercancía existente: contaron ${d.contado.toLocaleString("es-PA")}`}
              alGuardar={() => router.refresh()}
            />
          )}
        </span>
      ))}
      {sinCorregirAqui.length > 0 && (
        <span className="text-muted-foreground">
          {puedeAbrir && skuId ? (
            <>
              Quien lleva el inventario puede corregirlo en{" "}
              <Link href={`/inventario?abrir=${skuId}`} className="font-medium text-primario underline-offset-2 hover:underline">
                la ficha de Inventario
              </Link>
              .
            </>
          ) : (
            "Pídele a quien lleva el inventario que lo corrija."
          )}
        </span>
      )}
    </div>
  );
}
