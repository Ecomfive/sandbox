"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { cerrarMesRep } from "../actions";

export function CerrarMes({ tienda, mes, marca, listos }: { tienda: { id: string; nombre: string }; mes: string; marca: string; listos: number }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [seguro, setSeguro] = useState(false);
  const [cerrando, iniciar] = useTransition();
  const cerrar = () =>
    iniciar(async () => {
      const r = await cerrarMesRep(tienda.id, mes).catch(() => ({ error: "Se cortó la conexión. Revisa cuántos quedaron cerrados antes de repetir." }));
      if ("error" in r) mostrarToast(r.error, "destructive");
      else mostrarToast(`${r.cerrados} ${r.cerrados === 1 ? "pedido quedó" : "pedidos quedaron"} en ${marca}.`);
      setSeguro(false);
      router.refresh();
    });
  if (!seguro)
    return (
      <Button type="button" disabled={!listos} onClick={() => setSeguro(true)}>
        Cerrar mes
      </Button>
    );
  return (
    <div role="group" aria-label="Confirmar el cierre" className="flex flex-wrap items-center gap-2 text-sm">
      <span>
        ¿Poner {marca} a los pedidos cerrados de {tienda.nombre}? Después solo se cambian con autorización.
      </span>
      <Button type="button" disabled={cerrando} onClick={cerrar}>
        {cerrando ? "Cerrando…" : "Sí, cerrar"}
      </Button>
      <Button type="button" variant="secondary" disabled={cerrando} onClick={() => setSeguro(false)}>
        Cancelar
      </Button>
    </div>
  );
}
