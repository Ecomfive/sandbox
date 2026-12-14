"use client";

import { numeroProducto } from "@/lib/wms/codigos-producto";
import { useMemo, useState } from "react";
import { BotonBarra, BotonDescargar, MarcoTabla, Pastilla, Punto, claseConFicha, claseTd, claseTh } from "@/components/panel/piezas-panel";
import { anilloFoco } from "@/components/ui/field";
import { formatearFecha } from "@/lib/formato";
import { BuscarIcon } from "@/lib/nav-icons";
import { normalizar } from "@/lib/tabla/motor";
import { AgregarProductoTest } from "./agregar-producto-test";
import { MiniaturaFoto } from "@/components/ui/miniatura-foto";
import type { OpcionSkuMaestro } from "@/components/ui/selector-sku-maestro";
import { ETIQUETA_PRIORIDAD, prioridadDe } from "@/lib/productos-test/automatico";
import { DEF_PRODUCTOS_TEST, ESTADOS, etiquetaEstado, etiquetaTestNumero, TEST_NUMEROS, type FilaProductoTest } from "./def-productos-test";
import { FichaLateralTest } from "./ficha-lateral-test";
import { FichaProductoTest } from "./ficha-producto-test";
import { CPA_OBJETIVO, limpiarCategoria, porcentaje, resultadoDe, usd, type Resultado } from "./informe";

type Columna = "fecha" | "oferta" | "gasto" | "compras" | "cpa" | "ctr" | "hook" | "cvr";
interface Orden {
  columna: Columna;
  sentido: 1 | -1;
}

const POR_PAGINA = 60;
const CHIPS: { resultado: Resultado; etiqueta: string }[] = [
  { resultado: "ganador", etiqueta: "Winners" },
  { resultado: "consulta", etiqueta: "En consulta" },
  { resultado: "fallido", etiqueta: "Fallidos" },
  { resultado: "otro", etiqueta: "Otros estados" },
];
const COLUMNAS: { id: Columna; etiqueta: string; valor: (f: FilaProductoTest) => number | string | null }[] = [
  { id: "fecha", etiqueta: "Fecha test", valor: (f) => f.fechaTest },
  // El precio de la oferta con que se testeó.
  { id: "oferta", etiqueta: "Oferta", valor: (f) => f.metricaOferta },
  { id: "gasto", etiqueta: "Gasto", valor: (f) => f.metricaGasto },
  { id: "compras", etiqueta: "Compras", valor: (f) => f.metricaCompras },
  { id: "cpa", etiqueta: "CPA", valor: (f) => f.metricaCpa },
  { id: "ctr", etiqueta: "CTR", valor: (f) => f.metricaCtr },
  { id: "hook", etiqueta: "Hook", valor: (f) => f.metricaHookRate },
  { id: "cvr", etiqueta: "CVR", valor: (f) => f.metricaCvr },
];

const tonoEstado = (estado: string) => {
  const r = resultadoDe(estado);
  return r === "ganador" ? "exito" : r === "consulta" ? "aviso" : "neutro";
};

const claseSelect = `h-[34px] rounded-lg border border-border bg-card px-2 text-[13px] ${anilloFoco}`;

