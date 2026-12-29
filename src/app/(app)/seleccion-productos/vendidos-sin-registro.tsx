"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { Ventana } from "@/components/ui/ventana";
import { formatearFecha } from "@/lib/formato";
import { agregarVendidos, leerVendidos, quitarVendido, type Vendido } from "./cruce-actions";

/** Lo que ya se vendió y no quedó en ninguna compra, venta ni test: se anota una vez y no vuelve a salir como nuevo (29 dic 2026, por el enjuague Hismile). */
export function VendidosSinRegistro({ puedeEscribir }: { puedeEscribir: boolean }) {
  const { mostrarToast } = useToast();
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [lista, setLista] = useState<Vendido[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [texto, setTexto] = useState("");
  const [pendiente, iniciar] = useTransition();

  const leer = async () => {
    const r = await leerVendidos().catch(() => ({ error: "No se pudo leer la lista." }));
    if ("error" in r) return setError(r.error);
    setError(null);
    setLista(r.vendidos);
  };
  const correr = (f: () => Promise<{ error?: string }>, listo: () => void) =>
    iniciar(async () => {
      const r = await f().catch(() => ({ error: "No se pudo. Inténtalo de nuevo." }));
      if (r.error) return mostrarToast(r.error, "destructive");
      listo();
      await leer();
      router.refresh();
    });

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        onClick={() => {
          setAbierto(true);
          iniciar(leer);
        }}
      >
        Vendidos sin registro
      </Button>
      <Ventana abierto={abierto} alCerrar={() => setAbierto(false)} titulo="Vendidos sin registro">
        <div className="flex flex-col gap-3 p-5 text-sm">
          <p className="m-0 text-muted-foreground">Lo que ya vendimos y no quedó en ninguna compra, venta ni test. Lo que anotes aquí no vuelve a salir como nuevo.</p>
          {puedeEscribir && (
            <>
              <label className="flex flex-col gap-1 font-medium">
                Productos, uno por línea
                <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={4} placeholder="Marca y nombre, como dice el empaque" className={`w-full rounded-md border border-border-control bg-card px-3 py-2 font-normal ${anilloFoco}`} />
              </label>
              <Button type="button" className="self-start" disabled={pendiente || !texto.trim()} onClick={() => correr(() => agregarVendidos(texto), () => setTexto(""))}>
                {pendiente ? "Guardando…" : "Agregar a la lista"}
              </Button>
            </>
          )}
          {error && (
            <p role="alert" className="m-0 text-destructive">
              {error}
            </p>
          )}
          {lista && !lista.length && !error && <p className="m-0 text-muted-foreground">Todavía no hay ninguno.</p>}
          {!!lista?.length && (
            <ul className="m-0 flex max-h-72 list-none flex-col divide-y divide-border overflow-y-auto p-0">
              {lista.map((v) => (
                <li key={v.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block font-medium break-words">{v.nombre}</span>
                    <span className="text-xs text-muted-foreground">{[v.por, formatearFecha(v.en.slice(0, 10))].filter(Boolean).join(" · ")}</span>
                  </span>
                  {puedeEscribir && (
                    <Button type="button" variant="ghost" className="!px-2.5 !py-1 text-xs" disabled={pendiente} aria-label={`Quitar ${v.nombre} de la lista`} onClick={() => correr(() => quitarVendido(v.id), () => mostrarToast(`«${v.nombre}» salió de la lista.`))}>
                      Quitar
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Ventana>
    </>
  );
}
