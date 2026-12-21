import { compilarFlujos } from "./flujos-icomfly";

// La memoria de los textos de los flujos de cada tienda, compartida entre las copias del servidor (21 dic 2026). Antes cada copia los leía por su cuenta y la primera lectura de cada una
// salía sin clasificar: el mismo mensaje cambiaba de «Escrito en iComfly» a «Equipo o flujo de iComfly» según qué copia contestara. Ahora los textos leídos de iComfly se guardan en la
// base y cualquier copia los toma de ahí. Aquí no hay red ni base: quién lee y quién guarda llega por parámetro (así se prueba).

/** Cada cuánto se vuelven a pedir a iComfly. */
export const VIGENCIA_FLUJOS_MS = 30 * 60_000;
/** Cuánto vale lo guardado en la base mientras llega lo nuevo: mejor un texto de hace unas horas que dejar el mensaje sin clasificar. */
export const VIGENCIA_GUARDADA_MS = 24 * 60 * 60_000;
/** Cada cuánto una copia vuelve a mirar la base, y en cuánto se reintenta una lectura de iComfly que no trajo nada. */
export const REVISAR_BASE_MS = 5 * 60_000;

/** Lo que se guarda en la base de una tienda: los textos y cuándo se leyeron de iComfly. */
export interface FlujosGuardados {
  textos: string[];
  leidos: number;
}

/** `C` es lo que cada petición aporta para leer y guardar (el cliente de la base). */
export interface FuentesDeFlujos<C> {
  /** Lo guardado en la base para esa tienda, si sirve todavía; null si no hay. */
  leerBase: (tiendaId: string, c: C) => Promise<FlujosGuardados | null>;
  guardarBase: (tiendaId: string, datos: FlujosGuardados, c: C) => Promise<void>;
  /** Los textos de los flujos, pedidos a iComfly (lento: muchas llamadas). */
  leerIcomfly: (tiendaId: string, c: C) => Promise<string[]>;
  /** Deja la lectura de iComfly corriendo después de contestar. */
  enSegundoPlano: (tarea: Promise<void>) => void;
  ahora?: () => number;
}

interface EnMemoria {
  vence: number;
  reconocedores: RegExp[];
  cargando: boolean;
}

/** Los reconocedores de los flujos de una tienda; null mientras no se conozca ninguno. Solo la primera vez de todas (nada en la base) sale null. */
export function memoriaDeFlujos<C>(f: FuentesDeFlujos<C>): (tiendaId: string, c: C) => Promise<RegExp[] | null> {
  const ahora = f.ahora ?? Date.now;
  const memoria = new Map<string, EnMemoria>();
  const util = (r: RegExp[] | undefined) => (r?.length ? r : null);

  const pedirAIcomfly = (tiendaId: string, previos: RegExp[], c: C) => {
    memoria.set(tiendaId, { vence: 0, reconocedores: previos, cargando: true });
    const cargar = async () => {
      let textos: string[] = [];
      try {
        textos = await f.leerIcomfly(tiendaId, c);
      } catch {
        // Sin los flujos se queda con lo que hubiera.
      }
      const nuevos = compilarFlujos(textos);
      // Una lectura sin nada no borra lo que ya se sabía ni se guarda en la base.
      memoria.set(tiendaId, { vence: ahora() + (nuevos.length ? VIGENCIA_FLUJOS_MS : REVISAR_BASE_MS), reconocedores: nuevos.length ? nuevos : previos, cargando: false });
      if (nuevos.length) await f.guardarBase(tiendaId, { textos, leidos: ahora() }, c);
    };
    f.enSegundoPlano(cargar());
  };

  return async (tiendaId, c) => {
    const enMemoria = memoria.get(tiendaId);
    if (enMemoria && (enMemoria.cargando || enMemoria.vence > ahora())) return util(enMemoria.reconocedores);

    const guardados = await f.leerBase(tiendaId, c).catch(() => null);
    const deLaBase = guardados ? compilarFlujos(guardados.textos) : [];
    const sirven = deLaBase.length ? deLaBase : (enMemoria?.reconocedores ?? []);
    if (guardados && deLaBase.length && ahora() - guardados.leidos < VIGENCIA_FLUJOS_MS) {
      memoria.set(tiendaId, { vence: ahora() + REVISAR_BASE_MS, reconocedores: deLaBase, cargando: false });
      return deLaBase;
    }
    pedirAIcomfly(tiendaId, sirven, c);
    return util(sirven);
  };
}
