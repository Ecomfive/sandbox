"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/toast";
import { tocaActualizar } from "@/lib/despacho/actualizar-sola";
import { useVistaPanel } from "./vista";

/** Al volver a la app no se pide otra vez si se actualizó hace menos de esto. */
const CADA_MS = 60_000;
/** Fuera del componente: al volver de la ficha de un pedido a la lista no se lee otra vez. */
let ultima = 0;
/** La última vez que el reloj pidió la ruta al sistema, sin leer Monday. */
let ultimaRuta = 0;
/** Cada cuánto se mira si ya toca actualizar. */
const RELOJ_MS = 15_000;
const hora = () => new Date().toLocaleTimeString("es-PA", { timeZone: "America/Panama", hour: "numeric", minute: "2-digit" });

/** Por una dirección y no por una acción del servidor: las acciones van en fila y leer Monday haría esperar a una entrega que se esté guardando. */
async function pedirLectura(): Promise<{ leido: boolean } | { error: string }> {
  const r = await fetch("/repartidor/actualizar", { method: "POST" });
  if (r.status === 401) return { error: "Tu sesión terminó. Vuelve a entrar." };
  if (!r.ok) return { error: "No se pudo actualizar. Vuelve a probar." };
  return (await r.json()) as { leido: boolean } | { error: string };
}

/**
 * «Actualizar» de «Mi ruta» (30 dic 2026, pedido de María José: la app instalada se quedaba con los pedidos de cuando se abrió). Al volver a la app, al
 * recuperar la señal o con el botón, vuelve a pedir la ruta al sistema y lee en Monday el tablero de ese delivery. No hay que cerrarla ni reinstalarla.
 * Desde el 31 dic 2026 también sola mientras está abierta en la pantalla (`tocaActualizar`): la ruta cada minuto y Monday cada cinco. `enPausa`: está
 * llamando o buscando, y la lista no se le mueve. Pedir la ruta trae además la versión nueva de la app si se publicó una.
 */
export function ActualizarRuta({ enPausa = false }: { enPausa?: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const { soloVista } = useVistaPanel();
  const [leyendo, setLeyendo] = useState(false);
  const [desde, setDesde] = useState<string | null>(null);
  const ocupado = useRef(false);

  async function actualizar(pedido: boolean, alAbrir = false) {
    if (ocupado.current || (!pedido && Date.now() - ultima < CADA_MS)) return;
    ocupado.current = true;
    ultima = Date.now();
    setLeyendo(true);
    // Primero lo que el sistema ya tiene, sin esperar a Monday.
    if (!pedido && !alAbrir) router.refresh();
    try {
      const r = soloVista ? { leido: false } : await pedirLectura();
      if ("error" in r) {
        if (pedido) mostrarToast(r.error, "destructive");
      } else setDesde(hora());
      if (pedido || "error" in r || r.leido) router.refresh();
    } catch {
      if (pedido) mostrarToast("Sin señal: no se pudo actualizar.", "destructive");
    } finally {
      ocupado.current = false;
      setLeyendo(false);
    }
  }

  /** El reloj: solo con la app a la vista y con señal. */
  function pasarReloj() {
    if (enPausa || ocupado.current || document.visibilityState !== "visible" || !navigator.onLine) return;
    const toca = tocaActualizar(Date.now(), ultima, ultimaRuta);
    if (toca === "monday") void actualizar(false);
    else if (toca === "sistema") {
      ultimaRuta = Date.now();
      router.refresh();
    }
  }

  const alVolver = useRef(actualizar);
  const reloj = useRef(pasarReloj);
  useEffect(() => {
    alVolver.current = actualizar;
    reloj.current = pasarReloj;
  });

  useEffect(() => {
    // Recién abierta ya trae lo del sistema; con esto se lee además su tablero de Monday.
    const t = setTimeout(() => void alVolver.current(false, true), 800);
    const volver = () => {
      if (document.visibilityState === "visible") void alVolver.current(false);
    };
    document.addEventListener("visibilitychange", volver);
    window.addEventListener("pageshow", volver);
    window.addEventListener("online", volver);
    const cada = setInterval(() => reloj.current(), RELOJ_MS);
    return () => {
      clearTimeout(t);
      clearInterval(cada);
      document.removeEventListener("visibilitychange", volver);
      window.removeEventListener("pageshow", volver);
      window.removeEventListener("online", volver);
    };
  }, []);

  return (
    <button type="button" onClick={() => void actualizar(true)} disabled={leyendo} aria-live="polite" className="flex min-h-9 items-center gap-1.5 rounded-full bg-white px-3 text-xs whitespace-nowrap font-semibold text-[#5b2386] disabled:opacity-80">
      <svg className={leyendo ? "motion-safe:animate-spin" : ""} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M20 11a8 8 0 0 0-14.5-4L3 9.5M3 4v5.5h5.5" />
        <path d="M4 13a8 8 0 0 0 14.5 4l2.5-2.5M21 20v-5.5h-5.5" />
      </svg>
      {leyendo ? "Actualizando…" : desde ? `Actualizar · ${desde}` : "Actualizar"}
    </button>
  );
}
