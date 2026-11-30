// Anuncios Meta › lo que el equipo enseña al decidir las sugerencias (30 nov 2026, pedido de Alcides): «Dejar para después» pregunta cuándo volver a verla y «No aplica» pregunta por qué y qué tan importante es (alta: vuelve pronto, en el plazo que
// se elija; media: 15 días; baja: no vuelve). Con esas respuestas el sistema propone el plazo, la importancia y los motivos la próxima vez, y ordena las sugerencias de cada grupo. Cuenta simple y a la vista, sin IA. Lógica pura, con prueba.

import { DIAS_DE_DECISION, PRIORIDADES, type Sugerencia } from "./sugerencias";

export type Importancia = "alta" | "media" | "baja";

export const IMPORTANCIAS: readonly Importancia[] = ["alta", "media", "baja"];
export const NOMBRE_IMPORTANCIA: Record<Importancia, string> = { alta: "Alta", media: "Media", baja: "Baja" };

/** Los plazos de un toque de «Dejar para después» y los de una sugerencia importante marcada «No aplica». */
export const OPCIONES_DESPUES = [1, 2, 3, 7, 14] as const;
export const OPCIONES_ALTA = [2, 3, 7] as const;
/** Cada cuánto vuelve una de importancia alta si nadie ha elegido todavía. */
export const DIAS_ALTA = 3;
export const MAX_DIAS = 90;
/** Cuántas respuestas se guardan por país y cuántas de las últimas cuentan para la importancia y el plazo de un tipo. */
const MAX_APRENDIDOS = 500;
const RECIENTES = 10;
const RECIENTES_DE_PLAZO = 5;
const MAX_MOTIVOS = 6;

/** Una respuesta que alguien dio (solo las que eligió: lo que el sistema decidió solo no enseña nada). */
export interface Aprendido {
  /** El tipo de sugerencia (`anuncio_apagar`, `cpa_alto`, `landing_floja`…). */
  tipo: string;
  clave: string;
  estado: "pospuesta" | "rechazada";
  motivo: string | null;
  importancia: Importancia;
  /** A los cuántos días vuelve; null = no vuelve. */
  dias: number | null;
  en: string;
}

export const claveDeAprendizaje = (paisId: string): string => `aprendizaje_decisiones:${paisId}`;
export const tipoDeClave = (clave: string): string => clave.split(":")[0];
export const esImportancia = (v: unknown): v is Importancia => v === "alta" || v === "media" || v === "baja";
export const diasValidos = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_DIAS;
/** Qué importancia dice el plazo que alguien eligió para volver a verla: hasta 2 días alta, hasta una semana media, más es baja. */
export const importanciaDeDias = (dias: number): Importancia => (dias <= 2 ? "alta" : dias <= 7 ? "media" : "baja");

/** A los cuántos días vuelve una marcada «No aplica»: baja no vuelve, media a los 15 y alta en lo que se elija. */
export function diasDeNoAplica(importancia: Importancia, diasAlta?: number | null): number | null {
  if (importancia === "baja") return null;
  if (importancia === "media") return DIAS_DE_DECISION.rechazada;
  return diasValidos(diasAlta) ? diasAlta : DIAS_ALTA;
}

export function leerAprendizaje(valor: unknown): Aprendido[] {
  const crudo = valor && typeof valor === "object" ? (valor as { respuestas?: unknown }).respuestas : null;
  if (!Array.isArray(crudo)) return [];
  return crudo.filter((x): x is Aprendido => {
    const a = x as Partial<Aprendido> | null;
    return !!a && typeof a.tipo === "string" && typeof a.clave === "string" && (a.estado === "pospuesta" || a.estado === "rechazada") && esImportancia(a.importancia) && (a.dias === null || typeof a.dias === "number");
  });
}

export const agregarRespuesta = (lista: readonly Aprendido[], a: Aprendido): Aprendido[] => [...lista, a].slice(-MAX_APRENDIDOS);

/** Al «Volver a mostrar» se olvida la última respuesta de esa sugerencia (pudo ser un error). */
export function olvidarRespuesta(lista: readonly Aprendido[], clave: string): Aprendido[] {
  const i = lista.map((x) => x.clave).lastIndexOf(clave);
  return i < 0 ? [...lista] : [...lista.slice(0, i), ...lista.slice(i + 1)];
}

export interface MotivoAprendido {
  motivo: string;
  importancia: Importancia;
  dias: number | null;
}

