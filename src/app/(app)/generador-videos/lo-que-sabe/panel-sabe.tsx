"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { fieldClass, labelClass } from "@/components/ui/field";
import { useMomento } from "@/components/ui/fecha-hora";
import { useToast } from "@/components/ui/toast";
import { supabase } from "@/lib/supabase/client";
import { GUIONES_BASE } from "@/lib/videos/guiones-base";
import { BUCKET_VIDEOS } from "@/lib/videos/videos";
import { agregarRegla, conectarComputadora, decidirEstilo, desconectarComputadora, ensenarVideo, guardarTopes, prepararEjemplo, quitarRegla } from "../actions";
import type { ComputadoraVista, EstiloVista, GastoVista } from "../datos";
import { ImagenFija, Titulo } from "../piezas";
import { DeTusAnuncios, type VentasVista } from "./de-tus-anuncios";

type Tipo = "animacion" | "regla" | "guion";
const MAX_MB = 90;

export function PanelSabe({ ventas, estilos, reglas, gasto, computadora, puedeEscribir, cambiaTopes }: { ventas: VentasVista | null; cambiaTopes: boolean; estilos: EstiloVista[]; reglas: { id: string; texto: string }[]; gasto: GastoVista; computadora: ComputadoraVista | null; puedeEscribir: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [ocupado, iniciar] = useTransition();
  const porRevisar = estilos.filter((e) => ["estudiando", "por_revisar", "error"].includes(e.estado));
  const animaciones = estilos.filter((e) => e.tipo === "animacion" && ["aprobado", "apagado"].includes(e.estado));
  const guiones = estilos.filter((e) => e.tipo === "guion" && ["aprobado", "apagado"].includes(e.estado));
  const estudiando = porRevisar.some((e) => e.estado === "estudiando");

  useEffect(() => {
    if (!estudiando) return;
    const t = setInterval(() => document.visibilityState === "visible" && router.refresh(), 30_000);
    return () => clearInterval(t);
  }, [estudiando, router]);

  const correr = (que: () => Promise<{ error?: string }>, bien?: string) =>
    iniciar(async () => {
      const r = await que().catch(() => ({ error: "Se cortó la conexión. Vuelve a intentar." }));
      if (r.error !== undefined) return mostrarToast(r.error, "destructive");
      if (bien) mostrarToast(bien);
      router.refresh();
    });
  const decidir = (e: EstiloVista, que: Parameters<typeof decidirEstilo>[1], bien?: string) => correr(() => decidirEstilo(e.id, que), bien);

  return (
    <div className="grid items-start gap-x-9 gap-y-9 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-9">
        {puedeEscribir && <Ensenar alTerminar={() => router.refresh()} />}

        {porRevisar.length > 0 && (
          <section aria-labelledby="titulo-revisar" className="flex flex-col gap-3">
            <Titulo id="titulo-revisar" texto="Por revisar" nota="Te muestra una prueba antes de usarlo." />
            <ul className="flex flex-col divide-y divide-border rounded-xl border border-border bg-card">
              {porRevisar.map((e) => (
                <li key={e.id} className="flex flex-wrap items-start gap-4 px-4 py-3">
                  {e.muestra && <ImagenFija key={e.id} src={e.muestra} alt={`Prueba de ${e.nombre}`} className="h-44 w-[99px] shrink-0 rounded-md object-cover" />}
                  <div className="flex min-w-44 flex-1 flex-col items-start gap-1.5">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{e.nombre}</span>
                      <Badge tone={e.estado === "error" ? "destructive" : e.estado === "estudiando" ? "neutral" : "warning"}>{e.estado === "error" ? "No salió" : e.estado === "estudiando" ? "Estudiándolo" : e.tipo === "guion" ? "Anuncio que vendió" : "Por revisar"}</Badge>
                    </span>
                    {e.descripcion && <p className="text-sm text-muted-foreground">{e.descripcion}</p>}
                    {e.error && <p className="text-sm text-destructive">{e.error}</p>}
                    {puedeEscribir && e.estado !== "estudiando" && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {e.estado === "por_revisar" ? (
                          <Button type="button" className="min-h-11 sm:min-h-9" disabled={ocupado} onClick={() => decidir(e, "aprobar", "Aprobado: ya se puede usar")}>
                            Aprobar
                          </Button>
                        ) : (
                          e.tipo === "animacion" && (
                            <Button type="button" variant="secondary" className="min-h-11 sm:min-h-9" disabled={ocupado} onClick={() => decidir(e, "reintentar")}>
                              Volver a intentar
                            </Button>
                          )
                        )}
                        <Button type="button" variant="ghost" className="min-h-11 sm:min-h-9" disabled={ocupado} onClick={() => decidir(e, "borrar")}>
                          Borrar
                        </Button>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {ventas && <DeTusAnuncios v={ventas} />}

        <section aria-labelledby="titulo-reglas" className="flex flex-col gap-3">
          <Titulo id="titulo-reglas" texto="Reglas" nota="Se cumplen en todos los videos." />
          {reglas.length ? (
            <ul className="flex flex-col divide-y divide-border rounded-xl border border-border bg-card">
              {reglas.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-2">
                  <span className="py-1 text-sm">{r.texto}</span>
                  {puedeEscribir && (
                    <Button type="button" variant="ghost" className="min-h-11 sm:min-h-8" disabled={ocupado} aria-label={`Quitar la regla: ${r.texto}`} onClick={() => correr(() => quitarRegla(r.id))}>
                      Quitar
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-xl border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">No hay reglas. Escribe una arriba.</p>
          )}
        </section>

        <section aria-labelledby="titulo-guiones" className="flex flex-col gap-3">
          <Titulo id="titulo-guiones" texto="Anuncios que vendieron bien" nota="Las ideas nuevas aprenden de cómo cuentan la historia." />
          <ul className="flex flex-col divide-y divide-border rounded-xl border border-border bg-card">
            {GUIONES_BASE.map((g) => (
              <li key={g.nombre} className="px-4 py-3 text-sm">
                <span className="font-semibold">{g.nombre}</span>
                <span className="block text-muted-foreground">{g.descripcion}</span>
              </li>
            ))}
            {guiones.map((e) => (
              <li key={e.id} className={`flex items-center justify-between gap-3 px-4 py-2 ${e.estado === "apagado" ? "text-muted-foreground" : ""}`}>
                <span className="min-w-0 py-1 text-sm">
                  <span className="font-semibold">{e.nombre}</span>
                  {e.descripcion && <span className="block text-muted-foreground">{e.descripcion}</span>}
                </span>
                {puedeEscribir && <Encendido e={e} ocupado={ocupado} decidir={decidir} />}
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="flex min-w-0 flex-col gap-9">
        <section aria-labelledby="titulo-animaciones" className="flex flex-col gap-3">
          <Titulo id="titulo-animaciones" texto="Animaciones aprobadas" />
          <ul className="flex flex-col divide-y divide-border">
            {animaciones.map((e) => (
              <li key={e.id} className="grid grid-cols-[58px_minmax(0,1fr)] gap-3.5 py-3 first:pt-0">
                <span className={`h-[90px] w-[58px] overflow-hidden rounded-md bg-muted ${e.estado === "apagado" ? "opacity-45" : ""}`}>{e.muestra && <ImagenFija key={e.id} src={e.muestra} className="size-full object-cover" />}</span>
                <div className="flex flex-col items-start gap-0.5 text-sm">
                  <span className="font-semibold">{e.nombre}</span>
                  <p className="text-muted-foreground">{e.descripcion}</p>
                  {puedeEscribir && <Encendido e={e} ocupado={ocupado} decidir={decidir} />}
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="titulo-voz" className="flex flex-col gap-2">
          <Titulo id="titulo-voz" texto="Voz" />
          <p className="text-sm">Mujer latinoamericana, la que elegiste.</p>
          <audio controls preload="none" src="/videos-base/voz.mp3" className="h-10 w-full" aria-label="Muestra de la voz" />
        </section>

        {puedeEscribir && (
          <TuComputadora computadora={computadora} ocupado={ocupado} conectar={(codigo) => correr(() => conectarComputadora(codigo), "Código guardado")} desconectar={() => correr(desconectarComputadora, "Computadora desconectada")} />
        )}

        <Topes gasto={gasto} puedeEscribir={cambiaTopes} ocupado={ocupado} guardar={(mes, video) => correr(() => guardarTopes({ mes, video }), "Topes guardados")} />
      </div>
    </div>
  );
}


function Encendido({ e, ocupado, decidir }: { e: EstiloVista; ocupado: boolean; decidir: (e: EstiloVista, que: "apagar" | "encender") => void }) {
  const apagado = e.estado === "apagado";
  return (
    <Button type="button" variant="ghost" className="-ml-2 min-h-11 sm:min-h-8" disabled={ocupado} aria-label={`${apagado ? "Volver a usar" : "Dejar de usar"}: ${e.nombre}`} onClick={() => decidir(e, apagado ? "encender" : "apagar")}>
      {apagado ? "Volver a usar" : "Dejar de usar"}
    </Button>
  );
}

function Ensenar({ alTerminar }: { alTerminar: () => void }) {
  const { mostrarToast } = useToast();
  const [ocupado, iniciar] = useTransition();
  const [texto, setTexto] = useState("");
  const [tipo, setTipo] = useState<Tipo>("animacion");
  const [archivo, setArchivo] = useState<File | null>(null);
  const [paso, setPaso] = useState("");
  const selector = useRef<HTMLInputElement>(null);

  const elegir = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("video/")) return mostrarToast("Eso no es un video.", "destructive");
    if (f.size > MAX_MB * 1024 * 1024) return mostrarToast(`El video pesa más de ${MAX_MB} MB.`, "destructive");
    setArchivo(f);
    if (tipo === "regla") setTipo("animacion");
  };
  const ensenar = () =>
    iniciar(async () => {
      try {
        if (tipo === "regla") {
          setPaso("Guardando…");
          const r = await agregarRegla(texto);
          if (r.error !== undefined) return mostrarToast(r.error, "destructive");
          mostrarToast("Regla agregada");
        } else {
          let ruta: string | undefined;
          if (archivo) {
            setPaso("Subiendo el video…");
            const permiso = await prepararEjemplo();
            if (permiso.error !== undefined) return mostrarToast(permiso.error, "destructive");
            const { error } = await supabase.storage.from(BUCKET_VIDEOS).uploadToSignedUrl(permiso.ruta, permiso.token, archivo, { contentType: archivo.type });
            if (error) return mostrarToast("No se pudo subir el video.", "destructive");
            ruta = permiso.ruta;
          }
          setPaso(tipo === "guion" ? "Leyendo el anuncio…" : "Guardando el video…");
          const r = await ensenarVideo({ ruta, link: ruta ? undefined : texto, nota: ruta ? texto : undefined, tipo });
          if (r.error !== undefined) return mostrarToast(r.error, "destructive");
          mostrarToast(tipo === "guion" ? "Listo: revísalo antes de usarlo" : "Lo está estudiando: te llega un aviso con la prueba");
        }
        setTexto("");
        setArchivo(null);
        alTerminar();
      } catch {
        mostrarToast("Se cortó la conexión. Vuelve a intentar.", "destructive");
      } finally {
        setPaso("");
      }
    });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (texto.trim() || archivo) ensenar();
      }}
      className="flex flex-col gap-3 rounded-xl bg-muted p-4"
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor="ensenar" className={labelClass}>
          Enséñale algo nuevo
        </label>
        <textarea id="ensenar" rows={3} maxLength={600} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={archivo ? "Qué te gusta de este video (opcional)" : "Pega el link de un video de TikTok, o escribe una regla"} className={`${fieldClass} w-full resize-y max-md:text-base`} />
      </div>
      {archivo && (
        <p className="flex items-center gap-2 text-sm">
          <span className="min-w-0 truncate">{archivo.name}</span>
          <Button type="button" variant="ghost" disabled={ocupado} onClick={() => setArchivo(null)}>
            Quitar
          </Button>
        </p>
      )}
      <div className="flex flex-wrap gap-2.5">
        <select aria-label="Qué es" value={tipo} disabled={ocupado} onChange={(e) => setTipo(e.target.value as Tipo)} className={`${fieldClass} min-h-11 flex-1 basis-44 sm:min-h-10`}>
          <option value="animacion">Estilo para copiar</option>
          <option value="regla" disabled={!!archivo}>
            Regla para todos los videos
          </option>
          <option value="guion">Anuncio que vendió bien</option>
        </select>
        <input ref={selector} type="file" accept="video/mp4,video/quicktime,video/webm" className="hidden" onChange={(e) => { elegir(e.target.files?.[0]); e.target.value = ""; }} />
        <Button type="button" variant="secondary" className="min-h-11 sm:min-h-10" disabled={ocupado} onClick={() => selector.current?.click()}>
          Subir video
        </Button>
        <Button type="submit" className="min-h-11 sm:min-h-10" disabled={ocupado || (!texto.trim() && !archivo)}>
          {ocupado ? paso || "Un momento…" : "Enseñar"}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">De un video ajeno copia la forma de dibujar y el ritmo, nunca su marca, sus imágenes ni su voz. Los de Instagram y Facebook se suben como archivo.</p>
    </form>
  );
}

/** Conectar la computadora propia: sus videos los hace Claude ahí, con el plan de la persona, sin gastar créditos. */
function TuComputadora({ computadora, ocupado, conectar, desconectar }: { computadora: ComputadoraVista | null; ocupado: boolean; conectar: (codigo: string) => void; desconectar: () => void }) {
  const [codigo, setCodigo] = useState("");
  const momento = useMomento();
  return (
    <section aria-labelledby="titulo-computadora" className="flex flex-col gap-3">
      <Titulo id="titulo-computadora" texto="Tu computadora" />
      {computadora ? (
        <div className="flex flex-col items-start gap-2 text-sm">
          <Badge tone={computadora.apagada ? "warning" : "success"}>{!computadora.vistoEn ? "Falta confirmar" : computadora.apagada ? "Sin señal" : "Conectada"}</Badge>
          <p>{computadora.vistoEn ? `Preguntó por videos: ${momento(computadora.vistoEn)}` : "Dile a Claude que ya pegaste el código. Te va a mostrar esta cuenta para confirmarla."}</p>
          <p className="text-muted-foreground">Hace los videos que le pidas tú, uno por uno, con tu plan de Claude. Tiene que estar encendida y con Claude abierto.</p>
          <Button type="button" variant="secondary" className="min-h-11 sm:min-h-10" disabled={ocupado} onClick={desconectar}>
            Desconectar
          </Button>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (codigo.trim()) conectar(codigo);
          }}
          className="flex flex-col gap-3"
        >
          <p className="text-sm text-muted-foreground">Tus videos se pueden hacer en tu computadora, con tu plan de Claude, sin gastar créditos. Pídele a Claude el código para conectarla.</p>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex min-w-0 flex-1 basis-52 flex-col gap-1.5">
              <label htmlFor="codigo-computadora" className="text-sm">
                Código de tu computadora
              </label>
              <input id="codigo-computadora" value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="PC-…" autoComplete="off" spellCheck={false} maxLength={80} className={`${fieldClass} min-h-11 w-full max-md:text-base sm:min-h-10`} />
            </div>
            <Button type="submit" variant="secondary" className="min-h-11 sm:min-h-10" disabled={ocupado || !codigo.trim()}>
              Conectar
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

function Topes({ gasto, puedeEscribir, ocupado, guardar }: { gasto: GastoVista; puedeEscribir: boolean; ocupado: boolean; guardar: (mes: number, video: number) => void }) {
  const [mes, setMes] = useState(String(gasto.topeMes));
  const [video, setVideo] = useState(String(gasto.topeVideo));
  const igual = Number(mes) === gasto.topeMes && Number(video) === gasto.topeVideo;
  const campo = (id: string, etiqueta: string, valor: string, poner: (v: string) => void, max: number, paso: string) => (
    <div className="flex flex-1 basis-28 flex-col gap-1.5">
      <label htmlFor={id} className="text-sm">
        {etiqueta}
      </label>
      <input id={id} type="number" inputMode="decimal" min={0} max={max} step={paso} value={valor} disabled={!puedeEscribir} onChange={(e) => poner(e.target.value)} className={`${fieldClass} min-h-11 w-full tabular-nums max-md:text-base sm:min-h-10`} />
    </div>
  );
  return (
    <section aria-labelledby="titulo-topes" className="flex flex-col gap-3">
      <Titulo id="titulo-topes" texto="Cuánto puede gastar en la nube" />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          guardar(Number(mes), Number(video));
        }}
        className="flex flex-wrap items-end gap-3"
      >
        {campo("tope-mes", "Al mes (US$)", mes, setMes, 2000, "1")}
        {campo("tope-video", "Por video (US$)", video, setVideo, 20, "0.5")}
        {puedeEscribir && (
          <Button type="submit" variant="secondary" className="min-h-11 sm:min-h-10" disabled={ocupado || igual || !mes || !video}>
            Guardar
          </Button>
        )}
      </form>
      <p className="text-sm text-muted-foreground">Al llegar al tope del mes, lo que falta espera en cola.</p>
    </section>
  );
}
