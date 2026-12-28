"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ProgresoEstimado } from "@/components/ui/progreso-estimado";
import type { EstadoVideo, Frase } from "@/lib/videos/videos";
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
}

/** Decide qué se ve: pensando, las ideas o los videos. Mientras algo está en marcha, la página se pone al día sola. */
export function VistaPedido({ pedido, videos, estilos, gasto, aviso, puedeEscribir }: { pedido: PedidoVista; videos: VideoVista[]; estilos: EstiloVista[]; gasto: GastoVista; aviso: string | null; puedeEscribir: boolean }) {
  const router = useRouter();
  const [verIdeas, setVerIdeas] = useState(false);
  const enMarcha = videos.some((v) => v.estado === "en_cola" || v.estado === "haciendose");

  useEffect(() => {
    if (!enMarcha) return;
    const t = setInterval(() => document.visibilityState === "visible" && router.refresh(), 30_000);
    return () => clearInterval(t);
  }, [enMarcha, router]);

  if (!videos.length) return <Pensando pedido={pedido} puedeEscribir={puedeEscribir} />;
  const ideas = videos.filter((v) => v.estado === "idea");
  const hechos = videos.filter((v) => v.estado !== "idea");
  if (!hechos.length || (verIdeas && ideas.length))
    return <Ideas pedido={pedido} ideas={ideas} estilos={estilos} gasto={gasto} puedeEscribir={puedeEscribir} volver={hechos.length ? () => setVerIdeas(false) : undefined} alHacer={() => setVerIdeas(false)} />;
  return <Videos pedido={pedido} videos={hechos} estilos={estilos} aviso={videos.some((v) => v.estado === "en_cola") ? aviso : null} puedeEscribir={puedeEscribir} ideasSinHacer={ideas.length} verIdeas={() => setVerIdeas(true)} />;
}

function Pensando({ pedido, puedeEscribir }: { pedido: PedidoVista; puedeEscribir: boolean }) {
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
  return (
    <div className="flex max-w-xl flex-col gap-3">
      <h2 className="text-base font-semibold">
        Pensando {pedido.cantidad === 1 ? "una idea" : `${pedido.cantidad} ideas`} para {pedido.nombre}
      </h2>
      <ProgresoEstimado etiqueta="Avance de las ideas" estimadoMs={90_000} pasos={["Leyendo lo que se sabe del producto", "Buscando ángulos de venta distintos", "Escribiendo los guiones", "Repartiendo las animaciones"]} />
    </div>
  );
}
