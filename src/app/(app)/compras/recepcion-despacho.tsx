"use client";

import { useRef } from "react";
import { anilloFoco } from "@/components/ui/field";
import { formatearFecha } from "@/lib/formato";

/**
 * Bajo el campo «Fecha de llegada»: el día en que Despacho recibió la mercancía (lo confirma al archivar en Llegadas a puerto), con un botón para ponerlo en el campo. Nunca lo cambia solo: queda como
 * cualquier cambio del formulario, hasta «Guardar cambios».
 */
export function RecepcionDespacho({ dia }: { dia: string }) {
  const ref = useRef<HTMLDivElement>(null);

  function usar() {
    const campo = ref.current?.closest("form")?.querySelector<HTMLInputElement>('input[name="fecha_llegada"]');
    if (!campo) return;
    // Con el setter nativo y un evento «input» el formulario se entera del cambio (enciende «Guardar cambios»).
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(campo, dia);
    campo.dispatchEvent(new Event("input", { bubbles: true }));
    campo.dispatchEvent(new Event("change", { bubbles: true }));
  }

  return (
    <div ref={ref} className="flex flex-wrap items-center gap-x-2 text-xs">
      <span className="text-muted-foreground">Recepcionado por Despacho: {formatearFecha(dia)}</span>
      <button type="button" onClick={usar} className={`font-medium text-primario underline-offset-2 hover:underline ${anilloFoco}`}>
        Usar esta fecha
      </button>
    </div>
  );
}
