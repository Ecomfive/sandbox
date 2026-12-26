"use client";

import { useEffect, useState, useTransition } from "react";
import { Pastilla } from "@/components/panel/piezas-panel";
import { useRefrescoDiferido } from "@/components/tienda/refresco-lista";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { Ventana } from "@/components/ui/ventana";
import { LapizIcon } from "@/lib/nav-icons";
import type { PedidoFila } from "@/lib/tienda/datos";
import { EtiquetasPedido } from "./[id]/etiquetas-pedido";
import { cambiarEtiquetasPedido, etiquetasParaEditar, type EtiquetasParaEditar } from "./etiquetas-actions";

/** La celda de la lista pide abrir el editor con este evento: la ventana vive fuera de la tabla, así no se cierra si el pedido sale de la vista al cambiarlo. */
const EVENTO = "editar-etiquetas-pedido";
type Elegido = { id: string; numero: string };

/** Las etiquetas del pedido en la lista (3 dic 2026, pedido de Jhokser): al pulsarlas se ponen y se quitan, y cambian en Shopify. */
export function CeldaEtiquetas({ pedido }: { pedido: PedidoFila }) {
  const etiquetas = pedido.etiquetas ?? [];
  const chips = (
    <>
      {etiquetas.slice(0, 2).map((e) => (
        <Pastilla key={e}>{e}</Pastilla>
      ))}
      {etiquetas.length > 2 && <span className="shrink-0 text-xs text-muted-foreground">+{etiquetas.length - 2}</span>}
    </>
  );
  // Los pedidos sin datos de Finanzas (solo la conexión de Shopify) no tienen ficha desde la que escribir.
  if (!pedido.productosLista) return etiquetas.length ? <span className="flex max-w-[8rem] items-center gap-1 overflow-hidden whitespace-nowrap" title={etiquetas.join(", ")}>{chips}</span> : <span className="text-muted-foreground">—</span>;
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={`Editar las etiquetas del pedido ${pedido.numero}${etiquetas.length ? `: ${etiquetas.join(", ")}` : ""}`}
      title={etiquetas.join(", ") || undefined}
      onClick={() => window.dispatchEvent(new CustomEvent<Elegido>(EVENTO, { detail: { id: pedido.id, numero: pedido.numero } }))}
      className={`-mx-1 flex min-h-8 max-w-[10rem] items-center gap-1 overflow-hidden whitespace-nowrap rounded px-1 hover:bg-muted ${anilloFoco}`}
    >
      {chips}
      <LapizIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
    </button>
  );
}

/** La ventana donde se ponen y se quitan las etiquetas del pedido elegido en la lista. Una por lista, fuera de la tabla. */
export function EditorEtiquetasLista() {
  const { mostrarToast } = useToast();
  // La lista de atrás se rehace una vez, al cerrar el editor, y no después de cada etiqueta (26 dic 2026, velocidad).
  const refresco = useRefrescoDiferido();
  const [pedido, setPedido] = useState<Elegido | null>(null);
  const [cargado, setCargado] = useState<{ id: string; datos: EtiquetasParaEditar } | null>(null);
  const [cambiando, startCambio] = useTransition();

  useEffect(() => {
    const abrir = (e: Event) => {
      const elegido = (e as CustomEvent<Elegido>).detail;
      setPedido(elegido);
      setCargado(null);
      etiquetasParaEditar(elegido.id)
        .catch((): EtiquetasParaEditar => ({ error: "No se pudo comunicar con el servidor." }))
        .then((datos) => setCargado({ id: elegido.id, datos }));
    };
    window.addEventListener(EVENTO, abrir);
    return () => window.removeEventListener(EVENTO, abrir);
  }, []);

  if (!pedido) return null;
  const datos = cargado?.id === pedido.id ? cargado.datos : null;

  function cambiar(agregar: string[], quitar: string[], hecho: string) {
    if (!pedido || !datos || "error" in datos) return;
    const id = pedido.id;
    const antes = datos;
    startCambio(async () => {
      const r = await cambiarEtiquetasPedido(id, agregar, quitar);
      if ("error" in r) {
        mostrarToast(r.error, "destructive");
        return;
      }
      setCargado({ id, datos: { ...antes, etiquetas: r.etiquetas } });
      mostrarToast(r.aviso ?? hecho, r.aviso ? "destructive" : undefined);
      refresco.marcar();
    });
  }

  return (
    <Ventana
      abierto
      alCerrar={() => {
        setPedido(null);
        refresco.liberar();
      }}
      titulo={`Etiquetas del pedido ${pedido.numero}`}
    >
      {!datos ? (
        <p role="status" className="m-0 px-5 py-4 text-sm text-muted-foreground">
          Cargando etiquetas…
        </p>
      ) : "error" in datos ? (
        <p role="alert" className="m-0 px-5 py-4 text-sm text-destructive">
          {datos.error}
        </p>
      ) : (
        <EtiquetasPedido ordenId={pedido.id} etiquetas={datos.etiquetas} sugeridas={datos.sugeridas} fijas={datos.fijas} activa={datos.activa} motivo={datos.motivo} pendiente={cambiando} estadoEntrega={datos.estadoEntrega} onCambiar={cambiar} />
      )}
    </Ventana>
  );
}
