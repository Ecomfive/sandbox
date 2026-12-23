"use client";

import { FechaHora } from "@/components/ui/fecha-hora";
import { anilloFoco } from "@/components/ui/field";
import { ETIQUETA_TIPO, type GrupoTests, type HistorialTests, type ProductoVendido, type SenalesDeVentas, type SenalVenta } from "@/lib/testing/senales-ventas";

type Parte = "tipos" | "productos" | "angulos" | "ganchos" | "formatos" | "tests";

const MONEDA = (n: number) => `$${n.toFixed(2)}`;
const nombreDe = (s: SenalVenta) => (s.deQue ? `${s.nombre} · ${s.deQue}` : s.nombre);

function Chip({ s, verDinero, alUsar }: { s: SenalVenta; verDinero: boolean; alUsar?: (s: SenalVenta) => void }) {
  const texto = (
    <>
      <span className="font-medium">{nombreDe(s)}</span>
      <span className="text-muted-foreground">
        {" "}
        · {s.compras} compras{verDinero && s.cpa !== null ? ` · CPA ${MONEDA(s.cpa)}` : ""}
      </span>
    </>
  );
  const clase = "inline-flex max-w-full items-center rounded-full border border-border bg-background px-2.5 py-1 text-xs";
  if (!alUsar) return <li className={clase}>{texto}</li>;
  return (
    <li>
      <button type="button" onClick={() => alUsar(s)} className={`${clase} cursor-pointer hover:bg-accent ${anilloFoco}`} aria-label={`Usar el ángulo ${nombreDe(s)} en las indicaciones`}>
        {texto}
        <span className="ml-1.5 text-muted-foreground" aria-hidden>
          + usar
        </span>
      </button>
    </li>
  );
}

function Lista({ titulo, items, verDinero, alUsar }: { titulo: string; items: SenalVenta[]; verDinero: boolean; alUsar?: (s: SenalVenta) => void }) {
  if (!items.length) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</h3>
      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
        {items.map((s) => (
          <Chip key={`${s.nombre}|${s.deQue ?? ""}`} s={s} verDinero={verDinero} alUsar={alUsar} />
        ))}
      </ul>
    </div>
  );
}

const porcentaje = (n: number) => `${Math.round(n * 100)} %`;

function ListaTests({ titulo, grupos }: { titulo: string; grupos: GrupoTests[] }) {
  if (!grupos.length) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <h4 className="m-0 text-xs font-medium text-muted-foreground">{titulo}</h4>
      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
        {grupos.map((g) => (
          <li key={g.nombre} className="inline-flex max-w-full items-center rounded-full border border-border bg-background px-2.5 py-1 text-xs">
            <span className="font-medium">{g.nombre}</span>
            <span className="text-muted-foreground">
              {" "}
              · {g.winners} de {g.tests} ganaron ({porcentaje(g.tasa)})
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function HistorialDeTests({ h }: { h: HistorialTests }) {
  return (
    <div className="flex flex-col gap-3">
      <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Lo que dicen los tests anteriores</h3>
      <p className="m-0 text-sm">
        De <strong>{h.total}</strong> tests terminados, <strong>{h.winners}</strong> fueron winners ({porcentaje(h.tasa)}).
      </p>
      <ListaTests titulo="Por tipo de producto" grupos={h.tipos} />
      <ListaTests titulo="Categorías que más ganan" grupos={h.categorias.mejores} />
      <ListaTests titulo="Categorías que más fallan" grupos={h.categorias.peores} />
      <ListaTests titulo="Ángulos de venta que más ganan" grupos={h.angulos.mejores} />
      <ListaTests titulo="Ángulos de venta que más fallan" grupos={h.angulos.peores} />
    </div>
  );
}

function FilaProducto({ p, verDinero }: { p: ProductoVendido; verDinero: boolean }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5 text-sm">
      <span className="min-w-0 flex-1 truncate font-medium" title={p.nombre}>
        {p.nombre}
      </span>
      <span className="text-xs text-muted-foreground">{ETIQUETA_TIPO[p.tipo]}</span>
      <span className="text-xs tabular-nums">{p.compras} compras</span>
      {p.tasa !== null && <span className="text-xs tabular-nums text-muted-foreground">entrega {Math.round(p.tasa * 100)} %</span>}
      {verDinero && p.cpa !== null && (
        <span className="inline-flex items-center gap-1 text-xs tabular-nums">
          <span aria-hidden className={`inline-block h-2 w-2 rounded-full ${p.dentroDelTope ? "bg-success" : "bg-warning"}`} />
          CPA {MONEDA(p.cpa)}
          <span className="sr-only">{p.dentroDelTope ? ", dentro de su tope" : ", sobre su tope"}</span>
        </span>
      )}
    </li>
  );
}

/**
 * Lo que ya funciona en ventas, para Test (23 dic 2026, pedido de Jhokser): sale del análisis de campañas de Anuncios Meta. En el generador de landings, un ángulo se puede sumar a las
 * indicaciones de la IA (`alUsarAngulo`). El CPA solo lo ve quien tiene Anuncios Meta (`verDinero`).
 */
export function PanelVentas({
  senales,
  verDinero,
  partes,
  titulo = "Lo que está vendiendo",
  alUsarAngulo,
}: {
  senales: SenalesDeVentas | null;
  verDinero: boolean;
  partes: Parte[];
  titulo?: string;
  alUsarAngulo?: (s: SenalVenta) => void;
}) {
  if (!senales) return null;
  const hay = partes.some((p) => (p === "tests" ? !!senales.tests : p === "tipos" ? senales.tipos.length : senales[p].length));
  if (!hay) return null;
  return (
    <details className="group rounded-lg border border-border bg-card">
      <summary className={`flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm font-semibold ${anilloFoco}`}>
        <span>{titulo}</span>
        {senales.generadoEn && (
          <span className="text-xs font-normal text-muted-foreground">
            Análisis de campañas del <FechaHora iso={senales.generadoEn} />
          </span>
        )}
      </summary>
      <div className="flex flex-col gap-4 border-t border-border px-4 py-3">
        {partes.includes("tipos") && senales.tipos.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Tipos de producto que se venden</h3>
            <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0 text-sm">
              {senales.tipos.map((t) => (
                <li key={t.tipo}>
                  <span className="font-medium">{t.etiqueta}</span>
                  <span className="text-muted-foreground">
                    {" "}
                    · {Math.round(t.parte * 100)} % de las compras · {t.productos} {t.productos === 1 ? "producto" : "productos"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {partes.includes("productos") && senales.productos.length > 0 && (
          <div className="flex flex-col gap-1">
            <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Productos que se venden hoy</h3>
            <ul className="m-0 list-none divide-y divide-border p-0">
              {senales.productos.map((p) => (
                <FilaProducto key={p.nombre} p={p} verDinero={verDinero} />
              ))}
            </ul>
          </div>
        )}
        {partes.includes("angulos") && <Lista titulo="Ángulos que venden" items={senales.angulos} verDinero={verDinero} alUsar={alUsarAngulo} />}
        {partes.includes("ganchos") && <Lista titulo="Ganchos de video que venden" items={senales.ganchos} verDinero={verDinero} />}
        {partes.includes("formatos") && <Lista titulo="Formatos de video que venden" items={senales.formatos} verDinero={verDinero} />}
        {partes.includes("tests") && senales.tests && <HistorialDeTests h={senales.tests} />}
      </div>
    </details>
  );
}
