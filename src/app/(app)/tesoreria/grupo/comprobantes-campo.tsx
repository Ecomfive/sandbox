"use client";

// Los comprobantes de un movimiento entre países o de un préstamo del grupo (migración 1226, pedido de Francis, 26 dic 2026):
// el campo para subir uno o varios (imagen o PDF) y el enlace para abrirlos.

import { useState, useTransition } from "react";
import { Campo } from "@/components/ui/campo-ficha";
import { anilloFoco, fieldClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { MAX_COMPROBANTES_GRUPO } from "@/lib/finanzas/comprobantes-grupo";
import { supabase } from "@/lib/supabase/client";
import { descartarComprobantesGrupo, prepararSubidaComprobanteGrupo, verComprobanteGrupo } from "./comprobantes-actions";
import { verComprobantePago } from "./financiamientos/actions";
import type { ComprobanteFila } from "./vista-grupo";

const TIPOS = "image/jpeg,image/png,image/webp,image/gif,application/pdf";
const MAX_BYTES = 15 * 1024 * 1024;

/** Lo que la persona cambió y todavía no se guarda. */
export interface CambiosComprobantes {
  nuevos: File[];
  quitar: string[];
}
export const SIN_CAMBIOS: CambiosComprobantes = { nuevos: [], quitar: [] };

const claseEnlace = `rounded text-left text-xs font-medium text-primario underline underline-offset-2 disabled:opacity-50 ${anilloFoco}`;

/** Abre un comprobante en otra pestaña (de ahí se descarga), con un enlace firmado de una hora. */
export function VerComprobante({ c, etiqueta }: { c: ComprobanteFila; etiqueta?: string }) {
  const { mostrarToast } = useToast();
  const [pendiente, iniciar] = useTransition();
  const archivo = c.de === "pago" ? `${c.codigo} · ${c.nombre}` : c.nombre;
  return (
    <button
      type="button"
      disabled={pendiente}
      title={archivo}
      aria-label={`Ver comprobante ${archivo}`}
      onClick={() =>
        iniciar(async () => {
          const r = c.de === "pago" ? await verComprobantePago(c.id) : await verComprobanteGrupo(c.id, c.ruta);
          if (r.error || !r.url) return mostrarToast(r.error ?? "No se pudo abrir.", "destructive");
          window.open(r.url, "_blank", "noopener,noreferrer");
        })
      }
      className={`max-w-full truncate ${claseEnlace}`}
    >
      {pendiente ? "Abriendo…" : (etiqueta ?? `Ver comprobante (${archivo})`)}
    </button>
  );
}

/** Los comprobantes de un movimiento, uno por línea. */
export function ListaComprobantes({ lista }: { lista: ComprobanteFila[] }) {
  return (
    <ul className="flex min-w-0 flex-col gap-1">
      {lista.map((c) => (
        <li key={c.de === "pago" ? c.id : c.ruta} className="flex min-w-0">
          <VerComprobante c={c} />
        </li>
      ))}
    </ul>
  );
}

/** El campo «Comprobante»: los que ya tiene (se pueden quitar) y los que se van a subir. Nada cambia hasta guardar la ficha. */
export function CampoComprobantes({
  id,
  actuales,
  cambios,
  alCambiar,
  disponible,
}: {
  id: string;
  actuales: ComprobanteFila[];
  cambios: CambiosComprobantes;
  alCambiar: (c: CambiosComprobantes) => void;
  /** Sin la migración 1226 no se ofrece. */
  disponible: boolean;
}) {
  const [aviso, setAviso] = useState<string | null>(null);
  if (!disponible) return <p className="text-xs text-muted-foreground">Comprobante: falta correr la migración 1226 en Supabase.</p>;
  const propios = actuales.filter((c) => c.de === "movimiento");
  const delPago = actuales.filter((c) => c.de === "pago");
  const total = propios.filter((c) => !cambios.quitar.includes(c.ruta)).length + cambios.nuevos.length;

  function agregar(lista: FileList | null) {
    const elegidos = [...(lista ?? [])];
    const pesados = elegidos.filter((f) => f.size > MAX_BYTES);
    const buenos = elegidos.filter((f) => f.size <= MAX_BYTES && !cambios.nuevos.some((n) => n.name === f.name && n.size === f.size && n.lastModified === f.lastModified));
    const caben = buenos.slice(0, Math.max(0, MAX_COMPROBANTES_GRUPO - total));
    setAviso(
      pesados.length
        ? `${pesados.map((f) => f.name).join(", ")}: pesa más de 15 MB y no se agregó.`
        : caben.length < buenos.length
          ? `Máximo ${MAX_COMPROBANTES_GRUPO} comprobantes por movimiento.`
          : null,
    );
    if (caben.length) alCambiar({ ...cambios, nuevos: [...cambios.nuevos, ...caben] });
  }

  const botonLinea = `shrink-0 rounded text-xs underline underline-offset-2 ${anilloFoco}`;
  return (
    <Campo etiqueta="Comprobante (imagen o PDF)" id={id}>
      <input
        id={id}
        type="file"
        multiple
        accept={TIPOS}
        aria-describedby={`${id}-ayuda`}
        onChange={(e) => {
          agregar(e.target.files);
          e.target.value = "";
        }}
        className={`${fieldClass} w-full`}
      />
      <p id={`${id}-ayuda`} className="text-xs text-muted-foreground">
        Uno o varios archivos, hasta 15 MB cada uno.
      </p>
      {aviso && (
        <p role="alert" className="text-xs text-destructive">
          {aviso}
        </p>
      )}
      {(propios.length > 0 || delPago.length > 0 || cambios.nuevos.length > 0) && (
        <ul className="divide-y divide-border rounded-md border border-border text-sm">
          {propios.map((c) => {
            const fuera = cambios.quitar.includes(c.ruta);
            return (
              <li key={c.ruta} className="flex items-center justify-between gap-3 px-3 py-1.5">
                {fuera ? <span className="min-w-0 truncate text-xs text-muted-foreground line-through">{c.nombre}</span> : <VerComprobante c={c} etiqueta={c.nombre} />}
                <button
                  type="button"
                  aria-label={fuera ? `Mantener ${c.nombre}` : `Quitar ${c.nombre}`}
                  onClick={() => alCambiar({ ...cambios, quitar: fuera ? cambios.quitar.filter((r) => r !== c.ruta) : [...cambios.quitar, c.ruta] })}
                  className={botonLinea}
                >
                  {fuera ? "Mantener" : "Quitar"}
                </button>
              </li>
            );
          })}
          {cambios.nuevos.map((f, i) => (
            <li key={`${f.name}-${f.size}-${f.lastModified}`} className="flex items-center justify-between gap-3 px-3 py-1.5">
              <span className="min-w-0 truncate text-xs">
                {f.name} <span className="text-muted-foreground">· se sube al guardar</span>
              </span>
              <button type="button" aria-label={`Quitar ${f.name}`} onClick={() => alCambiar({ ...cambios, nuevos: cambios.nuevos.filter((_, j) => j !== i) })} className={botonLinea}>
                Quitar
              </button>
            </li>
          ))}
          {delPago.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 px-3 py-1.5">
              <VerComprobante c={c} etiqueta={c.nombre} />
              <span className="shrink-0 text-xs text-muted-foreground">del pago {c.de === "pago" ? c.codigo : ""}</span>
            </li>
          ))}
        </ul>
      )}
    </Campo>
  );
}

