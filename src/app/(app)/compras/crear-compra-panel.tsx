"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import { FormularioCompra } from "./formulario-compra";
import { ProductosCompra } from "./productos-compra";
import { ComentariosNuevaCompra, publicarComentarios, type ComentarioBorrador } from "./comentarios-nueva-compra";
import { useToast } from "@/components/ui/toast";
import { BotonAgregar } from "@/components/ui/boton-agregar";
import { Ventana } from "@/components/ui/ventana";
import type { SugeridoCompra } from "@/lib/compras/desde-filtro";
import { enlazarFiltroConCompra } from "../filtro-productos/pasar-a-compras-actions";

const sinSuscripcion = () => () => {};

/**
 * Botón «Agregar» y la ficha para crear una compra: un panel que sale por la derecha, igual que «Nueva
 * cuenta destino». Modificar y eliminar una compra ya creada se hacen desde su propia ficha (`FichaCompra`).
 */
export function CrearCompraPanel({
  vista,
  paises,
  tiendas,
  etiquetas,
  colores,
  puedeAgregarPais = false,
  inicial = null,
  proveedorInicial,
  filtroId = null,
}: {
  vista: string;
  paises: { id: string; codigo: string; nombre: string }[];
  /** Las tiendas que ya existen en otras compras, para elegir en el campo Tienda. */
  tiendas?: string[];
  /** Las etiquetas que ya existen y sus colores. */
  etiquetas?: string[];
  colores?: Record<string, string>;
  puedeAgregarPais?: boolean;
  /** Desde Compras › Reponer: la ficha abre sola con este producto y esta cantidad elegidos (falta pulsar «Agregar»). */
  inicial?: SugeridoCompra | null;
  /** Desde el Portal del proveedor («Nueva compra en Cotizar»): la ficha abre sola con este proveedor y agente. */
  proveedorInicial?: string | null;
  /** Desde Filtro de productos («Pasar a Compras»): al crear la compra, esa fila queda «Enviado a Cotización» y enlazada a ella. */
  filtroId?: string | null;
}) {
  const [abierto, setAbierto] = useState(!!inicial || !!proveedorInicial);
  // La ventana se dibuja en <body>: abierta de entrada, se muestra recién en el navegador (en el servidor no hay `document`).
  const enNavegador = useSyncExternalStore(sinSuscripcion, () => true, () => false);
  // El producto sugerido se usa solo la primera vez que se abre.
  const [sugerido, setSugerido] = useState(inicial);
  // La fila de Filtro se enlaza solo con la primera compra creada desde el enlace.
  const [filtroPendiente, setFiltroPendiente] = useState(filtroId);
  const [guardando, setGuardando] = useState(false);
  const [lineas, setLineas] = useState(0);
  // Los comentarios escritos antes de crear la compra: se publican en ella al crearla.
  const [borradores, setBorradores] = useState<ComentarioBorrador[]>([]);
  const { mostrarToast } = useToast();
  const botonAbrirRef = useRef<HTMLButtonElement>(null);

  function cerrar() {
    setAbierto(false);
    setSugerido(null);
    setFiltroPendiente(null);
    setBorradores([]);
    setGuardando(false);
    requestAnimationFrame(() => botonAbrirRef.current?.focus());
  }

  function cerrarVentana() {
    if (guardando) return;
    cerrar();
  }

  return (
    <>
      <BotonAgregar ref={botonAbrirRef} onClick={() => setAbierto(true)} />

      <Ventana abierto={abierto && enNavegador} alCerrar={cerrarVentana} lado="derecha" ancho="lg" titulo={<span className="text-lg font-semibold">Nueva orden de compra</span>}>
        <FormularioCompra
          vista={vista}
          paises={paises}
          tiendas={tiendas}
          etiquetas={etiquetas}
          colores={colores}
          puedeAgregarPais={puedeAgregarPais}
          proveedorInicial={proveedorInicial ?? undefined}
          viaInicial={sugerido?.via ?? undefined}
          // Desde Filtro de productos llega «01 - Cotizar» y Pendiente: Compras la revisa y la mueve a mano (22 dic 2026).
          estadoInicial={filtroPendiente ? "pendiente" : undefined}
          alGuardar={cerrar}
          alCambiarGuardando={setGuardando}
          conProductos={lineas > 0}
          comentarios={<ComentariosNuevaCompra borradores={borradores} alCambiar={setBorradores} />}
          alCreada={async (id) => {
            if (filtroPendiente) {
              const r = await enlazarFiltroConCompra(filtroPendiente, id).catch(() => ({ error: "La compra se creó, pero Filtro de productos no se pudo marcar «Enviado a Cotización»." }));
              if ("error" in r && r.error) mostrarToast(r.error, "destructive");
              else if ("aviso" in r && r.aviso) mostrarToast(r.aviso, "info");
            }
            if (borradores.length === 0) return;
            const fallidos = await publicarComentarios(id, borradores);
            if (fallidos) mostrarToast(`La compra se creó, pero ${fallidos} comentario${fallidos === 1 ? "" : "s"} no se pudo guardar: agrégalo desde su ficha.`, "destructive");
          }}
          // El mismo bloque «Productos» de la ficha, en el mismo lugar (las compras de Importadora no llevan productos).
          productos={vista === "importacion" ? undefined : <ProductosCompra key={String(abierto)} compraId={null} puedeEscribir incrustado alCambiarBorrador={setLineas} sugerido={sugerido} />}
        />
      </Ventana>
    </>
  );
}
