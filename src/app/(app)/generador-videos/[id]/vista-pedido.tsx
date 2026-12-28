"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ProgresoEstimado } from "@/components/ui/progreso-estimado";
import type { EstadoVideo, Frase } from "@/lib/videos/videos";
import type { Averiguado } from "@/lib/videos/ideas";
import { proponerIdeas } from "../actions";
import type { EstiloVista, GastoVista } from "../datos";
import { Ideas } from "./ideas";
import { Videos } from "./videos";

export interface VideoVista {
  id: string;
  orden: number;
  gancho: string;
  angulo: string;
  guion: string[];
  estilo: string;
  elegido: boolean;
  estado: EstadoVideo;
  paso: string | null;
  error: string | null;
  correccion: string | null;
  dice: Frase[];
  segundos: number | null;
  ruta: string | null;
  video: string | null;
  portada: string | null;
  descarga: string | null;
  corregible: boolean;
}
export interface PedidoVista {
  id: string;
  nombre: string;
  cantidad: number;
  estado: "pensando" | "ideas" | "en_marcha" | "error";
  error: string | null;
  deSeleccion: boolean;
  /** Lo hace la computadora de quien lo pidió, con su plan, y no la nube. */
  local: boolean;
  /** Quien mira puede pedirle cambios (en los de una computadora, solo su dueño). */
  mio: boolean;
  dueno: string | null;
  /** Qué es el producto, según lo que se averiguó antes de escribir las ideas. */
  averiguado: Averiguado | null;
}

/** Decide qué se ve: pensando, las ideas o los videos. Mientras algo está en marcha, la página se pone al día sola. */
export function VistaPedido({ pedido, videos, estilos, gasto, aviso, puedeEscribir }: { pedido: PedidoVista; videos: VideoVista[]; estilos: EstiloVista[]; gasto: GastoVista; aviso: string | null; puedeEscribir: boolean }) {
  const router = useRouter();
  const [verIdeas, setVerIdeas] = useState(false);
  const enMarcha = videos.some((v) => v.estado === "en_cola" || v.estado === "haciendose" || (v.estado === "idea" && !!v.paso));

  useEffect(() => {
    if (!enMarcha) return;
    const t = setInterval(() => document.visibilityState === "visible" && router.refresh(), 30_000);
    return () => clearInterval(t);
  }, [enMarcha, router]);

  if (!videos.length) return <Pensando pedido={pedido} aviso={pedido.local ? aviso : null} puedeEscribir={puedeEscribir} />;
  const ideas = videos.filter((v) => v.estado === "idea");
  const hechos = videos.filter((v) => v.estado !== "idea");
  if (!hechos.length || (verIdeas && ideas.length))
    return <Ideas pedido={pedido} ideas={ideas} estilos={estilos} gasto={gasto} puedeEscribir={puedeEscribir} volver={hechos.length ? () => setVerIdeas(false) : undefined} alHacer={() => setVerIdeas(false)} />;
  return <Videos pedido={pedido} videos={hechos} estilos={estilos} aviso={videos.some((v) => v.estado === "en_cola") ? aviso : null} puedeEscribir={puedeEscribir} ideasSinHacer={ideas.length} verIdeas={() => setVerIdeas(true)} />;
}

function Pensando({ pedido, aviso, puedeEscribir }: { pedido: PedidoVista; aviso: string | null; puedeEscribir: boolean }) {
  const router = useRouter();
  const [error, setError] = useState(pedido.estado === "error" ? (pedido.error ?? "No salieron las ideas.") : null);
  const [vuelta, setVuelta] = useState(pedido.estado === "error" ? 0 : 1);
  const pedida = useRef(0);

  useEffect(() => {
    if (!vuelta || !puedeEscribir || pedida.current === vuelta) return;
    pedida.current = vuelta;
    proponerIdeas(pedido.id).then(
      (r) => (r.error !== undefined ? setError(r.error) : router.refresh()),
      () => setError("Se cortó la conexión. Vuelve a intentar."),
    );
  }, [vuelta, puedeEscribir, pedido.id, router]);

  // Si las está pidiendo otra ventana, aquí solo se espera.
  useEffect(() => {
    if (error) return;
    const t = setInterval(() => router.refresh(), 10_000);
    return () => clearInterval(t);
  }, [error, router]);

  if (error)
    return (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-border bg-card px-5 py-5">
        <h2 className="text-base font-semibold">No salieron las ideas para {pedido.nombre}</h2>
        <p className="text-sm text-muted-foreground">{error}</p>
        {puedeEscribir && (
          <Button
            type="button"
            className="min-h-11 sm:min-h-10"
            onClick={() => {
              setError(null);
              setVuelta(vuelta + 1);
            }}
          >
            Volver a intentar
          </Button>
        )}
      </div>
    );
  if (pedido.local)
    return (
      <div role="status" className="flex max-w-xl flex-col gap-2">
        <h2 className="text-base font-semibold">
          {pedido.cantidad === 1 ? "La idea" : `Las ${pedido.cantidad} ideas`} para {pedido.nombre} {pedido.cantidad === 1 ? "la escribe" : "las escribe"} {pedido.mio ? "tu computadora" : `la computadora de ${pedido.dueno ?? "quien las pidió"}`}
        </h2>
        <p className="text-sm text-muted-foreground">La computadora pregunta cada cierto tiempo si hay algo nuevo. Puedes cerrar esta página: llega un aviso cuando estén.</p>
        {aviso && <p className="rounded-lg bg-warning-soft px-4 py-3 text-sm text-warning">{aviso}</p>}
      </div>
    );
  return (
    <div className="flex max-w-xl flex-col gap-3">
      <h2 className="text-base font-semibold">
        Pensando {pedido.cantidad === 1 ? "una idea" : `${pedido.cantidad} ideas`} para {pedido.nombre}
      </h2>
      <ProgresoEstimado etiqueta="Avance de las ideas" estimadoMs={90_000} pasos={["Leyendo lo que se sabe del producto", "Buscando ángulos de venta distintos", "Escribiendo los guiones", "Repartiendo las animaciones"]} />
    </div>
  );
}
