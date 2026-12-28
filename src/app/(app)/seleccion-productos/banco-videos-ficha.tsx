"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { diasDesde, ETIQUETA_ORIGEN, TEXTO_VIDEOS_TEST, VIDEOS_MAX_TEST, VIDEOS_MIN_TEST, type OrigenVideo } from "@/lib/testing/banco-videos";
import { esApto, textoHallazgo } from "@/lib/testing/revision-video";
import { BuscarVideos } from "./buscar-videos";
import { FavoritoVideos } from "./favorito-videos";
import type { FilaSeleccion } from "./def-seleccion";
import { segundoDeCorte } from "@/lib/testing/cortar-video";
import { resumirGanchos, valorDeGancho } from "@/lib/testing/ganchos-banco";
import type { RecomendacionDeGanchos } from "@/lib/testing/senales-ventas";
import { clasificarGanchoVideoBanco, cortarFinalVideoBanco, elegirVideoBanco, ganchosRecomendados, marcarVideoApto, quitarVideoBanco, revisarVideoBanco, videosDeSeleccion, type VideoBanco } from "./videos-actions";

const hoyLocal = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Panama" });
const duracion = (s: number | null) => (s === null ? null : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);
const compacto = (n: number) => n.toLocaleString("es-PA", { notation: "compact", maximumFractionDigits: 1 });

type Filtro = "todos" | OrigenVideo;

/**
 * El banco de videos de un producto de Selección (prototipo aprobado, 14 dic 2026): los videos guardados con «Guardar videos»
 * desde Ads Library o TikTok, filtrables por origen, y «Usar en el test» para elegir los que van al test (hacen falta de 7 a 10).
 * Cada video se revisa antes (15 dic 2026): sin país, precio, oferta, contacto ni marca de otra tienda. Solo los aptos se eligen.
 */
/** Un no apto cuyo hallazgo está al final (la oferta de otra tienda): se puede cortar y revisar otra vez. */
const sePuedeCortar = (v: VideoBanco) => !!v.url && v.revision === "no_apto" && segundoDeCorte(v.hallazgos, v.duracionSeg) !== null;

