"use client";

import { useCallback, useState } from "react";
import type { IconoComp } from "@/components/tabla/botones-vista";
import { TablaDatos, type ColumnaTabla } from "@/components/tabla/tabla-datos";
import { Badge } from "@/components/ui/badge";
import { KpiCard, KpiGrid } from "@/components/ui/kpi-card";
import { KpiFiltro } from "@/components/ui/kpi-filtro";
import { formatearMoneda } from "@/lib/formato";
import { CalendarioIcon, EnvioIcon, EstadoIcon, TiendaIcon } from "@/lib/nav-icons";
import type { AtajoFiltro } from "@/lib/tabla/atajos";
import { SIN_VALOR, type DefTabla } from "@/lib/tabla/motor";
import type { NombreFilas } from "@/lib/tabla/pie";
import type { FilaDrop } from "@/lib/tienda/logistica-drop";
import { FichaPedido } from "../ficha-pedido";

interface Contexto {
  codigoPais: string;
}

export interface ConteosDrop {
  total: number;
  atencion: number;
  enCamino: number;
  sinGuia: number;
  sinDatos: number;
}

const TONO: Record<string, "destructive" | "warning" | "info" | "success" | "neutral"> = { devolucion: "destructive", novedad: "destructive", estancado: "destructive", reparto: "info", transito: "info", guia: "neutral", sin_guia: "warning", sin_datos: "neutral" };

/** Las situaciones en el orden en que se listan (lo que pide atención primero), con el nombre que se ve en el filtro. */
const SITUACIONES: { valor: string; etiqueta: string }[] = [
  { valor: "devolucion", etiqueta: "En devolución o rechazado" },
  { valor: "novedad", etiqueta: "Con novedad" },
  { valor: "estancado", etiqueta: "Guía generada sin moverse" },
  { valor: "reparto", etiqueta: "En reparto" },
  { valor: "transito", etiqueta: "En tránsito" },
  { valor: "guia", etiqueta: "Guía generada" },
  { valor: "sin_guia", etiqueta: "Sin guía de Drop" },
  { valor: "sin_datos", etiqueta: "iComfly no lo lista" },
];

const gris = <span className="text-muted-foreground">—</span>;

const COLUMNAS: ColumnaTabla<FilaDrop, Contexto>[] = [
  {
    id: "pedido",
    label: "Pedido",
    ocultable: false,
    clase: "font-semibold text-primario whitespace-nowrap",
    // La dirección cambiada que todavía no se pasa a Drop (19 dic 2026): se marca aquí, fuera de la ficha.
    render: (f) =>
      f.cambioDrop ? (
        <span className="inline-flex items-center gap-1.5">
          {f.numero}
          <Badge tone={f.cambioDrop === "error" ? "destructive" : "warning"}>{f.cambioDrop === "error" ? "Dirección: falló en Drop" : "Dirección pendiente en Drop"}</Badge>
        </span>
      ) : (
        f.numero
      ),
  },
  { id: "tienda", label: "Tienda", ocultable: true, oculta: true, clase: "whitespace-nowrap", render: (f) => f.tiendaNombre ?? gris },
  {
    id: "cliente",
    label: "Cliente",
    ocultable: true,
    render: (f) => (
      <span className="block max-w-[14rem] truncate" title={f.cliente ?? undefined}>
        {f.cliente ?? "—"}
      </span>
    ),
  },
  { id: "dias", label: "Días desde el pedido", descripcion: "Días desde que entró el pedido.", ocultable: true, clase: "tabular-nums", render: (f) => f.dias },
  { id: "transportadora", label: "Transportadora", ocultable: true, clase: "whitespace-nowrap", render: (f) => f.transportadora ?? gris },
  { id: "guia", label: "Guía", ocultable: true, clase: "tabular-nums whitespace-nowrap", render: (f) => f.guia ?? gris },
  { id: "estado", label: "Estado de la entrega", ocultable: true, render: (f) => <Badge tone={TONO[f.situacion.clave] ?? "neutral"}>{f.situacion.texto}</Badge> },
  {
    id: "ultimo",
    label: "Último movimiento",
    ocultable: true,
    clase: "text-xs text-muted-foreground",
    render: (f) => (
      <span className="block max-w-[16rem] truncate" title={f.ultimoEvento ?? undefined}>
        {f.ultimoEvento ?? "—"}
      </span>
    ),
  },
  {
    id: "rastreo",
    label: "Dice la transportadora",
    descripcion: "Lo último leído de la página de rastreo de la transportadora (botón de la ficha o actualización automática).",
    ocultable: true,
    clase: "text-xs",
    render: (f) => (f.rastreo ? <span className="block max-w-[16rem] truncate" title={f.rastreo.texto}>{f.rastreo.texto}</span> : gris),
  },
  { id: "total", label: "Total", ocultable: true, clase: "text-right tabular-nums whitespace-nowrap", render: (f, c) => formatearMoneda(f.total, c.codigoPais) },
];

