"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { FilaLlamada } from "@/components/tienda/llamadas-pedido";
import { anilloFoco } from "@/components/ui/field";
import { leerDelServidor } from "@/lib/lecturas/leer";
import type { RegistroLlamadas } from "../llamadas-actions";

/** El registro de llamadas del país: quién llamó, a qué pedido, cuándo, si contestó y cuánto duró (lo último que dice Zadarma). */
export function RegistroDeLlamadas() {
  const [datos, setDatos] = useState<RegistroLlamadas | null>(null);
  const [pendiente, empezar] = useTransition();
  // Plegable (se abre desplegado) y, desplegado, muestra las 30 más nuevas hasta pedir todas.
  const [abierto, setAbierto] = useState(true);
  const [todas, setTodas] = useState(false);
  const cargar = useCallback(() => empezar(async () => setDatos(await leerDelServidor("registroLlamadas").catch(() => ({ pais: "", disponible: false, llamadas: [], motivo: "No se pudo leer el registro." })))), []);
  useEffect(() => {
    cargar();
  }, [cargar]);
  const contestadas = datos?.llamadas.filter((l) => l.disposicion === "answered") ?? [];
  const minutos = Math.round(contestadas.reduce((s, l) => s + (l.duracion ?? 0), 0) / 60);
  return (
    <section aria-labelledby="t-registro" className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="t-registro" className="m-0 text-sm font-semibold">
          <button type="button" onClick={() => setAbierto((a) => !a)} aria-expanded={abierto} aria-controls="lista-llamadas" className={`flex items-center gap-1.5 rounded ${anilloFoco}`}>
            <span aria-hidden="true" className={`inline-block transition-transform ${abierto ? "rotate-90" : ""}`}>
              ▸
            </span>
            Registro de llamadas
          </button>
        </h2>
        {datos && datos.llamadas.length > 0 && (
          <span className="text-xs text-muted-foreground">
            {datos.llamadas.length} llamadas · {contestadas.length} contestadas · {minutos} min cobrados por Zadarma
          </span>
        )}
        <button type="button" onClick={cargar} disabled={pendiente} className={`ms-auto min-h-8 rounded-md border border-border bg-card px-3 text-xs font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`}>
          {pendiente ? "Leyendo…" : "Actualizar"}
        </button>
      </div>
      {datos?.motivo && <p className="m-0 text-xs text-destructive">{datos.motivo}</p>}
      {datos && !datos.motivo && !datos.llamadas.length && <p className="m-0 text-xs text-muted-foreground">Todavía no hay llamadas desde el sistema. Se llama con «Llamar» en la ficha del pedido o junto al chat.</p>}
      {abierto && datos && datos.llamadas.length > 0 && (
        <>
          <ul id="lista-llamadas" className="m-0 list-none p-0">
            {(todas ? datos.llamadas : datos.llamadas.slice(0, 30)).map((l) => (
              <FilaLlamada key={l.id} l={l} conPedido />
            ))}
          </ul>
          {datos.llamadas.length > 30 && (
            <button type="button" onClick={() => setTodas((t) => !t)} className={`self-start rounded px-1 text-xs font-semibold text-primario hover:underline ${anilloFoco}`}>
              {todas ? "Ver solo las 30 más nuevas" : `Ver las ${datos.llamadas.length} llamadas`}
            </button>
          )}
        </>
      )}
    </section>
  );
}
