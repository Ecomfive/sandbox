"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { fieldClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { filasDeCostos, revisarCostos, type CostoExtra, type CostosGuardados, type CostosOperacion, type EntregasMeta, type FilaCosto } from "@/lib/meta-ads/costos-operacion";
import { horaDeMeta } from "@/lib/meta-ads/hora";
import { guiaDeTope, topeDeProducto, type TopeProducto } from "@/lib/meta-ads/limite";
import { dolares } from "@/lib/meta-ads/metricas";
import { ordenarPor, type CriterioOrden, type Orden } from "@/lib/meta-ads/orden";
import { margenBruto, precioMasBajo, reglasIncumplidas, MARGEN_FINO, MIN_PEDIDOS_RENTABILIDAD, NOMBRE_FUENTE, NOMBRE_ESTADO_RENTABLE, REBAJA_QUE_CUENTA, type EstadoRentable } from "@/lib/meta-ads/rentabilidad";
import { esSuplementoDeCampana } from "@/lib/meta-ads/suplementos";
import type { ProductoVista } from "@/lib/meta-ads/vistas";
import { guardarCostosMeta } from "./actions";
import { ColumnaOrdenable } from "./columna-ordenable";
import { BarraApilada } from "./graficas";
import { SeccionPlegable } from "./plegable";

