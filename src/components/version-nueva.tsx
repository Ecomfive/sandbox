"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { anilloFoco } from "@/components/ui/field";
import { conPausaAlVolver } from "@/lib/consulta-con-pausa";
import { CADA_VERSION_MS, QUIETO_MS, hayVersionNueva, recargarSola, sePierdeAlgo, type Situacion } from "@/lib/version-nueva";

const CLAVE = "version-recargada-v1";

/** Sin almacenamiento no se puede saber si ya se recargó: entonces no se recarga sola, solo avisa. */
function yaRecargada(publicada: string): string | null {
  try {
    return sessionStorage.getItem(CLAVE);
  } catch {
    return publicada;
  }
}
function anotarRecarga(publicada: string): boolean {
  try {
    sessionStorage.setItem(CLAVE, publicada);
    return true;
  } catch {
    return false;
  }
}

const esCampo = (n: EventTarget | null): n is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement =>
  n instanceof HTMLInputElement || n instanceof HTMLTextAreaElement || n instanceof HTMLSelectElement;

function conAlgoEscrito(n: Element): boolean {
  if (!n.isConnected) return false;
  if (n instanceof HTMLInputElement && (n.type === "checkbox" || n.type === "radio")) return n.checked;
  return !!(esCampo(n) ? n.value : n.textContent)?.trim();
}

const ventanaAbierta = () => [...document.querySelectorAll('dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]')].some((n) => n.getClientRects().length > 0);

/** Pregunta a la propia pantalla: las que no quieren que se cierre (cola del chat, lectura de Dropi, editor de landings) ya escuchan `beforeunload`. */
const pideConfirmar = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

/**
 * Pone al día una pestaña abierta cuando se publica una versión nueva (31 dic 2026, pedido de Hernán). Pregunta cada 3 minutos y al volver a la pestaña; si hay otra versión,
 * recarga sola al cambiar de pantalla o al volver después de 10 minutos, y solo si no se pierde nada (`recargarSola`). Si no, queda el aviso con su botón.
 * `version` es la de la primera carga: al navegar puede llegar la del servidor nuevo, y el código de la pestaña sigue siendo el viejo.
 */
