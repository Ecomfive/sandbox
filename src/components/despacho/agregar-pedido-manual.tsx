"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { anilloFoco, fieldClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useListasEspacio } from "@/components/espacio-contexto";
import { etiquetasDe } from "@/lib/despacho/etiquetas";
import { asignarPedido, repartidoresAsignables, type RepartidorAsignable } from "@/app/(app)/despacho-ciudad/asignacion-actions";

/**
 * «+ Agregar pedido» en Envíos Delivery (28 dic 2026, pedido de María José): antes creaba una fila vacía al tocarlo. Ahora pide el repartidor, la tienda y
 * el número, y solo guarda al confirmar; lo demás (cliente, lo que cobra, la tarifa) se llena solo, igual que con la pistola.
 */
export function AgregarPedidoManual({ dia, courierInicial, alCerrar }: { dia: string; courierInicial: string | null; alCerrar: () => void }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const etiquetas = etiquetasDe(useListasEspacio());
  const [repartidores, setRepartidores] = useState<RepartidorAsignable[] | null>(null);
  const [courier, setCourier] = useState(courierInicial ?? "");
  const [tienda, setTienda] = useState("");
  const [numero, setNumero] = useState("");
  const [fecha, setFecha] = useState(dia);
  const [error, setError] = useState<string | null>(null);
  const [guardando, iniciar] = useTransition();

  useEffect(() => {
    let vivo = true;
    repartidoresAsignables()
      .then((r) => vivo && setRepartidores(r))
      .catch(() => vivo && setRepartidores([]));
    return () => {
      vivo = false;
    };
  }, []);

  const confirmar = () => {
    setError(null);
    if (!courier) return setError("Elige el repartidor.");
    if (!tienda) return setError("Elige la tienda.");
    if (!numero.trim()) return setError("Escribe el número de orden.");
    iniciar(async () => {
      const r = await asignarPedido({ courier, dia: fecha, texto: numero, tienda, aMano: true });
      if ("error" in r) return setError(r.error);
      mostrarToast(r.repetido ? `El pedido ${r.numero} ya estaba cargado a ese repartidor.` : `Pedido ${r.numero} agregado.`, "success");
      router.refresh();
      alCerrar();
    });
  };

  const etiqueta = "flex flex-col gap-1 text-xs font-semibold text-muted-foreground";
  return (
    <section aria-labelledby="agregar-manual" className="flex flex-col gap-3 rounded-lg border border-primario/30 bg-card p-4">
      <h2 id="agregar-manual" className="m-0 text-sm font-semibold">
        Agregar pedido
      </h2>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          confirmar();
        }}
      >
        <label className={etiqueta}>
          Repartidor
          <select value={courier} onChange={(e) => setCourier(e.target.value)} className={`${fieldClass} min-w-40 font-normal`}>
            <option value="">{repartidores ? "Elegir" : "Cargando…"}</option>
            {(repartidores ?? []).map((r) => (
              <option key={r.courier} value={r.courier}>
                {r.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className={etiqueta}>
          Tienda
          <select value={tienda} onChange={(e) => setTienda(e.target.value)} className={`${fieldClass} min-w-32 font-normal`}>
            <option value="">Elegir</option>
            {etiquetas.tienda.opciones.map((o) => (
              <option key={o.nombre} value={o.nombre}>
                {o.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className={etiqueta}>
          Número de orden
          <input value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="Ej. 3049 o 3049-CAM" autoComplete="off" className={`${fieldClass} w-44 font-normal`} />
        </label>
        <label className={etiqueta}>
          Día
          <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={`${fieldClass} font-normal`} />
        </label>
        <button type="submit" disabled={guardando} className={`boton-neon min-h-10 rounded-md px-4 text-sm font-medium text-white ${anilloFoco}`}>
          {guardando ? "Guardando…" : "Confirmar"}
        </button>
        <button type="button" onClick={alCerrar} className={`min-h-10 rounded-md border border-border px-3 text-sm ${anilloFoco}`}>
          Cancelar
        </button>
      </form>
      {error && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