/** Lo que ya se sabe de un tipo de sugerencia. */
export interface LoAprendido {
  importancia: Importancia | null;
  /** El plazo que se suele elegir al dejarla para después. */
  diasDespues: number | null;
  /** Cada cuánto se pide volver a verla cuando es importante. */
  diasAlta: number | null;
  /** Los motivos de «No aplica» más usados, con la importancia que se les suele dar. */
  motivos: MotivoAprendido[];
}

const normalizar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").replace(/[.!]+$/, "").trim();

/** El más repetido; si empatan, el que se dijo más recientemente. */
function masRepetida(lista: readonly Importancia[]): Importancia | null {
  let mejor: Importancia | null = null;
  let veces = 0;
  for (let i = lista.length - 1; i >= 0; i--) {
    const n = lista.filter((x) => x === lista[i]).length;
    if (n > veces) {
      mejor = lista[i];
      veces = n;
    }
  }
  return mejor;
}

/** El del medio de los últimos plazos elegidos (siempre uno que alguien eligió). */
function plazoHabitual(dias: readonly number[]): number | null {
  const ultimos = dias.slice(-RECIENTES_DE_PLAZO).sort((a, b) => a - b);
  return ultimos.length ? ultimos[Math.floor((ultimos.length - 1) / 2)] : null;
}

export function resumenAprendizaje(lista: readonly Aprendido[]): Record<string, LoAprendido> {
  const porTipo = new Map<string, Aprendido[]>();
  for (const a of lista) porTipo.set(a.tipo, [...(porTipo.get(a.tipo) ?? []), a]);
  const salida: Record<string, LoAprendido> = {};
  for (const [tipo, suyas] of porTipo) {
    const porMotivo = new Map<string, Aprendido[]>();
    for (const a of suyas) {
      if (a.estado !== "rechazada" || !a.motivo) continue;
      const k = normalizar(a.motivo);
      porMotivo.set(k, [...(porMotivo.get(k) ?? []), a]);
    }
    const motivos = [...porMotivo.values()]
      .sort((x, y) => y.length - x.length || y[y.length - 1].en.localeCompare(x[x.length - 1].en))
      .slice(0, MAX_MOTIVOS)
      .map((veces) => {
        const importancia = masRepetida(veces.map((a) => a.importancia)) as Importancia;
        const ultima = [...veces].reverse().find((a) => a.importancia === importancia) as Aprendido;
        return { motivo: ultima.motivo as string, importancia, dias: ultima.dias };
      });
    salida[tipo] = {
      importancia: masRepetida(suyas.slice(-RECIENTES).map((a) => a.importancia)),
      diasDespues: plazoHabitual(suyas.flatMap((a) => (a.estado === "pospuesta" && a.dias !== null ? [a.dias] : []))),
      diasAlta: plazoHabitual(suyas.flatMap((a) => (a.estado === "rechazada" && a.importancia === "alta" && a.dias !== null ? [a.dias] : []))),
      motivos,
    };
  }
  return salida;
}

/** Lo que se propone al marcar «No aplica» con un motivo: lo aprendido de ese motivo; si es nuevo, lo del tipo; si no hay nada, importancia media. */
export function propuestaParaMotivo(l: LoAprendido | undefined, motivo: string): { importancia: Importancia; dias: number | null; aprendida: boolean } {
  const k = normalizar(motivo);
  const conocido = k ? l?.motivos.find((m) => normalizar(m.motivo) === k) : undefined;
  if (conocido) return { importancia: conocido.importancia, dias: conocido.dias, aprendida: true };
  const importancia = l?.importancia ?? "media";
  return { importancia, dias: diasDeNoAplica(importancia, l?.diasAlta), aprendida: !!l?.importancia };
}

const RANGO: Record<Importancia, number> = { alta: 0, media: 1, baja: 2 };

/**
 * Dentro de cada grupo («Apagar», «Actuar hoy»…) primero lo que el equipo trata como importante. Solo cambia el orden: nada sube ni baja de grupo ni deja de salir por lo aprendido de su tipo.
 * Lo que todavía no se ha respondido cuenta como importancia media. Sin respuestas, la lista queda como estaba.
 */
export function ordenarPorImportancia(sugerencias: Sugerencia[], resumen: Record<string, LoAprendido>): Sugerencia[] {
  if (!Object.keys(resumen).length) return sugerencias;
  const con = sugerencias.map((s) => {
    const importancia = resumen[tipoDeClave(s.clave)]?.importancia;
    return importancia ? { ...s, importancia } : s;
  });
  return con.sort((a, b) => PRIORIDADES.indexOf(a.prioridad) - PRIORIDADES.indexOf(b.prioridad) || RANGO[a.importancia ?? "media"] - RANGO[b.importancia ?? "media"]);
}
