"use client";

import { useRef, useState } from "react";
import { anilloFoco } from "@/components/ui/field";
import { comprimirFoto } from "@/lib/imagen/comprimir-foto";
import { AdjuntoIcon } from "@/lib/nav-icons";
import { supabase } from "@/lib/supabase/client";
import { BUCKET_DIFERENCIAS, MAX_BYTES_FOTO, MAX_BYTES_VIDEO, MAX_PRUEBAS } from "@/lib/wms/diferencias";

export interface PruebaSubida {
  ruta: string;
  nombre: string;
}

const esVideo = (a: File) => a.type.startsWith("video/") || /\.(mp4|mov|m4v|webm)$/i.test(a.name);

/**
 * Fotos (y, si se pide, videos) de prueba de una diferencia de bodega. Cada archivo sube directo al almacén privado con un
 * permiso firmado (`preparar`, la acción del módulo); al guardar el registro el servidor revisa por su contenido que sean
 * fotos o videos. Las fotos se achican antes de subir. Aquí solo se guarda la lista de lo subido.
 */
export function SubirPruebas({
  pruebas,
  alCambiar,
  preparar,
  etiqueta,
  conVideo = false,
  deshabilitado = false,
  obligatoria = false,
}: {
  pruebas: PruebaSubida[];
  alCambiar: (pruebas: PruebaSubida[]) => void;
  preparar: (nombres: string[]) => Promise<{ permisos: { ruta: string; token: string }[] } | { error: string }>;
  /** De qué son, para el lector de pantalla: «Fotos de ACEITE/VEGANIC». */
  etiqueta: string;
  conVideo?: boolean;
  deshabilitado?: boolean;
  obligatoria?: boolean;
}) {
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function subir(lista: FileList | null) {
    const archivos = [...(lista ?? [])].slice(0, MAX_PRUEBAS - pruebas.length);
    if (!archivos.length) return;
    setError(null);
    for (const a of archivos) {
      const video = esVideo(a);
      if (video && !conVideo) return setError("Aquí van fotos (JPG, PNG o WebP).");
      if (!video && !a.type.startsWith("image/") && !/\.(jpe?g|png|webp|heic|heif)$/i.test(a.name)) return setError(conVideo ? "Sube una foto o un video." : "Sube una foto.");
      if (a.size > (video ? MAX_BYTES_VIDEO : MAX_BYTES_FOTO)) return setError(video ? "El video pesa más de 50 MB." : "La foto pesa más de 15 MB.");
    }
    setSubiendo(true);
    try {
      const listos = await Promise.all(archivos.map((a) => (esVideo(a) ? a : comprimirFoto(a))));
      const r = await preparar(listos.map((a) => a.name));
      if ("error" in r) return setError(r.error);
      const nuevas: PruebaSubida[] = [];
      for (let i = 0; i < listos.length; i++) {
        const permiso = r.permisos[i];
        if (!permiso) break;
        const { error: e } = await supabase.storage.from(BUCKET_DIFERENCIAS).uploadToSignedUrl(permiso.ruta, permiso.token, listos[i], { contentType: listos[i].type || undefined });
        if (e) {
          setError(`No se pudo subir «${listos[i].name}». Inténtalo de nuevo.`);
          break;
        }
        nuevas.push({ ruta: permiso.ruta, nombre: listos[i].name });
      }
      if (nuevas.length) alCambiar([...pruebas, ...nuevas]);
    } catch {
      setError("No se pudo subir. Inténtalo de nuevo.");
    } finally {
      setSubiendo(false);
      if (input.current) input.current.value = "";
    }
  }

  const falta = obligatoria && pruebas.length === 0;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={deshabilitado || subiendo || pruebas.length >= MAX_PRUEBAS}
          onClick={() => input.current?.click()}
          className={`inline-flex min-h-8 items-center gap-1.5 rounded-md border px-2 text-xs font-medium hover:bg-muted disabled:text-muted-foreground ${falta ? "border-destructive" : "border-border-control"} ${anilloFoco}`}
        >
          <AdjuntoIcon className="h-3.5 w-3.5" aria-hidden="true" />
          {subiendo ? "Subiendo…" : conVideo ? "Foto o video" : "Foto"}
          {obligatoria && <span className="text-destructive"> *</span>}
        </button>
        <input ref={input} type="file" multiple accept={conVideo ? "image/*,video/mp4,video/quicktime,video/webm" : "image/*"} aria-label={etiqueta} className="sr-only" tabIndex={-1} onChange={(e) => void subir(e.target.files)} />
        {pruebas.map((p) => (
          <span key={p.ruta} className="inline-flex max-w-40 items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-xs">
            <span className="truncate">{p.nombre}</span>
            <button type="button" disabled={deshabilitado || subiendo} onClick={() => alCambiar(pruebas.filter((x) => x.ruta !== p.ruta))} aria-label={`Quitar ${p.nombre}`} className={`rounded px-0.5 text-muted-foreground hover:text-foreground ${anilloFoco}`}>
              ×
            </button>
          </span>
        ))}
      </div>
      {error && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
