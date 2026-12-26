// Rehacer la lista de la página una sola vez, no después de cada acción (26 dic 2026, Pedidos y Confirmación en un día de mucho trabajo acumulado). Cada cambio hecho
// desde la ficha de un pedido llamaba a `router.refresh()`: el servidor volvía a armar toda la lista (~1,2 s en Confirmación, ~1,7 s y ~2,7 MB en Pedidos de Oferfy)
// y la página la volvía a dibujar, detrás de la ficha, que ni se ve. Ahora el cambio solo se anota y la lista se rehace cuando se cierra la ficha o, como tope, a los
// 90 segundos. Lógica pura, con prueba; el gancho de React está en `components/tienda/refresco-lista.tsx`.

export const ESPERA_MAXIMA_MS = 90_000;

export interface RefrescoDiferido {
  /** Anota que la lista quedó vieja; no la rehace todavía. Varias llamadas seguidas cuentan como una. */
  marcar(): void;
  /** Rehace la lista ya si había algo anotado. Dice si lo hizo. */
  liberar(): boolean;
  /** Olvida lo anotado y el plazo, sin rehacer nada (la pantalla se está yendo). */
  cancelar(): void;
  readonly pendiente: boolean;
}

interface Reloj {
  poner: (f: () => void, ms: number) => unknown;
  quitar: (t: unknown) => void;
}

const relojReal: Reloj = { poner: (f, ms) => setTimeout(f, ms), quitar: (t) => clearTimeout(t as ReturnType<typeof setTimeout>) };

export function crearRefrescoDiferido(refrescar: () => void, esperaMs = ESPERA_MAXIMA_MS, reloj: Reloj = relojReal): RefrescoDiferido {
  let pendiente = false;
  let plazo: unknown = null;
  const soltarPlazo = () => {
    if (plazo !== null) reloj.quitar(plazo);
    plazo = null;
  };
  const liberar = () => {
    soltarPlazo();
    if (!pendiente) return false;
    pendiente = false;
    refrescar();
    return true;
  };
  return {
    marcar() {
      if (pendiente) return;
      pendiente = true;
      plazo = reloj.poner(() => void liberar(), esperaMs);
    },
    liberar,
    cancelar() {
      soltarPlazo();
      pendiente = false;
    },
    get pendiente() {
      return pendiente;
    },
  };
}
