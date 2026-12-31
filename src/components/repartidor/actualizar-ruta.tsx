"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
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

/**
 * Por una dirección y no por una acción del servidor: las acciones van en fila y leer Monday haría esperar a una entrega que se esté guardando. Dice si hay
 * que volver a pedir la ruta: se leyó Monday, o no se pudo (con la sesión terminada, eso lleva a entrar otra vez).
 */
async function leerMonday(): Promise<boolean> {
  const r = await fetch("/repartidor/actualizar", { method: "POST" });
  if (!r.ok) return true;
  const d = (await r.json()) as { leido: boolean } | { error: string };
  return "error" in d || d.leido;
}

/**
 * «Mi ruta» se actualiza sola (30 dic 2026, pedido de María José: la app instalada se quedaba con los pedidos de cuando se abrió). Al volver a la app o al
 * recuperar la señal, vuelve a pedir la ruta al sistema y lee en Monday el tablero de ese delivery. No hay que cerrarla ni reinstalarla.
 * Desde el 31 dic 2026 también mientras está abierta en la pantalla (`tocaActualizar`): la ruta cada minuto y Monday cada cinco. `enPausa`: está
 * llamando o buscando, y la lista no se le mueve. Pedir la ruta trae además la versión nueva de la app si se publicó una.
 * No dibuja nada: el botón «Actualizar» se quitó ese mismo día (Hernán).
 */
export function ActualizarRuta({ enPausa = false }: { enPausa?: boolean }) {
  const router = useRouter();
  const { soloVista } = useVistaPanel();
  const ocupado = useRef(false);

  async function actualizar(alAbrir = false) {
    if (ocupado.current || Date.now() - ultima < CADA_MS) return;
    ocupado.current = true;
    ultima = Date.now();
    // Primero lo que el sistema ya tiene, sin esperar a Monday.
    if (!alAbrir) router.refresh();
    try {
      if (!soloVista && (await leerMonday())) router.refresh();
    } catch {
      // Sin señal: se vuelve a intentar al recuperarla.
    } finally {
      ocupado.current = false;
    }
  }

  /** El reloj: solo con la app a la vista y con señal. */
  function pasarReloj() {
    if (enPausa || ocupado.current || document.visibilityState !== "visible" || !navigator.onLine) return;
    const toca = tocaActualizar(Date.now(), ultima, ultimaRuta);
    if (toca === "monday") void actualizar();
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
    const t = setTimeout(() => void alVolver.current(true), 800);
    const volver = () => {
      if (document.visibilityState === "visible") void alVolver.current();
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

  return null;
}
