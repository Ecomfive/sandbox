"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { guardarMensajeContacto } from "@/app/(app)/despacho-ciudad/como-pagar-actions";
import { Button } from "@/components/ui/button";
import { fieldClass, labelClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { DATOS_MENSAJE, LARGO_PLANTILLA, PLANTILLA_BASE, limpiarPlantilla, mensajeContacto, type PlantillasContacto } from "@/lib/despacho/mensajes-contacto";

const EJEMPLO = { cliente: "Ana", delivery: "Luis", numero: "1234", lineas: [{ nombre: "Crema", cantidad: 1 }], cobrar: 29.99 };

/** Envíos Delivery › Cuentas de repartidores › WhatsApp al cliente (30 dic 2026, pedido de María José): el mensaje de cada tienda que la app deja escrito. */
export function MensajesContacto({ plantillas, tiendas }: { plantillas: PlantillasContacto; tiendas: readonly string[] }) {
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-col gap-0.5">
        <h2 className="m-0 text-base font-semibold">WhatsApp al cliente</h2>
        <p className="m-0 text-sm text-muted-foreground">El botón «WhatsApp» de la app abre el chat con este mensaje escrito. Lo manda el delivery: nada sale solo.</p>
        <p className="m-0 text-xs text-muted-foreground">Se cambian solos: {DATOS_MENSAJE.map((d) => `${d.marca} ${d.que}`).join(" · ")}.</p>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        {tiendas.length === 0 && <p className="m-0 text-sm text-muted-foreground">Todavía no hay tiendas: al crear una, aquí sale su mensaje.</p>}
        {tiendas.map((t) => (
          <FormMensaje key={t} tienda={t} guardado={plantillas[t] ?? ""} />
        ))}
      </div>
    </section>
  );
}

function FormMensaje({ tienda, guardado }: { tienda: string; guardado: string }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, empezar] = useTransition();
  const [texto, setTexto] = useState(guardado);
  return (
    <form
      className="flex flex-col gap-2 rounded-lg border border-[#dcc6f3] p-3"
      onSubmit={(e) => {
        e.preventDefault();
        empezar(async () => {
          const r = await guardarMensajeContacto(tienda, texto);
          if (r.error) return mostrarToast(r.error, "destructive");
          mostrarToast(`Mensaje de ${tienda} guardado.`);
          router.refresh();
        });
      }}
    >
      <label className="flex flex-col gap-1">
        <span className={labelClass}>{tienda} (vacío = el de siempre)</span>
        <textarea rows={4} value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={LARGO_PLANTILLA} placeholder={PLANTILLA_BASE} className={fieldClass} />
      </label>
      <p className="m-0 text-xs whitespace-pre-line text-muted-foreground">Así llega: {mensajeContacto({ [tienda]: limpiarPlantilla(texto) }, { ...EJEMPLO, tienda })}</p>
      <Button type="submit" disabled={pendiente || limpiarPlantilla(texto) === guardado} className="self-start">
        {pendiente ? "Guardando…" : "Guardar"}
      </Button>
    </form>
  );
}
