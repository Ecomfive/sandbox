// Los textos de ayuda para un espacio que no es el 1: los mismos, sin las frases que nombran tiendas, personas o lugares del Espacio 1, y sin el historial de cambios (cuenta la
// historia del Espacio 1). Lógica pura, con prueba. Las pantallas los piden con `ayudaDelEspacio()`.
import { nombraAlPrincipal, sinNombresDelPrincipal } from "@/lib/espacios/nombres-principal";
import type { GuiaModulo, Novedad, TerminoGlosario } from "./contenido";
import type { Curso } from "./cursos";

export interface AyudaEspacio {
  guias: GuiaModulo[];
  glosario: TerminoGlosario[];
  novedades: Novedad[];
  cursos: Curso[];
}

const limpiar = (textos: string[]) => textos.map(sinNombresDelPrincipal).filter(Boolean);

export function ayudaSinPrincipal(a: AyudaEspacio): AyudaEspacio {
  return {
    novedades: [],
    guias: a.guias.map((g) => ({
      ...g,
      resumen: sinNombresDelPrincipal(g.resumen),
      secciones: g.secciones
        .filter((s) => !nombraAlPrincipal(s.titulo))
        .map((s) => ({ ...s, pasos: limpiar(s.pasos) }))
        .filter((s) => s.pasos.length > 0),
    })),
    glosario: a.glosario.filter((t) => !nombraAlPrincipal(t.termino)).map((t) => ({ ...t, definicion: sinNombresDelPrincipal(t.definicion) })).filter((t) => t.definicion),
    cursos: a.cursos.map((c) => ({
      ...c,
      descripcion: sinNombresDelPrincipal(c.descripcion),
      lecciones: c.lecciones.map((l) => ({ ...l, parrafos: limpiar(l.parrafos) })).filter((l) => l.parrafos.length > 0 && !nombraAlPrincipal(l.titulo)),
      examen: c.examen.filter((p) => !nombraAlPrincipal([p.pregunta, ...p.opciones].join(" · "))),
    })),
  };
}