export function BancoVideosFicha({
  fila,
  puedeEscribir,
  alCambiar,
  alPasarAOfertas,
}: {
  fila: FilaSeleccion;
  puedeEscribir: boolean;
  alCambiar: () => void;
  /** Pone el producto en «Crear oferta». Devuelve si quedó: Creación de ofertas solo muestra los que están en ese estado. */
  alPasarAOfertas: () => Promise<boolean>;
}) {
  const router = useRouter();
  const [pasando, setPasando] = useState(false);
  const { mostrarToast } = useToast();
  const [videos, setVideos] = useState<VideoBanco[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [revisando, setRevisando] = useState<Set<string>>(new Set());
  const [cola, setCola] = useState<{ hecho: number; total: number } | null>(null);
  /** Los ganchos que venden en el tipo del producto (campañas y tests); null mientras carga o si todavía no hay con qué decirlo. */
  const [recomDe, setRecom] = useState<{ id: string; r: RecomendacionDeGanchos | null } | null>(null);
  const recom = recomDe?.id === fila.id ? recomDe.r : null;

  const enOfertas = `/creacion-ofertas#oferta-${fila.id}`;
  /** El botón solo abría la otra pantalla y el producto no aparecía allí (Hernán, 28 dic 2026): primero cambia de estado. */
  async function pasarAOfertas() {
    setPasando(true);
    const paso = await alPasarAOfertas().catch(() => false);
    if (paso) router.push(enOfertas);
    else setPasando(false);
  }

  const cargar = useCallback(async () => {
    const r = await videosDeSeleccion(fila.id).catch(() => ({ error: "No se pudieron leer los videos." }));
    if ("error" in r) {
      setError(r.error);
      setVideos([]);
    } else {
      setError(null);
      setVideos(r.videos);
    }
  }, [fila.id]);

  useEffect(() => {
    let vivo = true;
    void ganchosRecomendados(fila.id)
      .then((r) => {
        if (vivo) setRecom({ id: fila.id, r });
      })
      .catch(() => {});
    void videosDeSeleccion(fila.id)
      .catch(() => ({ error: "No se pudieron leer los videos." }))
      .then((r) => {
        if (!vivo) return;
        setFiltro("todos");
        if ("error" in r) {
          setError(r.error);
          setVideos([]);
        } else {
          setError(null);
          setVideos(r.videos);
        }
      });
    return () => {
      vivo = false;
    };
  }, [fila.id]);

  async function elegir(v: VideoBanco) {
    if (!v.elegido && elegidos >= VIDEOS_MAX_TEST) return mostrarToast(`Ya hay ${VIDEOS_MAX_TEST} elegidos: quita uno para elegir otro.`, "destructive");
    if (!v.elegido && !v.url) return mostrarToast("Este video no tiene archivo: no puede ir al test.", "destructive");
    setOcupado(v.id);
    setVideos((vs) => vs?.map((x) => (x.id === v.id ? { ...x, elegido: !v.elegido } : x)) ?? vs);
    const r = await elegirVideoBanco(v.id, !v.elegido).catch(() => ({ error: "No se pudo cambiar." }));
    if (r.error) {
      mostrarToast(r.error, "destructive");
      await cargar();
    } else alCambiar();
    setOcupado(null);
  }

  /** Revisa un video y deja el resultado en su tarjeta. Devuelve si salió apto. */
  async function revisarUno(v: VideoBanco): Promise<boolean | null> {
    setRevisando((s) => new Set(s).add(v.id));
    const r = await revisarVideoBanco(v.id).catch(() => ({ error: "No se pudo revisar." }));
    setRevisando((s) => {
      const n = new Set(s);
      n.delete(v.id);
      return n;
    });
    if ("error" in r) {
      setVideos((vs) => vs?.map((x) => (x.id === v.id ? { ...x, revisionError: r.error } : x)) ?? vs);
      return null;
    }
    setVideos((vs) => vs?.map((x) => (x.id === v.id ? { ...x, revision: r.revision, hallazgos: r.hallazgos, revisionError: null, elegido: r.revision === "no_apto" ? false : x.elegido, ganchoTipo: r.gancho?.tipo ?? x.ganchoTipo, ganchoTexto: r.gancho ? r.gancho.texto : x.ganchoTexto } : x)) ?? vs);
    return r.revision === "apto";
  }

  async function revisar(v: VideoBanco) {
    const r = await revisarUno(v);
    if (r === null) mostrarToast("No se pudo revisar el video: el motivo quedó en su tarjeta.", "destructive");
    alCambiar();
  }

  /** Revisa uno por uno los videos con archivo que siguen sin revisar. */
  async function revisarPendientes() {
    const lista = (videos ?? []).filter((v) => v.url && !v.revision);
    setCola({ hecho: 0, total: lista.length });
    for (let i = 0; i < lista.length; i++) {
      await revisarUno(lista[i]);
      setCola({ hecho: i + 1, total: lista.length });
    }
    setCola(null);
    alCambiar();
  }

  /** Clasifica solo el gancho de un video ya revisado (sin volver a revisar país, precio ni oferta). Devuelve si se pudo. */
  async function clasificarUno(v: VideoBanco): Promise<boolean> {
    setRevisando((s) => new Set(s).add(v.id));
    const r = await clasificarGanchoVideoBanco(v.id).catch(() => ({ error: "No se pudo clasificar." }));
    setRevisando((s) => {
      const n = new Set(s);
      n.delete(v.id);
      return n;
    });
    if ("error" in r) {
      mostrarToast(r.error, "destructive");
      return false;
    }
    setVideos((vs) => vs?.map((x) => (x.id === v.id ? { ...x, ganchoTipo: r.gancho.tipo, ganchoTexto: r.gancho.texto } : x)) ?? vs);
    return true;
  }

  /** Clasifica el gancho, uno por uno, de los videos revisados que todavía no lo tienen. Se detiene si uno falla (casi siempre es la migración o Gemini). */
  async function clasificarPendientes() {
    const lista = (videos ?? []).filter((v) => v.url && v.revision && !v.ganchoTipo);
    setCola({ hecho: 0, total: lista.length });
    for (let i = 0; i < lista.length; i++) {
      if (!(await clasificarUno(lista[i]))) break;
      setCola({ hecho: i + 1, total: lista.length });
    }
    setCola(null);
    alCambiar();
  }

  /** Corta el final de un video no apto (la oferta de otra tienda al final) y lo revisa otra vez. Devuelve si quedó apto. */
  async function cortarUno(v: VideoBanco): Promise<boolean | null> {
    setOcupado(v.id);
    const r = await cortarFinalVideoBanco(v.id).catch(() => ({ error: "No se pudo cortar." }));
    setOcupado(null);
    if ("error" in r) {
      mostrarToast(r.error, "destructive");
      return null;
    }
    setVideos((vs) => vs?.map((x) => (x.id === v.id ? { ...x, duracionSeg: r.duracionSeg, revision: null, hallazgos: [], revisionError: null } : x)) ?? vs);
    const apto = await revisarUno({ ...v, duracionSeg: r.duracionSeg, revision: null });
    // El enlace firmado apunta al archivo nuevo: se vuelve a leer el banco.
    await cargar();
    return apto;
  }

  async function cortar(v: VideoBanco) {
    const apto = await cortarUno(v);
    if (apto === false) mostrarToast("Cortado, pero la revisión encontró algo más: mira qué dice su tarjeta.", "destructive");
    alCambiar();
  }

  /** Corta y revisa, uno por uno, todos los no aptos que se pueden cortar. */
  async function cortarPendientes() {
    const lista = (videos ?? []).filter(sePuedeCortar);
    setCola({ hecho: 0, total: lista.length });
    for (let i = 0; i < lista.length; i++) {
      await cortarUno(lista[i]);
      setCola({ hecho: i + 1, total: lista.length });
    }
    setCola(null);
    alCambiar();
  }

  async function darPorApto(v: VideoBanco) {
    if (!confirm("¿Lo viste y no nombra un país, un precio, una oferta ni otra tienda? Queda como apto con tu nombre.")) return;
    setOcupado(v.id);
    const r = await marcarVideoApto(v.id).catch(() => ({ error: "No se pudo cambiar." }));
    if (r.error) mostrarToast(r.error, "destructive");
    else {
      setVideos((vs) => vs?.map((x) => (x.id === v.id ? { ...x, revision: "apto_a_mano", revisadoPor: "ti" } : x)) ?? vs);
      alCambiar();
    }
    setOcupado(null);
  }

  async function quitar(v: VideoBanco) {
    if (!confirm(`¿Quitar este video del banco${v.anunciante ? ` (${v.anunciante})` : ""}? Se borra su archivo.`)) return;
    setOcupado(v.id);
    const r = await quitarVideoBanco(v.id).catch(() => ({ error: "No se pudo quitar." }));
    if (r.error) mostrarToast(r.error, "destructive");
    else {
      setVideos((vs) => vs?.filter((x) => x.id !== v.id) ?? vs);
      alCambiar();
    }
    setOcupado(null);
  }

  const todos = videos ?? [];
  const vistos = todos.filter((v) => filtro === "todos" || v.origen === filtro);
  const elegidos = todos.filter((v) => v.elegido).length;
  const aptos = todos.filter((v) => v.url && esApto(v.revision)).length;
  const sinRevisar = todos.filter((v) => v.url && !v.revision).length;
  const porCortar = todos.filter(sePuedeCortar).length;
  const sinGancho = todos.filter((v) => v.url && v.revision && !v.ganchoTipo).length;
  const resumenGanchos = resumirGanchos(todos.map((v) => ({ ganchoTipo: v.ganchoTipo, elegido: v.elegido, apto: !!v.url && esApto(v.revision) })), recom);
  const hoy = hoyLocal();
  const chips: [Filtro, string][] = [
    ["todos", "Todos"],
    ["ads_library", "Ads Library"],
    ["tiktok", "TikTok"],
    ...(todos.some((v) => v.origen === "propio") ? ([["propio", "Hechos aquí"]] as [Filtro, string][]) : []),
  ];

  return (
    <section aria-labelledby="banco-videos-titulo" className="flex flex-col gap-3 border-b border-border px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="banco-videos-titulo" className="m-0 text-sm font-semibold">
          Banco de videos <span className="font-normal text-muted-foreground">({todos.length})</span>
        </h3>
        {todos.length > 0 && (
          <div role="group" aria-label="Filtrar por origen" className="flex gap-1">
            {chips.map(([valor, etiqueta]) => (
              <button
                key={valor}
                type="button"
                aria-pressed={filtro === valor}
                onClick={() => setFiltro(valor)}
                className={`min-h-7 rounded-full border px-2.5 text-xs ${filtro === valor ? "border-privado bg-privado/10 text-privado" : "border-border bg-card text-muted-foreground hover:bg-muted"} ${anilloFoco}`}
              >
                {etiqueta}
              </button>
            ))}
          </div>
        )}
      </div>

      <BuscarVideos key={fila.id} seleccionId={fila.id} aptos={aptos} puedeEscribir={puedeEscribir} alCambiarBanco={cargar} />

      {(fila.adsAnunciantes !== null || fila.probWinner !== null) && (
        <p className="m-0 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {fila.probWinner !== null && (
            <span>
              <b className="text-privado">{fila.probWinner} %</b> prob. winner
            </span>
          )}
          {fila.adsAnunciantes !== null && <span>{fila.adsAnunciantes} anunciantes en Ads Library</span>}
          {fila.adsDiasMax !== null && <span>{fila.adsDiasMax} días el anuncio más viejo</span>}
        </p>
      )}

      {todos.length > 0 && recom && recom.venden.length > 0 && (
        <div className="flex flex-col gap-1 rounded-md border border-border bg-background px-3 py-2 text-xs">
          <p className="m-0">
            <b>Ganchos que más venden en {recom.etiqueta.toLowerCase()}:</b> {recom.venden.slice(0, 4).map((c) => `${c.nombre} (${c.nota})`).join(" · ")}
          </p>
          {!recom.deSuTipo && <p className="m-0 text-muted-foreground">Todavía no hay suficientes videos de {recom.etiqueta.toLowerCase()} en las campañas: son los ganchos de todos los productos.</p>}
          {resumenGanchos.elegidos.length > 0 && (
            <p className="m-0">
              <b>En los elegidos:</b> {resumenGanchos.elegidos.map((e) => `${e.gancho} (${e.videos})`).join(" · ")}
              {resumenGanchos.sinClasificar > 0 && <span className="text-muted-foreground"> · {resumenGanchos.sinClasificar} sin clasificar</span>}
            </p>
          )}
          {resumenGanchos.consejos.map((c) => (
            <p key={c} className="m-0 font-semibold text-privado">
              {c}
            </p>
          ))}
        </div>
      )}

      {videos === null ? (
        <p className="m-0 text-sm text-muted-foreground">Cargando videos…</p>
      ) : error ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {error}
        </p>
      ) : todos.length === 0 ? (
        <details className="text-xs text-muted-foreground">
          <summary className={`cursor-pointer rounded ${anilloFoco}`}>Guardar videos a mano con el favorito</summary>
          <p className="mb-2 mt-1.5">
            Abre la búsqueda del producto en la Biblioteca de anuncios o en TikTok y pulsa el favorito «Guardar videos». Si aún no lo tienes, arrástralo a la barra de favoritos:
          </p>
          <FavoritoVideos />
        </details>
      ) : (
        <ul className="m-0 grid list-none grid-cols-2 gap-2.5 p-0 sm:grid-cols-3">
          {vistos.map((v) => {
            const dias = diasDesde(v.activoDesde, hoy);
            const detalle = [
              dias !== null ? `Activo ${dias} ${dias === 1 ? "día" : "días"}` : null,
              v.vistas !== null ? `${compacto(v.vistas)} vistas` : null,
              v.anunciosMismoContenido && v.anunciosMismoContenido > 1 ? `${v.anunciosMismoContenido} anuncios` : null,
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <li key={v.id} className={`flex flex-col overflow-hidden rounded-lg border bg-card text-xs ${v.elegido ? "border-privado ring-1 ring-privado" : "border-border"}`}>
                <div className="relative bg-black">
                  {v.url ? (
                    <video src={v.url} preload="metadata" controls playsInline className="h-44 w-full object-contain" />
                  ) : (
                    <div className="flex h-44 flex-col items-center justify-center gap-1 px-2 text-center text-white/80">
                      <span>Sin archivo</span>
                      {v.error && <span className="text-[11px] text-white/60">{v.error}</span>}
                    </div>
                  )}
                  <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-foreground">{ETIQUETA_ORIGEN[v.origen]}</span>
                  {v.duracionSeg !== null && <span className="pointer-events-none absolute bottom-10 right-1.5 rounded bg-black/70 px-1 py-0.5 text-[10px] text-white">{duracion(v.duracionSeg)}</span>}
                </div>
                <div className="flex flex-col gap-0.5 px-2 py-1.5">
                  <span className="flex items-center justify-between gap-1">
                    <span className="truncate font-semibold" title={v.anunciante ?? undefined}>
                      {v.anunciante ?? "Sin anunciante"}
                    </span>
                    {v.urlOrigen && (
                      <a href={v.urlOrigen} target="_blank" rel="noopener noreferrer" className={`shrink-0 text-privado underline ${anilloFoco}`} aria-label={`Ver el original en ${ETIQUETA_ORIGEN[v.origen]}`}>
                        Ver
                      </a>
                    )}
                  </span>
                  <span className="text-muted-foreground">{detalle || " "}</span>
                  {v.url &&
                    (v.ganchoTipo ? (
                      <span className="flex flex-col gap-0.5">
                        <span>
                          Gancho: <b>{v.ganchoTipo}</b>
                          {recom && valorDeGancho(v.ganchoTipo, recom) === "vende" && <span className="font-semibold text-privado"> · ✓ vende en {recom.etiqueta.toLowerCase()}</span>}
                          {recom && valorDeGancho(v.ganchoTipo, recom) === "no_vende" && <span className="text-muted-foreground"> · ↓ no ha funcionado en {recom.etiqueta.toLowerCase()}</span>}
                        </span>
                        {v.ganchoTexto && (
                          <span className="truncate text-muted-foreground" title={v.ganchoTexto}>
                            «{v.ganchoTexto}»
                          </span>
                        )}
                      </span>
                    ) : v.revision && puedeEscribir && !cola ? (
                      <span className="flex flex-wrap items-center gap-x-2">
                        <span className="text-muted-foreground">Gancho sin clasificar</span>
                        <button type="button" disabled={revisando.has(v.id)} onClick={() => void clasificarUno(v)} className={`font-semibold text-privado underline underline-offset-2 ${anilloFoco}`}>
                          {revisando.has(v.id) ? "Mirando el video…" : "Ver su gancho"}
                        </button>
                      </span>
                    ) : null)}
                  {v.url && (
                    <span className="mt-0.5 flex flex-col gap-0.5">
                      {revisando.has(v.id) ? (
                        <span className="text-muted-foreground">Revisando el video…</span>
                      ) : v.revision === "apto" ? (
                        <span className="font-semibold text-privado">✓ Apto: sin país, precio ni oferta</span>
                      ) : v.revision === "apto_a_mano" ? (
                        <span className="font-semibold text-privado">✓ Apto{v.revisadoPor ? ` (lo dio por bueno ${v.revisadoPor})` : " (a mano)"}</span>
                      ) : v.revision === "no_apto" ? (
                        <>
                          <span className="font-semibold text-destructive">No apto</span>
                          {v.hallazgos.slice(0, 3).map((h, i) => (
                            <span key={i} className="text-destructive">
                              {textoHallazgo(h)}
                            </span>
                          ))}
                          {v.hallazgos.length > 3 && <span className="text-destructive">y {v.hallazgos.length - 3} más</span>}
                          {puedeEscribir && sePuedeCortar(v) && (
                            <button type="button" disabled={ocupado === v.id || !!cola} onClick={() => void cortar(v)} className={`self-start font-semibold text-privado underline underline-offset-2 ${anilloFoco}`}>
                              {ocupado === v.id ? "Cortando…" : `Cortar desde ${duracion(Math.floor(segundoDeCorte(v.hallazgos, v.duracionSeg) as number))} y revisar`}
                            </button>
                          )}
                          {puedeEscribir && (
                            <button type="button" disabled={ocupado === v.id} onClick={() => void darPorApto(v)} className={`self-start text-muted-foreground underline underline-offset-2 hover:text-foreground ${anilloFoco}`}>
                              Es apto igual
                            </button>
                          )}
                        </>
                      ) : (
                        <span className="flex flex-wrap items-center gap-x-2">
                          <span className="text-muted-foreground">{v.revisionError ? `Sin revisar: ${v.revisionError}` : "Sin revisar"}</span>
                          {puedeEscribir && !cola && (
                            <button type="button" onClick={() => void revisar(v)} className={`font-semibold text-privado underline underline-offset-2 ${anilloFoco}`}>
                              Revisar
                            </button>
                          )}
                        </span>
                      )}
                    </span>
                  )}
                </div>
                {puedeEscribir && (
                  <div className="mt-auto flex border-t border-border">
                    <button
                      type="button"
                      disabled={ocupado === v.id || (!v.elegido && !(v.url && esApto(v.revision)))}
                      title={!v.elegido && !(v.url && esApto(v.revision)) ? (v.revision === "no_apto" ? "No apto para el test" : v.url ? "Primero hay que revisarlo" : "Sin archivo") : undefined}
                      onClick={() => void elegir(v)}
                      aria-pressed={v.elegido}
                      className={`min-h-9 flex-1 px-2 font-semibold disabled:cursor-not-allowed disabled:text-muted-foreground disabled:hover:bg-transparent ${v.elegido ? "bg-privado text-white" : "text-privado hover:bg-privado/5"} ${anilloFoco}`}
                    >
                      {v.elegido ? "Elegido para el test" : "Usar en el test"}
                    </button>
                    <button
                      type="button"
                      disabled={ocupado === v.id}
                      onClick={() => void quitar(v)}
                      aria-label={`Quitar del banco el video${v.anunciante ? ` de ${v.anunciante}` : ""}`}
                      className={`min-h-9 border-l border-border px-2 text-muted-foreground hover:bg-muted hover:text-destructive ${anilloFoco}`}
                    >
                      ×
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {todos.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>
            <b className={elegidos >= VIDEOS_MIN_TEST ? "text-privado" : undefined}>{elegidos}</b> elegidos para el test ({TEXTO_VIDEOS_TEST})
            <span className="ml-2 text-xs text-muted-foreground">· {aptos} aptos</span>
            {elegidos < VIDEOS_MIN_TEST && aptos >= VIDEOS_MIN_TEST && <span className="ml-2 text-xs font-semibold text-privado">Elige {VIDEOS_MIN_TEST - elegidos} más</span>}
            {aptos < VIDEOS_MIN_TEST && <span className="ml-2 text-xs font-semibold text-privado">Faltan {VIDEOS_MIN_TEST - aptos} videos aptos</span>}
          </span>
          {puedeEscribir && sinRevisar > 0 && (
            <button type="button" disabled={!!cola} onClick={() => void revisarPendientes()} className={`rounded-md border border-privado px-3 py-1.5 text-sm font-semibold text-privado hover:bg-privado/5 disabled:opacity-60 ${anilloFoco}`}>
              {cola ? `Revisando ${cola.hecho} de ${cola.total}…` : `Revisar ${sinRevisar === 1 ? "1 sin revisar" : `${sinRevisar} sin revisar`}`}
            </button>
          )}
          {puedeEscribir && porCortar > 0 && (
            <button type="button" disabled={!!cola} onClick={() => void cortarPendientes()} className={`rounded-md border border-privado px-3 py-1.5 text-sm font-semibold text-privado hover:bg-privado/5 disabled:opacity-60 ${anilloFoco}`}>
              {cola ? `Cortando y revisando ${cola.hecho} de ${cola.total}…` : `Cortar el final y revisar ${porCortar === 1 ? "1 video" : `${porCortar} videos`}`}
            </button>
          )}
          {puedeEscribir && sinGancho > 0 && (
            <button type="button" disabled={!!cola} onClick={() => void clasificarPendientes()} className={`rounded-md border border-privado px-3 py-1.5 text-sm font-semibold text-privado hover:bg-privado/5 disabled:cursor-not-allowed disabled:opacity-60 ${anilloFoco}`}>
              {cola ? `Mirando el gancho de ${cola.hecho} de ${cola.total}…` : `Ver el gancho de ${sinGancho === 1 ? "1 video" : `${sinGancho} videos`}`}
            </button>
          )}
          {fila.estado === "crear_oferta" ? (
            <Link href={enOfertas} className={`rounded-md bg-privado px-3 py-1.5 text-sm font-semibold text-white hover:opacity-90 ${anilloFoco}`}>
              Ver en Creación de ofertas
            </Link>
          ) : (
            puedeEscribir &&
            fila.estado === "seleccionado" && (
              <button type="button" disabled={pasando} onClick={() => void pasarAOfertas()} className={`rounded-md bg-privado px-3 py-1.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60 ${anilloFoco}`}>
                {pasando ? "Pasando…" : "Pasar a Creación de ofertas"}
              </button>
            )
          )}
        </div>
      )}
    </section>
  );
}
