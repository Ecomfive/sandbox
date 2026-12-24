"use client";

import { useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import type { AutorizacionRep } from "@/lib/reporteria/datos";
import { nombreDeCampo } from "@/lib/reporteria/editables";
import { resolverAutorizacionRep } from "./actions";
import { TablaRep } from "./tabla-rep";

/** Los cambios pedidos en pedidos ya cerrados. Los resuelve quien puede autorizar, desde Cargas y control o desde Cobros. */
export function PorAutorizar({ autorizaciones, puede, pedido }: { autorizaciones: AutorizacionRep[]; puede: boolean; pedido: (id: string, numero: string) => ReactNode }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [ocupado, iniciar] = useTransition();
  if (!autorizaciones.length) return null;
  const resolver = (id: string, si: boolean) =>
    iniciar(async () => {
      const r = await resolverAutorizacionRep(id, si).catch(() => ({ error: "No se pudo completar. Revisa tu conexión y vuelve a intentarlo." }));
      if (r.error) mostrarToast(r.error, "destructive");
      else mostrarToast(si ? "Cambio autorizado y guardado." : "Cambio rechazado.");
      router.refresh();
    });
  return (
    <TablaRep
      clave="reporteria-autorizaciones"
      etiqueta="Cambios de pedidos cerrados por autorizar"
      filas={autorizaciones}
      llave={(a) => a.id}
      vacio=""
      extra={<h2 className="m-0 text-sm font-semibold">Cambios de pedidos cerrados por autorizar</h2>}
      columnas={[
        { id: "pedido", titulo: "Pedido", valor: (a) => a.numero, celda: (a) => pedido(a.ordenId, a.numero) },
        { id: "cambio", titulo: "Cambio", valor: (a) => `${nombreDeCampo(a.campo)}: ${a.antes ?? "vacío"} → ${a.valor ?? "vacío"}` },
        { id: "motivo", titulo: "Motivo", valor: (a) => a.motivo },
        { id: "quien", titulo: "Lo pidió", valor: (a) => a.quien },
        {
          id: "accion",
          titulo: "Autorización",
          valor: () => "Pendiente",
          celda: (a) =>
            puede ? (
              <span className="flex gap-2">
                <Button type="button" disabled={ocupado} onClick={() => resolver(a.id, true)}>
                  Autorizar
                </Button>
                <Button type="button" variant="secondary" disabled={ocupado} onClick={() => resolver(a.id, false)}>
                  Rechazar
                </Button>
              </span>
            ) : (
              "Pendiente"
            ),
        },
      ]}
    />
  );
}
