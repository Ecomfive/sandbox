"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CodigosProducto } from "@/components/ui/codigos-producto";
import { MiniaturaFoto } from "@/components/ui/miniatura-foto";
import { anilloFoco, fieldClass, fieldClassSm, labelClassSm } from "@/components/ui/field";
import { CampoSkuMaestro, ProveedorSkusMaestros, type OpcionSkuMaestro } from "@/components/ui/selector-sku-maestro";
import { useLineasArriba } from "@/components/ui/usar-lineas-arriba";
import { Ventana } from "@/components/ui/ventana";
import { textoCaja, type CajaGuardada } from "@/lib/wms/cajas";
import { crearRemision } from "./actions";

export interface BodegaRemision {
  id: string;
  nombre: string;
}

/** Lo que hay disponible de cada producto en cada bodega propia: `{ [bodega]: { [producto]: unidades } }`. */
export type StockPorBodega = Record<string, Record<string, number>>;

/** Las cajas de cada producto en cada bodega propia: `{ [bodega]: { [producto]: cajas } }` (migración 0236). */
export type CajasPorBodega = Record<string, Record<string, CajaGuardada[]>>;

interface Linea {
  sku: OpcionSkuMaestro;
  cantidad: string;
  /** Cuántas cajas se eligieron de cada grupo guardado: `{ [id de la caja]: cuántas }`. */
  elegidas: Record<string, string>;
  /** Unidades sueltas de una caja más de cada grupo, que se abre: `{ [id de la caja]: cuántas }` (migración 0248). */
  sueltas: Record<string, string>;
}

/**
 * «Nueva remisión»: de qué bodega sale, a cuál va y los productos con sus cantidades. Al crearla ofrece el papel que va con la carga. Con `plataformas`, también puede salir de una
 * plataforma hacia otra (migración 0242; es un documento, así que el movimiento se hace allá) o hacia una bodega propia: un **retiro** (migración 0364), que entra al inventario
 * al confirmar lo que llegó. En un retiro se elige cualquier producto y no hay tope: la lectura de la plataforma puede venir ya descontada.
 */
