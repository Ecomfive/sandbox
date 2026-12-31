// Los cálculos pesados de la base esperan turno (28 dic 2026). La base casi siempre está libre (1.2 % de un procesador en 103 días), pero Planificación lanzaba ocho
// cálculos a la vez y Clientes y marketing cuatro: con dos o tres de esas pantallas abiertas, Compras o Inventario esperaban hasta 50 segundos. Aquí pasan pocos a la vez
// en cada instancia del servidor; las lecturas normales no hacen fila.
//
// Lo que se envuelve no puede volver a pedir turno por dentro: se quedaría esperándose a sí mismo.

export const PESADAS_A_LA_VEZ = 2;

export function crearFila(aLaVez: number) {
  let enCurso = 0;
  const espera: (() => void)[] = [];
  return async function enFila<T>(tarea: () => PromiseLike<T>): Promise<T> {
    // El turno se pasa de quien termina a quien espera (sin bajar la cuenta), para que nadie que llega se adelante.
    if (enCurso >= aLaVez) await new Promise<void>((listo) => espera.push(listo));
    else enCurso++;
    try {
      // Se llama aquí, después de esperar, y no desde quien suelta el turno: así corre con la petición de quien la pidió (su sesión y su espacio de trabajo).
      return await tarea();
    } finally {
      const siguiente = espera.shift();
      if (siguiente) siguiente();
      else enCurso--;
    }
  };
}

/** Un cálculo pesado de la base, cuando le toque. */
export const enFila = crearFila(PESADAS_A_LA_VEZ);
