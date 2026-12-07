"use client";

import { leerDelServidor } from "@/lib/lecturas/leer";
import { useEffect, useRef, useState, useTransition } from "react";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { InteligenciaIcon } from "@/lib/nav-icons";
import { ETIQUETA_ORIGEN } from "@/lib/tienda/ficha-producto";
import type { PreguntaAbierta } from "@/lib/tienda/ficha-producto-datos";
import {
  confirmarFichaProducto,
  descartarPreguntaProducto,
  guardarRespuestaProducto,
  investigarPreguntaProducto,
  preguntarSobreProducto,
  prepararFichaProducto,
  responderPreguntaProducto,
  type ProductoConFicha,
} from "../producto-actions";

/**
 * «Sobre el producto» en la ficha del pedido (1 dic 2026, pedido de Jhokser): por cada producto del pedido, lo que un cliente suele preguntar (qué es, cómo se usa, cada cuánto,
 * cuándo se pausa, de qué tipo es…) con su respuesta, sacado por la IA de lo que dicen las tiendas, las imágenes e iComfly. La primera vez que se abre un pedido con un producto
 * sin ficha, se arma sola (una vez por producto). Lo que no dicen las fuentes queda en «Falta confirmar»; si la asesora pregunta algo que no está, la IA sugiere una respuesta
 * (marcada como sugerida) y la pregunta queda abierta para que el equipo la confirme.
 */
