"use client";

import { useEffect } from "react";
import { registrarActividad } from "@/lib/presencia-actions";
import { conPausaAlVolver } from "@/lib/consulta-con-pausa";
import { desfaseConServidor, esperaAlProximoLatido, punteroSeMovio, segundosSinUso } from "@/lib/rendimiento/latido";

/** Sin tocar el mouse ni el teclado más de esto, el minuto no cuenta como trabajado (Equipo › Rendimiento). */
const SIN_USO_MS = 5 * 60_000;
/** Si un aviso falla (la red se cortó un instante), se repite una vez a los 8 s: si no, ese minuto trabajado se perdía. */
const REINTENTO_MS = 8_000;
export const EVENTOS_USO = ["pointerdown", "pointermove", "keydown", "wheel", "scroll", "touchstart"] as const;

/**
 * Manda un "estoy aquí" cada minuto mientras la pestaña está visible y usable (montado una sola vez, en el
 * layout de toda la app con sesión). No manda nada con la pestaña en segundo plano ni minimizada: así, si
 * alguien la deja abierta sin usarla, `EstadoPresencia` la deja de ver "Activo" a los pocos segundos.
 * Con el aviso van la página en que está, si se está usando (mouse o teclado en los últimos 5 minutos) y cuántos segundos hace del último uso: con eso
 * Equipo › Rendimiento arma la jornada de cada persona. Sin interfaz: es puro efecto secundario.
 *
 * Precisión (21 dic 2026, auditoría de Rendimiento y Jornada): los avisos se alinean al segundo 30 del minuto **del servidor** (`esperaAlProximoLatido`), para que un
 * retraso de la red no pase un minuto trabajado al vecino; el movimiento del mouse solo cuenta si el puntero de verdad cambió de lugar (`punteroSeMovio`); y una página
 * recién abierta no cuenta como uso hasta que la persona la toque (antes regalaba 5 minutos en cada recarga).
 */
export function LatidoPresencia() {
  useEffect(() => {
    // 0 = todavía no se ha usado esta página: no cuenta como trabajo hasta el primer mouse, tecla o toque.
    let ultimoUso = 0;
    let puntero: { x: number; y: number } | null = null;
    let desfase = 0; // cuánto va el reloj del servidor por delante del de esta computadora
    let reloj: ReturnType<typeof setTimeout> | undefined;
    let activo = true;

    const usar = (e: Event) => {
      if (e.type === "pointermove") {
        const p = e as PointerEvent;
        const ahora = { x: p.screenX, y: p.screenY };
        const movio = punteroSeMovio(puntero, ahora);
        puntero = ahora;
        if (!movio) return;
      }
      ultimoUso = Date.now();
    };

    async function enviar(intento = 0) {
      if (document.visibilityState !== "visible") return;
      const antes = Date.now();
      const trabajando = ultimoUso > 0 && antes - ultimoUso < SIN_USO_MS;
      try {
        const servidor = await registrarActividad(window.location.pathname, trabajando, segundosSinUso(ultimoUso, antes), new URLSearchParams(window.location.search).get("tienda"));
        if (typeof servidor === "number") desfase = desfaseConServidor(servidor, antes, Date.now());
      } catch {
        if (intento === 0 && activo) setTimeout(() => void enviar(1), REINTENTO_MS);
      }
    }
    function programar() {
      reloj = setTimeout(() => {
        void enviar();
        if (activo) programar();
      }, esperaAlProximoLatido(Date.now() + desfase));
    }
    // Al volver a la pestaña solo si el último aviso fue hace 20 s o más (no uno por cada ida y vuelta).
    const pausa = conPausaAlVolver(() => void enviar());
    pausa.ahora();
    programar();
    document.addEventListener("visibilitychange", pausa.alVolver);
    for (const e of EVENTOS_USO) window.addEventListener(e, usar, { passive: true, capture: true });
    return () => {
      activo = false;
      clearTimeout(reloj);
      document.removeEventListener("visibilitychange", pausa.alVolver);
      for (const e of EVENTOS_USO) window.removeEventListener(e, usar, { capture: true });
    };
  }, []);

  return null;
}
