"use client";

import { useEffect, useRef, useState } from "react";
import { FotoAmpliable } from "@/components/competencia/piezas-competencia";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { formatearFecha } from "@/lib/formato";
import { AdjuntoIcon } from "@/lib/nav-icons";
import { MAX_FOTOS_GALERIA, resumenGaleria } from "@/lib/publicaciones/galeria-dropi";
import { supabase } from "@/lib/supabase/client";
import { cambiarFotosEnDropi, obtenerFotosPublicacion, prepararSubidaFotoGaleria, type FotoPedida, type FotoPublicacion } from "./fotos-actions";

const MAX_BYTES = 10 * 1024 * 1024;
const TIPOS_FOTO = ["image/jpeg", "image/png", "image/webp"];

/** Una foto de la galería que se está armando: una copia del sistema (`id`) o una subida desde aquí (`ruta`). */
type Elegida = { clave: string; url: string; nombre: string; pedida: FotoPedida; nueva: boolean };

const botonChico = `inline-flex min-h-8 items-center justify-center rounded-md border border-border-control bg-card px-2 text-xs font-medium hover:bg-muted disabled:opacity-40 ${anilloFoco}`;
const botonNormal = `inline-flex min-h-10 items-center gap-2 rounded-md border border-border-control bg-card px-3 text-sm font-medium hover:bg-muted disabled:opacity-40 ${anilloFoco}`;
const botonNeon = `boton-neon inline-flex h-10 items-center justify-center gap-2 border border-transparent px-4 text-sm font-medium text-white disabled:pointer-events-none disabled:opacity-40 ${anilloFoco} !rounded-md`;

/** Qué va a pasar en Dropi, en una frase. */
function textoResumen(r: ReturnType<typeof resumenGaleria>): string {
  if (r.sinCambios) return "Todavía no cambiaste nada.";
  const partes = [
    r.quitar ? `se ${r.quitar === 1 ? "quita 1 foto" : `quitan ${r.quitar} fotos`}` : "",
    r.nuevas ? `se ${r.nuevas === 1 ? "sube 1 nueva" : `suben ${r.nuevas} nuevas`}` : "",
    r.rehacer ? "cambia la principal o el orden: Dropi no deja reordenar, así que se vuelven a subir todas y después se quitan las de antes" : "",
  ].filter(Boolean);
  const frase = partes.join(", ");
  return `${frase.charAt(0).toUpperCase()}${frase.slice(1)}.`;
}

/**
 * Las fotos de la publicación copiadas de Dropi al sistema (migración 0153): la principal primero y, al final y atenuadas, las que Dropi
 * ya no lista. Cada una se amplía con un clic. Se copian en la lectura de cada mañana; «Republicar» sube estas y no las de Dropi.
 * «Cambiar fotos» (3 dic 2026, pedido de Hernán): quitar, subir fotos propias, elegir la principal y el orden; queda pendiente para «Aplicar en Dropi».
 */