export function InfoProductos({ ordenId, puedeEscribir }: { ordenId: string; puedeEscribir: boolean }) {
  const [productos, setProductos] = useState<ProductoConFicha[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sinMigracion, setSinMigracion] = useState(false);
  const [preparando, setPreparando] = useState<Set<string>>(new Set());
  const [errores, setErrores] = useState<Record<string, string>>({});
  const iniciado = useRef(false);

  const refrescar = async () => {
    const r = await leerDelServidor("fichasDelPedido", ordenId).catch(() => ({ error: "No se pudieron leer los productos." }));
    if ("error" in r) {
      setError(r.error);
      return null;
    }
    setSinMigracion(r.sinMigracion);
    setProductos(r.productos);
    return r.productos;
  };

  const preparar = async (skuId: string) => {
    setPreparando((s) => new Set(s).add(skuId));
    setErrores((e) => ({ ...e, [skuId]: "" }));
    const r = await prepararFichaProducto(ordenId, skuId);
    if ("error" in r) setErrores((e) => ({ ...e, [skuId]: r.error }));
    else setProductos((ps) => (ps ?? []).map((p) => (p.skuId === skuId ? { ...p, ficha: r.ficha } : p)));
    setPreparando((s) => {
      const n = new Set(s);
      n.delete(skuId);
      return n;
    });
  };

  // Al abrir el pedido: lee las fichas y arma, una por una, las que faltan.
  useEffect(() => {
    if (iniciado.current) return;
    iniciado.current = true;
    (async () => {
      const lista = await refrescar();
      if (!lista || !puedeEscribir) return;
      for (const p of lista.filter((x) => !x.ficha)) await preparar(p.skuId);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (error)
    return (
      <p role="alert" className="m-0 text-sm text-destructive">
        {error}
      </p>
    );
  if (!productos) return <p className="m-0 text-sm text-muted-foreground">Buscando lo que se sabe de los productos…</p>;
  if (sinMigracion) return <p className="m-0 text-sm text-muted-foreground">Falta correr en Supabase la migración 0383 (ficha de producto con IA).</p>;
  if (!productos.length) return <p className="m-0 text-sm text-muted-foreground">Ningún producto de este pedido está unido a un producto del sistema: únelo en Tiendas Shopify › Productos.</p>;

  return (
    <div className="flex flex-col gap-3">
      {productos.map((p) => (
        <TarjetaProducto key={p.skuId} p={p} ordenId={ordenId} puedeEscribir={puedeEscribir} preparando={preparando.has(p.skuId)} error={errores[p.skuId] || null} alPreparar={() => preparar(p.skuId)} alCambiar={refrescar} />
      ))}
    </div>
  );
}

function TarjetaProducto({
  p,
  ordenId,
  puedeEscribir,
  preparando,
  error,
  alPreparar,
  alCambiar,
}: {
  p: ProductoConFicha;
  ordenId: string;
  puedeEscribir: boolean;
  preparando: boolean;
  error: string | null;
  alPreparar: () => void;
  alCambiar: () => Promise<unknown>;
}) {
  const { mostrarToast } = useToast();
  const [pregunta, setPregunta] = useState("");
  const [respuesta, setRespuesta] = useState<{ texto: string; origen: "ficha" | "sugerida"; guardada: boolean } | null>(null);
  const [errorPregunta, setErrorPregunta] = useState<string | null>(null);
  const [preguntando, preguntar] = useTransition();
  const [trabajando, trabajar] = useTransition();
  /** La pregunta (de «Falta confirmar» o ya respondida) cuya respuesta se está escribiendo o corrigiendo. */
  const [editando, setEditando] = useState<string | null>(null);
  const f = p.ficha;
  const alGuardado = async () => {
    setEditando(null);
    await alCambiar();
  };

  function enviarPregunta(e: React.FormEvent) {
    e.preventDefault();
    setErrorPregunta(null);
    setRespuesta(null);
    preguntar(async () => {
      const r = await preguntarSobreProducto(ordenId, p.skuId, pregunta);
      if ("error" in r) {
        setErrorPregunta(r.error);
        return;
      }
      setRespuesta({ texto: r.respuesta, origen: r.origen, guardada: r.guardada });
      setPregunta("");
      if (r.guardada) await alCambiar();
    });
  }

  async function copiar(texto: string) {
    try {
      await navigator.clipboard.writeText(texto);
      mostrarToast("Respuesta copiada");
    } catch {
      mostrarToast("No se pudo copiar", "destructive");
    }
  }

  return (
    <article className="flex flex-col gap-3 rounded-lg border border-border p-3" aria-label={`Sobre ${p.nombre}`}>
      <header className="flex flex-wrap items-center gap-2">
        <h4 className="m-0 text-sm font-semibold">{p.nombre}</h4>
        <span className="font-mono text-xs text-muted-foreground">{p.codigo}</span>
        {f && (
          <span className={`ml-auto rounded-full px-2 py-0.5 text-[11px] font-semibold ${f.confirmadaPor ? "bg-success-soft text-success" : "bg-warning-soft text-warning"}`}>
            {f.confirmadaPor ? `Confirmada por ${f.confirmadaPor}` : "Armada con IA · sin confirmar"}
          </span>
        )}
      </header>

      {!f && (
        <div role="status" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {preparando ? (
            <span className="flex items-center gap-2">
              <InteligenciaIcon className="h-4 w-4 animate-pulse text-primario" aria-hidden="true" />
              Leyendo lo que dicen las tiendas y las imágenes del producto…
            </span>
          ) : (
            <>
              <span>Todavía no hay ficha de este producto.</span>
              {puedeEscribir && (
                <button type="button" onClick={alPreparar} className={`min-h-8 rounded-md border border-primario/40 bg-card px-3 text-xs font-semibold text-primario hover:bg-primario-suave ${anilloFoco}`}>
                  Armarla con IA
                </button>
              )}
            </>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {error}
        </p>
      )}

      {f && (
        <>
          {f.ficha.resumen && <p className="m-0 text-sm">{f.ficha.resumen}</p>}
          <div className="flex flex-col divide-y divide-border rounded-md border border-border">
            {f.ficha.preguntas.map((q) => (
              <details key={q.pregunta} className="group px-3 py-2 text-sm">
                <summary className={`cursor-pointer list-none font-medium marker:hidden ${anilloFoco}`}>{q.pregunta}</summary>
                {editando === q.pregunta ? (
                  <EditorRespuesta ordenId={ordenId} skuId={p.skuId} pregunta={q.pregunta} inicial={q.respuesta} alGuardado={alGuardado} alCerrar={() => setEditando(null)} />
                ) : (
                  <>
                    <p className="m-0 mt-1 whitespace-pre-line">{q.respuesta}</p>
                    <p className="m-0 mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                      {ETIQUETA_ORIGEN[q.origen]}
                      {q.por ? ` · ${q.por}` : ""}
                      <button type="button" onClick={() => copiar(q.respuesta)} className={`rounded px-1.5 py-0.5 font-medium text-primario hover:bg-primario-suave ${anilloFoco}`}>
                        Copiar
                      </button>
                      {puedeEscribir && (
                        <button type="button" onClick={() => setEditando(q.pregunta)} className={`rounded px-1.5 py-0.5 font-medium text-primario hover:bg-primario-suave ${anilloFoco}`}>
                          Corregir
                        </button>
                      )}
                    </p>
                  </>
                )}
              </details>
            ))}
          </div>

          {f.ficha.faltan.length > 0 && (
            <div className="rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-xs">
              <b>Falta confirmar</b> (las tiendas no lo dicen; no lo des por hecho){puedeEscribir ? ": pulsa una para responderla" : ":"}
              <ul className="m-0 mt-1 flex list-none flex-col gap-1 p-0">
                {f.ficha.faltan.map((x) => (
                  <li key={x}>
                    {puedeEscribir ? (
                      <button
                        type="button"
                        onClick={() => setEditando((a) => (a === x ? null : x))}
                        aria-expanded={editando === x}
                        className={`min-h-7 w-full rounded-md border px-2.5 py-1 text-left text-xs font-medium ${editando === x ? "border-primario bg-card text-primario" : "border-warning/40 bg-card/60 text-foreground hover:bg-card"} ${anilloFoco}`}
                      >
                        {x}
                      </button>
                    ) : (
                      <span>• {x}</span>
                    )}
                    {editando === x && (
                      <div className="mt-1.5 rounded-md border border-border bg-card p-2.5">
                        <EditorRespuesta ordenId={ordenId} skuId={p.skuId} pregunta={x} inicial="" alGuardado={alGuardado} alCerrar={() => setEditando(null)} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {f.abiertas.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="m-0 text-xs font-semibold">Preguntas abiertas ({f.abiertas.length})</p>
              {f.abiertas.map((a) => (
                <PreguntaAbiertaTarjeta key={a.id} a={a} ordenId={ordenId} puedeEscribir={puedeEscribir} alCambiar={alCambiar} />
              ))}
            </div>
          )}

          {puedeEscribir && (
            <form onSubmit={enviarPregunta} className="flex flex-col gap-2">
              <label className="flex flex-col gap-1 text-xs font-medium">
                ¿Qué preguntó el cliente y no está arriba?
                <div className="flex flex-wrap gap-2">
                  <input value={pregunta} onChange={(e) => setPregunta(e.target.value)} maxLength={300} className={`${fieldClassSm} min-w-0 flex-1`} placeholder="Ej.: ¿cada cuánto se debe pausar?" />
                  <button type="submit" disabled={preguntando || pregunta.trim().length < 3} aria-busy={preguntando} className={`min-h-8 rounded-md bg-primario px-3 text-xs font-semibold text-white disabled:opacity-50 ${anilloFoco}`}>
                    {preguntando ? "Pensando…" : "Preguntar a la IA"}
                  </button>
                </div>
              </label>
              {errorPregunta && (
                <p role="alert" className="m-0 text-xs text-destructive">
                  {errorPregunta}
                </p>
              )}
              {respuesta && (
                <div role="status" className={`rounded-md border px-3 py-2 text-sm ${respuesta.origen === "ficha" ? "border-success/40 bg-success-soft" : "border-warning/40 bg-warning-soft"}`}>
                  <p className="m-0 whitespace-pre-line">{respuesta.texto}</p>
                  <p className="m-0 mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                    {respuesta.origen === "ficha" ? "Sale de la ficha del producto." : "Sugerida por la IA: no está confirmada."}
                    {respuesta.guardada && " Quedó como pregunta abierta para que el equipo la confirme."}
                    <button type="button" onClick={() => copiar(respuesta.texto)} className={`rounded px-1.5 py-0.5 font-medium text-primario hover:bg-primario-suave ${anilloFoco}`}>
                      Copiar
                    </button>
                  </p>
                </div>
              )}
            </form>
          )}

          <footer className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
            <span>Según: {f.fuentes.length ? f.fuentes.join(" · ") : "las tiendas"}.</span>
            {puedeEscribir && (
              <>
                {!f.confirmadaPor && (
                  <button
                    type="button"
                    disabled={trabajando}
                    onClick={() =>
                      trabajar(async () => {
                        const r = await confirmarFichaProducto(ordenId, p.skuId);
                        if ("error" in r) mostrarToast(r.error, "destructive");
                        else {
                          mostrarToast("Ficha confirmada");
                          await alCambiar();
                        }
                      })
                    }
                    className={`min-h-7 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50 ${anilloFoco}`}
                  >
                    La revisé: está bien
                  </button>
                )}
                <button type="button" disabled={preparando} onClick={alPreparar} className={`min-h-7 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50 ${anilloFoco}`}>
                  {preparando ? "Leyendo…" : "Armar de nuevo con IA"}
                </button>
              </>
            )}
          </footer>
        </>
      )}
    </article>
  );
}

function PreguntaAbiertaTarjeta({ a, ordenId, puedeEscribir, alCambiar }: { a: PreguntaAbierta; ordenId: string; puedeEscribir: boolean; alCambiar: () => Promise<unknown> }) {
  const { mostrarToast } = useToast();
  const [texto, setTexto] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  function responder(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    iniciar(async () => {
      const r = await responderPreguntaProducto(ordenId, a.id, texto);
      if ("error" in r) {
        setError(r.error);
        return;
      }
      mostrarToast("Respuesta guardada en la ficha del producto");
      await alCambiar();
    });
  }

  return (
    <form onSubmit={responder} className="flex flex-col gap-1.5 rounded-md border border-border bg-muted/30 p-2.5 text-sm">
      <p className="m-0 font-medium">{a.pregunta}</p>
      {a.sugerencia && <p className="m-0 text-xs text-muted-foreground">Sugerencia de la IA (sin confirmar): {a.sugerencia}</p>}
      {a.creadoPor && <p className="m-0 text-[11px] text-muted-foreground">La hizo {a.creadoPor}</p>}
      {puedeEscribir && (
        <>
          <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={2} maxLength={700} className={`${fieldClassSm} h-auto py-1.5`} placeholder="La respuesta correcta, ya confirmada con despacho o el proveedor" aria-label={`Respuesta a: ${a.pregunta}`} />
          {error && (
            <p role="alert" className="m-0 text-xs text-destructive">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button type="submit" disabled={pendiente || texto.trim().length < 3} className={`min-h-8 rounded-md bg-primario px-3 text-xs font-semibold text-white disabled:opacity-50 ${anilloFoco}`}>
              {pendiente ? "Guardando…" : "Guardar respuesta"}
            </button>
            <button
              type="button"
              disabled={pendiente}
              onClick={() =>
                iniciar(async () => {
                  const r = await descartarPreguntaProducto(ordenId, a.id);
                  if ("error" in r) setError(r.error);
                  else await alCambiar();
                })
              }
              className={`min-h-8 rounded-md border border-border bg-card px-3 text-xs font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`}
            >
              Descartar
            </button>
          </div>
        </>
      )}
    </form>
  );
}

/**
 * Escribir o corregir la respuesta de una pregunta de la ficha. La persona escribe lo que averiguó (por ejemplo, lo que le dijeron en despacho) o pide a la IA que investigue en
 * internet: sale una lista de posibles respuestas con las páginas que consultó, y elige la que cree más válida (se puede editar antes de guardar). Queda con su nombre, para todos,
 * y se puede corregir después.
 */
function EditorRespuesta({ ordenId, skuId, pregunta, inicial, alGuardado, alCerrar }: { ordenId: string; skuId: string; pregunta: string; inicial: string; alGuardado: () => Promise<unknown>; alCerrar: () => void }) {
  const { mostrarToast } = useToast();
  const [texto, setTexto] = useState(inicial);
  const [origen, setOrigen] = useState<"equipo" | "internet">("equipo");
  const [candidatas, setCandidatas] = useState<{ respuesta: string; fuente: string }[] | null>(null);
  const [fuentes, setFuentes] = useState<{ url: string; titulo: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [buscando, buscar] = useTransition();
  const [guardando, guardar] = useTransition();
  const elegida = useRef<string | null>(null);

  function investigar() {
    setError(null);
    buscar(async () => {
      const r = await investigarPreguntaProducto(ordenId, skuId, pregunta);
      if ("error" in r) setError(r.error);
      else {
        setCandidatas(r.candidatas);
        setFuentes(r.fuentes);
      }
    });
  }

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    guardar(async () => {
      const r = await guardarRespuestaProducto(ordenId, skuId, pregunta, texto, origen);
      if ("error" in r) {
        setError(r.error);
        return;
      }
      mostrarToast("Respuesta guardada en la ficha del producto");
      await alGuardado();
    });
  }

  return (
    <form onSubmit={enviar} className="mt-1 flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-xs font-medium">
        {inicial ? "Corregir la respuesta" : "Respuesta"}: {pregunta}
        <textarea
          value={texto}
          onChange={(e) => {
            setTexto(e.target.value);
            // Si la editó, ya es de la persona; si es tal cual una de la IA, sigue siendo investigada.
            setOrigen(e.target.value === elegida.current ? "internet" : "equipo");
          }}
          rows={3}
          maxLength={700}
          className={`${fieldClassSm} h-auto py-1.5 font-normal`}
          placeholder="Lo que averiguaste o te dijeron en despacho, confirmado"
        />
      </label>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={investigar} disabled={buscando || guardando} aria-busy={buscando} className={`min-h-8 rounded-md border border-primario/40 bg-card px-3 text-xs font-semibold text-primario hover:bg-primario-suave disabled:opacity-50 ${anilloFoco}`}>
          {buscando ? "Buscando en internet…" : candidatas ? "Buscar de nuevo" : "Buscar posibles respuestas en internet"}
        </button>
        <span className="text-[11px] text-muted-foreground">La IA propone y tú eliges: confirma antes de dársela al cliente.</span>
      </div>

      {candidatas && (
        <div className="flex flex-col gap-1.5">
          {candidatas.length === 0 ? (
            <p className="m-0 text-xs text-muted-foreground">No encontré nada confiable en internet. Pregúntale a despacho o al proveedor y escribe la respuesta.</p>
          ) : (
            candidatas.map((c) => (
              <div key={c.respuesta} className="flex flex-col gap-1 rounded-md border border-border bg-muted/30 p-2 text-sm">
                <p className="m-0 whitespace-pre-line">{c.respuesta}</p>
                <p className="m-0 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                  {c.fuente ? `Fuente: ${c.fuente}` : "Encontrada en internet"}
                  <button
                    type="button"
                    onClick={() => {
                      elegida.current = c.respuesta;
                      setTexto(c.respuesta);
                      setOrigen("internet");
                    }}
                    className={`rounded px-1.5 py-0.5 font-semibold text-primario hover:bg-primario-suave ${anilloFoco}`}
                  >
                    Usar esta
                  </button>
                </p>
              </div>
            ))
          )}
          {fuentes.length > 0 && (
            <p className="m-0 text-[11px] text-muted-foreground">
              Páginas consultadas:{" "}
              {fuentes.map((f, i) => (
                <span key={f.url}>
                  {i > 0 ? " · " : ""}
                  <a href={f.url} target="_blank" rel="noopener noreferrer" className="text-primario underline">
                    {f.titulo || new URL(f.url).hostname}
                  </a>
                </span>
              ))}
            </p>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={guardando || texto.trim().length < 3} aria-busy={guardando} className={`min-h-8 rounded-md bg-primario px-3 text-xs font-semibold text-white disabled:opacity-50 ${anilloFoco}`}>
          {guardando ? "Guardando…" : "Guardar respuesta"}
        </button>
        <button type="button" onClick={alCerrar} disabled={guardando} className={`min-h-8 rounded-md border border-border bg-card px-3 text-xs font-medium hover:bg-muted ${anilloFoco}`}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
