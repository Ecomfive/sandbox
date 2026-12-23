"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { descartarCapturaNovedad, prepararCapturaNovedad } from "@/app/(app)/despacho-ciudad/pedir-inventario/actions";
import { anilloFoco } from "@/components/ui/field";
import { VisorImagen } from "@/components/ui/visor-imagen";
import { CerrarIcon } from "@/lib/nav-icons";
import { BUCKET_CAPTURAS_NOVEDAD, imagenesDe, MAX_BYTES_CAPTURA, MAX_CAPTURAS, type Captura } from "@/lib/pedidos-inventario/capturas-novedad";
import { supabase } from "@/lib/supabase/client";

/** Una captura ya subida al almacén (todavía sin guardar con la gestión), con su vista previa local. */
export interface CapturaSubida extends Captura {
  vista: string;
}

/**
 * Las capturas y fotos que se agregan a la gestión de una novedad (23 dic 2026, pedido de Jhokser): se pegan con Ctrl+V, se arrastran o se eligen, y suben al instante al almacén privado;
 * lo que se quita o se cancela se borra del almacén. `alPegar` va en el `onPaste` del formulario: así se pega con el cursor en el texto o en el recuadro.
 */
export function useCapturasNovedad(itemId: string) {
  const [capturas, setCapturas] = useState<CapturaSubida[]>([]);
  const [subiendo, setSubiendo] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const actuales = useRef<CapturaSubida[]>([]);
  useEffect(() => {
    actuales.current = capturas;
  });
  // Las vistas previas locales se sueltan al cerrar el formulario.
  useEffect(
    () => () => {
      for (const c of actuales.current) URL.revokeObjectURL(c.vista);
    },
    [],
  );

  const agregar = useCallback(
    async (archivos: Iterable<File>) => {
      const imagenes = imagenesDe(archivos);
      if (!imagenes.length) return;
      setError(null);
      const lugar = MAX_CAPTURAS - actuales.current.length;
      if (lugar <= 0) {
        setError(`Puedes agregar hasta ${MAX_CAPTURAS} imágenes.`);
        return;
      }
      if (imagenes.length > lugar) setError(`Solo caben ${MAX_CAPTURAS} imágenes: se agregaron las primeras ${lugar}.`);
      for (const f of imagenes.slice(0, lugar)) {
        if (f.size > MAX_BYTES_CAPTURA) {
          setError(`«${f.name}» pesa más de ${MAX_BYTES_CAPTURA / 1024 / 1024} MB.`);
          continue;
        }
        setSubiendo((n) => n + 1);
        try {
          const permiso = await prepararCapturaNovedad(itemId, f.name).catch(() => ({ error: "No se pudo comunicar con el servidor." }) as const);
          if ("error" in permiso) {
            setError(permiso.error);
            continue;
          }
          const { error: errorSubida } = await supabase.storage.from(BUCKET_CAPTURAS_NOVEDAD).uploadToSignedUrl(permiso.ruta, permiso.token, f, { contentType: f.type || undefined });
          if (errorSubida) {
            setError("No se pudo subir la imagen.");
            continue;
          }
          setCapturas((c) => [...c, { ruta: permiso.ruta, nombre: f.name, vista: URL.createObjectURL(f) }]);
        } finally {
          setSubiendo((n) => n - 1);
        }
      }
    },
    [itemId],
  );
  const quitar = useCallback(
    (ruta: string) => {
      const c = actuales.current.find((x) => x.ruta === ruta);
      if (c) URL.revokeObjectURL(c.vista);
      setCapturas((lista) => lista.filter((x) => x.ruta !== ruta));
      void descartarCapturaNovedad(itemId, ruta).catch(() => undefined);
    },
    [itemId],
  );
  /** Se cancela la gestión: lo subido se borra del almacén. */
  const descartarTodas = useCallback(() => {
    for (const c of actuales.current) {
      URL.revokeObjectURL(c.vista);
      void descartarCapturaNovedad(itemId, c.ruta).catch(() => undefined);
    }
    setCapturas([]);
    setError(null);
  }, [itemId]);
  /** Se guardó la gestión: las capturas ya son de ella y no se borran del almacén. */
  const reiniciar = useCallback(() => {
    for (const c of actuales.current) URL.revokeObjectURL(c.vista);
    setCapturas([]);
    setError(null);
  }, []);
  /** Se pega con Ctrl+V: solo si lo copiado trae imágenes (el texto se pega como siempre). */
  const alPegar = useCallback(
    (e: React.ClipboardEvent) => {
      const imagenes = imagenesDe(e.clipboardData?.files ?? []);
      if (!imagenes.length) return;
      e.preventDefault();
      void agregar(imagenes);
    },
    [agregar],
  );
  return { capturas, subiendo, error, agregar, quitar, descartarTodas, reiniciar, alPegar };
}

