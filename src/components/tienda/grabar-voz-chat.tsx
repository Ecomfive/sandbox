"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { anilloFoco } from "@/components/ui/field";
import { Ventana } from "@/components/ui/ventana";
import {
  aMono,
  FRECUENCIA_VOZ,
  MAX_SEGUNDOS_VOZ,
  pcmAMp3,
} from "@/lib/whatsapp/voz";

type Fase = "pidiendo" | "grabando" | "preparando" | "error";

const TIPOS_GRABABLES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
];

const reloj = (s: number) =>
  `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const sinSuscripcion = () => () => {};
const puedeGrabarAhora = () =>
  typeof MediaRecorder !== "undefined" &&
  !!navigator.mediaDevices?.getUserMedia;

/** Convierte la grabación del navegador (WebM/MP4/OGG) a MP3 mono para WhatsApp. */
async function grabacionAMp3(grabacion: Blob): Promise<File> {
  const contexto = new AudioContext({ sampleRate: FRECUENCIA_VOZ });
  try {
    const audio = await contexto.decodeAudioData(await grabacion.arrayBuffer());
    const canales = Array.from(
      { length: audio.numberOfChannels },
      (_, i) => audio.getChannelData(i),
    );
    const mp3 = await pcmAMp3(aMono(canales), audio.sampleRate);
    const ahora = new Date();
    const marca = `${ahora.getFullYear()}${String(ahora.getMonth() + 1).padStart(2, "0")}${String(ahora.getDate()).padStart(2, "0")}-${String(ahora.getHours()).padStart(2, "0")}${String(ahora.getMinutes()).padStart(2, "0")}`;
    return new File([new Uint8Array(mp3)], `nota-de-voz-${marca}.mp3`, {
      type: "audio/mpeg",
    });
  } finally {
    void contexto.close();
  }
}

/**
 * Botón de micrófono para grabar notas de voz en el chat de tienda.
 * Al detener, convierte el audio a MP3 y lo pasa a `alGrabado` para escucharlo antes de enviar.
 */
export function GrabarVozChat({
  deshabilitado,
  motivoDeshabilitado,
  alGrabado,
}: {
  deshabilitado: boolean;
  motivoDeshabilitado?: string;
  alGrabado: (archivo: File) => void;
}) {
  const disponible = useSyncExternalStore(
    sinSuscripcion,
    puedeGrabarAhora,
    () => false,
  );
  const [fase, setFase] = useState<Fase | null>(null);
  const [segundos, setSegundos] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const flujo = useRef<MediaStream | null>(null);
  const grabadora = useRef<MediaRecorder | null>(null);
  const trozos = useRef<Blob[]>([]);
  const cronometro = useRef<ReturnType<typeof setInterval> | null>(null);

  const soltar = useCallback(() => {
    if (cronometro.current) clearInterval(cronometro.current);
    cronometro.current = null;
    flujo.current?.getTracks().forEach((t) => t.stop());
    flujo.current = null;
  }, []);

  const cancelar = useCallback(() => {
    const g = grabadora.current;
    grabadora.current = null;
    if (g && g.state !== "inactive") {
      g.onstop = null;
      g.ondataavailable = null;
      g.stop();
    }
    soltar();
    trozos.current = [];
    setFase(null);
    setError(null);
  }, [soltar]);

  useEffect(() => cancelar, [cancelar]);

  const detener = useCallback(() => {
    const g = grabadora.current;
    if (!g || g.state === "inactive") return;
    g.onstop = async () => {
      const tipo = g.mimeType || "audio/webm";
      const grabado = new Blob(trozos.current, { type: tipo });
      grabadora.current = null;
      soltar();
      trozos.current = [];
      setFase("preparando");
      try {
        alGrabado(await grabacionAMp3(grabado));
        setFase(null);
      } catch {
        setError("No se pudo preparar el audio. Inténtalo de nuevo.");
        setFase("error");
      }
    };
    g.stop();
  }, [alGrabado, soltar]);

  async function iniciar() {
    setError(null);
    setSegundos(0);
    setFase("pidiendo");
    let micro: MediaStream;
    try {
      micro = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    } catch {
      setError(
        "El navegador no dejó usar el micrófono. Permítelo en la barra de direcciones y vuelve a intentarlo.",
      );
      setFase("error");
      return;
    }
    flujo.current = micro;
    trozos.current = [];
    const tipo = TIPOS_GRABABLES.find((t) => MediaRecorder.isTypeSupported(t));
    let g: MediaRecorder;
    try {
      g = new MediaRecorder(micro, tipo ? { mimeType: tipo } : undefined);
    } catch {
      soltar();
      setError("Este navegador no puede grabar audio.");
      setFase("error");
      return;
    }
    g.ondataavailable = (e) => {
      if (e.data.size > 0) trozos.current.push(e.data);
    };
    grabadora.current = g;
    g.start(250);
    const inicio = Date.now();
    cronometro.current = setInterval(
      () => setSegundos(Math.floor((Date.now() - inicio) / 1000)),
      250,
    );
    setFase("grabando");
  }

  useEffect(() => {
    if (fase === "grabando" && segundos >= MAX_SEGUNDOS_VOZ) detener();
  }, [fase, segundos, detener]);

  if (!disponible) return null;

  return (
    <>
      <button
        type="button"
        disabled={deshabilitado || fase !== null}
        onClick={() => void iniciar()}
        aria-label="Grabar nota de voz"
        title={motivoDeshabilitado ?? "Grabar nota de voz"}
        className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40 ${anilloFoco}`}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
        </svg>
      </button>
      {fase && (
        <Ventana
          abierto
          alCerrar={fase === "preparando" ? () => undefined : cancelar}
          titulo="Grabar nota de voz"
          ancho="sm"
        >
          <div className="flex flex-col items-center gap-4 p-6 text-center">
            {fase === "pidiendo" && (
              <p className="m-0 text-sm text-muted-foreground">
                Esperando el permiso del micrófono…
              </p>
            )}
            {fase === "grabando" && (
              <>
                <div className="flex items-center gap-3" role="status" aria-live="off">
                  <span
                    aria-hidden="true"
                    className="h-3 w-3 rounded-full bg-destructive motion-safe:animate-pulse"
                  />
                  <span className="text-3xl font-semibold text-foreground tabular-nums">
                    {reloj(segundos)}
                  </span>
                </div>
                <p className="m-0 text-sm text-muted-foreground">
                  Grabando. Al pulsar «Detener» podrás escucharlo antes de enviarlo.
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={cancelar}
                    className={`inline-flex min-h-10 items-center rounded-lg border border-border bg-card px-4 text-sm font-medium hover:bg-muted ${anilloFoco}`}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={detener}
                    data-enfocar
                    className={`inline-flex min-h-10 items-center rounded-lg bg-foreground px-4 text-sm font-semibold text-background hover:opacity-90 ${anilloFoco}`}
                  >
                    Detener
                  </button>
                </div>
              </>
            )}
            {fase === "preparando" && (
              <p className="m-0 text-sm text-muted-foreground">
                Preparando el audio…
              </p>
            )}
            {fase === "error" && (
              <>
                <p
                  role="alert"
                  className="m-0 rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive"
                >
                  {error}
                </p>
                <button
                  type="button"
                  onClick={cancelar}
                  className={`inline-flex min-h-10 items-center rounded-lg border border-border bg-card px-4 text-sm font-medium hover:bg-muted ${anilloFoco}`}
                >
                  Cerrar
                </button>
              </>
            )}
          </div>
        </Ventana>
      )}
    </>
  );
}