/**
 * Sube los archivos nuevos directo al bucket (las acciones no admiten archivos grandes) y luego guarda la ficha con sus rutas. Si algo
 * falla, lo que alcanzó a subirse se borra.
 */
export function guardarConComprobantes(accion: (datos: FormData) => Promise<{ error?: string }>, cambios: CambiosComprobantes) {
  return async (datos: FormData): Promise<{ error?: string }> => {
    const subidos: { ruta: string; nombre: string }[] = [];
    const deshacer = () => (subidos.length ? descartarComprobantesGrupo(subidos.map((s) => s.ruta)) : Promise.resolve());
    try {
      for (const f of cambios.nuevos) {
        const permiso = await prepararSubidaComprobanteGrupo(f.name);
        if ("error" in permiso) {
          await deshacer();
          return permiso;
        }
        const { error } = await supabase.storage.from("fin-comprobantes").uploadToSignedUrl(permiso.ruta, permiso.token, f, { contentType: f.type || "application/octet-stream" });
        if (error) {
          await deshacer();
          return { error: `No se pudo subir ${f.name}: ${error.message}` };
        }
        subidos.push({ ruta: permiso.ruta, nombre: f.name });
      }
    } catch (e) {
      await deshacer().catch(() => undefined);
      throw e;
    }
    datos.set("comprobantes_nuevos", JSON.stringify(subidos));
    datos.set("comprobantes_quitar", JSON.stringify(cambios.quitar));
    // Si la acción falla, ella misma borra lo subido.
    return accion(datos);
  };
}