export function FotosPublicacion({ id, puedeEscribir = false }: { id: string; puedeEscribir?: boolean }) {
  const [datos, setDatos] = useState<FotoPublicacion[] | string | null>(null);
  const [editando, setEditando] = useState<Elegida[] | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [mandando, setMandando] = useState(false);
  const selector = useRef<HTMLInputElement>(null);
  const { mostrarToast } = useToast();

  useEffect(() => {
    let vigente = true;
    obtenerFotosPublicacion(id)
      .then((r) => vigente && setDatos("fotos" in r ? r.fotos : r.error))
      .catch(() => vigente && setDatos("No se pudieron leer las fotos."));
    return () => {
      vigente = false;
    };
  }, [id]);

  if (datos === null) return <p className="m-0 text-sm text-muted-foreground">Cargando…</p>;
  if (typeof datos === "string")
    return (
      <p role="alert" className="m-0 text-sm text-destructive">
        {datos}
      </p>
    );

  const enDropi = datos.filter((f) => f.enDropi);
  const fuera = datos.filter((f) => !f.enDropi);

  function empezar() {
    setEditando(enDropi.map((f) => ({ clave: f.id, url: f.url, nombre: f.nombre, pedida: { id: f.id }, nueva: false })));
  }

  function mover(i: number, a: number) {
    setEditando((l) => {
      if (!l || a < 0 || a >= l.length) return l;
      const c = [...l];
      const [f] = c.splice(i, 1);
      c.splice(a, 0, f);
      return c;
    });
  }

  async function subir(archivos: FileList | null) {
    if (!archivos?.length || !editando) return;
    setSubiendo(true);
    let cuantas = editando.length;
    try {
      for (const f of [...archivos]) {
        if (cuantas >= MAX_FOTOS_GALERIA) {
          mostrarToast(`Hasta ${MAX_FOTOS_GALERIA} fotos.`, "destructive");
          break;
        }
        if (!TIPOS_FOTO.includes(f.type)) {
          mostrarToast(`«${f.name}» no es una imagen JPG, PNG o WebP.`, "destructive");
          continue;
        }
        if (f.size > MAX_BYTES) {
          mostrarToast(`«${f.name}» pesa más de 10 MB, que es lo que admite Dropi.`, "destructive");
          continue;
        }
        const permiso = await prepararSubidaFotoGaleria(id, f.name);
        if ("error" in permiso) {
          mostrarToast(permiso.error, "destructive");
          continue;
        }
        const { error } = await supabase.storage.from("wms-productos").uploadToSignedUrl(permiso.ruta, permiso.token, f, { contentType: f.type });
        if (error) {
          mostrarToast(`No se pudo subir «${f.name}».`, "destructive");
          continue;
        }
        cuantas++;
        const nueva: Elegida = { clave: permiso.ruta, url: permiso.url, nombre: f.name, pedida: { ruta: permiso.ruta }, nueva: true };
        setEditando((l) => (l ? [...l, nueva] : l));
      }
    } finally {
      setSubiendo(false);
      if (selector.current) selector.current.value = "";
    }
  }

  async function mandar() {
    if (!editando?.length) return;
    setMandando(true);
    try {
      const r = await cambiarFotosEnDropi(
        id,
        editando.map((f) => f.pedida),
      );
      if ("error" in r) return void mostrarToast(r.error, "destructive");
      mostrarToast(r.detalle);
      setEditando(null);
    } catch {
      mostrarToast("No se pudo dejar el cambio de fotos. Inténtalo de nuevo.", "destructive");
    } finally {
      setMandando(false);
    }
  }

  if (editando) {
    const resumen = resumenGaleria(enDropi, editando);
    const enLista = new Set(editando.map((f) => f.clave));
    const recuperables = fuera.filter((f) => !enLista.has(f.id));
    return (
      <div className="flex flex-col gap-3">
        <p className="m-0 text-sm text-muted-foreground">Así quedan las fotos en Dropi. La primera es la principal; con las flechas cambias el orden.</p>
        <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-3 p-0">
          {editando.map((f, i) => (
            <li key={f.clave} className="flex flex-col gap-1">
              <div className="relative w-fit">
                <FotoAmpliable url={f.url} nombre={f.nombre} tam="h-28 w-28" dentroDeFieldset />
                {i === 0 && <span className="pointer-events-none absolute top-1 left-1 rounded-full bg-card/90 px-2 py-0.5 text-[11px] font-medium">Principal</span>}
                {f.nueva && <span className="pointer-events-none absolute bottom-1 left-1 rounded-full bg-card/90 px-2 py-0.5 text-[11px] font-medium">Nueva</span>}
              </div>
              <div className="flex flex-wrap gap-1">
                <button type="button" className={botonChico} disabled={i === 0} onClick={() => mover(i, i - 1)} aria-label={`Mover la foto ${i + 1} antes`}>
                  ←
                </button>
                <button type="button" className={botonChico} disabled={i === editando.length - 1} onClick={() => mover(i, i + 1)} aria-label={`Mover la foto ${i + 1} después`}>
                  →
                </button>
                <button type="button" className={botonChico} disabled={editando.length <= 1} onClick={() => setEditando((l) => (l ? l.filter((x) => x.clave !== f.clave) : l))} aria-label={`Quitar la foto ${i + 1}`}>
                  Quitar
                </button>
              </div>
              {i > 0 && (
                <button type="button" className={`${botonChico} w-fit`} onClick={() => mover(i, 0)}>
                  Hacer principal
                </button>
              )}
            </li>
          ))}
        </ul>
        {recuperables.length > 0 && (
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">Fotos que ya no están en Dropi (se pueden volver a poner):</span>
            <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
              {recuperables.map((f) => (
                <li key={f.id} className="flex flex-col items-start gap-1 opacity-80">
                  <FotoAmpliable url={f.url} nombre={f.nombre} tam="h-16 w-16" dentroDeFieldset />
                  <button
                    type="button"
                    className={botonChico}
                    disabled={editando.length >= MAX_FOTOS_GALERIA}
                    onClick={() => setEditando((l) => (l ? [...l, { clave: f.id, url: f.url, nombre: f.nombre, pedida: { id: f.id }, nueva: true }] : l))}
                  >
                    Volver a poner
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div>
          <input ref={selector} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => subir(e.target.files)} />
          <button type="button" disabled={subiendo || mandando || editando.length >= MAX_FOTOS_GALERIA} onClick={() => selector.current?.click()} className={botonNormal}>
            <AdjuntoIcon aria-hidden="true" className="h-4 w-4" />
            {subiendo ? "Subiendo…" : "Subir fotos"}
          </button>
        </div>
        <p className="m-0 text-xs text-muted-foreground">
          {textoResumen(resumen)}
          {editando.length < 3 ? " Dropi pide al menos 3 fotos al publicar: con menos, el producto se ve pobre." : ""}
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={mandando || subiendo || resumen.sinCambios || !editando.length} onClick={mandar} className={botonNeon}>
            {mandando ? "Guardando…" : "Dejar pendiente para Dropi"}
          </button>
          <button type="button" disabled={mandando} onClick={() => setEditando(null)} className={botonNormal}>
            Cancelar
          </button>
        </div>
      </div>
    );
  }

  if (!datos.length)
    return (
      <p className="m-0 text-sm text-muted-foreground">Todavía no se copiaron sus fotos de Dropi: se copian en la lectura de cada mañana. Cuando estén, aquí se podrán cambiar.</p>
    );
  const copiadas = datos.reduce((m, f) => (f.copiadaEn > m ? f.copiadaEn : m), "");
  return (
    <div className="flex flex-col gap-2">
      <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-3 p-0">
        {datos.map((f) => (
          <li key={f.id} className={`flex flex-col gap-1 ${f.enDropi ? "" : "opacity-60"}`}>
            <FotoAmpliable url={f.url} nombre={f.nombre} tam="h-22 w-22" dentroDeFieldset />
            <span className="text-xs text-muted-foreground">{f.principal ? <strong className="font-medium text-foreground">Principal</strong> : f.enDropi ? `ID ${f.dropiId ?? "—"}` : "Ya no está en Dropi"}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <p className="m-0 text-xs text-muted-foreground">
          {datos.length} {datos.length === 1 ? "foto" : "fotos"} · última copiada el {formatearFecha(copiadas)}
        </p>
        {puedeEscribir && (
          <button type="button" onClick={empezar} className={botonChico}>
            Cambiar fotos
          </button>
        )}
      </div>
    </div>
  );
}
