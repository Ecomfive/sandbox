"use client";

import { useState } from "react";
import { fieldClass } from "@/components/ui/field";
import { Ventana } from "@/components/ui/ventana";
import { fechaCorta } from "@/lib/af4/fecha";
import { primerDiaEnPuerto, recepcionSugerida, resumenRecepcion, revisarFechaRecepcion, type FilaLlegada } from "@/lib/compras/llegadas-avisos";
import { BOTON_ARCHIVAR } from "@/components/llegadas/botones-lista-puerto";

/** Qué se va a hacer con esas compras: archivarlas con su fecha de recepción, o solo poner o corregir la fecha de las ya archivadas. */
export interface PedidoRecepcion {
  modo: "archivar" | "fechar";
  filas: FilaLlegada[];
}

/**
 * La ventana que pide la fecha de recepción (26 dic 2026, pedido de Hernán): al archivar viene puesta la de hoy y se cambia si la mercancía se recibió otro día. Recuerda cuándo marcó Compras la llegada
 * a puerto, que no se toca. No guarda sola: `alConfirmar` recibe el día y devuelve el error, si lo hay.
 */
export function DialogoRecepcion({ pedido, hoy, pendiente, alConfirmar, alCerrar }: { pedido: PedidoRecepcion; hoy: string; pendiente: boolean; alConfirmar: (dia: string) => Promise<string | null>; alCerrar: () => void }) {
  const { modo, filas } = pedido;
  const archivar = modo === "archivar";
  const [dia, setDia] = useState(archivar ? hoy : recepcionSugerida(filas, hoy));
  const [error, setError] = useState<string | null>(null);
  const enPuerto = primerDiaEnPuerto(filas);
  const { dias } = resumenRecepcion(filas);
  const cuantas = filas.length === 1 ? "1 compra" : `${filas.length.toLocaleString("es-PA")} compras`;
  const antesDePuerto = !!enPuerto && /^\d{4}-\d{2}-\d{2}$/.test(dia) && dia < enPuerto;

  async function guardar() {
    const r = revisarFechaRecepcion(dia, hoy);
    if ("error" in r) return setError(r.error);
    setError(null);
    setError(await alConfirmar(r.dia));
  }

  return (
    <Ventana abierto alCerrar={() => !pendiente && alCerrar()} titulo="Fecha de recepción" ancho="sm">
      <form
        className="flex flex-col gap-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void guardar();
        }}
      >
        <p className="m-0 text-sm">{archivar ? `¿Qué día se recibió en bodega? Se archiva ${cuantas}.` : `¿Qué día se recibió en bodega? Se guarda en ${cuantas}.`}</p>
        <label className="flex flex-col gap-1 text-sm font-medium" htmlFor="fecha-recepcion">
          Fecha de recepción
          <input
            id="fecha-recepcion"
            data-enfocar
            type="date"
            required
            max={hoy}
            value={dia}
            onChange={(e) => {
              setDia(e.target.value);
              setError(null);
            }}
            aria-invalid={!!error}
            aria-describedby="fecha-recepcion-nota"
            className={fieldClass}
          />
        </label>
        <div id="fecha-recepcion-nota" className="flex flex-col gap-1 text-xs text-muted-foreground">
          {enPuerto && <p className="m-0">Compras la marcó en Llegada a puerto {filas.length > 1 ? "desde " : ""}el {fechaCorta(enPuerto)}. Esa fecha no cambia.</p>}
          {!archivar && dias.length > 0 && filas.length > 1 && <p className="m-0">Reemplaza la fecha de recepción que alguna ya tenga.</p>}
          {antesDePuerto && <p className="m-0 font-medium text-warning">Es anterior al día en que Compras la marcó en puerto. Guárdala así solo si de verdad se recibió antes.</p>}
        </div>
        {error && (
          <p role="alert" className="m-0 text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={alCerrar} disabled={pendiente} className="min-h-10 cursor-pointer rounded-md border border-border bg-card px-4 text-sm font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50">
            Cancelar
          </button>
          <button type="submit" disabled={pendiente} className={`${BOTON_ARCHIVAR} min-h-10 cursor-pointer`}>
            {pendiente ? "Guardando…" : archivar ? "Archivar" : "Guardar fecha"}
          </button>
        </div>
      </form>
    </Ventana>
  );
}
