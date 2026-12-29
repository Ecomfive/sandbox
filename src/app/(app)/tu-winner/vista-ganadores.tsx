"use client";

import { useMemo, useState } from "react";
import { esSuplemento } from "@/lib/testing/suplementos";
import { useToast } from "@/components/ui/toast";
import { conMarca, sinMarca } from "@/lib/tuwinner/marca-comprado";
import { enviarTuWinnerASeleccion, marcarCompradoTuWinner } from "./actions";
import { EnlaceSeleccion } from "./enlace-seleccion";
import { Bandera } from "@/components/paises/bandera";
import { PAISES_TUWINNER, saltoDeStock, type PaisTuWinner } from "@/lib/tuwinner/tuwinner";
import type { EstadoGanador, Ganador } from "./datos";
import { fechaCorta, n, NOMBRE_PAIS, precioPais, testBueno } from "./formato";
import { ConFotoGrande, EtiquetasGanador, FotoProducto, Spark } from "./piezas";

type Filtro = "todos" | EstadoGanador | "ya" | "buen_test" | "suplementos" | "revisar" | "salto";
const FILTROS: [Filtro, string][] = [
  ["todos", "Todos"],
  ["no", "Candidatos: no los tenemos"],
  ["suplementos", "Suplementos que no tenemos"],
  ["revisar", "Por revisar: se parecen a lo nuestro"],
  ["ya", "Ya los tenemos"],
  ["buen_test", "Buen rendimiento"],
  ["nuestro", "Nuestros"],
  ["salto", "Con salto de stock"],
];
/** Candidato: no lo tenemos ni se parece a algo nuestro (24 dic 2026, Hernán: entre los candidatos salían productos ya vendidos). */
const esCandidato = (x: Ganador) => x.estado === "no" && !x.pareceA;
/**
 * 15 dic 2026 (Hernán): lo que ya tenemos (nuestro, en Producto, comprado, publicado o testeado) cuenta como testeado o comprado; los candidatos para
 * Selección son solo los que no tenemos. «Buen rendimiento»: nuestro test fue winner o pasó a Compras.
 */
const pasaFiltro = (x: Ganador, f: Filtro) =>
  f === "todos" ? true : f === "no" ? esCandidato(x) : f === "suplementos" ? esCandidato(x) && esSuplemento(x.nombre) : f === "salto" ? !!saltoDeStock(x.dias) : f === "revisar" ? x.estado === "no" && !!x.pareceA : f === "ya" ? x.estado === "nuestro" || x.estado === "tenemos" : f === "buen_test" ? testBueno(x.test) : x.estado === f;
type Vista = "todos" | PaisTuWinner;

/** Sigue en la lista, marcado: sus ventas pueden ser un ajuste del inventario del proveedor. */
function AvisoSalto({ dias }: { dias: Ganador["dias"] }) {
  const s = saltoDeStock(dias);
  if (!s) return null;
  return (
    <div className="etiquetas" style={{ marginTop: 3 }}>
      <span className="et no">Salto de stock</span>
      <span className="meta">
        El {Math.round(s.parte * 100)} % salió en un solo día ({fechaCorta(s.dia)}): puede ser un ajuste de inventario.
      </span>
    </div>
  );
}

/**
 * «Ganadores» de Tu Winner (igual al boceto): el país (Panamá, México, Colombia, Ecuador y Guatemala; Costa Rica no está en Tu Winner), el resumen, los filtros y la lista ordenada por
 * ventas de 7 días con su línea de ventas por día, stock y cómo está cada uno en el sistema.
 */
