"use client";

import { useState } from "react";
import { anilloFoco } from "@/components/ui/field";
import { DIMENSIONES_VIDEO, EXPLICACION_DIMENSION_VIDEO, gruposDeVideos, type DimensionVideo } from "@/lib/meta-ads/atributos-video";
import { cpa, ctr, dolares, dolaresEnteros, holdRate, hookRate, nivelDeCtr, nivelDeHook } from "@/lib/meta-ads/metricas";
import { campanasDeTeamIA, porCreador, resumirTeamIA, SIN_CREADOR } from "@/lib/meta-ads/team-ia";
import type { VideoVista } from "@/lib/meta-ads/vistas";
import { TarjetaMeta } from "./graficas";
import { entero, Nivel, porcentaje, valorCpa } from "./piezas";
import { SeccionPlegable } from "./plegable";
import { Chip, TablaDeGrupos } from "./vista-que-funciona";

export type OrigenVideo = "todos" | "team_ia" | "otros";

const OPCIONES: { id: OrigenVideo; texto: string }[] = [
  { id: "todos", texto: "Todos los videos" },
  { id: "team_ia", texto: "Team IA" },
  { id: "otros", texto: "Los demás" },
];

/** De dónde son los videos que se ven: todos, solo los generados con IA (Team IA) o el resto. Con cuántos hay de cada uno. */
export function SelectorOrigen({ origen, alCambiar, cuentas }: { origen: OrigenVideo; alCambiar: (o: OrigenVideo) => void; cuentas: Record<OrigenVideo, number> }) {
  return (
    <div role="group" aria-label="De dónde son los videos" className="inline-flex w-fit max-w-full flex-wrap items-center gap-1 rounded-xl border border-border bg-card p-1">
      {OPCIONES.map((o) => {
        const activa = o.id === origen;
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={activa}
            onClick={() => alCambiar(o.id)}
            className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold ${activa ? "bg-foreground text-background" : "text-muted-foreground hover:bg-muted hover:text-foreground"} ${anilloFoco}`}
          >
            {o.texto}
            <span className={`text-xs font-medium tabular-nums ${activa ? "opacity-80" : "text-muted-foreground"}`}>{cuentas[o.id].toLocaleString("es-PA")}</span>
          </button>
        );
      })}
    </div>
  );
}

function Fila({ nombre, videos, r, destacar }: { nombre: string; videos: number; r: VideoVista["r"]; destacar?: boolean }) {
  return (
    <tr className={destacar ? "font-medium" : "text-muted-foreground"}>
      <th scope="row" className="py-1.5 pr-3 text-left text-sm font-medium text-foreground">
        {nombre} <span className="text-xs font-normal text-muted-foreground">· {videos} {videos === 1 ? "video" : "videos"}</span>
      </th>
      <td className="px-2 py-1.5 text-right tabular-nums">{dolaresEnteros(r.gasto)}</td>
      <td className="px-2 py-1.5 text-right tabular-nums">{entero(r.compras)}</td>
      <td className="px-2 py-1.5 text-right tabular-nums">{valorCpa(r)}</td>
      <td className="px-2 py-1.5 text-right">
        <Nivel nivel={nivelDeHook(hookRate(r))}>{porcentaje(hookRate(r), 0)}</Nivel>
      </td>
      <td className="px-2 py-1.5 text-right tabular-nums">{porcentaje(holdRate(r), 0)}</td>
      <td className="py-1.5 pl-2 text-right">
        <Nivel nivel={nivelDeCtr(ctr(r))}>{porcentaje(ctr(r), 2)}</Nivel>
      </td>
    </tr>
  );
}

const ENCABEZADOS = ["Gasto", "Compras", "CPA", "Hook (3 s)", "Pasan 15 s", "CTR"];

/**
 * Anuncios Meta › Videos › Team IA (25 nov 2026, pedido de Alcides): cómo les va a los videos generados con IA que se están probando. Sus cifras frente al resto de los videos, en qué campañas corren y cuánto pesan en
 * ellas, y cómo funciona cada parte (gancho, llamado a la acción, ángulo, formato…) solo en sus videos. Cuando los nombres digan quién los hizo (Luis o Jesús) se separan y se comparan.
 */
export function PanelTeamIA({ videos }: { videos: VideoVista[] }) {
  const team = videos.filter((v) => v.teamIA);
  const [creador, setCreador] = useState<string | null>(null);
  const [dim, setDim] = useState<DimensionVideo>("Gancho");
  const resumen = resumirTeamIA(videos);
  const creadores = porCreador(videos);
  const elegido = creadores.some((g) => g.creador === creador) ? creador : null;
  const deEstos = elegido ? team.filter((v) => (v.creadorIA ?? SIN_CREADOR) === elegido) : team;
  const grupos = gruposDeVideos(deEstos);
  const campanas = campanasDeTeamIA(videos);
  const { r, rResto } = resumen;
  const cpaTeam = cpa(r);
  const cpaResto = cpa(rResto);
  const diferencia = cpaTeam !== null && cpaResto !== null && cpaResto > 0 ? Math.round(((cpaTeam - cpaResto) / cpaResto) * 100) : null;
  if (team.length === 0) {
    return (
      <p className="m-0 rounded-xl border border-border bg-card px-4 py-6 text-sm text-muted-foreground">
        Todavía no hay videos de Team IA con gasto en este periodo. Se reconocen porque el nombre de su anuncio o de su campaña dice «TEAM IA».
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <TarjetaMeta titulo="Team IA · videos generados con IA" derecha={`${resumen.videos} ${resumen.videos === 1 ? "video" : "videos"} · ${dolaresEnteros(r.gasto)} gastados${resumen.parteDelGastoPct !== null ? ` · ${Math.round(resumen.parteDelGastoPct)} % del gasto en videos` : ""}`} id="team-ia-resumen">
        <div className="flex flex-col gap-4">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[34rem] border-collapse text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col" className="py-1 pr-3 text-left font-medium">
                    <span className="sr-only">Grupo</span>
                  </th>
                  {ENCABEZADOS.map((e, i) => (
                    <th key={e} scope="col" className={`py-1 font-medium ${i === ENCABEZADOS.length - 1 ? "pl-2" : "px-2"} text-right`}>
                      {e}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                <Fila nombre="Team IA" videos={resumen.videos} r={r} destacar />
                {resumen.videosResto > 0 && <Fila nombre="Los demás videos" videos={resumen.videosResto} r={rResto} />}
                {creadores.map((g) => (
                  <Fila key={g.creador} nombre={`↳ ${g.creador}`} videos={g.videos.length} r={g.r} />
                ))}
              </tbody>
            </table>
          </div>
          {diferencia !== null && (
            <p className="m-0 text-sm">
              {diferencia === 0 ? (
                <>Team IA y los demás videos cuestan lo mismo por compra ({dolares(cpaTeam!)}).</>
              ) : (
                <>
                  Cada compra de Team IA cuesta <span className="font-semibold">{dolares(cpaTeam!)}</span>: {Math.abs(diferencia)} % {diferencia < 0 ? "más barata" : "más cara"} que la de los demás videos ({dolares(cpaResto!)}).
                </>
              )}
              <span className="text-muted-foreground"> Con poco gasto la diferencia puede ser casualidad: mira cuántos videos y compras hay detrás.</span>
            </p>
          )}
          {creadores.length === 0 && <p className="m-0 text-xs text-muted-foreground">Por ahora todo cuenta como Team IA. Cuando el nombre de un anuncio diga Luis o Jesús, aquí se separan y se comparan.</p>}
        </div>
      </TarjetaMeta>

      <SeccionPlegable titulo="En qué campañas corren y cuánto pesan" resumen={`${campanas.length} ${campanas.length === 1 ? "campaña" : "campañas"}`} derecha={`${campanas.length} ${campanas.length === 1 ? "campaña" : "campañas"}`} abierta={false} sinRelleno>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] border-collapse text-sm">
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th scope="col" className="px-4 py-1.5 text-left font-medium">Campaña</th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">Videos</th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">Gasto de Team IA</th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">Parte del gasto</th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">Parte de las compras</th>
                <th scope="col" className="px-4 py-1.5 text-right font-medium">CPA de la campaña</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {campanas.map((c) => (
                <tr key={c.id}>
                  <th scope="row" className="max-w-[22rem] truncate px-4 py-1.5 text-left font-medium" title={c.nombre}>
                    {c.nombre || "Campaña"}
                  </th>
                  <td className="px-2 py-1.5 text-right tabular-nums">{c.videos}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{dolaresEnteros(c.r.gasto)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{porcentaje(c.peso?.gastoPct ?? null, 0)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{porcentaje(c.peso?.comprasPct ?? null, 0)}</td>
                  <td className="px-4 py-1.5 text-right tabular-nums">{c.campana ? valorCpa(c.campana) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SeccionPlegable>

      <div className="flex flex-col gap-3">
        <h2 className="m-0 text-sm font-semibold">Qué parte de los videos de Team IA funciona</h2>
        {creadores.length > 0 && (
          <div role="group" aria-label="De quién" className="flex flex-wrap gap-1.5">
            <Chip activo={elegido === null} texto="Todos" ayuda="Los videos de Luis, de Jesús y los que todavía no dicen quién los hizo." alPulsar={() => setCreador(null)} />
            {creadores.map((g) => (
              <Chip key={g.creador} activo={elegido === g.creador} texto={`${g.creador} (${g.videos.length})`} ayuda={`Solo los videos que dicen ${g.creador}.`} alPulsar={() => setCreador(g.creador)} />
            ))}
          </div>
        )}
        <div role="group" aria-label="Ver por" className="flex flex-wrap gap-1.5">
          {DIMENSIONES_VIDEO.map((d) => (
            <Chip key={d} activo={d === dim} texto={d} ayuda={EXPLICACION_DIMENSION_VIDEO[d]} alPulsar={() => setDim(d)} />
          ))}
        </div>
        {grupos.grupos[dim].length === 0 ? (
          <p className="m-0 rounded-xl border border-border bg-card px-4 py-6 text-sm text-muted-foreground">Ninguno de estos videos tiene este dato todavía. Se lee de cada video con la IA: analízalos más abajo.</p>
        ) : (
          <TablaDeGrupos grupos={grupos.grupos[dim]} dimension={dim} unidad="Videos" sinDato={grupos.sinDato[dim]} porVideo />
        )}
      </div>
    </div>
  );
}

/** Una línea en «Todos los videos» para que Team IA se encuentre: sus cifras y un botón para verlo completo. */
export function AvisoTeamIA({ videos, alVer }: { videos: VideoVista[]; alVer: () => void }) {
  const resumen = resumirTeamIA(videos);
  if (resumen.videos === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-card px-4 py-3">
      <p className="m-0 min-w-0 flex-1 basis-64 text-sm">
        <span className="font-semibold">Team IA:</span> {resumen.videos} {resumen.videos === 1 ? "video" : "videos"} generados con IA · {dolaresEnteros(resumen.r.gasto)} gastados · {entero(resumen.r.compras)} compras · CPA {valorCpa(resumen.r)}
      </p>
      <button type="button" onClick={alVer} className={`min-h-10 rounded-lg bg-foreground px-3.5 text-sm font-semibold text-background ${anilloFoco}`}>
        Ver Team IA
      </button>
    </div>
  );
}
