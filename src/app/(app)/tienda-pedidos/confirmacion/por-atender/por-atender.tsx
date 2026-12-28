"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { FechaHora } from "@/components/ui/fecha-hora";
import { anilloFoco } from "@/components/ui/field";
import type { PorAtender } from "@/lib/tienda/por-atender-datos";
import { ChatsEnEspera } from "../../chats-en-espera";
import { CasillaLeidos } from "../../whatsapp-pendientes";
import { NuevaConversacionChat } from "@/components/tienda/nueva-conversacion-chat";
import { MarcarLeidosAtendidos } from "./marcar-leidos";

type Vista = "sinResponder" | "botApagado";

/** Cada cuánto se vuelve a leer solo, con la pestaña a la vista. */
const CADA_MS = 2 * 60_000;

const boton = `min-h-9 cursor-pointer rounded-md border border-border-control bg-card px-3 text-sm font-medium text-foreground hover:bg-muted disabled:cursor-default disabled:opacity-50 ${anilloFoco}`;

export function PorAtenderLista({
  datos,
  tiendas,
  tiendaElegida,
  codigoPais,
  variasTiendas,
  puedeEscribir,
}: {
  datos: PorAtender;
  tiendas: { id: string; nombre: string }[];
  tiendaElegida: string | null;
  codigoPais: string;
  variasTiendas: boolean;
  puedeEscribir: boolean;
}) {
  const router = useRouter();
  const [vista, setVista] = useState<Vista>("sinResponder");
  const [abierto, setAbierto] = useState(false);
  const [actualizando, empezar] = useTransition();
  const actualizar = () => empezar(() => router.refresh());
  // Se vuelve a leer solo mientras no haya un chat abierto.
  useEffect(() => {
    if (abierto) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, CADA_MS);
    return () => clearInterval(t);
  }, [abierto, router]);
  // Quedaron chats por mirar al armar la lista: se vuelve a pedir en unos segundos.
  useEffect(() => {
    if (abierto || !datos.faltan) return;
    const t = setTimeout(() => router.refresh(), 8_000);
    return () => clearTimeout(t);
  }, [abierto, datos, router]);
  const [conLeidos, setConLeidos] = useState(false);
  const chats = vista === "sinResponder" && conLeidos ? [...datos.sinResponder, ...datos.leidos] : datos[vista];
  const vistas: { id: Vista; texto: string; n: number }[] = [
    { id: "sinResponder", texto: "Sin responder", n: datos.sinResponder.length },
    { id: "botApagado", texto: "Bot desactivado", n: datos.botApagado.length },
  ];
  return (
    <section aria-label="Chats por atender" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Lista" className="flex flex-wrap gap-2">
          {vistas.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={vista === v.id}
              onClick={() => setVista(v.id)}
              className={`inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm font-medium ${anilloFoco} ${vista === v.id ? "border-foreground bg-foreground text-background" : "border-border-control bg-card hover:bg-muted"}`}
            >
              {v.texto}
              <span className="tabular-nums">{v.n}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>
            Leído: <FechaHora iso={datos.leidoEn} />
          </span>
          <button type="button" onClick={actualizar} disabled={actualizando} className={boton}>
            {actualizando ? "Actualizando…" : "Actualizar"}
          </button>
          {puedeEscribir && (
            <NuevaConversacionChat
              tiendas={tiendas}
              tiendaInicial={tiendaElegida}
              codigoPais={codigoPais}
              alIniciada={actualizar}
            />
          )}
        </div>
      </div>

      {datos.avisos.map((a) => (
        <p key={a} role="status" className="m-0 flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm">
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-warning" />
          {a}
        </p>
      ))}
      {vista === "botApagado" && <p className="m-0 text-xs text-muted-foreground">Salen los que se desactivaron desde este sistema: iComfly no informa los que se apagan en su panel.</p>}

      {vista === "sinResponder" && <CasillaLeidos marcada={conLeidos} n={datos.leidos.length} alCambiar={setConLeidos} />}
      {puedeEscribir && <MarcarLeidosAtendidos key={vista} chats={datos[vista].filter((c) => !c.leidoPor)} alTerminar={actualizar} />}
      <ChatsEnEspera
        chats={chats}
        etiqueta={vista === "sinResponder" ? "Chats sin responder" : "Chats con el bot desactivado"}
        vacio={vista === "sinResponder" ? "No hay chats esperando respuesta." : "No hay chats con el bot desactivado desde el sistema."}
        variasTiendas={variasTiendas}
        puedeEscribir={puedeEscribir}
        alCerrar={actualizar}
        alAbierto={setAbierto}
      />
    </section>
  );
}