export function VistaGanadores({ ganadores: leidos, puedeSeleccion, puedeMarcar }: { ganadores: Record<PaisTuWinner, Ganador[]>; puedeSeleccion: boolean; puedeMarcar: boolean }) {
  const { mostrarToast } = useToast();
  const [enviando, setEnviando] = useState<string | null>(null);
  const [enviadas, setEnviadas] = useState<Record<string, string>>({});
  const [tenemos, setTenemos] = useState<Record<string, string>>({});
  async function aSeleccion(x: Ganador, esOtro = false) {
    const k = `${x.pais}|${x.dropiId}`;
    setEnviando(k);
    const r = await enviarTuWinnerASeleccion(x.pais, x.dropiId, esOtro).catch(() => ({ error: "No se pudo. Inténtalo de nuevo." }));
    setEnviando(null);
    if ("codigo" in r) {
      setEnviadas((e) => ({ ...e, [k]: r.codigo }));
      return mostrarToast(`${r.codigo} quedó en Selección de productos.`);
    }
    if (/^Ya /.test(r.error)) return setTenemos((e) => ({ ...e, [k]: r.error }));
    mostrarToast(r.error, "destructive");
  }
  // «Ya lo compramos» (29 dic 2026, Hernán): lo marcado en esta visita se ve al momento (quién lo marcó, o null si se deshizo), sin recargar la lista.
  const [marcas, setMarcas] = useState<Record<string, string | null>>({});
  const [marcando, setMarcando] = useState<string | null>(null);
  const ganadores = useMemo(() => {
    const una = (x: Ganador) => {
      const por = marcas[`${x.pais}|${x.dropiId}`];
      return por === undefined ? x : por === null ? sinMarca(x) : conMarca(x, por);
    };
    return Object.fromEntries(PAISES_TUWINNER.map((p) => [p, leidos[p].map(una)])) as Record<PaisTuWinner, Ganador[]>;
  }, [leidos, marcas]);
  async function marcar(x: Ganador, comprado: boolean) {
    const k = `${x.pais}|${x.dropiId}`;
    setMarcando(k);
    const r = await marcarCompradoTuWinner(x.pais, x.dropiId, comprado).catch(() => ({ error: "No se pudo. Inténtalo de nuevo." }));
    setMarcando(null);
    if ("error" in r) return mostrarToast(r.error, "destructive");
    setMarcas((m) => ({ ...m, [k]: comprado ? r.por : null }));
    mostrarToast(comprado ? `«${x.nombre}» quedó como Ya comprado.` : `«${x.nombre}» volvió a como estaba.`);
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
  /** El sistema lo tomó por algo nuestro, pero es otro producto (otra marca o fórmula): va a Selección con esa decisión (29 dic 2026, Hernán). */
  const botonOtro = (x: Ganador) => (
    <button type="button" className="deshacer" disabled={enviando === `${x.pais}|${x.dropiId}`} onClick={() => void aSeleccion(x, true)}>
      {enviando === `${x.pais}|${x.dropiId}` ? "Enviando…" : "Es otro producto: a Selección"}
    </button>
  );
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
                <AvisoSalto dias={x.dias} />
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
                      <EnlaceSeleccion codigo={enviadas[`${x.pais}|${x.dropiId}`]} />
                    </div>
                  ) : tenemos[`${x.pais}|${x.dropiId}`] ? (
                    <div className="comparar">
                      {tenemos[`${x.pais}|${x.dropiId}`]} {botonOtro(x)}
                    </div>
                  ) : (
                    puedeSeleccion && (
                      <button className="btn" type="button" style={{ minHeight: 28, marginTop: 4 }} disabled={enviando === `${x.pais}|${x.dropiId}`} onClick={() => void aSeleccion(x)}>
                        {enviando === `${x.pais}|${x.dropiId}` ? "Revisando…" : "A Selección"}
                      </button>
                    )
                  ))}
                {puedeMarcar && x.estado === "no" && (
                  <button className="btn" type="button" style={{ minHeight: 28, marginTop: 4, marginLeft: 4 }} disabled={marcando === `${x.pais}|${x.dropiId}`} onClick={() => void marcar(x, true)}>
                    {marcando === `${x.pais}|${x.dropiId}` ? "Guardando…" : "Ya lo compramos"}
                  </button>
                )}
                {x.estado === "tenemos" && !x.marcado && !x.enSeleccion && puedeSeleccion && (
                  <div className="comparar">{enviadas[`${x.pais}|${x.dropiId}`] ? <EnlaceSeleccion codigo={enviadas[`${x.pais}|${x.dropiId}`]} /> : botonOtro(x)}</div>
                )}
                {x.marcado && (
                  <div className="comparar">
                    Lo marcó {x.marcado.por}
                    {puedeMarcar && (
                      <>
                        {" · "}
                        <button type="button" className="deshacer" disabled={marcando === `${x.pais}|${x.dropiId}`} onClick={() => void marcar(x, false)}>
                          Deshacer
                        </button>
                      </>
                    )}
                  </div>
                )}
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
        <b>«Ventas»</b> es lo que bajó el stock en Dropi en 7 días, como lo calcula Tu Winner; en verde, los días en que el proveedor reabasteció. <b>«Salto de stock»</b>: casi todo salió en un solo día, así que puede ser un ajuste de su
        inventario y no ventas. <b>«Nosotros»</b> son nuestras
        ventas del mismo producto en Ventas Proveeduría esa semana. <b>«Test»</b> es nuestro resultado en Test productos (winner, falló, testeando). Lo que ya tenemos (en Producto, comprado, publicado o testeado) no se vuelve a testear: aunque no tenga stock. «Por revisar» son los que se parecen a algo nuestro y hay que mirar antes: si ya lo trajimos, «Ya lo compramos» lo deja en verde como «Ya comprado». Los candidatos son los que no tenemos, y «A Selección» los manda a evaluar. Costa
        Rica no está en Tu Winner.
      </p>
    </section>
  );
}
