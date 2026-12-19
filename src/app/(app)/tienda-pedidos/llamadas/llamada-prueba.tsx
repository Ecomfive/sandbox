"use client";

import { LlamarANumero } from "@/components/tienda/llamadas-pedido";

/** La llamada de prueba (administradores): suena primero el número escrito, para comprobar que una llamada llega (por ejemplo, a un número de otro país). */
export function LlamadaPrueba() {
  return (
    <section aria-labelledby="t-prueba" className="flex max-w-md flex-col gap-2 rounded-2xl border border-border bg-card p-4 text-sm">
      <h2 id="t-prueba" className="m-0 text-sm font-semibold">
        Llamada de prueba
      </h2>
      <LlamarANumero prueba />
    </section>
  );
}
