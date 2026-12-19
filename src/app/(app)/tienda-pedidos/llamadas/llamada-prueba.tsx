"use client";

import { LlamarANumero } from "@/components/tienda/llamadas-pedido";

/** La llamada de prueba (administradores), para comprobar que una llamada llega (por ejemplo, a un número de otro país): por la web, desde el teléfono web de Zadarma; por teléfono, suena primero el número escrito. */
export function LlamadaPrueba() {
  return (
    <section aria-labelledby="t-prueba" className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4 text-sm">
      <h2 id="t-prueba" className="m-0 text-sm font-semibold">
        Llamada de prueba
      </h2>
      <LlamarANumero prueba />
    </section>
  );
}
