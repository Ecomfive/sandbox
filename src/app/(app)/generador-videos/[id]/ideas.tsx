"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { COSTO_MIN, dolares } from "@/lib/videos/videos";
import { cambiarIdea, hacerVideos, otraIdea } from "../actions";
import type { EstiloVista, GastoVista } from "../datos";
import { ImagenFija } from "../piezas";
import type { PedidoVista, VideoVista } from "./vista-pedido";

const ENLACE = "rounded text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground";

export function Ideas({ pedido, ideas, estilos, gasto, puedeEscribir, volver, alHacer }: { pedido: PedidoVista; ideas: VideoVista[]; estilos: EstiloVista[]; gasto: GastoVista; puedeEscribir: boolean; volver?: () => void; alHacer: () => void }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [haciendo, iniciar] = useTransition();
  // Lo marcado se ve al instante y se guarda detrás; si no se pudo, vuelve a como estaba.
  const [marcas, setMarcas] = useState<Record<string, boolean>>({});
  const [guardando, setGuardando] = useState(0);
  const marcada = (v: VideoVista) => marcas[v.id] ?? v.elegido;
  const n = ideas.filter((v) => marcada(v) && !v.paso).length;
  const puedePedir = puedeEscribir && pedido.mio;
  const disponible = Math.max(0, gasto.topeMes - gasto.gastado - gasto.comprometido);
  const caben = Math.floor(disponible / gasto.topeVideo + 1e-9);

  const marcar = async (v: VideoVista, elegido: boolean) => {
    setMarcas((m) => ({ ...m, [v.id]: elegido }));
    setGuardando((g) => g + 1);
    const r = await cambiarIdea(v.id, { elegido }).catch(() => ({ error: "No se pudo guardar." }));
    setGuardando((g) => g - 1);
    if (r.error !== undefined) {
      setMarcas((m) => ({ ...m, [v.id]: !elegido }));
      mostrarToast(r.error, "destructive");
    }
  };
  const hacer = () =>
    iniciar(async () => {
      const r = await hacerVideos(pedido.id);
      if (r.error !== undefined) return mostrarToast(r.error, "destructive");
      mostrarToast(r.cuantos === 1 ? "El video quedó en cola" : `${r.cuantos} videos quedaron en cola`);
      alHacer();
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-base font-semibold">
          {ideas.length === 1 ? "1 idea" : `${ideas.length} ideas`} para {pedido.nombre}
        </h2>
        {puedePedir && <span className="text-sm text-muted-foreground">Desmarca las que no te gusten o pide otra en su lugar.</span>}
        {volver && (
          <button type="button" onClick={volver} className={`${ENLACE} ml-auto`}>
            Volver a los videos
          </button>
        )}
      </div>

      {pedido.averiguado && (
        <div className="flex max-w-prose flex-col gap-1 text-sm">
          <p>
            <span className="font-medium">Qué es:</span> {pedido.averiguado.queEs}
          </p>
          {pedido.averiguado.contiene && (
            <p>
              <span className="font-medium">Contiene:</span> {pedido.averiguado.contiene}
            </p>
          )}
          {pedido.averiguado.uso && (
            <p>
              <span className="font-medium">Uso:</span> {pedido.averiguado.uso}
            </p>
          )}
          {pedido.averiguado.fuentes.length > 0 && (
            <p className="flex flex-wrap gap-x-3">
              {pedido.averiguado.fuentes.map((f, i) => (
                <a key={f} href={f} target="_blank" rel="noopener noreferrer" className={ENLACE}>
                  {new URL(f).hostname.replace(/^www\./, "")} {i + 1}
                </a>
              ))}
            </p>
          )}
        </div>
      )}

      <ul className="flex flex-col divide-y divide-border rounded-xl border border-border bg-card">
        {ideas.map((v, i) => (
          <Idea key={`${v.id}-${v.gancho}-${v.paso ?? ""}`} v={v} numero={i + 1} marcada={marcada(v)} marcar={(x) => marcar(v, x)} estilos={estilos} puedeEscribir={puedePedir && !haciendo} />
        ))}
      </ul>

      {puedePedir && (
        <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-border bg-card px-4 py-3 shadow-[0_-8px_24px_-14px_rgb(0_0_0/0.35)]">
          <div className="flex min-w-0 flex-1 basis-64 flex-col gap-0.5 tabular-nums">
            <span aria-live="polite">
              <span className="font-semibold">{n === 1 ? "1 video" : `${n} videos`}</span>
              {n > 0 && !pedido.local && ` · entre ${dolares(n * Math.min(COSTO_MIN, gasto.topeVideo))} y ${dolares(n * gasto.topeVideo)}`}
            </span>
            <span className="text-sm text-muted-foreground">
              {pedido.local ? "Los hace tu computadora uno por uno, con tu plan de Claude." : `Si un video llega a ${dolares(gasto.topeVideo)}, se detiene y te avisa.`}
              {!pedido.local && n > caben && ` Quedan ${dolares(disponible)} de este mes: ${caben === 0 ? "no cabe ninguno" : caben === 1 ? "cabe uno seguro" : `caben ${caben} seguros`} y el resto espera en cola.`}
            </span>
          </div>
          <Button type="button" disabled={!n || (!pedido.local && !caben) || haciendo || guardando > 0} onClick={hacer} className="min-h-11 max-sm:w-full sm:min-h-10">
            {haciendo ? "Poniendo en cola…" : n === 1 ? "Hacer este video" : `Hacer estos ${n} videos`}
          </Button>
        </div>
      )}
    </div>
  );
}

function Idea({ v, numero, marcada, marcar, estilos, puedeEscribir }: { v: VideoVista; numero: number; marcada: boolean; marcar: (x: boolean) => void; estilos: EstiloVista[]; puedeEscribir: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [estilo, setEstilo] = useState(v.estilo);
  const [editando, setEditando] = useState<string | null>(null);
  const [guardando, iniciar] = useTransition();
  const [pidiendo, pedir] = useTransition();
  /** Ya se pidió otra a la computadora: hasta que llegue no se toca. */
  const cambiando = !!v.paso;
  const ocupada = guardando || pidiendo || cambiando;
  const muestra = estilos.find((e) => e.clave === estilo)?.muestra;
  const opciones = estilos.filter((e) => e.estado === "aprobado" || e.clave === estilo);

  const guardar = (d: { estilo?: string; guion?: string }, bien?: () => void, mal?: () => void) =>
    iniciar(async () => {
      const r = await cambiarIdea(v.id, d);
      if (r.error !== undefined) {
        mal?.();
        return mostrarToast(r.error, "destructive");
      }
      bien?.();
      router.refresh();
    });
  const otra = () =>
    pedir(async () => {
      const r = await otraIdea(v.id);
      if (r.error !== undefined) return mostrarToast(r.error, "destructive");
      router.refresh();
    });

  return (
    <li aria-busy={ocupada} className="grid grid-cols-[22px_46px_minmax(0,1fr)] items-center gap-x-3.5 gap-y-3 px-4 py-3 md:grid-cols-[22px_46px_minmax(0,1fr)_170px_auto]">
      <label className="grid size-11 -translate-x-3 cursor-pointer place-items-center">
        <input type="checkbox" checked={marcada && !cambiando} disabled={!puedeEscribir || cambiando} onChange={(e) => marcar(e.target.checked)} aria-label={`Hacer la idea ${numero}: ${v.gancho}`} className="size-[18px] accent-[var(--primario)]" />
      </label>
      <span className={`h-[72px] w-[46px] overflow-hidden rounded-md bg-muted transition-opacity motion-reduce:transition-none ${marcada ? "" : "opacity-45"}`}>{muestra && <ImagenFija key={estilo} src={muestra} className="size-full object-cover" />}</span>
      <div className={`flex min-w-0 flex-col gap-0.5 transition-opacity motion-reduce:transition-none ${marcada ? "" : "opacity-60"}`}>
        <span className="text-[15px] leading-snug font-semibold">{v.gancho}</span>
        <span className="text-sm text-muted-foreground">{v.paso ? "Tu computadora la va a cambiar por otra." : v.angulo}</span>
        <details>
          <summary className={`${ENLACE} w-fit cursor-pointer py-1`}>Ver guion</summary>
          {editando === null ? (
            <div className="flex flex-col items-start gap-2 pt-1">
              <ol className="m-0 flex max-w-[62ch] list-none flex-col gap-1 p-0 text-sm">
                {v.guion.map((f, i) => (
                  <li key={i}>{f}</li>
                ))}
              </ol>
              {puedeEscribir && !cambiando && (
                <button type="button" className={`${ENLACE} py-1`} onClick={() => setEditando(v.guion.join("\n"))}>
                  Cambiar el guion
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-2 pt-1">
              <label htmlFor={`guion-${v.id}`} className="text-sm">
                Una frase por línea. La primera es el gancho.
              </label>
              <textarea id={`guion-${v.id}`} rows={11} value={editando} onChange={(e) => setEditando(e.target.value)} className={`${fieldClass} w-full resize-y leading-relaxed max-md:text-base`} />
              <div className="flex gap-2">
                <Button type="button" disabled={ocupada} onClick={() => guardar({ guion: editando }, () => setEditando(null))}>
                  {ocupada ? "Guardando…" : "Guardar guion"}
                </Button>
                <Button type="button" variant="ghost" onClick={() => setEditando(null)}>
                  Cancelar
                </Button>
              </div>
            </div>
          )}
        </details>
      </div>
      <select
        aria-label={`Animación de la idea ${numero}`}
        value={estilo}
        disabled={!puedeEscribir || ocupada}
        onChange={(e) => {
          const nuevo = e.target.value;
          setEstilo(nuevo);
          guardar({ estilo: nuevo }, undefined, () => setEstilo(v.estilo));
        }}
        className={`${fieldClass} min-h-11 w-full max-md:col-start-3 md:min-h-10`}
      >
        {opciones.map((e) => (
          <option key={e.id} value={e.clave}>
            {e.nombre}
          </option>
        ))}
      </select>
      {puedeEscribir && (
        <Button type="button" variant="ghost" disabled={ocupada} onClick={otra} className="min-h-11 justify-self-start whitespace-nowrap max-md:col-start-3 max-md:-ml-2" aria-label={`Pedir otra idea en lugar de la ${numero}`}>
          {cambiando ? "Pedida" : pidiendo ? "Un momento…" : "Pedir otra"}
        </Button>
      )}
    </li>
  );
}
