"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { DosFotos } from "@/components/testing/dos-fotos";
import { Button } from "@/components/ui/button";
import { anilloFoco } from "@/components/ui/field";
import { PanelCelda } from "../compras/panel-celda";
import type { FilaScraping } from "./def-scraping";
import { BotonYaLoTenemos } from "./vista-scraping";

/**
 * «¿Lo tenemos?» (30 dic 2026, Hernán: «que así como en Selección este panel sepa qué productos ya tenemos»): con qué de lo nuestro coincide el producto.
 * Al pulsarlo salen las dos fotos juntas. «Es otro producto» lo manda a Selección con esa decisión; «Es el mismo» lo saca de la lista.
 */
export function CeldaNuestro({
  f,
  puedeEscribir,
  enviando,
  alEnviarOtro,
  alMarcar,
}: {
  f: FilaScraping;
  puedeEscribir: boolean;
  enviando: boolean;
  /** Sin permiso en Selección no viene. */
  alEnviarOtro?: () => void;
  alMarcar: (marcado: boolean) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const boton = useRef<HTMLButtonElement>(null);
  // El foco entra en el panel al abrirlo: así Escape lo cierra y el teclado llega a sus botones.
  const contenido = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (abierto) contenido.current?.focus({ preventScroll: true });
  }, [abierto]);
  if (f.marcado) return <span className="text-xs text-muted-foreground">Ya lo tenemos{f.marcado.por ? `, dijo ${f.marcado.por}` : ""}</span>;
  const x = f.nuestro;
  if (!x) return <span className="text-xs text-muted-foreground">No lo tenemos</span>;
  const mismo = x.nivel === "mismo";
  return (
    <>
      <button
        ref={boton}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={abierto}
        aria-label={`¿Tenemos ${f.nombre}? ${x.etiqueta}: ${x.nombre}`}
        onClick={() => setAbierto((a) => !a)}
        className={`flex max-w-full min-w-0 flex-col items-start rounded-md px-1 py-0.5 text-left hover:bg-muted ${anilloFoco}`}
      >
        <span className={mismo ? "rounded-[5px] bg-destructive-soft px-1.5 py-0.5 text-[11px] font-semibold text-destructive" : "text-xs font-semibold text-privado"}>{x.etiqueta}</span>
        <span className="block max-w-full truncate text-xs text-muted-foreground">{x.nombre}</span>
      </button>
      {abierto && (
        <PanelCelda
          ancla={boton}
          etiqueta={`Comparar ${f.nombre} con lo nuestro`}
          ancho={380}
          alCerrar={(motivo) => {
            setAbierto(false);
            if (motivo === "escape") boton.current?.focus();
          }}
        >
          <div ref={contenido} tabIndex={-1} className="flex flex-col gap-2.5 p-3 text-sm outline-none">
            <DosFotos candidato={{ foto: f.foto, nombre: f.nombre }} nuestro={{ foto: x.foto, nombre: x.nombre }} />
            <p className="m-0 text-xs text-muted-foreground">
              <b className="text-foreground">{x.etiqueta}</b> · {x.detalle}. {mismo ? "Si es otro producto, puedes mandarlo a Selección." : "Solo es un aviso: si es otro producto, puedes testearlo."}
            </p>
            {puedeEscribir && !f.seleccion && (
              <div className="flex flex-wrap gap-1.5">
                {alEnviarOtro && f.estado !== "desaparecido" && (
                  <Button type="button" variant={mismo ? "secondary" : "primary"} className="!px-2.5 !py-1 text-xs" disabled={enviando} onClick={alEnviarOtro}>
                    {enviando ? "Enviando…" : "Es otro producto: a Selección"}
                  </Button>
                )}
                {!mismo && <BotonYaLoTenemos fila={f} etiqueta="Es el mismo: quitarlo" alCambiar={alMarcar} />}
              </div>
            )}
          </div>
        </PanelCelda>
      )}
    </>
  );
}

/** «A Selección» en la misma fila (30 dic 2026, Hernán: «afuera, no dentro de la ficha»); si ya se envió, su número. */
export function BotonASeleccion({ f, enviando, alEnviar }: { f: FilaScraping; enviando: boolean; alEnviar: () => void }) {
  if (f.seleccion)
    return (
      <Link href="/seleccion-productos" className={`rounded-md px-1 text-xs font-semibold text-primario hover:underline ${anilloFoco}`}>
        En Selección · SEL-{String(f.seleccion.numero).padStart(4, "0")}
      </Link>
    );
  // Lo que ya tenemos no se manda desde aquí: primero se comparan las fotos en «¿Lo tenemos?».
  if (f.estado === "desaparecido" || f.marcado || f.nuestro?.nivel === "mismo") return null;
  return (
    <Button type="button" className="min-h-9 !px-3 text-xs whitespace-nowrap" disabled={enviando} aria-label={`Enviar ${f.nombre} a Selección`} onClick={alEnviar}>
      {enviando ? "Enviando…" : "A Selección"}
    </Button>
  );
}
