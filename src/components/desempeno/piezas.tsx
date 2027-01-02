import Link from "next/link";
import type { ReactNode } from "react";
import { anilloFoco } from "@/components/ui/field";
import { cambioPct } from "@/lib/desempeno/proveeduria";

// Las piezas de Desempeño (Proveeduría y Dashboard de tienda; prototipo aprobado el 1 ene 2027): compactas y en un solo tono.

const conSigno = (t: string) => t.replace(/^-/, "−");
export const entero = (n: number) => conSigno(Math.round(n).toLocaleString("es-PA"));
export const dolares = (n: number, decimales = 0) => conSigno(`${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("es-PA", { minimumFractionDigits: decimales, maximumFractionDigits: decimales })}`);
export const pct = (n: number | null) => (n === null ? "—" : `${n} %`);
export const unaLista = (l: readonly string[]) => (l.length < 2 ? (l[0] ?? "") : `${l.slice(0, -1).join(", ")} y ${l.at(-1)}`);

/** «▲ 41 %» en verde o «▼ 12 %» en rojo; sin base, lo dice. */
export function Cambio({ actual, antes }: { actual: number; antes: number }) {
  const v = cambioPct(actual, antes);
  if (v === null) return <span className="text-muted-foreground">sin base</span>;
  if (v === 0) return <span className="text-muted-foreground">sin cambio</span>;
  return <span className={v < 0 ? "text-destructive" : "text-success"}>{`${v < 0 ? "▼" : "▲"} ${Math.abs(v)} %`}</span>;
}

export function Tarjeta({ titulo, nota, children, sinMargen = false }: { titulo: string; nota?: ReactNode; children: ReactNode; /** Una tabla o lista que llega a los bordes. */ sinMargen?: boolean }) {
  return (
    <section aria-label={titulo} className="min-w-0 rounded-[10px] border border-border bg-card">
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-border px-3.5 py-2.5">
        <h2 className="m-0 text-sm font-semibold">{titulo}</h2>
        {nota && <span className="text-[13px] text-muted-foreground">{nota}</span>}
      </header>
      <div className={sinMargen ? "" : "p-3.5"}>{children}</div>
    </section>
  );
}

/** La franja de cuatro cifras de arriba. */
export function Cifras({ cifras }: { cifras: { titulo: string; valor: string; detalle: ReactNode }[] }) {
  return (
    <dl aria-label="Cifras principales" className="m-0 grid grid-cols-2 overflow-hidden rounded-[10px] border border-border bg-card min-[860px]:grid-cols-4">
      {cifras.map((c) => (
        <div key={c.titulo} className="-mt-px -ml-px flex min-w-0 flex-col border-t border-l border-border px-3.5 py-3">
          <dt className="text-[13px] text-muted-foreground">{c.titulo}</dt>
          <dd className="m-0 text-[22px] leading-tight font-semibold tracking-tight tabular-nums">{c.valor}</dd>
          <dd className="m-0 text-[13px] text-muted-foreground">{c.detalle}</dd>
        </div>
      ))}
    </dl>
  );
}

export interface Encabezado {
  titulo: string;
  derecha?: boolean;
}
/** Una tabla compacta: la primera celda es el nombre de la fila. */
export function Tabla({ etiqueta, columnas, filas, vacio }: { etiqueta: string; columnas: Encabezado[]; filas: { clave: string; celdas: ReactNode[] }[]; vacio: string }) {
  if (!filas.length) return <p className="m-0 px-3.5 py-6 text-center text-sm text-muted-foreground">{vacio}</p>;
  return (
    <div role="region" aria-label={etiqueta} tabIndex={0} className={`overflow-x-auto ${anilloFoco}`}>
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr>
            {columnas.map((c) => (
              <th key={c.titulo} scope="col" className={`border-b border-border px-3 py-2 font-medium whitespace-nowrap text-muted-foreground ${c.derecha ? "text-right" : "text-left"}`}>
                {c.titulo}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.clave} className="[&:last-child>*]:border-0">
              {f.celdas.map((celda, i) =>
                i === 0 ? (
                  <th key={i} scope="row" className="min-w-[170px] border-b border-border/55 px-3 py-2 text-left font-normal">
                    {celda}
                  </th>
                ) : (
                  <td key={i} className={`border-b border-border/55 px-3 py-2 ${columnas[i].derecha ? "text-right whitespace-nowrap tabular-nums" : ""}`}>
                    {celda}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Una barra horizontal sobre su pista; `valor` de 0 a 1. */
export function Barra({ valor, inicio = 0, color = "var(--primario)" }: { valor: number; inicio?: number; color?: string }) {
  const entre = (x: number) => Math.max(0, Math.min(1, Number.isFinite(x) ? x : 0)) * 100;
  return (
    <span aria-hidden="true" className="block min-w-[70px] overflow-hidden rounded bg-muted">
      <span className="block h-2.5 min-w-0.5 rounded-r" style={{ marginLeft: `${entre(inicio)}%`, width: `${entre(valor)}%`, background: color }} />
    </span>
  );
}

/** Una barra con su porcentaje al lado. */
export const BarraConPct = ({ valor, texto }: { valor: number; texto: string }) => (
  <span className="flex items-center gap-2">
    <span className="min-w-20 flex-1">
      <Barra valor={valor} />
    </span>
    <span className="tabular-nums">{texto}</span>
  </span>
);

export const Nota = ({ children, enTabla = false }: { children: ReactNode; enTabla?: boolean }) => <p className={`m-0 max-w-[78ch] text-[13px] text-muted-foreground ${enTabla ? "p-3.5" : "mt-3"}`}>{children}</p>;

const claseEnlace = `inline-flex min-h-11 items-center rounded px-1.5 text-[13px] font-semibold whitespace-nowrap text-primario hover:underline ${anilloFoco}`;
export const Enlace = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link href={href} className={claseEnlace}>
    {children}
  </Link>
);

/** Una lista de avisos o faltantes, con un enlace a la derecha si lo hay. */
export function Lista({ items, vacio }: { items: { clave: string; titulo: string; detalle: string; enlace?: ReactNode }[]; vacio: string }) {
  if (!items.length) return <p className="m-0 px-3.5 py-6 text-center text-sm text-muted-foreground">{vacio}</p>;
  return (
    <ul className="m-0 list-none p-0">
      {items.map((a) => (
        <li key={a.clave} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-border px-3.5 py-2.5 first:border-0">
          <div>
            <p className="m-0 text-sm font-semibold">{a.titulo}</p>
            <p className="m-0 text-[13px] text-muted-foreground">{a.detalle}</p>
          </div>
          {a.enlace}
        </li>
      ))}
    </ul>
  );
}