/** Productos en test: búsqueda, filtros de un toque, orden por columna y la ficha del elegido a la derecha. */
export function ListaProductosTest({
  productos,
  paisId,
  puedeEscribir,
  buscarInicial = "",
  puedeCrearProducto = false,
  opcionesSimples = [],
  opcionesProducto = [],
}: {
  productos: FilaProductoTest[];
  paisId: string;
  puedeEscribir: boolean;
  /** Si puede crear en Producto: «Nuevo producto» abre la misma ficha de Producto y lo deja aquí vinculado. */
  puedeCrearProducto?: boolean;
  opcionesSimples?: OpcionSkuMaestro[];
  /** Todos los productos que se pueden vincular (también compuestos), para decir con cuál está vinculada cada fila. */
  opcionesProducto?: OpcionSkuMaestro[];
  /** Texto con el que abre el campo de búsqueda (lo manda el buscador global con `?buscar=`). */
  buscarInicial?: string;
}) {
  const [busqueda, setBusqueda] = useState(buscarInicial);
  const [chip, setChip] = useState<Resultado | null>(null);
  // Solo los que todavía no están vinculados a su producto de Producto.
  const [sinVincular, setSinVincular] = useState(false);
  const [estado, setEstado] = useState("");
  const [categoria, setCategoria] = useState("");
  const [test, setTest] = useState("");
  const [orden, setOrden] = useState<Orden>({ columna: "fecha", sentido: -1 });
  const [elegido, setElegido] = useState<string | null>(null);
  const [editando, setEditando] = useState<string | null>(null);

  // El SKU de cada producto de Producto, para decir con cuál está vinculado cada fila.
  const skuPorId = useMemo(() => new Map(opcionesProducto.map((o) => [o.id, [o.codigo, numeroProducto(o.numero), o.barras].filter(Boolean).join(" · ")])), [opcionesProducto]);
  const categorias = useMemo(() => [...new Set(productos.map((p) => limpiarCategoria(p.categoria)))].sort((a, b) => a.localeCompare(b)), [productos]);
  const ganadores = useMemo(() => productos.filter((p) => resultadoDe(p.estado) === "ganador"), [productos]);

  const filas = useMemo(() => {
    const q = normalizar(busqueda.trim());
    const col = COLUMNAS.find((c) => c.id === orden.columna)!;
    return productos
      .filter(
        (p) =>
          (!q || normalizar(p.nombre).includes(q)) &&
          (!chip || resultadoDe(p.estado) === chip) &&
          (!sinVincular || !p.skuMaestroId) &&
          (!estado || p.estado === estado) &&
          (!categoria || limpiarCategoria(p.categoria) === categoria) &&
          (!test || p.testNumero === test),
      )
      .sort((a, b) => {
        const x = col.valor(a);
        const y = col.valor(b);
        // Lo que no tiene dato va siempre al final, sin importar el sentido.
        if (x === null && y === null) return a.nombre.localeCompare(b.nombre);
        if (x === null) return 1;
        if (y === null) return -1;
        return x === y ? a.nombre.localeCompare(b.nombre) : (x < y ? -1 : 1) * orden.sentido;
      });
  }, [productos, busqueda, chip, sinVincular, estado, categoria, test, orden]);
  // Los números de la fila de arriba (como en Compras): cuántos hay de cada resultado y cuántos falta vincular a Producto.
  const cuantos = useMemo(() => Object.fromEntries(CHIPS.map((c) => [c.resultado, productos.filter((p) => resultadoDe(p.estado) === c.resultado).length])), [productos]);
  const vinculados = productos.filter((p) => p.skuMaestroId).length;
  const faltan = productos.length - vinculados;

  const visibles = filas.slice(0, POR_PAGINA);
  const idsVisibles = visibles.map((p) => p.id);
  const idFicha = elegido && filas.some((p) => p.id === elegido) ? elegido : (idsVisibles[0] ?? null);
  const producto = productos.find((p) => p.id === idFicha) ?? null;

  function ordenarPor(columna: Columna) {
    setOrden((o) => (o.columna === columna ? { columna, sentido: o.sentido === 1 ? -1 : 1 } : { columna, sentido: -1 }));
  }

  return (
    <div className={claseConFicha}>
      <div className="min-w-0">
        <div className="mb-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Filtros rápidos">
          <BotonBarra
            activo={!chip && !sinVincular}
            onClick={() => {
              setChip(null);
              setSinVincular(false);
            }}
          >
            Total en test <span className="text-muted-foreground tabular-nums">{productos.length}</span>
          </BotonBarra>
          {CHIPS.map((c) => (
            <BotonBarra key={c.resultado} activo={chip === c.resultado} onClick={() => setChip((v) => (v === c.resultado ? null : c.resultado))}>
              {c.etiqueta} <span className="text-muted-foreground tabular-nums">{cuantos[c.resultado]}</span>
            </BotonBarra>
          ))}
          <BotonBarra activo={sinVincular} onClick={() => setSinVincular((v) => !v)}>
            {faltan > 0 && <Punto tono="aviso" />}
            Sin vincular <span className="text-muted-foreground tabular-nums">{faltan}</span>
          </BotonBarra>
        </div>
        <p className="m-0 mb-3 text-xs text-muted-foreground" role="status">
          {productos.length === 0
            ? "Todavía no hay productos en test."
            : faltan === 0
              ? `Todos los productos en test están vinculados a Producto (${productos.length}).`
              : `Productos vinculados a Producto: ${vinculados} de ${productos.length}. Faltan ${faltan}.`}
        </p>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <label className="flex h-[34px] max-w-xs min-w-[12.5rem] flex-[1_1_12.5rem] items-center gap-1.5 rounded-lg border border-border-control bg-card px-2.5 focus-within:ring-2 focus-within:ring-foreground">
            <BuscarIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar producto"
              aria-label="Buscar producto"
              className="w-full bg-transparent text-[13px] outline-none"
            />
          </label>
          <select aria-label="Estado" value={estado} onChange={(e) => setEstado(e.target.value)} className={claseSelect}>
            <option value="">Todos los estados</option>
            {ESTADOS.map((e) => (
              <option key={e.valor} value={e.valor}>
                {e.etiqueta}
              </option>
            ))}
          </select>
          <select aria-label="Categoría" value={categoria} onChange={(e) => setCategoria(e.target.value)} className={`${claseSelect} max-w-[12rem]`}>
            <option value="">Todas las categorías</option>
            {categorias.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <select aria-label="Número de test" value={test} onChange={(e) => setTest(e.target.value)} className={claseSelect}>
            <option value="">Todos los tests</option>
            {TEST_NUMEROS.map((t) => (
              <option key={t.valor} value={t.valor}>
                {t.etiqueta}
              </option>
            ))}
          </select>
          <span className="flex-1" />
          <BotonDescargar def={DEF_PRODUCTOS_TEST} filas={filas} />
          {puedeEscribir && <AgregarProductoTest paisId={paisId} puedeCrearProducto={puedeCrearProducto} opcionesSimples={opcionesSimples} />}
        </div>

        <MarcoTabla ariaLabel="Productos en test">
          <table className="w-full min-w-[56rem] border-collapse">
            <thead>
              <tr>
                <th scope="col" className={claseTh}>Producto</th>
                <th scope="col" className={claseTh}>Test</th>
                <th scope="col" className={claseTh}>Estado</th>
                {COLUMNAS.map((c) => (
                  <th
                    key={c.id}
                    scope="col"
                    aria-sort={orden.columna === c.id ? (orden.sentido === 1 ? "ascending" : "descending") : undefined}
                    className={`${claseTh} ${c.id === "fecha" ? "" : "text-right"}`}
                  >
                    <button type="button" onClick={() => ordenarPor(c.id)} className={`rounded font-[inherit] tracking-[inherit] uppercase ${anilloFoco}`}>
                      {c.etiqueta} {orden.columna === c.id ? (orden.sentido === 1 ? "↑" : "↓") : "↕"}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filas.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-3 py-8 text-center text-sm text-muted-foreground">
                    {productos.length === 0 ? "Todavía no hay productos en test. Usa «Agregar» para registrar el primero." : "Ningún producto coincide con lo que buscas."}
                  </td>
                </tr>
              ) : (
                visibles.map((p) => (
                  <tr
                    key={p.id}
                    tabIndex={0}
                    aria-current={p.id === idFicha ? "true" : undefined}
                    onClick={() => setElegido(p.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setElegido(p.id);
                      }
                    }}
                    className={`cursor-pointer hover:bg-muted aria-[current=true]:bg-accent ${anilloFoco}`}
                  >
                    <td className={claseTd}>
                      {/* La foto al inicio (al pasar el cursor se ve grande), como en Producto. */}
                      <div className="flex items-center gap-3">
                      <MiniaturaFoto url={p.fotoUrl} nombre={p.nombre} />
                      <div className="min-w-0">
                      <span className="block max-w-[26rem] truncate font-medium" title={p.nombre}>{p.nombre}</span>
                      <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                        {limpiarCategoria(p.categoria)}
                        {/* Vinculado a su producto de Producto (con su SKU) o pendiente de vincular. */}
                        {p.skuMaestroId ? (
                          <span className="inline-flex items-center gap-1">
                            <Punto tono="exito" />
                            Vinculado{skuPorId.get(p.skuMaestroId) ? ` · ${skuPorId.get(p.skuMaestroId)}` : ""}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-medium text-foreground">
                            <Punto tono="aviso" />
                            Sin vincular
                          </span>
                        )}
                      </span>
                      </div>
                      </div>
                    </td>
                    <td className={claseTd}>{p.testNumero ? etiquetaTestNumero(p.testNumero) : "—"}</td>
                    <td className={claseTd}>
                      <Pastilla tono={tonoEstado(p.estado)}>{etiquetaEstado(p.estado)}</Pastilla>
                      {/* La prioridad del winner por su CPA (14 dic 2026): ALTA con menos de $2, Normal de $2 a $4. */}
                      {resultadoDe(p.estado) === "ganador" && prioridadDe(p.metricaCpa) && (
                        <span className={`ml-1.5 text-[11px] font-semibold ${prioridadDe(p.metricaCpa) === "alta" ? "text-privado" : "text-muted-foreground"}`}>{ETIQUETA_PRIORIDAD[prioridadDe(p.metricaCpa)!]}</span>
                      )}
                    </td>
                    <td className={claseTd}>{p.fechaTest ? formatearFecha(p.fechaTest) : "—"}</td>
                    <td className={`${claseTd} text-right tabular-nums`}>{p.metricaOferta === null ? "—" : usd(p.metricaOferta)}</td>
                    <td className={`${claseTd} text-right tabular-nums`}>{p.metricaGasto === null ? "—" : usd(p.metricaGasto)}</td>
                    <td className={`${claseTd} text-right tabular-nums`}>{p.metricaCompras ?? "—"}</td>
                    <td className={`${claseTd} text-right tabular-nums`}>
                      {p.metricaCpa === null ? (
                        "—"
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <Punto tono={p.metricaCpa < CPA_OBJETIVO ? "exito" : "peligro"} />
                          {usd(p.metricaCpa)}
                          <span className="sr-only">{p.metricaCpa < CPA_OBJETIVO ? " dentro del objetivo" : " sobre el objetivo"}</span>
                        </span>
                      )}
                    </td>
                    <td className={`${claseTd} text-right tabular-nums`}>{p.metricaCtr === null ? "—" : porcentaje(p.metricaCtr)}</td>
                    <td className={`${claseTd} text-right tabular-nums`}>{p.metricaHookRate === null ? "—" : porcentaje(p.metricaHookRate)}</td>
                    <td className={`${claseTd} text-right tabular-nums`}>{p.metricaCvr === null ? "—" : porcentaje(p.metricaCvr)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </MarcoTabla>
        <p className="px-0.5 py-2 text-xs text-muted-foreground" role="status">
          Mostrando {visibles.length} de {filas.length}
          {filas.length > POR_PAGINA ? " · usa la búsqueda o los filtros para llegar al resto" : ""}
        </p>
      </div>

      <FichaLateralTest
        producto={producto}
        ganadores={ganadores}
        orden={idsVisibles}
        alIr={setElegido}
        alEditar={() => producto && setEditando(producto.id)}
        puedeEscribir={puedeEscribir}
      />
      <FichaProductoTest
        producto={editando ? productos.find((p) => p.id === editando) : undefined}
        orden={idsVisibles}
        paisId={paisId}
        puedeEscribir={puedeEscribir}
        alIr={setEditando}
        alCerrar={() => setEditando(null)}
      />
    </div>
  );
}