const FILAS_A_LA_VISTA = 10;
const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)} %`);
const plata = (n: number | null | undefined) => (n === null || n === undefined ? "—" : dolares(n));

/** De qué está hecho el costo de una venta entregada, siempre con el mismo color. */
const PARTES = [
  { clave: "cpaReal", nombre: "Anuncios (CPA real)", color: "var(--meta-1)" },
  { clave: "envios", nombre: "Envíos", color: "var(--meta-2)" },
  { clave: "operativo", nombre: "Operativo", color: "var(--meta-3)" },
] as const;

const CAMPOS: { clave: keyof CostosOperacion; nombre: string }[] = [
  { clave: "envio", nombre: "Costo de cada envío (US$)" },
  { clave: "cod", nombre: "Comisión contra entrega (US$)" },
  { clave: "operativo", nombre: "Costo operativo por venta (US$)" },
];
/** Los costos que define Finanzas (10 dic 2026): vacíos no cambian la cuenta. */
const CAMPOS_FINANZAS: { clave: CostoExtra; nombre: string }[] = [
  { clave: "envioCiudad", nombre: "Envío en ciudad (US$)" },
  { clave: "envioInterior", nombre: "Envío al interior (US$)" },
  { clave: "devolucion", nombre: "Pedido no entregado: flete de regreso o fallido (US$)" },
  { clave: "dano", nombre: "Producto que se pierde en una devolución (%)" },
  { clave: "cobro", nombre: "Comisión de cobro (% de la venta)" },
  { clave: "itbms", nombre: "ITBMS incluido en el precio (%)" },
  { clave: "reserva", nombre: "Utilidad mínima por venta entregada (US$)" },
];
const TODOS_LOS_CAMPOS = [...CAMPOS.map((c) => c.clave), ...CAMPOS_FINANZAS.map((c) => c.clave)] as (keyof CostosOperacion)[];

const criterio = (valor: string, etiqueta: string, sentido: "asc" | "desc", de: (f: FilaCosto) => number | string | null): CriterioOrden<FilaCosto> => ({ valor, etiqueta, grupo: "Costos", sentido, de });
const CRITERIOS: CriterioOrden<FilaCosto>[] = [
  criterio("nombre", "Producto", "asc", (f) => f.nombre),
  criterio("gasto", "Gasto", "desc", (f) => f.gasto),
  criterio("cpa", "CPA de Meta", "asc", (f) => f.cpa),
  criterio("envio", "% de envío", "desc", (f) => f.envio),
  criterio("entrega", "% de entrega", "desc", (f) => f.entrega),
  criterio("cpaReal", "CPA real", "asc", (f) => f.costo?.cpaReal ?? null),
  criterio("total", "Costo por venta entregada", "asc", (f) => f.costo?.total ?? null),
  criterio("ganancia", "Ganancia por venta entregada", "desc", (f) => f.rentabilidad?.ganancia ?? null),
  criterio("noPerder", "CPA para no perder", "desc", (f) => f.rentabilidad?.cpaParaNoPerder ?? null),
];

/** Un monto que puede ser negativo, con su signo. */
const conSigno = (n: number | null) => (n === null ? "—" : `${n < 0 ? "−" : ""}${dolares(Math.abs(n))}`);

/** De dónde salen la venta y el costo del producto de una fila, en palabras (para el título de la celda). */
const origenDe = (f: FilaCosto) =>
  f.economia
    ? `${f.economia.pedidos} pedidos entregados de solo este producto: se cobra ${plata(f.economia.venta)} por pedido, con ${f.economia.unidades ?? "—"} unidades en promedio (un 2x1 cuenta 2).${f.economia.fuente ? ` Costo: ${NOMBRE_FUENTE[f.economia.fuente]}${f.economia.costoUnitario !== null ? `, ${dolares(f.economia.costoUnitario)} por unidad` : ""}.` : " Sin costo en Compras ni en la Matriz."}`
    : "Sin pedidos entregados de solo este producto en los últimos 180 días.";

/** Cómo va un producto: pierde, margen fino, sobre el tope pero rentable o bien (27 nov 2026). */
function estadoDeFila(f: FilaCosto, tope: number | null): EstadoRentable | null {
  const r = f.rentabilidad;
  if (!r || f.cpa === null) return null;
  if (f.cpa > r.cpaParaNoPerder) return "pierde";
  if (tope !== null && f.cpa > tope) return "sobre_tope_rentable";
  if (r.cpaParaNoPerder > 0 && f.cpa >= r.cpaParaNoPerder * MARGEN_FINO) return "margen_fino";
  if (r.cpaMaximo !== undefined && f.cpa > r.cpaMaximo) return "margen_fino";
  return "bien";
}

const CLASE_ESTADO: Record<EstadoRentable, string> = {
  pierde: "bg-destructive-soft text-destructive",
  margen_fino: "bg-warning-soft text-warning",
  sobre_tope_rentable: "bg-primario-suave text-primario",
  bien: "bg-success-soft text-success",
};

/** «No cumple reglas», con cuáles al pasar el cursor y para lectores de pantalla. */
function SinReglas({ f }: { f: FilaCosto }) {
  const falta = f.rentabilidad ? reglasIncumplidas(f.rentabilidad) : [];
  if (!falta.length) return null;
  return (
    <span title={falta.join("; ")} className="inline-block rounded-full bg-destructive-soft px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-destructive">
      No cumple reglas<span className="sr-only">: {falta.join("; ")}</span>
    </span>
  );
}

/** Hasta dónde puede bajar el precio por pedido sin dejar de cumplir las reglas ni perder con un CPA igual al tope. */
function PrecioMasBajo({ f, tope }: { f: FilaCosto; tope: number | null }) {
  const r = f.rentabilidad;
  if (!r || f.envio === null || f.entrega === null || tope === null) return <span className="text-muted-foreground">—</span>;
  const piso = precioMasBajo(r, f.envio, f.entrega, tope);
  const baja = piso <= r.venta - REBAJA_QUE_CUENTA;
  return (
    <span className="tabular-nums">
      <span className={`block font-semibold ${baja ? "" : "text-muted-foreground"}`}>{baja ? dolares(piso) : "No bajar"}</span>
      {!baja && piso > r.venta && <span className="block text-xs text-muted-foreground">necesita {dolares(piso)}</span>}
    </span>
  );
}

/** Marca los suplementos: nunca bajan de $29.99. */
function Suplemento({ nombre }: { nombre: string }) {
  if (!esSuplementoDeCampana(nombre)) return null;
  return <span className="block text-xs font-normal text-muted-foreground">Suplemento</span>;
}

function Cuidado({ estado }: { estado: EstadoRentable | null }) {
  if (!estado) return <span className="text-muted-foreground">—</span>;
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${CLASE_ESTADO[estado]}`}>{NOMBRE_ESTADO_RENTABLE[estado]}</span>;
}

/** La ganancia de una venta entregada; «Sin costo» o «—» si falta el costo o la venta. */
function Rentable({ f }: { f: FilaCosto }) {
  const r = f.rentabilidad;
  if (!r) return <span className="text-muted-foreground">{f.economia && f.economia.pedidos > 0 && f.economia.costoProducto === null ? "Sin costo" : "—"}</span>;
  return (
    <span className="tabular-nums">
      <span className={`block font-semibold ${r.pierde ? "text-destructive" : ""}`}>{conSigno(r.ganancia)}</span>
      {r.pierde && <span className="block text-xs font-medium text-destructive">pierde</span>}
    </span>
  );
}

