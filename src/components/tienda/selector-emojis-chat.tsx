"use client";

import { useEffect, useRef, useState } from "react";
import { anilloFoco } from "@/components/ui/field";
import { GRUPOS_EMOJIS } from "@/lib/whatsapp/emojis";

/**
 * Selector de emojis por categorías para el chat de tienda, reutilizando `GRUPOS_EMOJIS`.
 * Se abre sobre la barra de escritura y se cierra con Escape o al hacer clic fuera.
 */
export function SelectorEmojisChat({
  deshabilitado,
  alEmoji,
}: {
  deshabilitado: boolean;
  alEmoji: (emoji: string) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [grupoId, setGrupoId] = useState(GRUPOS_EMOJIS[0].id);
  const raiz = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setAbierto(false);
      boton.current?.focus();
    };
    const alPulsar = (e: PointerEvent) => {
      if (raiz.current && !raiz.current.contains(e.target as Node)) {
        setAbierto(false);
      }
    };
    document.addEventListener("keydown", alTeclear);
    document.addEventListener("pointerdown", alPulsar);
    return () => {
      document.removeEventListener("keydown", alTeclear);
      document.removeEventListener("pointerdown", alPulsar);
    };
  }, [abierto]);

  const grupo = GRUPOS_EMOJIS.find((g) => g.id === grupoId) ?? GRUPOS_EMOJIS[0];

  return (
    <div ref={raiz} className="relative shrink-0">
      <button
        ref={boton}
        type="button"
        disabled={deshabilitado}
        onClick={() => setAbierto((v) => !v)}
        aria-label="Emojis"
        aria-expanded={abierto}
        title={deshabilitado ? "Fuera de las 24 h: solo puedes mandar una plantilla" : "Emojis"}
        className={`grid h-9 w-9 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40 ${abierto ? "bg-muted text-foreground" : ""} ${anilloFoco}`}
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
          <circle cx="12" cy="12" r="9" />
          <path d="M8.5 14a4.5 4.5 0 0 0 7 0" />
          <path d="M9 9.5h.01M15 9.5h.01" />
        </svg>
      </button>

      {abierto && (
        <div
          role="dialog"
          aria-label="Selector de emojis"
          className="absolute bottom-full left-0 z-30 mb-2 flex h-72 w-72 max-w-[calc(100vw-2rem)] flex-col rounded-xl border border-border bg-card shadow-lg"
        >
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            <p className="m-0 px-1 pb-1.5 text-xs font-semibold text-muted-foreground">
              {grupo.etiqueta}
            </p>
            <div className="grid grid-cols-8 gap-0.5">
              {grupo.emojis.map((emoji, i) => (
                <button
                  key={`${emoji}-${i}`}
                  type="button"
                  onClick={() => alEmoji(emoji)}
                  aria-label={emoji}
                  className={`flex h-8 items-center justify-center rounded-md text-lg leading-none hover:bg-muted ${anilloFoco}`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>
          <div className="flex border-t border-border p-1">
            {GRUPOS_EMOJIS.map((g) => (
              <button
                key={g.id}
                type="button"
                aria-pressed={g.id === grupo.id}
                aria-label={g.etiqueta}
                title={g.etiqueta}
                onClick={() => setGrupoId(g.id)}
                className={`flex h-8 flex-1 items-center justify-center rounded-md text-base transition ${g.id === grupo.id ? "bg-muted opacity-100" : "opacity-65 hover:opacity-100"} ${anilloFoco}`}
              >
                {g.icono}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
