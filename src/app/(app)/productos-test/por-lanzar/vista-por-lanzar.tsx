"use client";

import { useState } from "react";
import { anilloFoco } from "@/components/ui/field";
import { SugerenciaDeProducto } from "@/components/testing/panel-ventas";
import type { SenalesDeVentas } from "@/lib/testing/senales-ventas";
import { CONFIG_TEST, GASTO_TEST_COMPLETO, PRESUPUESTO_DIARIO_TEST, conjuntosTest, type Requisito } from "@/lib/productos-test/por-lanzar";
import { ETIQUETA_ORIGEN, TEXTO_VIDEOS_TEST, type OrigenVideo } from "@/lib/testing/banco-videos";

export interface TestPorLanzar {
  id: string;
  seleccionId: string;
  codigo: string | null;
  nombre: string;
  categoria: string | null;
  foto: string | null;
  campana: string;
  landingUrl: string | null;
  ofertas: { nombre: string; unidades: number | null; precio: number | null }[];
  aptosEnBanco: number;
  videos: { id: string; origen: OrigenVideo; anunciante: string | null; duracionSeg: number | null; url: string | null; sirve: boolean }[];
  listo: boolean;
  requisitos: Requisito[];
}

const usd = (n: number) => `${n.toLocaleString("es-PA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`;
const duracion = (s: number | null) => (s === null ? null : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);
const etiqueta = "block text-[11px] uppercase tracking-wide text-muted-foreground";

/**
 * Por lanzar (prototipo de la fase 4 llevado al sistema, 15 dic 2026): la lista de productos enviados a Test sin campaña, con lo
 * que les falta, y a la derecha lo que se va a crear en Meta. El botón de crear queda apagado hasta conectar Meta con escritura.
 */
