// Banco de videos › los ganchos de lo que se elige para el test (23 dic 2026, pedido de Jhokser). Con los ganchos que venden en el tipo del producto (`recomendarGanchos`) y el gancho de cada video
// (lo anota la revisión con IA), dice cuántos videos elegidos tiene cada gancho y qué conviene ajustar. Lógica pura, con prueba.

import type { RecomendacionDeGanchos } from "./senales-ventas";

export interface VideoConGancho {
  ganchoTipo: string | null;
  elegido: boolean;
  /** Con archivo y apto para el test. */
  apto: boolean;
}

/** Cómo le va a un gancho en el tipo de producto. */
export type ValorDeGancho = "vende" | "no_vende" | "neutro";

/** Cuántos de los ganchos que más venden se miran como «los que venden». */
const TOP_QUE_VENDEN = 3;

export function valorDeGancho(gancho: string | null, r: RecomendacionDeGanchos | null): ValorDeGancho {
  if (!gancho || !r) return "neutro";
  if (r.venden.slice(0, TOP_QUE_VENDEN).some((c) => c.nombre === gancho)) return "vende";
  if (r.evitar.includes(gancho)) return "no_vende";
  return "neutro";
}

export interface ResumenDeGanchos {
  /** Los ganchos de los videos elegidos, de más a menos videos. */
  elegidos: { gancho: string; videos: number }[];
  /** Elegidos con archivo a los que todavía no se les ha anotado el gancho. */
  sinClasificar: number;
  /** Lo que conviene mirar, en frases (hasta 3). */
  consejos: string[];
}

export function resumirGanchos(videos: readonly VideoConGancho[], r: RecomendacionDeGanchos | null): ResumenDeGanchos {
  const elegidos = videos.filter((v) => v.elegido);
  const cuenta = new Map<string, number>();
  for (const v of elegidos) if (v.ganchoTipo) cuenta.set(v.ganchoTipo, (cuenta.get(v.ganchoTipo) ?? 0) + 1);
  const lista = [...cuenta.entries()].map(([gancho, n]) => ({ gancho, videos: n })).sort((a, b) => b.videos - a.videos || a.gancho.localeCompare(b.gancho));
  const sinClasificar = elegidos.filter((v) => !v.ganchoTipo).length;
  const consejos: string[] = [];

  if (r && r.venden.length) {
    const top = r.venden.slice(0, TOP_QUE_VENDEN).map((c) => c.nombre);
    const clasificados = elegidos.filter((v) => v.ganchoTipo);
    if (clasificados.length >= 3 && !clasificados.some((v) => top.includes(v.ganchoTipo!))) {
      consejos.push(`Ninguno de los elegidos usa un gancho de los que más venden en ${r.etiqueta.toLowerCase()} (${top.join(", ")}).`);
    }
    for (const g of top.slice(0, 2)) {
      if (elegidos.some((v) => v.ganchoTipo === g)) continue;
      const disponibles = videos.filter((v) => !v.elegido && v.apto && v.ganchoTipo === g).length;
      if (disponibles > 0) consejos.push(`Hay ${disponibles} ${disponibles === 1 ? "video apto" : "videos aptos"} con el gancho «${g}», que vende en ${r.etiqueta.toLowerCase()}, sin elegir.`);
    }
    const noVenden = elegidos.filter((v) => v.ganchoTipo && r.evitar.includes(v.ganchoTipo)).length;
    if (noVenden > 0) consejos.push(`${noVenden} ${noVenden === 1 ? "elegido usa" : "elegidos usan"} un gancho que no ha funcionado en ${r.etiqueta.toLowerCase()}.`);
  }
  if (lista.length && elegidos.length >= 5 && lista[0].videos / elegidos.length > 0.6) {
    consejos.push(`Más de la mitad de los elegidos usan el mismo gancho, «${lista[0].gancho}»: conviene probar otros.`);
  }
  return { elegidos: lista, sinClasificar, consejos: consejos.slice(0, 3) };
}