const DEF: DefTabla<FilaDrop> = {
  clave: "tienda-logistica-drop",
  campos: [
    // La lupa de la barra: busca por número de pedido (con o sin las letras de la tienda), cliente, guía, transportadora o lo que dice el estado.
    {
      id: "buscar",
      etiqueta: "Buscar",
      tipo: "texto",
      sinCsv: true,
      soloBusqueda: true,
      valor: (f) => [f.numero, f.cliente, f.guia, f.transportadora, f.estadoIcomfly, f.situacion.texto, f.ultimoEvento, f.rastreo?.texto, f.tiendaNombre].filter(Boolean).join(" "),
    },
    {
      id: "situacion",
      etiqueta: "Estado de la entrega",
      tipo: "seleccion",
      valores: (f) => [f.situacion.clave],
      opciones: () => SITUACIONES,
      agrupable: true,
      ordenGrupos: SITUACIONES.map((s) => s.valor),
    },
    { id: "transportadora", etiqueta: "Transportadora", tipo: "seleccion", valores: (f) => [f.transportadora ?? SIN_VALOR], etiquetaSinValor: "Sin transportadora", agrupable: true },
    { id: "tienda", etiqueta: "Tienda", tipo: "seleccion", valores: (f) => [f.tiendaNombre ?? SIN_VALOR], etiquetaSinValor: "Sin tienda", agrupable: true },
    { id: "dias", etiqueta: "Días desde el pedido", tipo: "numero", valor: (f) => f.dias },
  ],
};

const ICONOS: Record<string, IconoComp> = { situacion: EstadoIcon, transportadora: EnvioIcon, tienda: TiendaIcon, dias: CalendarioIcon };
const NOMBRE: NombreFilas = { singular: "pedido", plural: "pedidos" };

const atajo = (id: string, etiqueta: string, ayuda: string, valores: string[]): AtajoFiltro => ({ id, etiqueta, ayuda, filtro: { campo: "situacion", valor: { tipo: "seleccion", valores } }, suma: true });
const ATENCION = atajo("atencion", "Piden atención", "Ver solo los que piden atención", ["devolucion", "novedad", "estancado"]);
const EN_CAMINO = atajo("en-camino", "En camino", "Ver solo los que van en camino", ["reparto", "transito", "guia"]);
const SIN_GUIA = atajo("sin-guia", "Sin guía de Drop", "Ver solo los que todavía no tienen guía", ["sin_guia"]);
const SIN_DATOS = atajo("sin-datos", "iComfly no los lista", "Ver solo los que iComfly ya no trae como pendientes", ["sin_datos"]);

/**
 * La lista de Logística de Costa Rica (19 dic 2026, pedido de Jhokser): las tarjetas de arriba filtran la tabla, y la tabla trae la barra común de las listas del sistema (buscar por pedido, cliente o guía;
 * filtrar por estado de la entrega, transportadora, tienda y días desde el pedido; agrupar; columnas; descargar). El periodo (hoy, semana, mes, un rango) se elige en la barra de arriba de la página. Cada
 * pedido abre su ficha (con el chat de WhatsApp) en este mismo sitio, como en Logística de Panamá.
 */
export function ListaDrop({ filas, conteos, codigoPais }: { filas: FilaDrop[]; conteos: ConteosDrop; codigoPais: string }) {
  const [abierto, setAbierto] = useState<{ id: string; orden: string[] } | null>(null);
  const marcar = useCallback((id: string | null) => {
    const u = new URL(window.location.href);
    if (id) u.searchParams.set("pedido", id);
    else u.searchParams.delete("pedido");
    window.history.replaceState(window.history.state, "", u.toString());
  }, []);
  const abrir = useCallback(
    (id: string, orden?: string[]) => {
      setAbierto((a) => ({ id, orden: orden ?? a?.orden ?? [id] }));
      marcar(id);
    },
    [marcar],
  );
  return (
    <>
      <KpiGrid>
        <KpiCard titulo="En Drop sin entregar" valor={conteos.total.toLocaleString("es-PA")} subtexto="pedidos del periodo" />
        <KpiFiltro def={DEF} atajo={ATENCION} titulo="Piden atención" valor={conteos.atencion.toLocaleString("es-PA")} subtexto="novedad, devolución o guía sin moverse 10+ días" tono={conteos.atencion > 0 ? "destructive" : "neutral"} />
        <KpiFiltro def={DEF} atajo={EN_CAMINO} titulo="En camino" valor={conteos.enCamino.toLocaleString("es-PA")} subtexto="guía generada, en tránsito o en reparto" />
        <KpiFiltro def={DEF} atajo={SIN_GUIA} titulo="Sin guía de Drop" valor={conteos.sinGuia.toLocaleString("es-PA")} subtexto="confirmados que todavía no salen" />
        <KpiFiltro def={DEF} atajo={SIN_DATOS} titulo="iComfly no los lista" valor={conteos.sinDatos.toLocaleString("es-PA")} subtexto="el sistema los tiene en camino" />
      </KpiGrid>
      <TablaDatos
        def={DEF}
        filas={filas}
        columnas={COLUMNAS}
        contexto={{ codigoPais }}
        iconos={ICONOS}
        nombre={NOMBRE}
        claveFila={(f) => f.id}
        abrirFila={{ etiqueta: (f) => `Abrir el pedido ${f.numero}`, alAbrir: (f, ids) => abrir(f.id, ids) }}
        ariaLabel="Pedidos de Costa Rica en Drop sin entregar"
        anchoMinimo="60rem"
        aspecto="lista"
        densa
        encabezadoMayusculas
        vacio="No hay pedidos en Drop sin entregar en este periodo."
      />
      <FichaPedido
        id={abierto?.id ?? null}
        orden={abierto?.orden ?? []}
        alCerrar={() => {
          setAbierto(null);
          marcar(null);
        }}
        alIr={abrir}
      />
    </>
  );
}
