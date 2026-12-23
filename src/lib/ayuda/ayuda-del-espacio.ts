import { cache } from "react";
import { esEspacioPrincipal } from "@/lib/espacios/listas-servidor";
import { ayudaSinPrincipal, type AyudaEspacio } from "./ayuda-sin-principal";
import { GLOSARIO, GUIAS, NOVEDADES } from "./contenido";
import { CURSOS } from "./cursos";

// La ayuda que se muestra en este espacio (22 dic 2026): en el Espacio 1, toda; en otro, sin lo que nombra al Espacio 1 (`ayudaSinPrincipal`). Toda pantalla que muestre ayuda la
// pide aquí, no a `contenido.ts` ni a `cursos.ts` (lo vigila `guardia-codigo.test.ts`).

const conFiltros = (a: AyudaEspacio) => ({
  ...a,
  /** Lo que puede ver una persona según sus módulos (igual que en `contenido.ts` y `cursos.ts`). */
  guiasPara: (modulos: string[]) => a.guias.filter((g) => modulos.includes(g.modulo)),
  glosarioPara: (modulos: string[]) => a.glosario.filter((t) => !t.modulos || t.modulos.some((m) => modulos.includes(m))),
  novedadesPara: (modulos: string[]) => a.novedades.filter((n) => !n.modulo || modulos.includes(n.modulo)),
  cursosPara: (modulos: string[]) => a.cursos.filter((c) => !c.modulo || modulos.includes(c.modulo)),
});
export type Ayuda = ReturnType<typeof conFiltros>;

const COMPLETA = conFiltros({ guias: GUIAS, glosario: GLOSARIO, novedades: NOVEDADES, cursos: CURSOS });
let limpia: Ayuda | null = null;

/** Los textos de ayuda de este espacio. */
export const ayudaDelEspacio = cache(async (): Promise<Ayuda> => ((await esEspacioPrincipal()) ? COMPLETA : (limpia ??= conFiltros(ayudaSinPrincipal(COMPLETA)))));
