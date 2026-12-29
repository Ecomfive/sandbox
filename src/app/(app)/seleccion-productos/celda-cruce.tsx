"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { formatearFecha } from "@/lib/formato";
import { etiquetaCruce } from "@/lib/testing/cruce";
import type { CruceDeFila } from "@/lib/testing/cruce-datos";
import { PanelCelda } from "../compras/panel-celda";
import { compararConIA, marcarEsOtro } from "./cruce-actions";
import { MOTIVO_YA_COMPRADO, MOTIVO_YA_TESTEADO, MOTIVO_YA_VENDIDO, type FilaSeleccion } from "./def-seleccion";

const VEREDICTO = { mismo: "La IA dice que es el mismo", otro: "La IA dice que es otro", duda: "La IA no está segura" } as const;

function Foto({ src, titulo, nombre }: { src: string | null; titulo: string; nombre: string }) {
  return (
    <figure className="m-0 flex min-w-0 flex-1 flex-col gap-1">
      <span className="text-[11px] font-semibold text-muted-foreground">{titulo}</span>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="h-36 w-full rounded-md border border-border bg-white object-contain" />
      ) : (
        <div className="flex h-36 w-full items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">Sin foto</div>
      )}
      <figcaption className="text-xs font-medium break-words">{nombre}</figcaption>
    </figure>
  );
}

/** Con qué motivo se quita al decir «Es el mismo». */
const motivoDe = (c: NonNullable<CruceDeFila["cruce"]>) => (c.tipo === "test" ? MOTIVO_YA_TESTEADO : etiquetaCruce(c) === "Viene en camino" ? MOTIVO_YA_COMPRADO : MOTIVO_YA_VENDIDO);

/**
 * «¿Lo tenemos?» (29 dic 2026, Hernán): con qué de lo nuestro coincide cada producto. «Mismo» frena el paso a Test hasta que alguien diga que es otro;
 * «Se parece» solo avisa. Al pulsarlo salen las dos fotos juntas.
 */
export function CeldaCruce({ fila, puedeEscribir, alQuitar }: { fila: FilaSeleccion; puedeEscribir: boolean; alQuitar: (motivo: string) => void }) {
  const { mostrarToast } = useToast();
  const [abierto, setAbierto] = useState(false);
  const [pendiente, iniciar] = useTransition();
  const [haciendo, setHaciendo] = useState<"ia" | "otro" | null>(null);
  const boton = useRef<HTMLButtonElement>(null);
  // El foco entra en el panel al abrirlo: así Escape lo cierra y el teclado llega a sus botones.
  const contenido = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (abierto) contenido.current?.focus({ preventScroll: true });
  }, [abierto]);
  const x = fila.cruce;
  if (!x || fila.estado === "descartado") return <span className="text-muted-foreground">—</span>;
  const c = x.cruce;
  const mismo = c?.nivel === "mismo";
  const texto = c ? etiquetaCruce(c) : x.otro ? "Es otro" : "No";

  const correr = (que: "ia" | "otro", f: () => Promise<{ error?: string }>, listo?: string) => {
    setHaciendo(que);
    iniciar(async () => {
      const r = await f().catch(() => ({ error: "No se pudo. Inténtalo de nuevo." }));
      setHaciendo(null);
      if (r.error) return mostrarToast(r.error, "destructive");
      if (listo) mostrarToast(listo);
    });
  };

  return (
    <>
      <button
        ref={boton}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={abierto}
        aria-label={`¿Tenemos ${fila.nombre}? ${texto}${c ? `: ${c.nombre}` : ""}`}
        onClick={() => setAbierto((a) => !a)}
        className={`flex max-w-[13rem] flex-col items-start rounded-md px-1 py-0.5 text-left hover:bg-muted ${anilloFoco}`}
      >
        <span className={mismo ? "rounded-[5px] bg-destructive-soft px-1.5 py-0.5 text-[11px] font-semibold text-destructive" : c ? "text-xs font-semibold text-privado" : "text-xs text-muted-foreground"}>{texto}</span>
        {c && <span className="block max-w-full truncate text-xs text-muted-foreground">{c.nombre}</span>}
        {!c && x.ia && x.ia.veredicto !== "otro" && <span className="text-xs font-semibold text-privado">{VEREDICTO[x.ia.veredicto]}</span>}
      </button>
      {abierto && (
        <PanelCelda ancla={boton} etiqueta={`Comparar ${fila.nombre} con lo nuestro`} alCerrar={(motivo) => {
            setAbierto(false);
            if (motivo === "escape") boton.current?.focus();
          }} ancho={380}>
          <div ref={contenido} tabIndex={-1} className="flex flex-col gap-2.5 p-3 text-sm outline-none">
            {c ? (
              <>
                <div className="flex gap-3">
                  <Foto src={fila.fotoUrl} titulo="El candidato" nombre={fila.nombre} />
                  <Foto src={c.foto} titulo="Lo nuestro" nombre={c.nombre} />
                </div>
                <p className="m-0 text-xs text-muted-foreground">
                  <b className="text-foreground">{texto}</b> · {c.detalle}.{" "}
                  {mismo ? "No pasa a Test hasta que digas si es otro producto." : "Solo es un aviso: si es otro producto, puedes seguir."}
                </p>
              </>
            ) : (
              <p className="m-0 text-xs text-muted-foreground">
                {x.otro ? `${x.otro.por} dijo que es otro producto (${formatearFecha(x.otro.en.slice(0, 10))}).` : "No coincide con ningún test, compra, pedido, publicación ni producto nuestro."}
              </p>
            )}
            {x.ia && (
              <p className="m-0 rounded-md bg-muted px-2.5 py-2 text-xs">
                <b>{VEREDICTO[x.ia.veredicto]}</b>
                {x.ia.nombre ? ` («${x.ia.nombre}»)` : ""}: {x.ia.motivo}
              </p>
            )}
            {puedeEscribir && (
              <div className="flex flex-wrap gap-1.5">
                {c && (
                  <>
                    <Button type="button" variant={mismo ? "secondary" : "primary"} className="!px-2.5 !py-1 text-xs" disabled={pendiente} onClick={() => correr("otro", () => marcarEsOtro(fila.id, true), `«${fila.nombre}» quedó como otro producto: ya puede seguir.`)}>
                      {haciendo === "otro" ? "Guardando…" : "Es otro producto"}
                    </Button>
                    <Button
                      type="button"
                      variant={mismo ? "primary" : "secondary"}
                      className="!px-2.5 !py-1 text-xs"
                      disabled={pendiente}
                      onClick={() => {
                        setAbierto(false);
                        alQuitar(motivoDe(c));
                      }}
                    >
                      Es el mismo: quitarlo
                    </Button>
                  </>
                )}
                {!c && x.otro && (
                  <Button type="button" variant="secondary" className="!px-2.5 !py-1 text-xs" disabled={pendiente} onClick={() => correr("otro", () => marcarEsOtro(fila.id, false))}>
                    {haciendo === "otro" ? "Guardando…" : "Volver a comparar"}
                  </Button>
                )}
                <Button type="button" variant="ghost" className="!px-2.5 !py-1 text-xs" disabled={pendiente || !fila.fotoUrl} onClick={() => correr("ia", () => compararConIA(fila.id).then((r) => ("error" in r ? r : {})))}>
                  {haciendo === "ia" ? "Mirando las fotos…" : x.ia ? "Comparar otra vez con IA" : "Comparar con IA"}
                </Button>
              </div>
            )}
          </div>
        </PanelCelda>
      )}
    </>
  );
}
