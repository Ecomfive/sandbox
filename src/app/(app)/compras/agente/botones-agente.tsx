"use client";

import { useState, useTransition } from "react";
import { anilloFoco } from "@/components/ui/field";
import { alternarAgente, cambiarAvisos, ejecutarAhora } from "./actions";

const boton = `inline-flex items-center rounded-md border border-primario/40 bg-primario-suave px-2.5 py-1 text-xs font-medium whitespace-nowrap text-primario hover:border-primario disabled:opacity-60 ${anilloFoco}`;

/** «Ejecutar ahora» y encender/apagar: solo los ve un administrador. */
export function BotonesAgente({ activo, avisa }: { activo: boolean; avisa: boolean }) {
  const [pendiente, empezar] = useTransition();
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const correr = (accion: () => Promise<{ ok: true; mensaje: string } | { ok: false; error: string }>) =>
    empezar(async () => {
      setAviso(null);
      const r = await accion();
      setAviso(r.ok ? { ok: true, texto: r.mensaje } : { ok: false, texto: r.error });
    });
  return (
    <div className="flex flex-col items-end gap-1.5">
      <div className="flex items-center gap-2">
        <button type="button" className={boton} disabled={pendiente} onClick={() => correr(ejecutarAhora)}>
          {pendiente ? "Revisando…" : "Ejecutar ahora"}
        </button>
        <button type="button" className={boton} disabled={pendiente} onClick={() => correr(() => cambiarAvisos(!avisa))}>
          {avisa ? "Dejar de avisar al equipo" : "Avisar al equipo"}
        </button>
        <button type="button" className={boton} disabled={pendiente} onClick={() => correr(() => alternarAgente(!activo))}>
          {activo ? "Apagar" : "Encender"}
        </button>
      </div>
      {aviso && (
        <p role={aviso.ok ? "status" : "alert"} className={`max-w-[34rem] text-right text-xs ${aviso.ok ? "text-muted-foreground" : "text-destructive"}`}>
          {aviso.texto}
        </p>
      )}
    </div>
  );
}
