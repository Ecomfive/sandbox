"use client";

/* eslint-disable @next/next/no-img-element -- fotos de Storage */
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { anilloFoco, fieldClass, labelClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { VisorImagen } from "@/components/ui/visor-imagen";
import { CerrarIcon, EstrellaIcon, LapizIcon } from "@/lib/nav-icons";
import { MAX_FOTOS_CREAR, MIN_FOTOS_CREAR } from "@/lib/publicaciones/crear-dropi";
import { contadorFotos } from "@/lib/publicaciones/prepublicacion";
import type { FilaPrepublicacion } from "@/lib/publicaciones/prepublicacion-datos";
import { supabase } from "@/lib/supabase/client";
import { editarFoto, generarFoto, guardarFotos, planearFotos, prepararSubidaFoto, type RefPrepublicacion } from "./actions";

const MAX_BYTES = 10 * 1024 * 1024;
const TIPOS = ["image/jpeg", "image/png", "image/webp"];
const claseBoton = `inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md border border-border-control bg-card px-3 text-sm font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`;
const claseIcono = `flex h-7 w-7 items-center justify-center rounded-md bg-card/95 text-foreground shadow-sm hover:bg-muted disabled:opacity-50 ${anilloFoco}`;

/**
 * Las fotos del producto, con el contador frente a las 3 que pide Dropi: subir, generar con IA las que faltan, editar una con IA, elegir la principal y quitar. Cada cambio se guarda al
 * momento, así una foto generada no se pierde si se cierra la ficha.
 */
export function FotosPrepublicacion({ f, fijo, refPre, alCambio }: { f: FilaPrepublicacion; fijo: boolean; refPre: RefPrepublicacion; alCambio: () => void }) {
  const [fotos, setFotos] = useState(f.fotos);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const [cambio, setCambio] = useState("");
  const [vista, setVista] = useState<string | null>(null);
  const selector = useRef<HTMLInputElement>(null);
  const { mostrarToast } = useToast();
  const router = useRouter();
  const cuenta = contadorFotos(fotos.length);

  /** Guarda la lista y la deja en pantalla; si no se pudo guardar, vuelve a como estaba. */
  async function guardar(nuevas: string[]): Promise<boolean> {
    const antes = fotos;
    setFotos(nuevas);
    const r = await guardarFotos(refPre, nuevas).catch(() => ({ error: "No se pudieron guardar las fotos." }));
    if (r.error) {
      setFotos(antes);
      mostrarToast(r.error, "destructive");
      return false;
    }
    return true;
  }
  /** Corre algo largo con su aviso en pantalla y, al final, vuelve a leer la página. */
  async function hacer(texto: string, tarea: () => Promise<void>) {
    setOcupado(texto);
    try {
      await tarea();
    } catch {
      mostrarToast("No se pudo terminar. Inténtalo de nuevo.", "destructive");
    } finally {
      setOcupado(null);
      alCambio();
      router.refresh();
    }
  }

  const subir = (archivos: FileList | null) =>
    archivos?.length &&
    hacer("Subiendo...", async () => {
      const nuevas: string[] = [];
      for (const a of [...archivos]) {
        if (fotos.length + nuevas.length >= MAX_FOTOS_CREAR) {
          mostrarToast(`Hasta ${MAX_FOTOS_CREAR} fotos.`, "destructive");
          break;
        }
        if (!TIPOS.includes(a.type) || a.size > MAX_BYTES) {
          mostrarToast(`«${a.name}» no es una foto JPG, PNG o WebP de hasta 10 MB.`, "destructive");
          continue;
        }
        const p = await prepararSubidaFoto(a.name);
        if ("error" in p) {
          mostrarToast(p.error, "destructive");
          continue;
        }
        const { error } = await supabase.storage.from("wms-productos").uploadToSignedUrl(p.ruta, p.token, a, { contentType: a.type });
        if (error) mostrarToast(`No se pudo subir «${a.name}».`, "destructive");
        else nuevas.push(p.url);
      }
      if (selector.current) selector.current.value = "";
      if (nuevas.length && (await guardar([...fotos, ...nuevas]))) mostrarToast(nuevas.length === 1 ? "Foto subida" : `${nuevas.length} fotos subidas`);
    });

  // La foto real del proveedor llegó después de preparar las fotos: se ofrece, no se cambia sola lo que alguien ya eligió.
  const delProveedor = f.proveedor?.foto && !fotos.includes(f.proveedor.foto) ? f.proveedor.foto : null;
  const cuantas = Math.max(1, Math.min(MIN_FOTOS_CREAR - fotos.length, MAX_FOTOS_CREAR - fotos.length));
  const generar = () =>
    hacer("La IA está pensando las fotos...", async () => {
      const plan = await planearFotos(refPre, { nombre: f.datos.nombre, categorias: f.datos.categorias, foto: fotos[0], cantidad: cuantas });
      if (!plan.fotos?.length) return mostrarToast(plan.error ?? "La IA no propuso fotos.", "destructive");
      let lista = fotos;
      let dudosas = 0;
      for (const [i, p] of plan.fotos.entries()) {
        setOcupado(`Generando ${i + 1} de ${plan.fotos.length}: ${p.titulo}...`);
        const g = await generarFoto(refPre, { nombre: f.datos.nombre, foto: fotos[0], plan: p });
        if (!g.url) {
          mostrarToast(g.error ?? "No se pudo generar la foto.", "destructive");
          continue;
        }
        if (g.textoOk === false) dudosas++;
        if (!(await guardar([...lista, g.url]))) return;
        lista = [...lista, g.url];
      }
      const hechas = lista.length - fotos.length;
      if (hechas) mostrarToast(`${hechas} ${hechas === 1 ? "foto generada" : "fotos generadas"}${dudosas ? ": revisa el texto de la imagen, puede tener errores" : ""}`);
    });

  const editar = (url: string) =>
    hacer("Editando la foto...", async () => {
      const g = await editarFoto(refPre, { foto: url, cambio });
      if (!g.url) return mostrarToast(g.error ?? "No se pudo editar la foto.", "destructive");
      // La editada queda al lado de la original, para comparar y quitar la que no sirva.
      const i = fotos.indexOf(url);
      if (!(await guardar([...fotos.slice(0, i + 1), g.url, ...fotos.slice(i + 1)]))) return;
      setEditando(null);
      setCambio("");
      mostrarToast("Foto editada: quedó al lado de la original");
    });

  return (
    <>
      <p className="m-0 flex items-center gap-2 text-sm">
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${cuenta.completo ? "bg-primario text-white" : "bg-muted"}`}>{cuenta.texto}</span>
        <span className="text-muted-foreground">{cuenta.completo ? "Fotos completas" : `Dropi pide ${MIN_FOTOS_CREAR} como mínimo`}</span>
      </p>
      <ul className="m-0 grid list-none grid-cols-3 gap-2 p-0 sm:grid-cols-4">
        {fotos.map((url, i) => (
          <li key={url} className="relative">
            <button type="button" onClick={() => setVista(url)} aria-label={`Ver grande la foto ${i + 1}`} className={`block w-full overflow-hidden rounded-lg border border-border ${anilloFoco}`}>
              <img src={url} alt="" loading="lazy" className="aspect-square w-full object-cover" />
            </button>
            {i === 0 && <span className="absolute bottom-1.5 left-1.5 rounded bg-primario px-1.5 text-[11px] leading-[18px] font-semibold text-white">Principal</span>}
            {!fijo && (
              <span className="absolute top-1.5 right-1.5 flex gap-1">
                {i > 0 && (
                  <button type="button" disabled={!!ocupado} title="Hacer principal" aria-label={`Hacer principal la foto ${i + 1}`} onClick={() => hacer("Guardando...", async () => void (await guardar([url, ...fotos.filter((x) => x !== url)])))} className={claseIcono}>
                    <EstrellaIcon aria-hidden="true" className="h-3.5 w-3.5" />
                  </button>
                )}
                <button type="button" disabled={!!ocupado} title="Editar con IA" aria-label={`Editar con IA la foto ${i + 1}`} onClick={() => setEditando(editando === url ? null : url)} className={claseIcono}>
                  <LapizIcon aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
                <button type="button" disabled={!!ocupado} title="Quitar" aria-label={`Quitar la foto ${i + 1}`} onClick={() => hacer("Guardando...", async () => void (await guardar(fotos.filter((x) => x !== url))))} className={claseIcono}>
                  <CerrarIcon aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {delProveedor && !fijo && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg bg-muted p-2 text-sm">
          <button type="button" onClick={() => setVista(delProveedor)} aria-label="Ver grande la foto real del proveedor" className={`overflow-hidden rounded-md border border-border ${anilloFoco}`}>
            <img src={delProveedor} alt="" loading="lazy" className="h-12 w-12 object-cover" />
          </button>
          <span className="flex-1">El proveedor subió la foto real.</span>
          <button
            type="button"
            disabled={!!ocupado || fotos.length >= MAX_FOTOS_CREAR}
            onClick={() => hacer("Guardando...", async () => void (await guardar([...fotos, delProveedor])))}
            className={claseBoton}
          >
            Agregar foto
          </button>
        </div>
      )}
      {editando && !fijo && (
        <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
          <label className="flex flex-col gap-1">
            <span className={labelClassSm}>Qué cambiar en la foto {fotos.indexOf(editando) + 1}</span>
            <textarea rows={2} maxLength={400} value={cambio} onChange={(e) => setCambio(e.target.value)} placeholder="Ej: pon el fondo blanco y quita la sombra" className={`${fieldClass} w-full`} />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditando(null)} className={claseBoton}>
              Cancelar
            </button>
            <button type="button" disabled={!!ocupado || cambio.trim().length < 5} onClick={() => editar(editando)} className={claseBoton}>
              Editar con IA
            </button>
          </div>
        </div>
      )}
      {!fijo && (
        <div className="flex flex-wrap items-center gap-2">
          <input ref={selector} type="file" accept={TIPOS.join(",")} multiple hidden onChange={(e) => subir(e.target.files)} />
          <button type="button" disabled={!!ocupado || fotos.length >= MAX_FOTOS_CREAR} onClick={() => selector.current?.click()} className={claseBoton}>
            Subir fotos
          </button>
          <button type="button" disabled={!!ocupado || !fotos.length || fotos.length >= MAX_FOTOS_CREAR} onClick={generar} className={claseBoton}>
            {cuenta.completo ? "Generar otra con IA" : `Generar ${cuantas === 1 ? "la que falta" : `las ${cuantas} que faltan`} con IA`}
          </button>
          <span role="status" className="text-xs text-muted-foreground">
            {ocupado}
          </span>
        </div>
      )}
      <VisorImagen src={vista} alt="Foto del producto" onClose={() => setVista(null)} />
    </>
  );
}
