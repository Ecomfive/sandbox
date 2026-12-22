"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import type { IconoComp } from "@/components/tabla/botones-vista";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { CerrarIcon, ComprasIcon, EstadoIcon, ProductoIcon } from "@/lib/nav-icons";
import { claseCampoPanel, claseOpcionPanel, PanelCelda } from "../compras/panel-celda";
import { actualizarFiltrosLote } from "./actions";
import { ESTADOS, ESTADOS_REGISTRO, TIPOS_ENVIO, type CampoLoteFiltro, type FilaFiltro } from "./def-filtros";

const claseBoton = `inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-[13px] hover:bg-muted disabled:opacity-50 ${anilloFoco}`;
const CANTIDADES = [300, 500, 1000];

/**
 * Barra de los productos marcados en Filtro de productos (22 dic 2026), igual que la de Compras: pone la misma cantidad, tipo
 * de envío o estado a todos y los pasa juntos a Compras. La selección sigue ahí tras cada cambio, para seguir con otro dato.
 */
export function BarraLoteFiltros({
  filas,
  alQuitar,
  puedeEscribir,
  puedeCrearCompra,
  alPasar,
}: {
  filas: FilaFiltro[];
  alQuitar: () => void;
  puedeEscribir: boolean;
  puedeCrearCompra: boolean;
  /** Abre la revisión de «Pasar a Compras» (la dibuja la tabla: la barra desaparece si las filas dejan de verse). */
  alPasar: () => void;
}) {
  const { mostrarToast } = useToast();
  const [guardando, start] = useTransition();

  function aplicar(campo: CampoLoteFiltro, valor: string | number) {
    start(async () => {
      const r = await actualizarFiltrosLote(filas.map((f) => f.id), campo, valor).catch(() => ({ error: "No se pudo guardar. Inténtalo de nuevo.", cambiados: 0 }));
      if (r.error) mostrarToast(r.error, "destructive");
      else mostrarToast(r.cambiados ? `${r.cambiados} ${r.cambiados === 1 ? "producto actualizado" : "productos actualizados"}` : "Ya tenían ese valor", r.cambiados ? "success" : "info");
    });
  }

  return (
    <div
      role="region"
      aria-label="Productos seleccionados"
      aria-busy={guardando}
      className="sticky bottom-24 z-30 mx-auto my-3 flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-x-2 gap-y-2 rounded-xl border border-border-control bg-card px-3 py-2 text-sm shadow-lg"
    >
      <p role="status" className="mr-1 font-medium tabular-nums">
        {filas.length} {filas.length === 1 ? "producto seleccionado" : "productos seleccionados"}
      </p>
      {puedeEscribir && (
        <>
          <BotonPanel texto="Cantidad" icono={ProductoIcon} deshabilitado={guardando}>
            {(cerrar) => (
              <PanelCantidad
                alAplicar={(n) => {
                  cerrar();
                  aplicar("qtyProducto", n);
                }}
              />
            )}
          </BotonPanel>
          <BotonOpciones texto="Tipo de Envío" icono={ComprasIcon} opciones={TIPOS_ENVIO} deshabilitado={guardando} alElegir={(v) => aplicar("tipoEnvio", v)} />
          <BotonOpciones texto="Estado del Registro" icono={EstadoIcon} opciones={ESTADOS_REGISTRO} deshabilitado={guardando} alElegir={(v) => aplicar("estadoRegistro", v)} />
          <BotonOpciones texto="Estado" icono={EstadoIcon} opciones={ESTADOS} deshabilitado={guardando} alElegir={(v) => aplicar("estado", v)} />
        </>
      )}
      {puedeCrearCompra && (
        <button
          type="button"
          disabled={guardando}
          onClick={alPasar}
          className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-foreground bg-foreground px-3 text-[13px] font-medium text-background hover:bg-foreground/90 disabled:opacity-50 ${anilloFoco}`}
        >
          Pasar a Compras
        </button>
      )}
      <Tooltip texto="Quitar selección">
        <button
          type="button"
          onClick={alQuitar}
          aria-label="Quitar la selección"
          className={`flex min-h-8 min-w-8 items-center justify-center !rounded-md text-muted-foreground hover:bg-muted ${anilloFoco}`}
        >
          <CerrarIcon className="h-4 w-4" />
        </button>
      </Tooltip>
    </div>
  );
}

/** Un botón de la barra que abre su panel. */
function BotonPanel({ texto, icono: Icono, deshabilitado, children }: { texto: string; icono: IconoComp; deshabilitado: boolean; children: (cerrar: () => void) => ReactNode }) {
  const ancla = useRef<HTMLButtonElement>(null);
  const [abierto, setAbierto] = useState(false);
  // Al cerrarse el panel, el foco vuelve a su botón (si no se fue a otra parte).
  useEffect(() => {
    if (!abierto) return;
    const boton = ancla.current;
    return () => {
      if (document.activeElement === document.body) boton?.focus();
    };
  }, [abierto]);
  return (
    <>
      <button
        ref={ancla}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={abierto}
        disabled={deshabilitado}
        onClick={() => setAbierto((v) => !v)}
        className={`${claseBoton} ${abierto ? "bg-muted" : ""}`}
      >
        <Icono className="h-3.5 w-3.5 text-muted-foreground" />
        {texto}
      </button>
      {abierto && (
        <PanelCelda
          ancla={ancla}
          etiqueta={`${texto} para los seleccionados`}
          ancho={230}
          alCerrar={() => setAbierto(false)}
        >
          {children(() => setAbierto(false))}
        </PanelCelda>
      )}
    </>
  );
}

function BotonOpciones({
  texto,
  icono,
  opciones,
  deshabilitado,
  alElegir,
}: {
  texto: string;
  icono: IconoComp;
  opciones: readonly { valor: string; etiqueta: string }[];
  deshabilitado: boolean;
  alElegir: (valor: string) => void;
}) {
  return (
    <BotonPanel texto={texto} icono={icono} deshabilitado={deshabilitado}>
      {(cerrar) => (
        <ul className="m-0 flex max-h-72 list-none flex-col gap-0.5 overflow-y-auto p-1.5">
          {opciones.map((o) => (
            <li key={o.valor}>
              <button
                type="button"
                onClick={() => {
                  cerrar();
                  alElegir(o.valor);
                }}
                className={`${claseOpcionPanel} hover:bg-muted ${anilloFoco}`}
              >
                {o.etiqueta}
              </button>
            </li>
          ))}
        </ul>
      )}
    </BotonPanel>
  );
}

function PanelCantidad({ alAplicar }: { alAplicar: (n: number) => void }) {
  const [texto, setTexto] = useState("");
  const n = Number(texto);
  const valida = texto.trim() !== "" && Number.isInteger(n) && n > 0;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (valida) alAplicar(n);
      }}
    >
      <input
        autoFocus
        type="number"
        min="1"
        step="1"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        placeholder="Cantidad para todos"
        aria-label="Cantidad para todos los seleccionados"
        className={`${claseCampoPanel} tabular-nums`}
      />
      <div className="flex flex-wrap items-center gap-1.5 p-2">
        {CANTIDADES.map((c) => (
          <button key={c} type="button" onClick={() => alAplicar(c)} className={`${claseBoton} tabular-nums`}>
            {c}
          </button>
        ))}
        <button
          type="submit"
          disabled={!valida}
          className={`ml-auto inline-flex min-h-8 items-center rounded-lg bg-foreground px-2.5 text-[13px] font-medium text-background disabled:opacity-50 ${anilloFoco}`}
        >
          Aplicar
        </button>
      </div>
    </form>
  );
}