/** El recuadro para pegar, arrastrar o elegir imágenes, con las ya subidas. */
export function CapturasNovedad({ estado }: { estado: ReturnType<typeof useCapturasNovedad> }) {
  const { capturas, subiendo, error, agregar, quitar } = estado;
  const archivo = useRef<HTMLInputElement>(null);
  const [encima, setEncima] = useState(false);
  const [ampliada, setAmpliada] = useState<number | null>(null);
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold">Capturas o fotos (opcional)</span>
      <div
        tabIndex={0}
        role="group"
        aria-label="Capturas o fotos: pega con Ctrl+V, arrastra o elige"
        onDragOver={(e) => {
          if (![...e.dataTransfer.types].includes("Files")) return;
          e.preventDefault();
          setEncima(true);
        }}
        onDragLeave={() => setEncima(false)}
        onDrop={(e) => {
          e.preventDefault();
          setEncima(false);
          void agregar(e.dataTransfer.files);
        }}
        className={`flex flex-col gap-2 rounded-lg border border-dashed px-3 py-2.5 text-xs ${anilloFoco} ${encima ? "border-primario bg-primario-suave" : "border-border-control bg-muted/40"}`}
      >
        <p className="m-0 text-muted-foreground">
          Pega una captura con <kbd className="rounded border border-border bg-card px-1 font-sans">Ctrl</kbd> + <kbd className="rounded border border-border bg-card px-1 font-sans">V</kbd>, arrástrala aquí o{" "}
          <button type="button" onClick={() => archivo.current?.click()} className={`cursor-pointer rounded font-medium text-primario underline ${anilloFoco}`}>
            elige imágenes
          </button>
          .
        </p>
        <input ref={archivo} type="file" accept="image/*" multiple hidden onChange={(e) => (void agregar(e.target.files ?? []), (e.target.value = ""))} />
        {(capturas.length > 0 || subiendo > 0) && (
          <ul className="m-0 flex list-none flex-wrap items-center gap-2 p-0">
            {capturas.map((c, i) => (
              <li key={c.ruta} className="relative">
                <button type="button" onClick={() => setAmpliada(i)} aria-label={`Ver ${c.nombre}`} className={`block cursor-pointer rounded-md ${anilloFoco}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- vista previa local de lo que se acaba de pegar */}
                  <img src={c.vista} alt="" className="h-16 w-16 rounded-md border border-border object-cover" />
                </button>
                <button type="button" onClick={() => quitar(c.ruta)} aria-label={`Quitar ${c.nombre}`} className={`absolute -top-1.5 -right-1.5 flex h-5 w-5 cursor-pointer items-center justify-center rounded-full border border-border bg-card text-foreground shadow-sm hover:bg-muted ${anilloFoco}`}>
                  <CerrarIcon className="h-3 w-3" aria-hidden="true" />
                </button>
              </li>
            ))}
            {subiendo > 0 && (
              <li role="status" className="flex h-16 w-16 items-center justify-center rounded-md border border-border bg-card text-[10px] text-muted-foreground">
                Subiendo…
              </li>
            )}
          </ul>
        )}
        {error && (
          <p role="alert" className="m-0 font-medium text-destructive">
            {error}
          </p>
        )}
      </div>
      {ampliada !== null && capturas[ampliada] && (
        <VisorImagen
          src={capturas[ampliada].vista}
          alt={capturas[ampliada].nombre}
          pie={capturas[ampliada].nombre}
          navegacion={{ posicion: ampliada + 1, total: capturas.length, onAnterior: () => setAmpliada((ampliada - 1 + capturas.length) % capturas.length), onSiguiente: () => setAmpliada((ampliada + 1) % capturas.length) }}
          onClose={() => setAmpliada(null)}
        />
      )}
    </div>
  );
}

/** Las capturas de una gestión ya guardada: miniaturas que se amplían. `urls` son los enlaces firmados de cada ruta. */
export function CapturasGuardadas({ capturas, urls }: { capturas: Captura[]; urls: Record<string, string> }) {
  const [ampliada, setAmpliada] = useState<number | null>(null);
  const visibles = capturas.filter((c) => urls[c.ruta]);
  if (!visibles.length) return null;
  return (
    <>
      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Capturas de lo que se hizo">
        {visibles.map((c, i) => (
          <li key={c.ruta}>
            <button type="button" onClick={() => setAmpliada(i)} aria-label={`Ver ${c.nombre}`} className={`block cursor-pointer rounded-md ${anilloFoco}`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- enlace firmado del almacén privado */}
              <img src={urls[c.ruta]} alt="" loading="lazy" className="h-14 w-14 rounded-md border border-border object-cover hover:opacity-90" />
            </button>
          </li>
        ))}
      </ul>
      {ampliada !== null && visibles[ampliada] && (
        <VisorImagen
          src={urls[visibles[ampliada].ruta]}
          alt={visibles[ampliada].nombre}
          pie={visibles[ampliada].nombre}
          descargar={{ href: urls[visibles[ampliada].ruta], nombre: visibles[ampliada].nombre }}
          navegacion={{ posicion: ampliada + 1, total: visibles.length, onAnterior: () => setAmpliada((ampliada - 1 + visibles.length) % visibles.length), onSiguiente: () => setAmpliada((ampliada + 1) % visibles.length) }}
          onClose={() => setAmpliada(null)}
        />
      )}
    </>
  );
}

