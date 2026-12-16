"use client";

import { useId, useState } from "react";
import { anilloFoco, labelClass } from "@/components/ui/field";
import { calcularMargen, leerMonto } from "@/lib/publicaciones/calculadora";
import { nombrePackX2, UNIDADES_PACK, UNIDADES_TEMPORALES_PACK, valoresPackX2, yaEsPack } from "@/lib/publicaciones/pack-x2";
import type { FilaPublicacion } from "./def-publicaciones";
import { useMoneda } from "./moneda-contexto";

/** Los valores del pack x2 de una publicación, o null si no se puede calcular (falta un dato). */
export const valoresDePack = (p: Pick<FilaPublicacion, "precioVenta" | "costoMercancia" | "fulfillment">) => valoresPackX2({ precio: p.precioVenta, costo: p.costoMercancia, fulfillment: p.fulfillment });

/**
 * Por qué no se ofrece «Pack x2» en esta publicación (null = se puede). El servidor lo vuelve a comprobar en `republicarEnPackX2`.
 */
export function motivoSinPackX2(p: Pick<FilaPublicacion, "nombre" | "precioVenta" | "costoMercancia" | "fulfillment" | "stockPorId">): string | null {
  if (yaEsPack(p.nombre)) return "Ya es un pack o combo.";
  if ((p.stockPorId ?? []).some((x) => x.variable)) return "Tiene variaciones: el pack se crea a mano.";
  if (!valoresDePack(p)) return "Faltan el precio, el costo o el fulfillment en la ficha.";
  return null;
}

/**
 * «Republicar en Pack x2» (16 dic 2026, pedido del equipo): la parte de la confirmación que calcula el pack de dos unidades. El costo de mercancía es el del producto
 * suelto × 2, el fulfillment es uno solo y el precio de venta es el del suelto × 2 menos ese fulfillment; el precio y el nombre se pueden ajustar antes de confirmar.
 * El ID del producto suelto no se toca.
 */
export function FormularioPackX2({
  p,
  alCerrar,
  alConfirmar,
  enviando,
}: {
  p: FilaPublicacion;
  alCerrar: () => void;
  alConfirmar: (precio: number, nombre: string) => void;
  enviando: boolean;
}) {
  const id = useId();
  const { monto: usd, simbolo } = useMoneda();
  const valores = valoresDePack(p);
  const [texto, setTexto] = useState(valores ? valores.precio.toFixed(2) : "");
  const [nombre, setNombre] = useState(nombrePackX2(p.nombre));
  const precio = leerMonto(texto);
  const valido = precio !== null && precio > 0 && nombre.trim() !== "" && nombre.trim().length <= 40;
  const r = valores && precio !== null && precio > 0 ? calcularMargen({ costo: valores.costo, fulfillment: valores.fulfillment, precio }) : null;
  const cambioPrecio = valores && precio !== null && Math.abs(precio - valores.precio) > 0.004;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (valido && !enviando) alConfirmar(precio as number, nombre.trim());
      }}
    >
      <p className="m-0 text-sm text-foreground-soft">
        Se va a crear en Dropi un producto nuevo, el pack de {UNIDADES_PACK} unidades de <span className="font-medium text-foreground">{p.nombre}</span> (mismos datos y fotos), con{" "}
        {UNIDADES_TEMPORALES_PACK} unidades temporales que enseguida se sacan: nace en 0. El ID {p.dropiId} no se toca y sigue activo con su stock. Se hace al pulsar «Aplicar en Dropi» con
        Dropi abierto.
      </p>
      {valores && (
        <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 rounded-lg border border-border bg-muted px-3 py-2.5 text-sm">
          <dt className="text-foreground-soft">Costo de mercancía ({usd(p.costoMercancia ?? 0)} × {UNIDADES_PACK})</dt>
          <dd className="m-0 text-right font-medium tabular-nums">{usd(valores.costo)}</dd>
          <dt className="text-foreground-soft">Fulfillment (uno solo)</dt>
          <dd className="m-0 text-right font-medium tabular-nums">{usd(valores.fulfillment)}</dd>
          <dt className="text-foreground-soft">
            Precio de venta ({usd(p.precioVenta ?? 0)} × {UNIDADES_PACK} − {usd(valores.fulfillment)})
          </dt>
          <dd className="m-0 text-right font-medium tabular-nums">{usd(valores.precio)}</dd>
        </dl>
      )}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-nombre`} className={labelClass}>
          Nombre del pack en Dropi
        </label>
        <input
          id={`${id}-nombre`}
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          maxLength={40}
          required
          className={`rounded-md border border-border-control bg-card px-3 py-2 text-sm outline-none focus:border-foreground focus:ring-2 focus:ring-foreground`}
        />
        <p className="m-0 text-xs text-muted-foreground tabular-nums">{nombre.trim().length} de 40 caracteres</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-precio`} className={labelClass}>
          Precio de venta del pack
        </label>
        <span className="flex items-center gap-1 rounded-md border border-border-control bg-card px-3 focus-within:border-foreground focus-within:ring-2 focus-within:ring-foreground">
          <span aria-hidden="true" className="text-sm text-muted-foreground">
            {simbolo}
          </span>
          <input
            id={`${id}-precio`}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            inputMode="decimal"
            required
            data-enfocar
            aria-invalid={precio === null || precio <= 0 ? true : undefined}
            aria-describedby={`${id}-nota`}
            className="min-w-0 flex-1 bg-transparent py-2 text-sm tabular-nums outline-none"
          />
        </span>
        <p id={`${id}-nota`} className="m-0 text-xs text-muted-foreground">
          {r ? (
            <>
              Con este precio: utilidad <span className="font-medium text-foreground tabular-nums">{usd(r.utilidad)}</span>, margen{" "}
              <span className="font-medium text-foreground tabular-nums">{Math.round(r.margen * 100)} %</span>.
            </>
          ) : (
            "Pon un precio mayor que cero."
          )}
        </p>
        {cambioPrecio && <p className="m-0 rounded-md bg-warning-soft px-2.5 py-1.5 text-xs font-medium text-warning">Cambiaste el precio calculado ({usd(valores!.precio)}).</p>}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={alCerrar} className={`inline-flex min-h-10 items-center rounded-lg border border-border bg-card px-4 text-sm font-medium hover:bg-muted ${anilloFoco}`}>
          Cancelar
        </button>
        <button type="submit" disabled={!valido || enviando} className={`inline-flex min-h-10 items-center rounded-lg bg-primario px-4 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50 ${anilloFoco}`}>
          {enviando ? "Dejando pendiente…" : valido ? `Crear Pack x${UNIDADES_PACK} a ${usd(precio as number)}` : `Crear Pack x${UNIDADES_PACK}`}
        </button>
      </div>
    </form>
  );
}