const desglose = (f: FilaCosto) => (f.costo ? PARTES.map((p) => ({ nombre: p.nombre, valor: f.costo![p.clave], color: p.color })) : []);

const etiquetaDe = (f: FilaCosto) => `De qué está hecho: ${desglose(f).map((p) => `${p.nombre} ${dolares(p.valor)}`).join(", ")}`;

/** El tope de un producto: el que resulta y, si se ajustó, cuál era. */
function TopeEnTabla({ t }: { t: TopeProducto | null }) {
  if (!t) return <>—</>;
  const guia = guiaDeTope(t);
  return (
    <span className="tabular-nums">
      <span className={t.ajustado ? "font-semibold text-warning" : "font-semibold"}>{dolares(t.tope)}</span>
      <span className="block text-xs text-muted-foreground">{t.ajustado ? `ajustado, antes ${dolares(t.base)}` : t.definido ? "escrito en Cuentas" : "el general"}</span>
      {guia && (
        <span className="block text-xs">
          vigilar {dolares(guia.vigilar)} · <span className="text-destructive">apagar {dolares(guia.apagar)}</span>
        </span>
      )}
    </span>
  );
}

/** La leyenda de los tres colores. */
export function LeyendaDeCostos() {
  return (
    <p className="m-0 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {PARTES.map((p) => (
        <span key={p.clave} className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-[3px]" style={{ background: p.color }} />
          {p.nombre}
        </span>
      ))}
    </p>
  );
}

/**
 * La calculadora de costos de operación (25 nov 2026, pedido de Alcides, de su hoja): cuánto cuesta cada venta que sí se entrega, sumando los anuncios (el CPA de Meta repartido entre lo que se envía y se entrega), los envíos
 * y el costo operativo. Sin el costo del producto, sin precios de venta y sin IVA. Lo que se escribe arriba recalcula la tabla al momento; «Guardar» lo deja para todos.
 */
