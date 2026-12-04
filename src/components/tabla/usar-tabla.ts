"use client";

import { useMemo, useState } from "react";
import { filtroActivo, normalizar, type DefTabla } from "@/lib/tabla/motor";
import { tamanoDePagina } from "@/lib/tabla/filas-por-pagina";
import { calcularPagina } from "@/lib/tabla/paginacion";
import { agruparFilas, aplicarVista, filasDeLaAgrupacion } from "@/lib/tabla/vista";
import { useFiltros, useVista } from "./ganchos";
import { useFilasPorPagina } from "./usar-filas-por-pagina";

/**
 * Todo lo que necesita una tabla con la barra de herramientas: los filtros y la vista guardados, las filas
 * que quedan tras aplicarlos, los grupos y cuáles están contraídos. Cada módulo solo dibuja las filas.
 */
export function useTablaInteractiva<F>(
  def: DefTabla<F>,
  filas: F[],
  opciones: {
    /** Tope de filas sin filtros ni grupos (sin paginación: el resto se ve con filtros). */
    limiteSinFiltros?: number;
    /** Filas por página cuando no hay filtros ni grupos: `visibles` es la página actual y `paginacion` dice cuál es. Con filtros o grupos se ven todas. */
    porPagina?: number;
    /** Pagina también con filtros o grupos (tablas grandes como Compras): los grupos se arman con las filas de la página. */
    paginarSiempre?: boolean;
  } = {}
) {
  const [filtros, cambiarFiltros] = useFiltros(def);
  const [vista, cambiarVista] = useVista(def);
  // La lupa: busca en todos los textos de la fila (código, nombre…), también entre las cerradas.
  const [busqueda, setBusqueda] = useState("");
  const q = normalizar(busqueda.trim());
  // Buscar por imagen: los ids encontrados, de más a menos parecido (null = sin esa búsqueda).
  const [porImagen, setPorImagen] = useState<string[] | null>(null);
  const hayFiltros = filtros.some(filtroActivo) || q !== "" || porImagen !== null;
  const agrupado = vista.agrupar !== null;

  const resultado = useMemo(() => {
    // Al buscar se busca en todas, abiertas y cerradas (antes, en una tabla con «Cerrados» exclusivo, buscar dejaba solo las
    // cerradas y no se encontraba una compra abierta).
    const r = aplicarVista(def, filas, filtros, vista.mostrarCerrados, q !== "" || porImagen !== null);
    let resultado = r;
    if (q) {
      const textos = def.campos.filter((c) => c.tipo === "texto");
      const coincide = (fila: F) => textos.some((c) => c.tipo === "texto" && normalizar(c.valor(fila)).includes(q));
      resultado = { ...r, filas: r.filas.filter(coincide) };
    }
    if (porImagen && def.imagen) {
      const idDe = def.imagen.id;
      const orden = new Map(porImagen.map((id, i) => [id, i]));
      resultado = { ...resultado, filas: resultado.filas.filter((f) => orden.has(idDe(f))).sort((a, b) => (orden.get(idDe(a)) ?? 0) - (orden.get(idDe(b)) ?? 0)) };
    }
    return resultado;
  }, [def, filas, filtros, vista.mostrarCerrados, q, porImagen]);
  const { limiteSinFiltros, paginarSiempre = false } = opciones;
  // Lo que se lista: agrupando por un campo que muestra solo algunos grupos, lo demás sale de la lista (las tarjetas siguen contando `resultado`).
  const enLista = useMemo(() => filasDeLaAgrupacion(def, resultado.filas, vista.agrupar), [def, resultado.filas, vista.agrupar]);
  // Las filas por página las puede elegir cada persona (50, 100, 500 o todas); sin elección, las de la tabla.
  const [filasElegidas] = useFilasPorPagina();
  const porPagina = opciones.porPagina === undefined ? undefined : tamanoDePagina(filasElegidas, opciones.porPagina);

  // Página pedida: vale solo mientras no cambien los filtros, los cerrados, los grupos ni las filas por página; si cambian, se vuelve a la 1.
  const firmaPagina = JSON.stringify([filtros, vista.mostrarCerrados, vista.agrupar, q, porPagina, porImagen]);
  const [paginaPedida, setPaginaPedida] = useState<{ firma: string; pagina: number }>({ firma: "", pagina: 1 });
  const paginado = porPagina !== undefined && (paginarSiempre || (!hayFiltros && !agrupado));
  // Agrupada, las páginas siguen el orden de los grupos (una fila con varios valores cuenta una vez, en el primero).
  const ordenadas = useMemo(() => {
    if (!paginado || !vista.agrupar) return enLista;
    const vistas = new Set<F>();
    return agruparFilas(def, enLista, vista.agrupar, vista.orden)
      .flatMap((g) => g.filas)
      .filter((f) => (vistas.has(f) ? false : (vistas.add(f), true)));
  }, [paginado, def, enLista, vista.agrupar, vista.orden]);
  const paginacion = useMemo(
    () =>
      paginado
        ? calcularPagina(enLista.length, porPagina, paginaPedida.firma === firmaPagina ? paginaPedida.pagina : 1)
        : null,
    [paginado, porPagina, enLista.length, paginaPedida, firmaPagina]
  );
  const irAPagina = (pagina: number) => setPaginaPedida({ firma: firmaPagina, pagina });

  const visibles = useMemo(() => {
    if (paginacion) return ordenadas.slice(paginacion.inicio, paginacion.fin);
    return hayFiltros || agrupado || limiteSinFiltros === undefined
      ? enLista
      : enLista.slice(0, limiteSinFiltros);
  }, [enLista, ordenadas, paginacion, hayFiltros, agrupado, limiteSinFiltros]);
  const grupos = useMemo(
    () => (vista.agrupar ? agruparFilas(def, visibles, vista.agrupar, vista.orden) : []),
    [def, visibles, vista.agrupar, vista.orden]
  );

  // Grupos contraídos: se olvidan al cambiar el campo de agrupación, porque las claves ya no aplican.
  const [contraidosPor, setContraidosPor] = useState<{ campo: string | null; claves: string[] }>({
    campo: null,
    claves: [],
  });
  const contraidos = new Set(contraidosPor.campo === vista.agrupar ? contraidosPor.claves : []);

  function alternarGrupo(clave: string) {
    if (!vista.agrupar) return;
    const claves = contraidos.has(clave) ? [...contraidos].filter((c) => c !== clave) : [...contraidos, clave];
    setContraidosPor({ campo: vista.agrupar, claves });
  }
  const contraerTodos = () => setContraidosPor({ campo: vista.agrupar, claves: grupos.map((g) => g.clave) });
  const expandirTodos = () => setContraidosPor({ campo: vista.agrupar, claves: [] });

  return {
    filtros,
    cambiarFiltros,
    busqueda,
    setBusqueda,
    porImagen,
    setPorImagen,
    vista,
    cambiarVista,
    hayFiltros,
    agrupado,
    resultado,
    visibles,
    /** Cuál página se ve y de cuántas; `null` si la tabla no está paginada (con filtros, grupos o sin `porPagina`). */
    paginacion,
    irAPagina,
    grupos,
    contraidos,
    alternarGrupo,
    contraerTodos,
    expandirTodos,
  };
}

export type TablaInteractiva<F> = ReturnType<typeof useTablaInteractiva<F>>;
