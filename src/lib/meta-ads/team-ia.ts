// Anuncios Meta › Team IA (25 nov 2026, pedido de Alcides): el equipo está probando videos generados con IA y sus anuncios dicen «TEAM IA» en el nombre (de la campaña o del anuncio). Aquí se reconocen, se miden juntos
// y se compara cuánto pesó cada video dentro de su campaña. Más adelante los nombres dirán quién lo hizo (Luis o Jesús, las dos personas del equipo): por ahora todo es «Team IA», pero el creador ya se lee si el nombre lo trae.
// Lógica pura, con prueba.

import { cpa, sinResultados, sumar, type Resultados } from "./metricas";
import type { VideoVista } from "./vistas";

const NO_PALABRA = "(^|[^a-z0-9])";
const FIN = "(?![a-z0-9])";

/** Si algún texto (el nombre de la campaña o del anuncio) dice «TEAM IA» (también «Team-IA», «TEAM_IA» o «TEAMIA»). */
export function esTeamIA(...textos: (string | null | undefined)[]): boolean {
  const patron = new RegExp(`${NO_PALABRA}team[\\s_-]*ia${FIN}`, "i");
  return textos.some((t) => !!t && patron.test(t));
}

/** Las personas que generan los videos con IA: cuando el nombre diga cuál lo hizo, se mide cada una por separado. */
export const CREADORES_TEAM_IA = [
  { nombre: "Luis", patron: new RegExp(`${NO_PALABRA}luis${FIN}`, "i") },
  { nombre: "Jesús", patron: new RegExp(`${NO_PALABRA}jes[uú]s${FIN}`, "i") },
] as const;

/** Quién generó el video según el nombre del anuncio o de la campaña; null si no lo dice o si dice a los dos (no se adivina). */
export function creadorDeTeamIA(...textos: (string | null | undefined)[]): string | null {
  const nombres = CREADORES_TEAM_IA.filter((c) => textos.some((t) => !!t && c.patron.test(t))).map((c) => c.nombre);
  return nombres.length === 1 ? nombres[0] : null;
}

/** Cuánto pesó un anuncio (o un video) dentro de su campaña, y cómo habría quedado la campaña sin él. */
export interface Peso {
  /** Qué parte del gasto de la campaña fue de este anuncio (0 a 100), null si la campaña no gastó. */
  gastoPct: number | null;
  /** Qué parte de las compras de la campaña trajo este anuncio, null si la campaña no tuvo compras. */
  comprasPct: number | null;
  /** El CPA de la campaña con todo. */
  cpaCampana: number | null;
  /** El CPA que tendría la campaña sin este anuncio, null si sin él no quedan compras o gasto. */
  cpaSinEl: number | null;
}

export function pesoEnCampana(anuncio: Resultados, campana: Resultados): Peso {
  const restoGasto = Math.max(0, campana.gasto - anuncio.gasto);
  const restoCompras = Math.max(0, campana.compras - anuncio.compras);
  return {
    gastoPct: campana.gasto > 0 ? Math.min(100, (anuncio.gasto / campana.gasto) * 100) : null,
    comprasPct: campana.compras > 0 ? Math.min(100, (anuncio.compras / campana.compras) * 100) : null,
    cpaCampana: cpa(campana),
    cpaSinEl: restoCompras > 0 && restoGasto > 0 ? restoGasto / restoCompras : null,
  };
}

const suma = (videos: readonly VideoVista[]): Resultados => videos.reduce((s, v) => sumar(s, v.r), sinResultados());

export const esVideoTeamIA = (v: VideoVista): boolean => !!v.teamIA;

export interface ResumenTeamIA {
  videos: number;
  r: Resultados;
  /** Los videos que no son de Team IA, para comparar. */
  videosResto: number;
  rResto: Resultados;
  /** Qué parte de lo gastado en videos fue de Team IA (0 a 100). */
  parteDelGastoPct: number | null;
}

/** Team IA frente al resto de los videos del periodo. */
export function resumirTeamIA(videos: readonly VideoVista[]): ResumenTeamIA {
  const team = videos.filter(esVideoTeamIA);
  const resto = videos.filter((v) => !esVideoTeamIA(v));
  const r = suma(team);
  const rResto = suma(resto);
  const total = r.gasto + rResto.gasto;
  return { videos: team.length, r, videosResto: resto.length, rResto, parteDelGastoPct: total > 0 ? (r.gasto / total) * 100 : null };
}

export interface CampanaDeTeamIA {
  id: string;
  nombre: string;
  /** Videos de Team IA distintos que corren en la campaña. */
  videos: number;
  /** Lo que sacaron los anuncios de Team IA de esa campaña. */
  r: Resultados;
  /** La campaña entera, con los anuncios de Team IA y los demás. */
  campana: Resultados | null;
  peso: Peso | null;
}

/** Las campañas donde corre algún video de Team IA, con cuánto de la campaña son esos anuncios (de más a menos gasto). */
export function campanasDeTeamIA(videos: readonly VideoVista[]): CampanaDeTeamIA[] {
  const mapa = new Map<string, { nombre: string; videos: Set<string>; r: Resultados; campana: Resultados | null }>();
  for (const v of videos) {
    for (const a of v.anunciosDetalle) {
      if (!a.teamIA) continue;
      const g = mapa.get(a.campanaId) ?? { nombre: a.campanaNombre, videos: new Set<string>(), r: sinResultados(), campana: null };
      g.videos.add(v.id);
      g.r = sumar(g.r, a.r);
      g.campana ??= a.campanaR ?? null;
      mapa.set(a.campanaId, g);
    }
  }
  return [...mapa]
    .map(([id, g]) => ({ id, nombre: g.nombre, videos: g.videos.size, r: g.r, campana: g.campana, peso: g.campana ? pesoEnCampana(g.r, g.campana) : null }))
    .sort((a, b) => b.r.gasto - a.r.gasto);
}

export interface GrupoDeCreador {
  /** «Luis», «Jesús» o «Sin asignar». */
  creador: string;
  videos: VideoVista[];
  r: Resultados;
}

export const SIN_CREADOR = "Sin asignar";

/** Los videos de Team IA repartidos por quién los generó (los que el nombre no dice quedan en «Sin asignar»). Vacío si ninguno trae el nombre de su creador. */
export function porCreador(videos: readonly VideoVista[]): GrupoDeCreador[] {
  const team = videos.filter(esVideoTeamIA);
  if (!team.some((v) => v.creadorIA)) return [];
  const orden = [...CREADORES_TEAM_IA.map((c) => c.nombre as string), SIN_CREADOR];
  return orden
    .map((creador) => {
      const lista = team.filter((v) => (v.creadorIA ?? SIN_CREADOR) === creador);
      return { creador, videos: lista, r: suma(lista) };
    })
    .filter((g) => g.videos.length > 0);
}