export function VistaPorLanzar({ tests, pais, senales }: { tests: TestPorLanzar[]; pais: string; senales: SenalesDeVentas | null }) {
  const [selId, setSelId] = useState<string | null>(tests.find((t) => t.listo)?.id ?? tests[0]?.id ?? null);
  const sel = tests.find((t) => t.id === selId) ?? null;
  const listos = tests.filter((t) => t.listo).length;

  if (!tests.length) {
    return (
      <div className="flex flex-col gap-2 rounded-lg border border-dashed border-privado/40 bg-privado/5 px-4 py-4 text-sm">
        <p className="m-0 font-semibold text-privado">No hay productos por lanzar</p>
        <p className="m-0 text-muted-foreground">
          Aquí llegan los productos que se envían a Test desde Creación de ofertas. Antes, en Selección, se guardan sus videos en el banco y se eligen de {TEXTO_VIDEOS_TEST} aptos.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-sm text-muted-foreground">
        {tests.length === 1 ? "1 producto enviado a Test sin campaña" : `${tests.length} productos enviados a Test sin campaña`} · <b className="text-privado">{listos} {listos === 1 ? "listo" : "listos"} para lanzar</b>
      </p>
      <div className="flex flex-wrap items-start gap-4">
        <section aria-label="Productos por lanzar" className="min-w-0 flex-[1_1_340px] overflow-hidden rounded-lg border border-border bg-card">
          <ul className="m-0 flex list-none flex-col p-0">
            {tests.map((t) => (
              <li key={t.id} className="border-b border-border last:border-b-0">
                <button
                  type="button"
                  aria-pressed={t.id === selId}
                  onClick={() => setSelId(t.id)}
                  className={`flex w-full flex-col gap-1 px-3 py-2.5 text-left ${t.id === selId ? "bg-privado/10" : "hover:bg-muted"} ${anilloFoco}`}
                >
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold">{t.nombre}</span>
                    {t.listo && <span className="shrink-0 text-xs font-semibold text-privado">Listo</span>}
                  </span>
                  <span className="text-xs text-muted-foreground">{[t.codigo, t.categoria].filter(Boolean).join(" · ")}</span>
                  <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
                    {t.requisitos.map((r) => (
                      <span key={r.clave} className={r.ok ? "font-medium text-privado" : "font-semibold text-destructive"}>
                        {r.ok ? "✓" : "✗"} {r.texto}
                      </span>
                    ))}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <p className="m-0 border-t border-border px-3 py-2 text-xs text-muted-foreground">
            Se lanza lo que tiene de {TEXTO_VIDEOS_TEST} videos aptos elegidos (sin país, precio, oferta ni otra tienda), la landing publicada y una oferta con precio.
          </p>
        </section>

        {sel && (
          <section aria-label={`Lanzar ${sel.nombre}`} className="flex min-w-0 flex-[999_1_560px] flex-col overflow-hidden rounded-lg border border-border bg-card">
            <div className="border-b border-border px-4 py-3">
              <p className="m-0 text-xs text-muted-foreground">{[sel.codigo, sel.categoria].filter(Boolean).join(" · ")}</p>
              <h2 className="m-0 text-lg font-semibold">{sel.nombre}</h2>
            </div>

            <div className="border-b border-border px-4 py-3 empty:hidden">
              <SugerenciaDeProducto producto={{ nombre: sel.nombre, categoria: sel.categoria }} senales={senales} />
            </div>

            <div className="grid grid-cols-1 gap-x-5 gap-y-2.5 px-4 py-3 text-sm sm:grid-cols-2">
              <div>
                <span className={etiqueta}>Campaña</span>
                {sel.campana}
              </div>
              <div>
                <span className={etiqueta}>Objetivo y presupuesto</span>
                {CONFIG_TEST.objetivo} · CBO de {PRESUPUESTO_DIARIO_TEST} USD al día ({CONFIG_TEST.puja.toLowerCase()}) · el test termina a los {GASTO_TEST_COMPLETO} USD (unas 12 h)
              </div>
              <div>
                <span className={etiqueta}>Conversión</span>
                {CONFIG_TEST.evento} con el píxel de la tienda · atribución de {CONFIG_TEST.atribucion}
              </div>
              <div>
                <span className={etiqueta}>Público</span>
                {pais} · {CONFIG_TEST.publico} · ubicaciones: {CONFIG_TEST.ubicaciones}
              </div>
              <div className="sm:col-span-2">
                <span className={etiqueta}>Conjuntos ({conjuntosTest().length}): los mismos videos en cada uno</span>
                {conjuntosTest().map((c) => (
                  <span key={c.nombre} className="mr-3 inline-block">
                    {c.nombre}
                    <span className="text-muted-foreground"> · {c.intereses ? `intereses ${CONFIG_TEST.intereses}` : "sin intereses"}</span>
                  </span>
                ))}
              </div>
              <div>
                <span className={etiqueta}>Landing</span>
                {sel.landingUrl ? (
                  <a href={sel.landingUrl} target="_blank" rel="noopener noreferrer" className={`break-all text-privado underline underline-offset-2 ${anilloFoco}`}>
                    {sel.landingUrl.replace(/^https?:\/\//, "")}
                  </a>
                ) : (
                  <span className="font-semibold text-destructive">Sin publicar: publícala en el Generador de landings</span>
                )}
              </div>
              <div className="sm:col-span-2">
                <span className={etiqueta}>Ofertas</span>
                {sel.ofertas.length ? (
                  sel.ofertas.map((o, i) => (
                    <span key={i} className="mr-3 inline-block">
                      {o.nombre || `Oferta ${i + 1}`}
                      {o.precio !== null ? ` · ${usd(o.precio)}` : " · sin precio"}
                    </span>
                  ))
                ) : (
                  <span className="font-semibold text-destructive">Sin ofertas: ármalas en Creación de ofertas</span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-baseline justify-between gap-2 px-4">
              <h3 className="m-0 text-sm font-semibold">
                Videos: cada uno es una publicación de la página con el título «{CONFIG_TEST.titulo}» y el botón «{CONFIG_TEST.boton}»
              </h3>
              <span className="text-xs">
                <b className={sel.requisitos[0].ok ? "text-privado" : "text-destructive"}>{sel.requisitos[0].texto}</b>
                <span className="text-muted-foreground"> · {sel.aptosEnBanco} aptos en el banco · </span>
                <a href={`/seleccion-productos?abrir=${sel.seleccionId}`} className={`text-privado underline underline-offset-2 ${anilloFoco}`}>
                  Elegir videos en Selección
                </a>
              </span>
            </div>
            {sel.videos.length ? (
              <ul className="m-0 grid list-none grid-cols-2 gap-2 p-4 sm:grid-cols-3 lg:grid-cols-5">
                {sel.videos.map((v) => (
                  <li key={v.id} className={`flex flex-col overflow-hidden rounded-lg border text-xs ${v.sirve ? "border-privado/50" : "border-destructive"}`}>
                    <div className="relative bg-black">
                      {v.url ? (
                        <video src={v.url} preload="metadata" controls playsInline className="h-36 w-full object-contain" />
                      ) : (
                        <div className="flex h-36 items-center justify-center text-white/80">Sin archivo</div>
                      )}
                      <span className="pointer-events-none absolute left-1 top-1 rounded bg-white px-1 py-0.5 text-[10px] font-semibold text-foreground">{ETIQUETA_ORIGEN[v.origen]}</span>
                      {v.duracionSeg !== null && <span className="pointer-events-none absolute bottom-10 right-1 rounded bg-black/70 px-1 text-[10px] text-white">{duracion(v.duracionSeg)}</span>}
                    </div>
                    <span className="truncate px-1.5 pt-1 font-medium" title={v.anunciante ?? undefined}>
                      {v.anunciante ?? "Sin anunciante"}
                    </span>
                    <span className={`px-1.5 pb-1 font-semibold ${v.sirve ? "text-privado" : "text-destructive"}`}>{v.sirve ? "✓ Apto" : "Ya no sirve: cámbialo"}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-0 px-4 py-4 text-sm text-muted-foreground">Todavía no hay videos elegidos para este test.</p>
            )}

            <div className={`mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 ${sel.listo ? "bg-privado/5" : ""}`}>
              <p className="m-0 max-w-xl text-sm">
                {sel.listo
                  ? `Listo: se crearía 1 campaña con ${conjuntosTest().length} conjuntos y ${sel.videos.length} videos en cada uno (${sel.videos.length * conjuntosTest().length} anuncios), ${PRESUPUESTO_DIARIO_TEST} USD al día, en pausa, para revisarla antes de activarla. Crearla desde aquí se habilita al conectar Meta con permiso de escritura.`
                  : `Falta: ${sel.requisitos
                      .filter((r) => !r.ok)
                      .map((r) => r.texto.toLowerCase())
                      .join(" · ")}.`}
              </p>
              <button type="button" disabled title="Se habilita al conectar Meta con permiso de escritura" className="min-h-11 cursor-not-allowed rounded-md border border-border px-4 text-sm font-semibold text-muted-foreground">
                Crear en Meta (en pausa)
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
