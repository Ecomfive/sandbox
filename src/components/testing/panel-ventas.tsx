"use client";

import { FechaHora } from "@/components/ui/fecha-hora";
import { anilloFoco } from "@/components/ui/field";
import { ETIQUETA_TIPO, deQueCorto, queBuscar, textoDelPeriodo, sugerirParaProducto, type CaraSugerida, type GrupoTests, type HistorialTests, type ProductoVendido, type QueBuscar, type ResumenDeTipo, type SenalesDeVentas, type SenalVenta } from "@/lib/testing/senales-ventas";

type Parte = "buscar" | "productos" | "apagados" | "angulos" | "ganchos" | "formatos" | "tests";

const MONEDA = (n: number) => `$${n.toFixed(2)}`;
const nombreDe = (s: SenalVenta) => (s.deQue ? `${s.nombre} · ${deQueCorto(s.deQue)}` : s.nombre);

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

function Chips({ titulo, items, alUsar }: { titulo: string; items: CaraSugerida[]; alUsar?: (c: CaraSugerida) => void }) {
  if (!items.length) return null;
  const clase = "inline-flex max-w-full items-center rounded-full border border-border bg-background px-2.5 py-1 text-xs";
  return (
    <div className="flex flex-col gap-1.5">
      <h4 className="m-0 text-xs font-medium text-muted-foreground">{titulo}</h4>
      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
        {items.map((c) => {
          const texto = (
            <>
              <span className="font-medium">{c.nombre}</span>
              <span className="text-muted-foreground"> · {c.nota}</span>
            </>
          );
          return alUsar ? (
            <li key={c.nombre}>
              <button type="button" onClick={() => alUsar(c)} className={`${clase} cursor-pointer hover:bg-accent ${anilloFoco}`} aria-label={`Usar el ángulo ${c.nombre} en las indicaciones`}>
                {texto}
                <span className="ml-1.5 text-muted-foreground" aria-hidden>
                  + usar
                </span>
              </button>
            </li>
          ) : (
            <li key={c.nombre} className={clase}>
              {texto}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * La sugerencia para un producto concreto que se va a testear (23 dic 2026, pedido de Jhokser): según su tipo, qué ángulos, ganchos y formatos funcionan en campañas para ese tipo, qué ángulos de
 * venta han ganado en los tests de ese tipo y cómo les ha ido a los tests de su tipo y de su categoría. Con `alUsarAngulo`, un ángulo se suma a las indicaciones de la IA.
 */
export function SugerenciaDeProducto({
  producto,
  senales,
  alUsarAngulo,
}: {
  producto: { nombre: string; categoria?: string | null };
  senales: SenalesDeVentas | null;
  alUsarAngulo?: (s: SenalVenta) => void;
}) {
  const s = sugerirParaProducto(producto, senales);
  if (!s) return null;
  const usar = alUsarAngulo ? (c: CaraSugerida) => alUsarAngulo({ nombre: c.nombre, compras: 0, entregadas: null, cpa: null }) : undefined;
  return (
    <div className="flex flex-col gap-3 rounded-md border border-border bg-background px-3 py-3">
      <h3 className="m-0 text-sm font-semibold">
        Para «{producto.nombre}» <span className="font-normal text-muted-foreground">· {s.etiqueta}</span>
      </h3>
      {(s.tests || s.categoria) && (
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-sm">
          {s.tests && (
            <li>
              En los tests, <strong>{s.etiqueta}</strong>: {s.tests.winners} de {s.tests.tests} ganaron ({porcentaje(s.tests.tasa)}).
            </li>
          )}
          {s.categoria && (
            <li>
              Su categoría, <strong>{s.categoria.nombre}</strong>: {s.categoria.winners} de {s.categoria.tests} ganaron ({porcentaje(s.categoria.tasa)}).
            </li>
          )}
        </ul>
      )}
      <ListaTests titulo={`Ángulos de venta que han ganado en tests de ${s.etiqueta.toLowerCase()}`} grupos={s.angulosDeTests} />
      {!s.deSuTipo && (s.angulos.length > 0 || s.ganchos.length > 0 || s.formatos.length > 0) && (
        <p className="m-0 text-xs text-muted-foreground">Todavía no hay suficientes videos de {s.etiqueta.toLowerCase()} para saber qué funciona en ese tipo: estos son los de todos los productos.</p>
      )}
      <Chips titulo={s.deSuTipo ? `Ángulos que funcionan en ${s.etiqueta.toLowerCase()}` : "Ángulos que venden"} items={s.angulos} alUsar={usar} />
      <Chips titulo={s.deSuTipo ? `Ganchos que funcionan en ${s.etiqueta.toLowerCase()}` : "Ganchos que venden"} items={s.ganchos} />
      <Chips titulo={s.deSuTipo ? `Formatos que funcionan en ${s.etiqueta.toLowerCase()}` : "Formatos que venden"} items={s.formatos} />
      {s.evitar.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <h4 className="m-0 text-xs font-medium text-muted-foreground">Evitar en {s.etiqueta.toLowerCase()}</h4>
          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
            {s.evitar.map((e) => (
              <li key={`${e.dimension}|${e.nombre}`} className="inline-flex max-w-full items-center rounded-full border border-border bg-background px-2.5 py-1 text-xs">
                <span className="font-medium">
                  {e.dimension} «{e.nombre}»
                </span>
                <span className="text-muted-foreground"> · {e.nota}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <VentasDelTipo etiqueta={s.etiqueta} hoy={s.hoy} historial={s.historial} />
    </div>
  );
}

function ResumenVista({ titulo, r, vacio }: { titulo: string; r: ResumenDeTipo | null; vacio: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <h4 className="m-0 text-xs font-medium text-muted-foreground">{titulo}</h4>
      {r ? (
        <>
          <p className="m-0 text-sm">
            {r.productos} {r.productos === 1 ? "producto" : "productos"} · {r.compras.toLocaleString("es-PA")} compras
            {r.tasaEntrega !== null ? ` · entrega ${Math.round(r.tasaEntrega * 100)} %` : ""}
          </p>
          <ul className="m-0 list-none p-0 text-sm text-muted-foreground">
            {r.top.map((p) => (
              <li key={p.nombre}>
                {p.nombre} · {p.compras.toLocaleString("es-PA")} compras{p.tasa !== null ? ` · entrega ${Math.round(p.tasa * 100)} %` : ""}
                {!p.enMarcha ? " · hoy sin campaña" : ""}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">{vacio}</p>
      )}
    </div>
  );
}

/** Cómo venden los productos de un tipo: los de hoy (con campaña en marcha) y los de todo el historial, con los apagados. */
function VentasDelTipo({ etiqueta, hoy, historial }: { etiqueta: string; hoy: ResumenDeTipo | null; historial: ResumenDeTipo | null }) {
  if (!hoy && !historial) return null;
  const tipo = etiqueta.toLowerCase();
  return (
    <div className="flex flex-col gap-2">
      <ResumenVista titulo={`Hoy, los productos de ${tipo} con campaña en marcha`} r={hoy} vacio={`Hoy ningún producto de ${tipo} tiene campaña en marcha.`} />
      <ResumenVista titulo={`En todo el historial, los productos de ${tipo} (con los apagados)`} r={historial} vacio="Sin productos de este tipo en el historial." />
    </div>
  );
}

function QueBuscarVista({ q }: { q: QueBuscar }) {
  return (
    <div className="flex flex-col gap-3">
      <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Qué buscar para traer productos nuevos</h3>
      <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
        {q.tipos.map((t) => (
          <li key={t.tipo}>
            <span className="font-medium">{t.etiqueta}</span>
            <span className="text-muted-foreground">
              {t.tests > 0 ? ` · gana el ${porcentaje(t.tasaTests ?? 0)} de sus tests (${t.winners} de ${t.tests})` : " · todavía sin tests"}
              {t.parteCompras !== null ? ` · ${Math.round(t.parteCompras * 100)} % de las compras de todo el historial` : ""}
              {t.productosVendiendo > 0 ? ` · ${t.productosVendiendo} ${t.productosVendiendo === 1 ? "producto vendiendo hoy" : "productos vendiendo hoy"}` : ""}
            </span>
          </li>
        ))}
      </ul>
      <ListaTests titulo="Categorías que más ganan: buscar de estas" grupos={q.categorias} />
      <ListaTests titulo="Categorías que más fallan: pensarlo dos veces" grupos={q.evitar} />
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
  producto,
}: {
  senales: SenalesDeVentas | null;
  verDinero: boolean;
  partes: Parte[];
  titulo?: string;
  alUsarAngulo?: (s: SenalVenta) => void;
  /** El producto que se va a testear: arriba de todo sale lo que se sugiere para él. */
  producto?: { nombre: string; categoria?: string | null };
}) {
  if (!senales) return null;
  const buscar = partes.includes("buscar") ? queBuscar(senales) : null;
  const hay = partes.some((p) => (p === "tests" ? !!senales.tests : p === "buscar" ? !!buscar : p === "apagados" ? senales.productosApagados.length : senales[p].length)) || !!(producto && sugerirParaProducto(producto, senales));
  if (!hay) return null;
  return (
    <details className="group rounded-lg border border-border bg-card">
      <summary className={`flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm font-semibold ${anilloFoco}`}>
        <span>{titulo}</span>
        {senales.generadoEn && (
          <span className="text-xs font-normal text-muted-foreground">
            Análisis de campañas del <FechaHora iso={senales.generadoEn} />
            {senales.periodo ? ` · ${textoDelPeriodo(senales.periodo)}` : ""}
          </span>
        )}
      </summary>
      <div className="flex flex-col gap-4 border-t border-border px-4 py-3">
        {producto && <SugerenciaDeProducto producto={producto} senales={senales} alUsarAngulo={alUsarAngulo} />}
        {buscar && <QueBuscarVista q={buscar} />}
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
        {partes.includes("apagados") && senales.productosApagados.length > 0 && (
          <div className="flex flex-col gap-1">
            <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Vendieron bien en el historial y hoy no tienen campaña</h3>
            <ul className="m-0 list-none divide-y divide-border p-0">
              {senales.productosApagados.map((p) => (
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
