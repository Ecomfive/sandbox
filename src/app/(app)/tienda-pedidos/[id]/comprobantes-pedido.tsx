"use client";

import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { leerDelServidor } from "@/lib/lecturas/leer";
import { AdjuntoIcon } from "@/lib/nav-icons";
import { supabase as navegador } from "@/lib/supabase/client";
import { BUCKET_TEMPORAL, MAX_BYTES_COMPROBANTE } from "@/lib/tienda/comprobantes-pedido";
import { prepararComprobante, quitarComprobante, subirComprobante, type Comprobantes } from "../comprobantes-actions";

const FALLO = "No se pudo completar. Revisa tu conexión y vuelve a intentarlo.";

/**
 * Los comprobantes del pedido (11 dic 2026): se eligen, se pegan (Ctrl+V) o se arrastran, y quedan en el pedido de Shopify. Se leen de Shopify, así que
 * también salen los que ya estén ahí en «Comprobantes».
 */
export function ComprobantesPedido({ ordenId }: { ordenId: string }) {
  const [datos, setDatos] = useState<Comprobantes | null>(null);
  const [subiendo, setSubiendo] = useState<string | null>(null);
  const [porQuitar, setPorQuitar] = useState<string | null>(null);
  const [encima, setEncima] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);
  const { mostrarToast } = useToast();

  const leer = useCallback(async () => {
    const r = await leerDelServidor("comprobantesPedido", ordenId).catch(() => ({ error: FALLO }));
    setDatos(r);
  }, [ordenId]);

  useEffect(() => {
    let vigente = true;
    leerDelServidor("comprobantesPedido", ordenId)
      .catch(() => ({ error: FALLO }))
      .then((r) => vigente && setDatos(r));
    return () => {
      vigente = false;
    };
  }, [ordenId]);

  const puede = !!datos && !("error" in datos) && datos.puede;

  async function subir(archivos: File[]) {
    if (!puede || subiendo || !archivos.length) return;
    let subidos = 0;
    try {
      for (const [i, archivo] of archivos.entries()) {
        setSubiendo(archivos.length > 1 ? `Subiendo ${i + 1} de ${archivos.length} a Shopify…` : "Subiendo a Shopify…");
        if (archivo.size > MAX_BYTES_COMPROBANTE) {
          mostrarToast(`«${archivo.name}» pesa más de 10 MB.`, "destructive");
          continue;
        }
        const p = await prepararComprobante(ordenId, archivo.size);
        if ("error" in p) {
          mostrarToast(p.error, "destructive");
          break;
        }
        const { error } = await navegador.storage.from(BUCKET_TEMPORAL).uploadToSignedUrl(p.ruta, p.token, archivo, { contentType: archivo.type || "application/octet-stream" });
        if (error) {
          mostrarToast("No se pudo subir el archivo.", "destructive");
          break;
        }
        const r = await subirComprobante(ordenId, p.ruta);
        if ("error" in r) mostrarToast(r.error, "destructive");
        else subidos++;
      }
      if (subidos) mostrarToast(subidos === 1 ? "Comprobante guardado en Shopify" : `${subidos} comprobantes guardados en Shopify`);
      await leer();
    } catch {
      mostrarToast(FALLO, "destructive");
    } finally {
      setSubiendo(null);
    }
  }

  async function quitar(id: string) {
    setSubiendo("Quitando de Shopify…");
    try {
      const r = await quitarComprobante(ordenId, id);
      if ("error" in r) mostrarToast(r.error, "destructive");
      else mostrarToast("Comprobante borrado de Shopify");
      setPorQuitar(null);
      await leer();
    } catch {
      mostrarToast(FALLO, "destructive");
    } finally {
      setSubiendo(null);
    }
  }

  const pegar = (e: ClipboardEvent) => {
    const archivos = [...e.clipboardData.files];
    if (!archivos.length) return;
    e.preventDefault();
    void subir(archivos);
  };
  const soltar = (e: DragEvent) => {
    e.preventDefault();
    setEncima(false);
    void subir([...e.dataTransfer.files]);
  };

  if (!datos) return <p role="status" className="m-0 text-sm text-muted-foreground">Leyendo de Shopify…</p>;
  if ("error" in datos)
    return (
      <div className="flex flex-col items-start gap-2">
        <p role="alert" className="m-0 text-sm text-muted-foreground">
          {datos.error}
        </p>
        <button type="button" onClick={() => void leer()} className={`min-h-9 rounded-md border border-border-control bg-card px-3 text-[13px] font-medium hover:bg-muted ${anilloFoco}`}>
          Volver a intentar
        </button>
      </div>
    );

  return (
    <div
      className={`flex flex-col gap-3 rounded-lg ${encima ? "bg-primario-suave" : ""}`}
      onPaste={pegar}
      onDragOver={(e) => {
        if (!puede) return;
        e.preventDefault();
        setEncima(true);
      }}
      onDragLeave={() => setEncima(false)}
      onDrop={soltar}
    >
      {datos.archivos.length > 0 ? (
        <ul className="m-0 flex list-none flex-wrap gap-3 p-0">
          {datos.archivos.map((a, i) => (
            <li key={a.id} className="flex w-28 flex-col gap-1">
              <a
                href={a.url ?? undefined}
                target="_blank"
                rel="noreferrer"
                aria-label={`Abrir el comprobante ${i + 1}${a.esImagen ? "" : " (PDF)"}`}
                className={`flex h-28 w-28 items-center justify-center overflow-hidden rounded-lg border border-border bg-muted/40 text-xs font-semibold text-muted-foreground ${anilloFoco}`}
              >
                {a.miniatura ? (
                  // eslint-disable-next-line @next/next/no-img-element -- la miniatura es de la red de Shopify, con dirección propia de cada archivo
                  <img src={a.miniatura} alt="" className="h-full w-full object-cover" />
                ) : a.url ? (
                  a.esImagen ? "Foto" : "PDF"
                ) : (
                  "Procesando…"
                )}
              </a>
              {puede &&
                (porQuitar === a.id ? (
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] leading-tight text-muted-foreground">Se borra de Shopify.</span>
                    <span className="flex gap-1">
                      <button type="button" disabled={!!subiendo} onClick={() => void quitar(a.id)} className={`min-h-8 flex-1 rounded-md bg-destructive text-xs font-semibold text-background disabled:opacity-50 ${anilloFoco}`}>
                        Borrar
                      </button>
                      <button type="button" onClick={() => setPorQuitar(null)} className={`min-h-8 flex-1 rounded-md border border-border-control text-xs font-medium hover:bg-muted ${anilloFoco}`}>
                        No
                      </button>
                    </span>
                  </div>
                ) : (
                  <button type="button" disabled={!!subiendo} onClick={() => setPorQuitar(a.id)} aria-label={`Quitar el comprobante ${i + 1}`} className={`min-h-8 rounded-md text-xs font-medium text-muted-foreground hover:bg-muted hover:text-destructive disabled:opacity-50 ${anilloFoco}`}>
                    Quitar
                  </button>
                ))}
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">Este pedido no tiene comprobantes.</p>
      )}
      {puede ? (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={!!subiendo} aria-busy={!!subiendo} onClick={() => entrada.current?.click()} className={`inline-flex min-h-9 items-center gap-1.5 rounded-md border border-primario/40 bg-card px-3 text-[13px] font-semibold text-primario hover:bg-primario-suave disabled:opacity-50 ${anilloFoco}`}>
            <AdjuntoIcon className="h-4 w-4" aria-hidden="true" />
            Adjuntar comprobante
          </button>
          <span role="status" className="text-xs text-muted-foreground">
            {subiendo ?? "o pégalo con Ctrl+V"}
          </span>
          <input
            ref={entrada}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,application/pdf"
            aria-label="Elegir comprobantes"
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => {
              const archivos = [...(e.target.files ?? [])];
              e.target.value = "";
              void subir(archivos);
            }}
          />
        </div>
      ) : (
        datos.motivo && <p className="m-0 text-xs text-muted-foreground">{datos.motivo}</p>
      )}
    </div>
  );
}