export function CalculadoraCostos({ productos, entrega, costos, guardados, escribe }: { productos: ProductoVista[]; entrega: EntregasMeta | null; costos: CostosOperacion; guardados: CostosGuardados | null; escribe: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [guardando, iniciar] = useTransition();
  const aTexto = (c: CostosOperacion): Record<keyof CostosOperacion, string> => ({
    envio: String(c.envio),
    cod: String(c.cod),
    operativo: String(c.operativo),
    envioCiudad: c.envioCiudad === undefined ? "" : String(c.envioCiudad),
    envioInterior: c.envioInterior === undefined ? "" : String(c.envioInterior),
    devolucion: c.devolucion === undefined ? "" : String(c.devolucion),
    dano: c.dano === undefined ? "" : String(c.dano),
    cobro: c.cobro === undefined ? "" : String(c.cobro),
    itbms: c.itbms === undefined ? "" : String(c.itbms),
    reserva: c.reserva === undefined ? "" : String(c.reserva),
  });
  const [escrito, setEscrito] = useState(() => aTexto(costos));
  const [orden, setOrden] = useState<Orden | null>(null);
  const [todas, setTodas] = useState(false);
  const revisado = revisarCostos(escrito);
  const usados = "costos" in revisado ? revisado.costos : costos;
  const cambiado = "costos" in revisado && TODOS_LOS_CAMPOS.some((c) => revisado.costos[c] !== costos[c]);
  const conFinanzas = CAMPOS_FINANZAS.some((c) => usados[c.clave] !== undefined);

  const filas = entrega ? filasDeCostos(productos.map((p) => ({ clave: p.clave, nombre: p.nombre, gasto: p.r.gasto, compras: p.r.compras })), entrega.productos, entrega.tienda, usados, entrega.economia) : [];
  // Un análisis guardado antes del 27 nov 2026 no trae la venta ni el costo del producto: salen con el siguiente.
  const sinEconomia = !!entrega && !entrega.economia;
  const ordenadas = orden ? ordenarPor(filas, CRITERIOS, [orden], (f) => f.gasto) : filas;
  const visibles = todas ? ordenadas : ordenadas.slice(0, FILAS_A_LA_VISTA);
  // El tope de cada producto: el de Cuentas si se escribió uno; si no, el general ajustado por su envío y entrega (los costos de arriba no lo mueven).
  const topeDe = (clave: string) => {
    const p = productos.find((x) => x.clave === clave);
    return entrega ? topeDeProducto(p?.topeDefinido ? p.tope : undefined, entrega.productos[clave], entrega.tienda) : null;
  };
  const conTienda = filas.some((f) => f.envioDeLaTienda || f.entregaDeLaTienda);
  const columna = (valor: string, texto: string, clase: string) => <ColumnaOrdenable criterio={valor} texto={texto} natural={CRITERIOS.find((c) => c.valor === valor)?.sentido} clase={clase} orden={orden} alElegir={setOrden} />;

  const guardar = () =>
    iniciar(async () => {
      const r = await guardarCostosMeta(escrito);
      if (r.error) mostrarToast(r.error, "destructive");
      else {
        mostrarToast("Costos guardados.");
        router.refresh();
      }
    });

  return (
    <SeccionPlegable titulo="Costo de cada venta entregada" resumen={`Envío ${dolares(usados.envio)} · Operativo ${dolares(usados.operativo)}`} derecha={<span className="hidden sm:inline">Con el costo puesto del producto (Costos de producto) o, si falta, el de Compras</span>} sinRelleno>
      <form
        className="flex flex-wrap items-end gap-3 border-b border-border px-4 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (escribe && cambiado) guardar();
        }}
      >
        {CAMPOS.map((c) => (
          <label key={c.clave} className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            {c.nombre}
            <input type="number" inputMode="decimal" min="0" max="500" step="0.01" value={escrito[c.clave]} onChange={(e) => setEscrito((x) => ({ ...x, [c.clave]: e.target.value }))} className={`${fieldClassSm} w-44 text-foreground`} />
          </label>
        ))}
        <details className="basis-full text-xs" open={conFinanzas || undefined}>
          <summary className="min-h-6 cursor-pointer font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground">Costos de Finanzas{conFinanzas ? "" : " (sin definir: la cuenta es la de siempre)"}</summary>
          <div className="mt-2 flex flex-wrap items-end gap-3">
            {CAMPOS_FINANZAS.map((c) => (
              <label key={c.clave} className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                {c.nombre}
                <input type="number" inputMode="decimal" min="0" max="500" step="0.01" placeholder="Sin definir" value={escrito[c.clave]} onChange={(e) => setEscrito((x) => ({ ...x, [c.clave]: e.target.value }))} className={`${fieldClassSm} w-44 text-foreground`} />
              </label>
            ))}
          </div>
        </details>
        {escribe && cambiado && (
          <>
            <button type="submit" disabled={guardando} className="min-h-9 cursor-pointer rounded-md bg-foreground px-4 py-1.5 text-xs font-medium text-background hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 disabled:opacity-60">
              {guardando ? "Guardando…" : "Guardar para todos"}
            </button>
            <button type="button" onClick={() => setEscrito(aTexto(costos))} className="min-h-9 cursor-pointer rounded-md border border-border-control bg-card px-4 py-1.5 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground">
              Descartar
            </button>
          </>
        )}
        <p className="m-0 min-w-0 flex-1 basis-56 text-xs text-muted-foreground" aria-live="polite">
          {"error" in revisado ? (
            <span className="font-medium text-destructive">{revisado.error}</span>
          ) : cambiado ? (
            escribe ? "Prueba sin guardar: la tabla ya usa estos valores." : "Prueba solo para ti: la tabla ya usa estos valores."
          ) : guardados ? (
            `Guardados${guardados.por ? ` por ${guardados.por}` : ""} el ${horaDeMeta(guardados.en)}.`
          ) : (
            "Son los valores de la hoja de la calculadora; todavía nadie ha guardado otros."
          )}
        </p>
      </form>

      {!entrega ? (
        <p className="m-0 px-4 py-4 text-sm text-muted-foreground" role="status">
          Leyendo los pedidos de la tienda…
        </p>
      ) : (
        <>
          {entrega.tienda.envio === null && (
            <p className="m-0 border-b border-border bg-warning-soft px-4 py-2 text-xs text-warning">
              Todavía no hay porcentaje de envío: se calcula con el siguiente análisis. Para tenerlo ya, pulsa «Actualizar el análisis ahora» en Hallazgos.
            </p>
          )}
          {sinEconomia && (
            <p className="m-0 border-b border-border bg-primario-suave px-4 py-2 text-xs text-foreground">
              La venta y el costo del producto salen con el siguiente análisis. Para tenerlos ya, pulsa «Actualizar el análisis ahora» en Hallazgos.
            </p>
          )}
          {filas.length === 0 ? (
            <p className="m-0 px-4 py-4 text-sm text-muted-foreground">Ningún producto de esta vista gastó en el periodo elegido.</p>
          ) : (
            <>
              {/* En el celular, una tarjeta por producto con lo que importa primero: lo que cuesta cada venta. */}
              <ul role="list" aria-label="Costo de cada venta entregada por producto" className="m-0 flex list-none flex-col divide-y divide-border p-0 md:hidden">
                {visibles.map((f) => (
                  <li key={f.clave} className="flex flex-col gap-1.5 px-4 py-3 text-xs tabular-nums">
                    <p className="m-0 flex items-baseline justify-between gap-3">
                      <span className="min-w-0 break-words text-sm font-medium">
                        {f.nombre}
                        <Suplemento nombre={f.nombre} />
                      </span>
                      <span className="shrink-0 text-sm font-semibold">{plata(f.costo?.total)}</span>
                    </p>
                    {f.costo && <BarraApilada partes={desglose(f)} alto={5} etiqueta={etiquetaDe(f)} />}
                    <p className="m-0 text-muted-foreground">
                      CPA de Meta {f.cpa === null ? "sin compras" : dolares(f.cpa)} · CPA real {plata(f.costo?.cpaReal)} · envíos {plata(f.costo?.envios)} · operativo {plata(f.costo?.operativo)}
                    </p>
                    <p className="m-0 text-muted-foreground">
                      Envía {pct(f.envio)}
                      {f.envioDeLaTienda ? "*" : ""} · entrega {pct(f.entrega)}
                      {f.entregaDeLaTienda ? "*" : ""} · gastó {dolares(f.gasto)}
                    </p>
                    {f.rentabilidad && (
                      <p className={`m-0 ${f.rentabilidad.pierde ? "font-medium text-destructive" : "text-muted-foreground"}`}>
                        Venta {dolares(f.rentabilidad.venta)} · producto {dolares(f.rentabilidad.producto)} · utilidad bruta {conSigno(f.rentabilidad.paraAnuncios)} ({pct(margenBruto(f.rentabilidad))}) · deja {conSigno(f.rentabilidad.ganancia)} por venta · no pierde hasta un CPA de {dolares(f.rentabilidad.cpaParaNoPerder)}
                      </p>
                    )}
                    {f.rentabilidad && (
                      <p className="m-0 flex flex-wrap items-baseline gap-1.5">
                        <span className="text-muted-foreground">Precio más bajo</span>
                        <PrecioMasBajo f={f} tope={topeDe(f.clave)?.tope ?? null} />
                      </p>
                    )}
                    <p className="m-0 flex flex-wrap items-baseline gap-1.5">
                      <span className="text-muted-foreground">CPA tope</span>
                      <TopeEnTabla t={topeDe(f.clave)} />
                      <Cuidado estado={estadoDeFila(f, topeDe(f.clave)?.tope ?? null)} />
                      <SinReglas f={f} />
                    </p>
                  </li>
                ))}
              </ul>
              <div className="hidden overflow-x-auto md:block">
                <table className="tabla-datos w-full min-w-[100rem] border-collapse text-sm">
                  <caption className="sr-only">Costo de cada venta entregada por producto, en el periodo elegido</caption>
                  <thead>
                    <tr className="border-b border-border text-left text-xs text-muted-foreground">
                      {columna("nombre", "Producto", "px-4 py-2 text-left")}
                      {columna("gasto", "Gasto", "px-3 py-2 text-right")}
                      {columna("cpa", "CPA de Meta", "px-3 py-2 text-right")}
                      {columna("envio", "% envío", "px-3 py-2 text-right")}
                      {columna("entrega", "% entrega", "px-3 py-2 text-right")}
                      {columna("cpaReal", "CPA real", "px-3 py-2 text-right")}
                      <th scope="col" className="px-3 py-2 text-right font-medium">Envíos</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">Operativo</th>
                      {columna("total", "Costo por venta entregada", "px-3 py-2 text-right")}
                      <th scope="col" className="px-3 py-2 text-right font-medium">Venta</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">Precio más bajo</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">Producto</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">Utilidad bruta</th>
                      {columna("ganancia", "Ganancia por venta entregada", "px-3 py-2 text-right")}
                      {columna("noPerder", "CPA para no perder", "px-3 py-2 text-right")}
                      <th scope="col" className="px-3 py-2 text-right font-medium">CPA tope</th>
                      <th scope="col" className="px-4 py-2 text-left font-medium">Cuidado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {visibles.map((f) => (
                      <tr key={f.clave} className="tabular-nums">
                        <th scope="row" className="max-w-[18rem] px-4 py-2.5 text-left font-medium">
                          <span className="block truncate" title={f.nombre}>
                            {f.nombre}
                          </span>
                          <Suplemento nombre={f.nombre} />
                        </th>
                        <td className="px-3 py-2.5 text-right">{dolares(f.gasto)}</td>
                        <td className="px-3 py-2.5 text-right">{f.cpa === null ? "Sin compras" : dolares(f.cpa)}</td>
                        <td className="px-3 py-2.5 text-right">
                          {pct(f.envio)}
                          {f.envioDeLaTienda && <abbr title="El de toda la tienda: este producto tiene pocos pedidos" className="no-underline">*</abbr>}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {pct(f.entrega)}
                          {f.entregaDeLaTienda && <abbr title="El de toda la tienda: este producto tiene pocos pedidos" className="no-underline">*</abbr>}
                        </td>
                        <td className="px-3 py-2.5 text-right">{plata(f.costo?.cpaReal)}</td>
                        <td className="px-3 py-2.5 text-right">{plata(f.costo?.envios)}</td>
                        <td className="px-3 py-2.5 text-right">{plata(f.costo?.operativo)}</td>
                        <td className="px-3 py-2.5 text-right">
                          <span className="block font-semibold">{plata(f.costo?.total)}</span>
                          {f.costo && (
                            <span className="mt-1 ml-auto block w-36">
                              <BarraApilada partes={desglose(f)} alto={5} etiqueta={etiquetaDe(f)} />
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right" title={origenDe(f)}>
                          {plata(f.economia && f.economia.pedidos >= MIN_PEDIDOS_RENTABILIDAD ? f.economia.venta : null)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <PrecioMasBajo f={f} tope={topeDe(f.clave)?.tope ?? null} />
                        </td>
                        <td className="px-3 py-2.5 text-right" title={origenDe(f)}>
                          {f.economia?.costoProducto != null ? (
                            <>
                              <span className="block">{dolares(f.economia.costoProducto)}</span>
                              <span className="block text-xs text-muted-foreground">{f.economia.fuente === "matriz" ? "de la Matriz" : f.economia.fuente === "hoja" ? `costo puesto · ${f.economia.unidades ?? 1} ud.` : `${f.economia.unidades ?? 1} ud. por pedido`}</span>
                            </>
                          ) : (
                            <span className="text-muted-foreground">{f.economia?.costoUnitario != null ? `${dolares(f.economia.costoUnitario)} por unidad` : "Sin costo"}</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {f.rentabilidad ? (
                            <>
                              <span className={`block font-semibold ${f.rentabilidad.paraAnuncios < 0 ? "text-destructive" : ""}`}>{conSigno(f.rentabilidad.paraAnuncios)}</span>
                              <span className="block text-xs text-muted-foreground">margen {pct(margenBruto(f.rentabilidad))}</span>
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <Rentable f={f} />
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {f.rentabilidad ? <span className={`font-semibold ${f.cpa !== null && f.cpa > f.rentabilidad.cpaParaNoPerder ? "text-destructive" : ""}`}>{dolares(f.rentabilidad.cpaParaNoPerder)}</span> : "—"}
                          {f.rentabilidad?.cpaMaximo !== undefined && <span className="block text-xs text-muted-foreground">máximo {dolares(f.rentabilidad.cpaMaximo)}</span>}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <TopeEnTabla t={topeDe(f.clave)} />
                        </td>
                        <td className="px-4 py-2.5 text-left">
                          <span className="flex flex-col items-start gap-1">
                            <Cuidado estado={estadoDeFila(f, topeDe(f.clave)?.tope ?? null)} />
                            <SinReglas f={f} />
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border px-4 py-2.5">
                <LeyendaDeCostos />
                {conTienda && <p className="m-0 text-xs text-muted-foreground">* Porcentaje de toda la tienda (el producto tiene pocos pedidos).</p>}
                {filas.length > FILAS_A_LA_VISTA && (
                  <button type="button" aria-expanded={todas} onClick={() => setTodas((v) => !v)} className="ml-auto min-h-8 cursor-pointer rounded-md border border-border-control bg-card px-3 py-1 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground">
                    {todas ? "Ver menos" : `Ver los ${filas.length} productos`}
                  </button>
                )}
              </div>
            </>
          )}
          <details className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
            <summary className="min-h-6 cursor-pointer font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground">Cómo se calcula</summary>
            <ul className="m-0 mt-1.5 flex list-disc flex-col gap-1 pl-5">
              <li>% de envío: pedidos enviados entre los ya decididos (enviados, cancelados o sin gestionar). % de entrega: entregados entre entregados y devueltos. Pedidos de la tienda de los últimos 180 días.</li>
              <li>CPA real = CPA de Meta ÷ (% de envío × % de entrega).</li>
              <li>Envíos = envío + comisión × % de entrega + (1 − % de entrega) × envío.</li>
              <li>Costos de Finanzas (opcionales; vacíos no cambian nada). Con el envío en ciudad y al interior, el envío de cada producto es la mezcla según a dónde van sus pedidos (por la etiqueta de zona; con menos de 10 pedidos con zona, el envío único). A los envíos se suman la comisión de cobro (% de la venta) y, por cada pedido que no se entrega, el flete de regreso o fallido y la parte del producto que se pierde. Con el ITBMS, la venta cuenta sin el impuesto (precio ÷ (1 + %)).</li>
              <li>CPA máximo = (utilidad bruta − utilidad mínima) × % de envío × % de entrega: el CPA de Meta más alto que todavía deja la utilidad mínima por venta entregada. Solo sale si se escribe la utilidad mínima; pasar de él cuenta como «Margen fino».</li>
              <li>Costo por venta entregada = CPA real + envíos + costo operativo.</li>
              <li>Venta: lo que se cobra por pedido, con los pedidos entregados de solo ese producto de los últimos 180 días (hacen falta al menos 5). Producto: costo por unidad × unidades del pedido; un 2x1 o un «PACK 2» cuenta como 2 unidades. El costo es el costo puesto de Costos de producto (compra, impuestos, envío y financiamiento de la última compra que llegó; solo Panamá); si no está ahí, el promedio de Compras (primero el del país); si no hay, el de la Matriz, que puede estar desactualizado. Sin flete ni IVA.</li>
              <li>Utilidad bruta = venta − producto − envíos − operativo (sin los anuncios). Reglas de producto: venta de $22.99 o más, utilidad bruta de $4 o más, margen bruto de 15 % o más y utilidad bruta al menos igual a lo que cuesta el producto.</li>
              <li>Ganancia por venta entregada = venta − producto − costo por venta entregada. En rojo y con «pierde»: con el CPA de ahora se pierde plata en cada venta.</li>
              <li>CPA para no perder = (venta − producto − envíos − operativo) × % de envío × % de entrega: el CPA de Meta más alto con el que una venta entregada todavía no pierde. Por ahora solo informa: no cambia el CPA tope ni lo que el sistema recomienda apagar.</li>
              <li>Cuidado: «Pierde» = con el CPA de ahora cada venta entregada pierde plata; «Margen fino» = el CPA ya va en el 85 % o más del límite para no perder; «Sobre el tope, rentable» = pasa del tope pero todavía deja ganancia. Los mismos avisos salen en las sugerencias, las fichas, «Por qué empeora» y el chat de Hallazgos.</li>
              <li>CPA tope: el general ($10) baja como mucho a $9 en el producto al que le llegan menos ventas que a la tienda (% de envío × % de entrega): $1 si le llegan un 25 % menos o peor, y en proporción si es menos. Nunca sube, uno escrito en Cuentas se usa tal cual y los costos de arriba no lo cambian. Con ese tope el sistema decide qué apagar y qué no tocar.</li>
            </ul>
          </details>
        </>
      )}
    </SeccionPlegable>
  );
}
