"use client";

import { useState } from "react";
import { Bandera } from "@/components/paises/bandera";
import type { PaisTuWinner } from "@/lib/tuwinner/tuwinner";
import type { EstadoGanador, Ganador } from "./datos";
import { n, testBueno } from "./formato";
import { ConFotoGrande, EtiquetasGanador, FotoProducto, Spark } from "./piezas";

type Filtro = "todos" | EstadoGanador | "sin_test" | "buen_test";
const FILTROS: [Filtro, string][] = [
  ["todos", "Todos"],
  ["sin_test", "Sin testear"],
  ["buen_test", "Buen rendimiento"],
  ["no", "No los tenemos"],
  ["tenemos", "Ya en Producto"],
  ["nuestro", "Nuestros"],
];
/** «Sin testear»: no hay test nuestro (los privados no cuentan, no se sabe qué son). «Buen rendimiento»: nuestro test fue winner o pasó a Compras. */
const pasaFiltro = (x: Ganador, f: Filtro) =>
  f === "todos" ? true : f === "sin_test" ? !x.test && x.estado !== "privado" : f === "buen_test" ? testBueno(x.test) : x.estado === f;
type Vista = "todos" | PaisTuWinner;

/**
 * «Ganadores» de Tu Winner (igual al boceto): el país (Panamá, México; Costa Rica no está en Tu Winner), el resumen, los filtros y la lista ordenada por
 * ventas de 7 días con su línea de ventas por día, stock y cómo está cada uno en el sistema.
 */
export function VistaGanadores({ ganadores }: { ganadores: Record<PaisTuWinner, Ganador[]> }) {
  // 14 dic 2026 (pedido de Hernán): todos los países juntos por defecto, para no tener que ir país por país.
  const [vista, setVista] = useState<Vista>("todos");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const todos = vista === "todos" ? [...ganadores.PA, ...ganadores.MX].sort((a, b) => b.ventas7 - a.ventas7) : ganadores[vista];
  const cuenta = (f: Filtro) => todos.filter((x) => pasaFiltro(x, f)).length;
  const tot = todos.reduce((a, x) => a + x.ventas7, 0);
  const lista = todos.filter((x) => pasaFiltro(x, filtro));
  const precio = (x: Ganador) => {
    if (x.precio === null) return null;
    const moneda = x.pais === "PA" ? "$" : "MX$";
    return x.pais === "PA"
      ? `${moneda}${x.precio.toFixed(2)}${x.sugerido !== null ? ` · sugerido ${moneda}${x.sugerido.toFixed(2)}` : ""}`
      : `${moneda}${n(x.precio)}${x.sugerido !== null && x.sugerido !== x.precio ? ` · sugerido ${moneda}${n(x.sugerido)}` : ""}`;
  };
  const elegir = (v: Vista) => {
    setVista(v);
    setFiltro("todos");
  };

  return (
    <section style={{ display: "grid", gap: 16 }}>
      <div className="paises">
        <button type="button" className="pais" aria-pressed={vista === "todos"} onClick={() => elegir("todos")}>
          Todos los países <span className="n">{n(ganadores.PA.length + ganadores.MX.length)} ganadores</span>
        </button>
        {(["PA", "MX"] as const).map((c) => (
          <button key={c} type="button" className="pais" aria-pressed={vista === c} onClick={() => elegir(c)}>
            <Bandera codigo={c} /> {c === "PA" ? "Panamá" : "México"} <span className="n">{n(ganadores[c].length)} ganadores</span>
          </button>
        ))}
        <button type="button" className="pais" disabled title="Tu Winner no tiene Costa Rica">
          <Bandera codigo="CR" /> Costa Rica <span className="n">sin datos</span>
        </button>
      </div>

      <div className="cifras">
        {(
          [
            ["Ganadores", n(todos.length), `${n(tot)} ventas en 7 días`],
            ["Sin testear", n(cuenta("sin_test")), "Ganadores que todavía no pasaron por Test productos"],
            ["Buen rendimiento", n(cuenta("buen_test")), "Nuestro test fue winner o ya pasó a Compras"],
            ["No los tenemos", n(cuenta("no")), "Candidatos para Selección de productos"],
          ] as const
        ).map(([t, v, d]) => (
          <div key={t} className="cifra">
            <span className="t">{t}</span>
            <span className="v">{v}</span>
            <span className="d">{d}</span>
          </div>
        ))}
      </div>

      <div className="filtros">
        {FILTROS.map(([k, t]) => (
          <button key={k} type="button" className="chip" aria-pressed={filtro === k} onClick={() => setFiltro(k)}>
            {t}
            {k !== "todos" && <span className="n"> {n(cuenta(k))}</span>}
          </button>
        ))}
        <span className="meta" style={{ marginLeft: "auto" }}>
          Ordenado por ventas de 7 días
        </span>
      </div>

      <div className="lista">
        <div className="fila cab">
          <span>#</span>
          <span />
          <span>Producto</span>
          <span className="col-graf">Ventas por día</span>
          <span className="num">Ventas 7 d</span>
          <span className="num col-stock">Stock</span>
          <span className="col-et">En el sistema</span>
        </div>
        {lista.length ? (
          lista.map((x) => (
            <div key={`${x.pais}-${x.dropiId}`} className="fila">
              <span className="rank" title={`N.º ${x.posicion} de ${x.pais === "PA" ? "Panamá" : "México"} en Tu Winner`}>
                {vista === "todos" && <Bandera codigo={x.pais} className="mr-1 inline-block align-[-2px]" />}
                {x.posicion}
              </span>
              <FotoProducto src={x.foto} nombre={x.nombre} />
              <span style={{ minWidth: 0 }}>
                {/* Pasar el cursor por el nombre también muestra la foto grande. */}
                <ConFotoGrande src={x.foto} claseEnvoltura="max-w-full min-w-0">
                  <span className="nombre">{x.nombre}</span>
                </ConFotoGrande>
                <div className="meta">{[x.proveedor, x.plataforma ?? `Dropi ${x.pais}`, `ID ${x.dropiId}`, precio(x)].filter(Boolean).join(" · ")}</div>
              </span>
              <span className="col-graf">
                <Spark dias={x.dias} />
              </span>
              <span className="num">
                <b>{n(x.ventas7)}</b>
              </span>
              <span className="num col-stock">
                {n(x.stock)}
                {x.stock !== null && x.stock < 30 && (
                  <div>
                    <span className="et alerta">Poco stock</span>
                  </div>
                )}
              </span>
              <span className="col-et" style={{ minWidth: 0 }}>
                <EtiquetasGanador g={x} />
              </span>
            </div>
          ))
        ) : (
          <div className="fila">
            <span />
            <span />
            <span className="meta">{todos.length ? "Ninguno con este filtro." : "Todavía no hay ganadores leídos: pulsa «Leer ahora»."}</span>
          </div>
        )}
      </div>
      <p className="nota">
        <b>«Ventas»</b> es lo que bajó el stock en Dropi en 7 días, como lo calcula Tu Winner; en verde, los días en que el proveedor reabasteció. <b>«Nosotros»</b> son nuestras
        ventas del mismo producto en Ventas Proveeduría esa semana. <b>«Test»</b> es nuestro resultado en Test productos (winner, falló, testeando) o «Sin testear». Costa
        Rica no está en Tu Winner.
      </p>
    </section>
  );
}
