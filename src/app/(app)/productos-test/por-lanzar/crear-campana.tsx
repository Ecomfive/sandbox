"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { anilloFoco, fieldClass, labelClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { TEXTO_MAX, TEXTO_MIN } from "@/lib/productos-test/crear-meta";
import { PRESUPUESTO_DIARIO_TEST, conjuntosTest } from "@/lib/productos-test/por-lanzar";
import { crearCampanaEnPausa } from "./actions";
import type { TestPorLanzar } from "./vista-por-lanzar";

/** Cada llamada trabaja hasta ~4 minutos; con estas alcanza de sobra y nunca queda dando vueltas. */
const MAX_VUELTAS = 5;

/** El pie de «Por lanzar»: el texto del anuncio y el botón que crea la campaña en Meta, en pausa. */
export function CrearCampana({ test, sinCrear }: { test: TestPorLanzar; sinCrear: string | null }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [texto, setTexto] = useState(test.texto);
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState<string | null>(test.meta?.error ?? null);
  const conjuntos = conjuntosTest().length;

  const enlace = (url: string) => (
    <a href={url} target="_blank" rel="noopener noreferrer" className={`font-semibold text-privado underline underline-offset-2 ${anilloFoco}`}>
      Abrir en Ads Manager
    </a>
  );
  const pie = "mt-auto flex flex-col gap-3 border-t border-border px-4 py-3 text-sm";

  if (test.meta?.terminada || test.campanaAMano) {
    return (
      <div className={`${pie} bg-privado/5`}>
        <p className="m-0">
          {test.meta?.terminada ? <b className="text-privado">Campaña creada en pausa. </b> : "Este test ya tiene una campaña puesta a mano. "}
          Revísala y enciéndela en Ads Manager (campaña, conjuntos y anuncios); después pon el test en «Testeando».
        </p>
        <p className="m-0">{enlace(test.meta?.url ?? test.campanaAMano ?? "")}</p>
      </div>
    );
  }

  const seguir = !!test.meta;
  const largo = texto.trim().length;
  const falta = sinCrear ?? (!test.listo && !test.meta?.fija ? `Falta: ${test.requisitos.filter((r) => !r.ok).map((r) => r.texto.toLowerCase()).join(" · ")}` : largo < TEXTO_MIN ? "Escribe el texto del anuncio" : null);

  async function crear() {
    setCreando(true);
    setError(null);
    try {
      for (let i = 0; i < MAX_VUELTAS; i++) {
        const r = await crearCampanaEnPausa(test.id, texto);
        if (!r.ok) {
          setError(r.error);
          return;
        }
        if (r.termino) {
          mostrarToast("Campaña creada en Meta, en pausa.");
          return;
        }
      }
      setError("Meta está tardando. Lo creado quedó guardado y en pausa: pulsa «Continuar» en unos minutos.");
    } catch {
      setError("Se cortó la conexión. Lo creado quedó guardado y en pausa: espera unos minutos y pulsa «Continuar».");
    } finally {
      setCreando(false);
      router.refresh();
    }
  }

  return (
    <div className={`${pie} ${test.listo ? "bg-privado/5" : ""}`}>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>Texto del anuncio</span>
        <textarea value={texto} onChange={(e) => setTexto(e.target.value)} disabled={creando || test.meta?.fija} maxLength={TEXTO_MAX} rows={6} className={`${fieldClass} h-auto py-2`} />
      </label>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 max-w-xl" aria-live="polite">
          {creando
            ? "Creando en Meta, todo en pausa. Tarda varios minutos: deja esta página abierta."
            : (falta ?? `Se crea 1 campaña con ${conjuntos} conjuntos y ${test.videos.length} videos en cada uno (${test.videos.length * conjuntos} anuncios), ${PRESUPUESTO_DIARIO_TEST} USD al día. Todo queda en pausa y no gasta hasta que la enciendas en Ads Manager.`)}
        </p>
        <button
          type="button"
          onClick={crear}
          disabled={creando || !!falta}
          className={`min-h-11 rounded-md border px-4 font-semibold disabled:cursor-not-allowed disabled:border-border disabled:bg-transparent disabled:text-muted-foreground border-privado bg-privado text-white hover:bg-privado/85 ${anilloFoco}`}
        >
          {creando ? "Creando…" : seguir ? "Continuar" : "Crear en Meta (en pausa)"}
        </button>
      </div>
      {error && !creando && <p role="alert" className="m-0 font-semibold text-destructive">{error}</p>}
      {test.meta?.url && <p className="m-0">{enlace(test.meta.url)}</p>}
    </div>
  );
}