export function VersionNueva({ version }: { version: string | null }) {
  const [cargada] = useState(version);
  const [publicada, setPublicada] = useState<string | null>(null);
  const [cerrada, setCerrada] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const ruta = usePathname();
  const ultima = useRef<string | null>(null);
  const uso = useRef({ enCurso: 0, finUltimo: Number.NEGATIVE_INFINITY, toco: false, campos: new Set<Element>() });

  const situacion = (momento: Situacion["momento"], ausenciaMs: number): Situacion => {
    const u = uso.current;
    for (const n of u.campos) if (!n.isConnected) u.campos.delete(n);
    return {
      cargada,
      publicada: ultima.current,
      yaRecargada: ultima.current ? yaRecargada(ultima.current) : null,
      momento,
      ausenciaMs,
      guardando: u.enCurso > 0,
      desdeUltimoGuardadoMs: Date.now() - u.finUltimo,
      toco: u.toco,
      quedaEscrito: [...u.campos].some(conAlgoEscrito),
      ventanaAbierta: ventanaAbierta(),
      pideConfirmar: pideConfirmar(),
    };
  };
  const intentar = (momento: Situacion["momento"], ausenciaMs = 0) => {
    // Lo barato primero: casi siempre no hay versión nueva.
    if (!hayVersionNueva(cargada, ultima.current)) return;
    if (recargarSola(situacion(momento, ausenciaMs)) && anotarRecarga(ultima.current!)) window.location.reload();
  };
  const intentarAhora = useRef(intentar);
  useEffect(() => {
    intentarAhora.current = intentar;
  });

  // Qué está pasando en la pestaña: lo que se manda al servidor y lo que la persona toca.
  useEffect(() => {
    if (!cargada) return;
    const u = uso.current;
    const original = window.fetch;
    const contado: typeof fetch = async (entrada, opciones) => {
      const metodo = (opciones?.method ?? (entrada instanceof Request ? entrada.method : "GET")).toUpperCase();
      if (metodo === "GET" || metodo === "HEAD") return original(entrada, opciones);
      u.enCurso++;
      try {
        return await original(entrada, opciones);
      } finally {
        u.enCurso--;
        u.finUltimo = Date.now();
      }
    };
    window.fetch = contado;
    const tocar = (e: Event) => {
      const n = e.target;
      if (e.type === "pointerdown" && !(n instanceof HTMLCanvasElement)) return; // una firma se dibuja, no se escribe
      u.toco = true;
      if (n instanceof Element && e.type !== "drop") u.campos.add(n);
    };
    const eventos = ["input", "change", "drop", "pointerdown"] as const;
    for (const e of eventos) window.addEventListener(e, tocar, { capture: true, passive: true });
    return () => {
      if (window.fetch === contado) window.fetch = original;
      for (const e of eventos) window.removeEventListener(e, tocar, { capture: true });
    };
  }, [cargada]);

  // Preguntar qué versión está publicada.
  useEffect(() => {
    if (!cargada) return;
    let vivo = true;
    let escondidaDesde: number | null = document.visibilityState === "visible" ? null : Date.now();
    const preguntar = async (ausenciaMs: number) => {
      const r = await fetch("/api/version", { cache: "no-store" }).catch(() => null);
      const datos = r?.ok ? ((await r.json().catch(() => null)) as { version?: unknown } | null) : null;
      if (!vivo || typeof datos?.version !== "string") return;
      ultima.current = datos.version;
      setPublicada(datos.version);
      if (ausenciaMs > 0) intentarAhora.current("volver", ausenciaMs);
    };
    let ausencia = 0;
    const pausa = conPausaAlVolver(() => {
      const a = ausencia;
      ausencia = 0;
      void preguntar(a);
    });
    const alCambiar = () => {
      if (document.visibilityState !== "visible") {
        escondidaDesde = Date.now();
        return;
      }
      ausencia = escondidaDesde === null ? 0 : Date.now() - escondidaDesde;
      escondidaDesde = null;
      pausa.alVolver();
    };
    const id = setInterval(pausa.ahora, CADA_VERSION_MS);
    document.addEventListener("visibilitychange", alCambiar);
    return () => {
      vivo = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", alCambiar);
    };
  }, [cargada]);

  // Cambio de pantalla: lo de la anterior ya no está. Si justo se estaba guardando algo, se mira una vez más.
  const rutaAnterior = useRef(ruta);
  useEffect(() => {
    if (rutaAnterior.current === ruta) return;
    rutaAnterior.current = ruta;
    uso.current.toco = false;
    intentarAhora.current("cambio-de-pantalla");
    const t = setTimeout(() => intentarAhora.current("cambio-de-pantalla"), QUIETO_MS + 100);
    return () => clearTimeout(t);
  }, [ruta]);

  if (!hayVersionNueva(cargada, publicada) || cerrada === publicada) return null;
  const actualizar = () => {
    if (!confirmar && sePierdeAlgo(situacion("cambio-de-pantalla", 0))) return setConfirmar(true);
    window.location.reload();
  };
  return (
    <div role="status" className="fixed inset-x-0 bottom-16 z-40 mx-auto flex w-fit max-w-[calc(100vw-2rem)] items-center gap-1 rounded-full border border-primario/40 bg-card py-1 pr-1 pl-3 text-[13px] shadow-lg print:hidden">
      <span>{confirmar ? "Lo que no hayas guardado se pierde." : "Hay una versión nueva"}</span>
      <button type="button" onClick={actualizar} className={`shrink-0 cursor-pointer rounded-full px-1.5 py-1 font-medium text-primario hover:bg-primario-suave ${anilloFoco}`}>
        {confirmar ? "Actualizar igual" : "Actualizar"}
      </button>
      <button
        type="button"
        onClick={() => {
          setCerrada(publicada);
          setConfirmar(false);
        }}
        className={`shrink-0 cursor-pointer rounded-full px-1.5 py-1 text-muted-foreground hover:bg-muted ${anilloFoco}`}
      >
        Después
      </button>
    </div>
  );
}
