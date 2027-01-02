import { colorDeArea, resumenExternos, textoDeArea } from "@/lib/rendimiento/areas-externas";
import { duracion } from "@/lib/rendimiento/jornada";

/** Un punto del color de la plataforma junto al nombre de un área o una página que viene de iComfly o de Servientrega; no dibuja nada si es del sistema. */
export function PuntoExterno({ area }: { area: string }) {
  const color = colorDeArea(area);
  if (!color) return null;
  return <span aria-hidden="true" title={textoDeArea(area) ?? undefined} className="mr-1.5 inline-block size-2 shrink-0 rounded-full align-middle" style={{ background: color }} />;
}

/** «● iComfly 1 h 20 min · ● Servientrega 30 min»: cuánto tiempo fue de otra plataforma, con su color. No dibuja nada si no hubo. */
export function ResumenExternos({ areas, formato = duracion }: { areas: { area: string; minutos: number }[]; formato?: (minutos: number) => string }) {
  const externos = resumenExternos(areas);
  if (!externos.length) return null;
  return (
    <ul aria-label="Tiempo en otras plataformas" className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-[13px]">
      {externos.map((e) => (
        <li key={e.plataforma} title={e.texto} className="flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block size-2.5 rounded-full" style={{ background: e.color }} />
          <span className="font-medium">{e.etiqueta}</span>
          <span className="text-muted-foreground tabular-nums">{formato(e.minutos)}</span>
        </li>
      ))}
    </ul>
  );
}
