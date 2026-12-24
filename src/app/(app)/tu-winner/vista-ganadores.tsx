"use client";

import { useState } from "react";
import { esSuplemento } from "@/lib/testing/suplementos";
import { useToast } from "@/components/ui/toast";
import { enviarTuWinnerASeleccion } from "./actions";
import { EnlaceSeleccion } from "./enlace-seleccion";
import { Bandera } from "@/components/paises/bandera";
import { PAISES_TUWINNER, type PaisTuWinner } from "@/lib/tuwinner/tuwinner";
import type { EstadoGanador, Ganador } from "./datos";
import { n, NOMBRE_PAIS, precioPais, testBueno } from "./formato";
import { ConFotoGrande, EtiquetasGanador, FotoProducto, Spark } from "./piezas";

type Filtro = "todos" | EstadoGanador | "ya" | "buen_test" | "suplementos" | "revisar";
const FILTROS: [Filtro, string][] = [
  ["todos", "Todos"],
  ["no", "Candidatos: no los tenemos"],
  ["suplementos", "Suplementos que no tenemos"],
  ["revisar", "Por revisar: se parecen a lo nuestro"],
  ["ya", "Ya los tenemos"],
  ["buen_test", "Buen rendimiento"],
  ["nuestro", "Nuestros"],
];
/** Candidato: no lo tenemos ni se parece a algo nuestro (24 dic 2026, Hernán: entre los candidatos salían productos ya vendidos). */
const esCandidato = (x: Ganador) => x.estado === "no" && !x.pareceA;
/**
 * 15 dic 2026 (Hernán): lo que ya tenemos (nuestro, en Producto, comprado, publicado o testeado) cuenta como testeado o comprado; los candidatos para
 * Selección son solo los que no tenemos. «Buen rendimiento»: nuestro test fue winner o pasó a Compras.
 */
const pasaFiltro = (x: Ganador, f: Filtro) =>
  f === "todos" ? true : f === "no" ? esCandidato(x) : f === "suplementos" ? esCandidato(x) && esSuplemento(x.nombre) : f === "revisar" ? x.estado === "no" && !!x.pareceA : f === "ya" ? x.estado === "nuestro" || x.estado === "tenemos" : f === "buen_test" ? testBueno(x.test) : x.estado === f;
type Vista = "todos" | PaisTuWinner;

/**
 * «Ganadores» de Tu Winner (igual al boceto): el país (Panamá, México, Colombia, Ecuador y Guatemala; Costa Rica no está en Tu Winner), el resumen, los filtros y la lista ordenada por
 * ventas de 7 días con su línea de ventas por día, stock y cómo está cada uno en el sistema.
 */
export function VistaGanadores({ ganadores, puedeSeleccion }: { ganadores: Record<PaisTuWinner, Ganador[]>; puedeSeleccion: boolean }) {
  const { mostrarToast } = useToast();
  const [enviando, setEnviando] = useState<string | null>(null);
  const [enviadas, setEnviadas] = useState<Record<string, string>>({});
  const [tenemos, setTenemos] = useState<Record<string, string>>({});
  async function aSeleccion(x: Ganador) {
    const k = `${x.pais}|${x.dropiId}`;
    setEnviando(k);
    const r = await enviarTuWinnerASeleccion(x.pais, x.dropiId).catch(() => ({ error: "No se pudo. Inténtalo de nuevo." }));
    setEnviando(null);
    if ("codigo" in r) {
      setEnviadas((e) => ({ ...e, [k]: r.codigo }));
      return mostrarToast(`${r.codigo} quedó en Selección de productos, en ${NOMBRE_PAIS[x.pais]}.`);
    }
    if (/^Ya /.test(r.error)) return setTenemos((e) => ({ ...e, [k]: r.error }));
    mostrarToast(r.error, "destructive");
  }
  // 14 dic 2026 (pedido de Hernán): todos los países juntos por defecto, para no tener que ir país por país.
  const [vista, setVista] = useState<Vista>("todos");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  // Todos juntos: por ventas de 7 días (Colombia vende más unidades; el puesto de cada país va junto a la bandera).
  const todos = vista === "todos" ? Object.values(ganadores).flat().sort((a, b) => b.ventas7 - a.ventas7) : ganadores[vista];
  const cuenta = (f: Filtro) => todos.filter((x) => pasaFiltro(x, f)).length;
  const tot = todos.reduce((a, x) => a + x.ventas7, 0);
  const lista = todos.filter((x) => pasaFiltro(x, filtro));
  const precio = (x: Ganador) =>
    x.precio === null ? null : `${precioPais(x.pais, x.precio)}${x.sugerido !== null && x.sugerido !== x.precio ? ` · sugerido ${precioPais(x.pais, x.sugerido)}` : ""}`;
  const elegir = (v: Vista) => {
    setVista(v);
    setFiltro("todos");
  };

  return (
    <section style={{ display: "grid", gap: 16 }}>
      <div className="paises">
        <button type="button" className="pais" aria-pressed={vista === "todos"} onClick={() => elegir("todos")}>
          Todos los países <span className="n">{n(Object.values(ganadores).reduce((a, l) => a + l.length, 0))} ganadores</span>
        </button>
        {PAISES_TUWINNER.map((c) => (
          <button key={c} type="button" className="pais" aria-pressed={vista === c} onClick={() => elegir(c)}>
            <Bandera codigo={c} /> {NOMBRE_PAIS[c]} <span className="n">{n(ganadores[c].length)} ganadores</span>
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
            ["Candidatos", n(cuenta("no")), "No los tenemos: para evaluar en Selección de productos"],
            ["Suplementos", n(cuenta("suplementos")), "Candidatos que son suplementos: el foco, para no dejarle ese mercado a la competencia"],
            ["Ya los tenemos", n(cuenta("ya")), "Comprados (aunque no tengan stock), publicados, en Producto o testeados: no se vuelven a testear"],
            ["Buen rendimiento", n(cuenta("buen_test")), "Nuestro test fue winner o ya pasó a Compras"],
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
              <span className="rank" title={`N.º ${x.posicion} de ${NOMBRE_PAIS[x.pais]} en Tu Winner`}>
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
                {x.estado === "no" &&
                  !x.enSeleccion &&
                  (enviadas[`${x.pais}|${x.dropiId}`] ? (
                    <div className="etiquetas">
                      <EnlaceSeleccion codigo={enviadas[`${x.pais}|${x.dropiId}`]} pais={x.pais} />
                    </div>
                  ) : tenemos[`${x.pais}|${x.dropiId}`] ? (
                    <div className="comparar">{tenemos[`${x.pais}|${x.dropiId}`]}</div>
                  ) : (
                    puedeSeleccion && (
                      <button className="btn" type="button" style={{ minHeight: 28, marginTop: 4 }} disabled={enviando === `${x.pais}|${x.dropiId}`} onClick={() => void aSeleccion(x)}>
                        {enviando === `${x.pais}|${x.dropiId}` ? "Revisando…" : "A Selección"}
                      </button>
                    )
                  ))}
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
        ventas del mismo producto en Ventas Proveeduría esa semana. <b>«Test»</b> es nuestro resultado en Test productos (winner, falló, testeando). Lo que ya tenemos (en Producto, comprado, publicado o testeado) no se vuelve a testear: aunque no tenga stock. «Por revisar» son los que se parecen a algo nuestro y hay que mirar antes. Los candidatos son los que no tenemos, y «A Selección» los manda a evaluar. Costa
        Rica no está en Tu Winner.
      </p>
    </section>
  );
}