export function NuevaRemision({ propias, externas, plataformas = [], productos, paraRetiro = [], stock, cajas }: { propias: BodegaRemision[]; externas: BodegaRemision[]; plataformas?: BodegaRemision[]; productos: OpcionSkuMaestro[]; paraRetiro?: OpcionSkuMaestro[]; stock: StockPorBodega; cajas: CajasPorBodega }) {
  const router = useRouter();
  const [abierta, setAbierta] = useState(false);
  const [desde, setDesde] = useState(propias[0]?.id ?? "");
  const [hacia, setHacia] = useState(externas.length === 1 ? externas[0].id : (externas.find((b) => /dropi/i.test(b.nombre))?.id ?? ""));
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [notas, setNotas] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creada, setCreada] = useState<{ id: string; numero: string } | null>(null);
  const { buscador, enfocarCantidadDe, volverAlBuscador } = useLineasArriba(lineas);
  const [pendiente, empezar] = useTransition();

  const dePlataforma = plataformas.some((b) => b.id === desde);
  const destinos = externas.filter((b) => b.id !== desde);
  const retiro = dePlataforma && propias.some((b) => b.id === hacia);
  const hay = (sku: string) => stock[desde]?.[sku] ?? 0;
  const numero = (t: string) => Number(t);
  const cajasDe = (sku: string) => cajas[desde]?.[sku] ?? [];
  const entero = (t: string | undefined) => (t ? numero(t) : 0);
  const elegidasDe = (l: Linea) =>
    cajasDe(l.sku.id)
      .map((c) => ({ c, n: entero(l.elegidas[c.id]), s: entero(l.sueltas[c.id]) }))
      .filter(({ n, s }) => Number.isInteger(n) && Number.isInteger(s) && n >= 0 && s >= 0 && n + s > 0);
  // Un producto guardado por cajas se manda por cajas: las unidades salen de las que se elijan (7 nov 2026, pedido de Hernán). Las sueltas salen de una caja más, que se abre.
  const cantidadDe = (l: Linea) => (cajasDe(l.sku.id).length ? elegidasDe(l).reduce((t, { c, n, s }) => t + n * c.porCaja + s, 0) : numero(l.cantidad));
  const cajaMal = (l: Linea, c: CajaGuardada) => {
    const n = entero(l.elegidas[c.id]);
    const s = entero(l.sueltas[c.id]);
    return s >= c.porCaja || n + (s > 0 ? 1 : 0) > c.cajas;
  };
  const cajaPasada = (l: Linea) => cajasDe(l.sku.id).some((c) => cajaMal(l, c));
  const pasada = retiro ? undefined : lineas.find((l) => cantidadDe(l) > hay(l.sku.id) || cajaPasada(l));
  const incompleta = lineas.some((l) => !Number.isInteger(cantidadDe(l)) || cantidadDe(l) <= 0);
  const unidades = lineas.reduce((t, l) => t + (Number.isInteger(cantidadDe(l)) ? cantidadDe(l) : 0), 0);
  const totalCajas = lineas.reduce((t, l) => t + elegidasDe(l).reduce((s, { n }) => s + n, 0), 0);
  const falta = !desde ? "Elige de qué bodega sale." : !hacia ? "Elige a qué bodega va." : lineas.length === 0 ? "Agrega al menos un producto." : incompleta ? "Escribe la cantidad o elige las cajas de cada producto." : pasada ? `De ${pasada.sku.codigo} solo hay ${hay(pasada.sku.id).toLocaleString("es-PA")} en esa bodega.` : null;

  function cerrar() {
    setAbierta(false);
    setCreada(null);
    setLineas([]);
    setNotas("");
    setError(null);
  }
  function agregar(sku: OpcionSkuMaestro | null) {
    // El producto nuevo entra arriba, pegado al buscador, con el cursor en su cantidad.
    if (sku && !lineas.some((l) => l.sku.id === sku.id)) {
      enfocarCantidadDe(sku.id);
      setLineas((l) => [{ sku, cantidad: "", elegidas: {}, sueltas: {} }, ...l]);
    }
  }
  function crear() {
    setError(null);
    empezar(async () => {
      const r = await crearRemision({ desde, hacia, notas, lineas: [...lineas].reverse().map((l) => ({ sku: l.sku.id, cantidad: cantidadDe(l), cajas: elegidasDe(l).map(({ c, n, s }) => (s > 0 ? { id: c.id, cajas: n, sueltas: s } : { id: c.id, cajas: n })) })) }).catch(() => ({ error: "No se pudo. Inténtalo de nuevo." }));
      if ("error" in r) return void setError(r.error);
      setCreada(r);
      router.refresh();
    });
  }

  if (!propias.length || !externas.length) return null;
  return (
    <>
      <button type="button" onClick={() => setAbierta(true)} aria-haspopup="dialog" className={`inline-flex min-h-10 items-center rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background ${anilloFoco}`}>
        Nueva remisión
      </button>
      {abierta && (
        <Ventana abierto alCerrar={cerrar} titulo={creada ? `Remisión ${creada.numero}` : "Nueva remisión"} ancho="md">
          {creada ? (
            <div className="flex flex-col gap-4 p-5 text-sm">
              <p className="m-0">
                {retiro ? (
                  <>
                    Quedó <b className="font-medium">en camino</b>. Sácalo en la plataforma. Cuando llegue, abre {creada.numero} y confirma cuántas llegaron: ahí entran a {propias.find((b) => b.id === hacia)?.nombre ?? "la bodega"}.
                  </>
                ) : dePlataforma ? (
                  <>
                    Quedó <b className="font-medium">en camino</b>. El sistema no mueve nada en las plataformas: hay que sacarlo de una y entrarlo en la otra allá. Imprime el papel: va con la carga y ahí anotan lo que recibieron.
                  </>
                ) : (
                  <>
                    Las unidades salieron de la bodega y quedan <b className="font-medium">en camino</b>. Imprime el papel: va con la carga y ahí anotan lo que recibieron.
                  </>
                )}
              </p>
              <div className="flex flex-wrap gap-2">
                <a href={`/imprimir/remision/${creada.id}`} target="_blank" rel="noreferrer" className={`inline-flex min-h-10 items-center rounded-md bg-foreground px-4 py-2 font-medium text-background ${anilloFoco}`}>
                  Imprimir remisión
                </a>
                <button type="button" onClick={cerrar} className={`inline-flex min-h-10 items-center rounded-md border border-border bg-card px-4 py-2 font-medium hover:bg-muted ${anilloFoco}`}>
                  Cerrar
                </button>
              </div>
            </div>
          ) : (
            <form
              className="flex flex-col gap-4 p-5 text-sm"
              onSubmit={(e) => {
                e.preventDefault();
                if (!falta && !pendiente) crear();
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span className={labelClassSm}>Sale de</span>
                  <select
                    value={desde}
                    onChange={(e) => {
                      const nueva = e.target.value;
                      setDesde(nueva);
                      // De una bodega propia solo se remite a una externa.
                      if (hacia === nueva || (propias.some((b) => b.id === nueva) && propias.some((b) => b.id === hacia))) setHacia("");
                    }}
                    className={`${fieldClass} w-full`}
                  >
                    {propias.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.nombre}
                      </option>
                    ))}
                    {plataformas.length > 0 && (
                      <optgroup label="Plataformas">
                        {plataformas.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.nombre}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className={labelClassSm}>Va a</span>
                  <select value={hacia} onChange={(e) => setHacia(e.target.value)} className={`${fieldClass} w-full`}>
                    <option value="" disabled>
                      Elige la bodega
                    </option>
                    {dePlataforma ? (
                      <>
                        <optgroup label="Retiro a bodega propia">
                          {propias.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.nombre}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Otra plataforma">
                          {destinos.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.nombre}
                            </option>
                          ))}
                        </optgroup>
                      </>
                    ) : (
                      destinos.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.nombre}
                        </option>
                      ))
                    )}
                  </select>
                </label>
              </div>
              {dePlataforma && (
                <p className="m-0 text-xs text-muted-foreground">
                  {retiro
                    ? "Retiro de plataforma: entra al inventario cuando confirmes lo que llegó."
                    : "Las unidades disponibles son las de la última lectura de la plataforma. El sistema deja el documento: el movimiento se hace en cada plataforma."}
                </p>
              )}
              <div ref={buscador} className="flex flex-col gap-1">
                <span className={labelClassSm}>Agregar producto</span>
                <ProveedorSkusMaestros opciones={retiro ? paraRetiro : productos}>
                  <CampoSkuMaestro key={lineas.length} valor={null} alCambiar={agregar} etiquetaAria="Agregar producto a la remisión" placeholder="Busca por SKU o nombre" claseContenedor="w-full" />
                </ProveedorSkusMaestros>
              </div>
              {lineas.length > 0 && (
                <ul className="m-0 flex list-none flex-col divide-y divide-border rounded-lg border border-border p-0">
                  {lineas.map((l) => {
                    const pasa = !retiro && cantidadDe(l) > hay(l.sku.id);
                    const guardadas = cajasDe(l.sku.id);
                    return (
                      <li key={l.sku.id} data-linea={l.sku.id} className="flex flex-col gap-2 px-3 py-2">
                        <div className="flex items-center gap-3">
                        <MiniaturaFoto url={l.sku.foto ?? null} nombre={l.sku.nombre} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{l.sku.nombre}</span>
                          <span className="block truncate text-xs text-muted-foreground">{l.sku.codigo}</span>
                          <CodigosProducto numero={l.sku.numero} barras={l.sku.barras} className="block" />
                          <span className={`block text-xs tabular-nums ${pasa ? "text-destructive" : "text-muted-foreground"}`}>{hay(l.sku.id).toLocaleString("es-PA")} {dePlataforma ? "en la plataforma (última lectura)" : "disponibles en la bodega"}</span>
                        </span>
                        {guardadas.length > 0 ? (
                          <span className="w-24 text-right text-sm font-medium tabular-nums">{cantidadDe(l).toLocaleString("es-PA")} u.</span>
                        ) : (
                          <input
                            type="number"
                            inputMode="numeric"
                            min={1}
                            step={1}
                            aria-label={`Unidades de ${l.sku.codigo}`}
                            onKeyDown={volverAlBuscador}
                            value={l.cantidad}
                            onChange={(e) => setLineas((ls) => ls.map((x) => (x.sku.id === l.sku.id ? { ...x, cantidad: e.target.value } : x)))}
                            placeholder="0"
                            className={`${fieldClassSm} w-24 tabular-nums`}
                          />
                        )}
                        <button type="button" aria-label={`Quitar ${l.sku.codigo}`} onClick={() => setLineas((ls) => ls.filter((x) => x.sku.id !== l.sku.id))} className={`min-h-9 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted ${anilloFoco}`}>
                          Quitar
                        </button>
                        </div>
                        {guardadas.length > 0 && (
                          <ul className="m-0 flex list-none flex-col gap-1 rounded-md bg-muted/50 p-2 text-xs">
                            <li aria-hidden="true" className="flex items-center gap-2 text-[11px] text-muted-foreground">
                              <span className="min-w-0 flex-1" />
                              <span className="w-20">Cajas</span>
                              <span className="w-20">Sueltas</span>
                            </li>
                            {guardadas.map((caja) => {
                              const mal = cajaMal(l, caja);
                              return (
                                <li key={caja.id} className="flex items-center gap-2">
                                  <span className={`min-w-0 flex-1 ${mal ? "text-destructive" : ""}`}>
                                    {textoCaja(caja)}
                                    {caja.lugar ? ` · ${caja.lugar}` : ""}
                                  </span>
                                  <input
                                    type="number"
                                    inputMode="numeric"
                                    min={0}
                                    max={caja.cajas}
                                    step={1}
                                    aria-label={`Cajas de ${caja.porCaja} en ${caja.ubicacion} de ${l.sku.codigo}`}
                                    value={l.elegidas[caja.id] ?? ""}
                                    onChange={(e) => setLineas((ls) => ls.map((x) => (x.sku.id === l.sku.id ? { ...x, elegidas: { ...x.elegidas, [caja.id]: e.target.value } } : x)))}
                                    placeholder="0"
                                    className={`${fieldClassSm} w-20 tabular-nums`}
                                  />
                                  <input
                                    type="number"
                                    inputMode="numeric"
                                    min={0}
                                    max={caja.porCaja - 1}
                                    step={1}
                                    aria-label={`Unidades sueltas de una caja de ${caja.porCaja} en ${caja.ubicacion} de ${l.sku.codigo}`}
                                    title={`Se abre una caja de ${caja.porCaja}: salen estas unidades y lo que sobra queda como una caja más chica en ${caja.ubicacion}`}
                                    value={l.sueltas[caja.id] ?? ""}
                                    onChange={(e) => setLineas((ls) => ls.map((x) => (x.sku.id === l.sku.id ? { ...x, sueltas: { ...x.sueltas, [caja.id]: e.target.value } } : x)))}
                                    placeholder="0"
                                    className={`${fieldClassSm} w-20 tabular-nums`}
                                  />
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              <label className="flex flex-col gap-1">
                <span className={labelClassSm}>Notas (salen en el papel)</span>
                <input value={notas} onChange={(e) => setNotas(e.target.value)} maxLength={300} autoComplete="off" placeholder="Ej: transportista, placa o cuántas cajas van" className={`${fieldClass} w-full`} />
              </label>
              {lineas.length > 0 && (
                <p className="m-0 text-xs text-muted-foreground tabular-nums">
                  {lineas.length} {lineas.length === 1 ? "producto" : "productos"} · {unidades.toLocaleString("es-PA")} unidades{totalCajas > 0 ? ` · ${totalCajas.toLocaleString("es-PA")} ${totalCajas === 1 ? "caja" : "cajas"}` : ""}
                </p>
              )}
              {error && (
                <p role="alert" className="m-0 text-destructive">
                  {error}
                </p>
              )}
              {falta && <p className="m-0 text-xs text-muted-foreground">Falta: {falta}</p>}
              <div className="sticky bottom-0 z-10 -mx-5 -mb-5 flex flex-wrap gap-2 border-t border-border bg-card py-3 px-5">
                <button type="submit" disabled={pendiente || !!falta} className={`inline-flex min-h-10 items-center rounded-md bg-foreground px-4 py-2 font-medium text-background disabled:opacity-40 ${anilloFoco}`}>
                  {pendiente ? "Un momento..." : "Crear remisión"}
                </button>
                <button type="button" onClick={cerrar} className={`inline-flex min-h-10 items-center rounded-md border border-border bg-card px-4 py-2 font-medium hover:bg-muted ${anilloFoco}`}>
                  Cancelar
                </button>
              </div>
            </form>
          )}
        </Ventana>
      )}
    </>
  );
}
