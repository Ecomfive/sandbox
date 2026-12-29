"use client";

import { useRef, useState } from "react";
import { anilloFoco } from "@/components/ui/field";
import { comprimirFoto } from "@/lib/imagen/comprimir-foto";
import { supabase } from "@/lib/supabase/client";

export interface ArchivoSubido {
  ruta: string;
  nombre: string;
}

const BUCKET = "postventa-adjuntos";
const MAX_VIDEO = 50 * 1024 * 1024;
const MAX_FOTO = 15 * 1024 * 1024;
const esVideo = (a: File) => a.type.startsWith("video/") || /\.(mp4|mov|m4v|webm)$/i.test(a.name);
const esPdf = (a: File) => a.type === "application/pdf" || /\.pdf$/i.test(a.name);

/**
 * Cambios y reembolsos (28 dic 2026): las pruebas de una solicitud (fotos, capturas y videos) o el comprobante de Finanzas. Se pegan con Ctrl+V, se
 * arrastran o se buscan en la computadora. Cada archivo sube directo al almacén privado con un permiso firmado (`preparar`); las fotos se achican antes.
 */
export function SubirArchivosSolicitud({
  archivos,
  alCambiar,
  preparar,
  etiqueta,
  conVideo = true,
  maximo = 10,
  obligatorio = false,
}: {
  archivos: ArchivoSubido[];
  alCambiar: (archivos: ArchivoSubido[]) => void;
  preparar: (nombres: string[]) => Promise<{ permisos: { ruta: string; token: string }[] } | { error: string }>;
  etiqueta: string;
  conVideo?: boolean;
  maximo?: number;
  obligatorio?: boolean;
}) {
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [encima, setEncima] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function subir(lista: File[]) {
    const elegidos = lista.slice(0, Math.max(0, maximo - archivos.length));
    if (!elegidos.length) return;
    setError(null);
    for (const a of elegidos) {
      const video = esVideo(a);
      if (video && !conVideo) return setError("Aquí va una foto o un PDF.");
      if (!video && !esPdf(a) && !a.type.startsWith("image/") && !/\.(jpe?g|png|webp|heic|heif)$/i.test(a.name)) return setError(conVideo ? "Sube fotos, capturas, PDF o videos." : "Sube una foto o un PDF.");
      if (a.size > (video ? MAX_VIDEO : MAX_FOTO)) return setError(video ? "El video pesa más de 50 MB." : "El archivo pesa más de 15 MB.");
    }
    setSubiendo(true);
    try {
      const listos = await Promise.all(elegidos.map((a) => (esVideo(a) || esPdf(a) ? a : comprimirFoto(a))));
      const r = await preparar(listos.map((a, i) => a.name || `captura-${i + 1}.png`));
      if ("error" in r) return setError(r.error);
      const nuevos: ArchivoSubido[] = [];
      for (let i = 0; i < listos.length; i++) {
        const permiso = r.permisos[i];
        if (!permiso) break;
        const { error: e } = await supabase.storage.from(BUCKET).uploadToSignedUrl(permiso.ruta, permiso.token, listos[i], { contentType: listos[i].type || undefined });
        if (e) {
          setError(`No se pudo subir «${listos[i].name}». Inténtalo de nuevo.`);
          break;
        }
        nuevos.push({ ruta: permiso.ruta, nombre: listos[i].name || `Captura ${archivos.length + i + 1}` });
      }
      if (nuevos.length) alCambiar([...archivos, ...nuevos]);
    } catch {
      setError("No se pudo subir. Inténtalo de nuevo.");
    } finally {
      setSubiendo(false);
      if (input.current) input.current.value = "";
    }
  }

  const falta = obligatorio && archivos.length === 0;
  return (
    <div className="flex flex-col gap-1.5">
      <div
        role="group"
        aria-label={etiqueta}
        tabIndex={0}
        onPaste={(e) => {
          const pegados = [...e.clipboardData.files];
          if (pegados.length) {
            e.preventDefault();
            void subir(pegados);
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setEncima(true);
        }}
        onDragLeave={() => setEncima(false)}
        onDrop={(e) => {
          e.preventDefault();
          setEncima(false);
          void subir([...e.dataTransfer.files]);
        }}
        className={`flex flex-wrap items-center gap-2 rounded-lg border border-dashed px-3 py-3 text-xs ${anilloFoco} ${encima ? "border-primario bg-primario-suave/50" : falta ? "border-destructive" : "border-border-control"}`}
      >
        <span className="text-muted-foreground">{subiendo ? "Subiendo…" : `Pega con Ctrl+V o arrastra ${conVideo ? "fotos, capturas y videos" : "la foto o el PDF"}`}</span>
        <button type="button" disabled={subiendo || archivos.length >= maximo} onClick={() => input.current?.click()} className={`rounded-md border border-border px-2.5 py-1 font-medium hover:bg-muted disabled:text-muted-foreground ${anilloFoco}`}>
          Buscar en la computadora
        </button>
        <input
          ref={input}
          type="file"
          multiple={maximo > 1}
          accept={conVideo ? "image/*,application/pdf,video/mp4,video/quicktime,video/webm" : "image/*,application/pdf"}
          aria-label={etiqueta}
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => void subir([...(e.target.files ?? [])])}
        />
      </div>
      {archivos.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
          {archivos.map((a, i) => (
            <li key={a.ruta} className="inline-flex max-w-56 items-center gap-1 rounded-md bg-primario-suave px-2 py-0.5 text-xs text-primario">
              <span className="truncate">
                {esVideo({ name: a.nombre, type: "" } as File) ? "Video" : "Archivo"} {i + 1}: {a.nombre}
              </span>
              <button type="button" disabled={subiendo} onClick={() => alCambiar(archivos.filter((x) => x.ruta !== a.ruta))} aria-label={`Quitar ${a.nombre}`} className={`rounded px-0.5 hover:text-foreground ${anilloFoco}`}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
