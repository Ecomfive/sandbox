import type { ReactNode } from "react";
import { unaLista } from "@/components/desempeno/piezas";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { NOMBRE_PAIS, diaCorto, mesAnterior, mesElegido, nombreMes, type CodigoPais } from "@/lib/desempeno/proveeduria";
import { Controles } from "./controles";
import type { ConVentas, PaisProveeduria } from "./datos-proveeduria";

/** El nombre de un producto o persona y, si se miran varios países, de cuál es. */
export function Nombre({ texto, pais, extra }: { texto: string; pais?: CodigoPais | null; extra?: string }) {
  return (
    <span className="flex flex-wrap gap-x-1" title={texto}>
      <span className="line-clamp-2">{texto}</span>
      {/* Aparte del nombre, para que un nombre largo no lo corte. */}
      {(pais || extra) && <span className="text-muted-foreground">{[pais && `· ${NOMBRE_PAIS[pais]}`, extra].filter(Boolean).join(" ")}</span>}
    </span>
  );
}

/** La dirección de otra pestaña con el país y el mes que se miran. */
export function rutaProveeduria(pestana: string, p: { pais?: string | null; mes?: string | null }): string {
  const q = new URLSearchParams();
  if (p.pais) q.set("pais", p.pais);
  if (p.mes) q.set("mes", p.mes);
  const t = q.toString();
  return `/ventas-dropi${pestana ? `/${pestana}` : ""}${t ? `?${t}` : ""}`;
}

type Params = { [k: string]: string | string[] | undefined };
export const parametro = (sp: Params, clave: string) => (Array.isArray(sp[clave]) ? sp[clave]?.[0] : (sp[clave] as string | undefined)) || undefined;

/** El mes que se mira y los que se pueden elegir (con ventas, hasta doce). */
export function mesDeLaPagina(sp: Params, paises: readonly ConVentas[]): { mes: string; meses: string[]; corte: string } {
  const corte = paises.map((p) => p.ventas.corte).sort().at(-1)!;
  const conDatos = new Set(paises.flatMap((p) => Object.keys(p.ventas.serie.meses)));
  const meses = Array.from({ length: 12 }, (_, i) => mesAnterior(corte.slice(0, 7), i)).filter((m, i) => i === 0 || conDatos.has(m));
  return { mes: mesElegido(parametro(sp, "mes"), corte, meses), meses, corte };
}

/** El marco de cada pestaña: la pregunta que responde, hasta cuándo hay datos y los controles de país y mes. */
export function MarcoProveeduria({
  pregunta,
  suyos,
  elegido,
  paises,
  fallaron,
  sinVentas,
  mes,
  children,
}: {
  pregunta: string;
  suyos: PaisProveeduria[];
  elegido: CodigoPais | null;
  paises: readonly ConVentas[];
  fallaron: string[];
  sinVentas: string[];
  /** Solo donde la pestaña se mira por mes. */
  mes?: { mes: string; meses: string[] };
  children: ReactNode;
}) {
  const cortes = [...new Set(paises.map((p) => p.ventas.corte))];
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <EncabezadoPagina titulo={pregunta}>
          {cortes.length === 1 ? `Ventas leídas hasta el ${diaCorto(cortes[0])}.` : cortes.length ? `Ventas leídas: ${paises.map((p) => `${p.nombre} hasta el ${diaCorto(p.ventas.corte)}`).join(", ")}.` : undefined}
        </EncabezadoPagina>
        <Controles
          paises={suyos.length > 1 ? [{ valor: "", etiqueta: "Todos" }, ...suyos.map((p) => ({ valor: p.codigo as string, etiqueta: p.nombre }))] : []}
          pais={elegido ?? ""}
          meses={mes?.meses.map((m) => ({ valor: m, etiqueta: `${nombreMes(m)} ${m.slice(0, 4)}` }))}
          mes={mes?.mes}
        />
      </div>
      {fallaron.length > 0 && (
        <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
          No se pudieron leer las ventas de {unaLista(fallaron)}: lo de abajo no las incluye. Vuelve a cargar la página.
        </p>
      )}
      {sinVentas.length > 0 && <p className="m-0 text-[13px] text-muted-foreground">{unaLista(sinVentas)} todavía no {sinVentas.length === 1 ? "tiene" : "tienen"} ventas de Dropi leídas.</p>}
      {paises.length ? children : !fallaron.length && <p className="m-0 rounded-[10px] border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">Todavía no hay ventas que mostrar. Se leen con «Actualizar datos».</p>}
    </Pagina>
  );
}
