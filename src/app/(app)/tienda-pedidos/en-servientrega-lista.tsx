"use client";

import type { IconoComp } from "@/components/tabla/botones-vista";
import { TablaDatos, type ColumnaTabla } from "@/components/tabla/tabla-datos";
import { Punto } from "@/components/panel/piezas-panel";
import { FechaHora } from "@/components/ui/fecha-hora";
import { formatearMoneda } from "@/lib/formato";
import { AlertaIcon, CalendarioIcon, EnvioIcon } from "@/lib/nav-icons";
import type { DefTabla } from "@/lib/tabla/motor";
import type { NombreFilas } from "@/lib/tabla/pie";
import type { FilaServientrega } from "@/lib/tienda/en-servientrega";
import { textoFecha } from "@/lib/tienda/programados";
import { LogoConCuenta } from "./whatsapp-pendientes";

interface Contexto {
  codigoPais: string;
  hoy: string;
  /** Mensajes de WhatsApp sin responder por pedido. */
  whatsapp: Record<string, number>;
}

/** Desde cuántos días el punto es ámbar y desde cuántos rojo. */
const ATENCION = 4;
const URGENTE = 7;

const dias = (n: number) => `${n} ${n === 1 ? "día" : "días"}`;
const gris = <span className="text-muted-foreground">—</span>;

const COLUMNAS: ColumnaTabla<FilaServientrega, Contexto>[] = [
  {
    id: "tiempo",
    label: "En Servientrega",
    ocultable: false,
    clase: "whitespace-nowrap",
    render: (f, c) =>
      f.dias === null ? (
        gris
      ) : (
        <span className="flex items-center gap-2">
          {f.dias >= ATENCION && <Punto tono={f.dias >= URGENTE ? "peligro" : "aviso"} />}
          <span className="flex flex-col leading-tight">
            <span className="font-semibold tabular-nums">{dias(f.dias)}</span>
            {f.desde && <span className="text-[11px] text-muted-foreground">desde {textoFecha(f.desde, c.hoy)}</span>}
          </span>
        </span>
      ),
  },
  { id: "pedido", label: "Pedido", ocultable: false, clase: "font-semibold text-primario whitespace-nowrap", render: (f) => f.numero },
  {
    id: "cliente",
    label: "Cliente",
    ocultable: true,
    render: (f, c) => {
      const n = c.whatsapp[f.id] ?? 0;
      return (
        <span className="flex max-w-[11rem] items-center gap-2" title={f.cliente ?? undefined}>
          {n > 0 && (
            <span role="img" aria-label={`${n} ${n === 1 ? "mensaje sin responder" : "mensajes sin responder"} por WhatsApp`} className="shrink-0">
              <LogoConCuenta n={n} />
            </span>
          )}
          <span className={`truncate ${n > 0 ? "ml-1 font-semibold" : ""}`}>{f.cliente ?? "—"}</span>
        </span>
      );
    },
  },
  {
    id: "estado",
    label: "Estado en Servientrega",
    ocultable: true,
    render: (f, c) => (
      <span className="flex max-w-[15rem] flex-col leading-tight">
        <span className={`truncate font-medium ${f.novedad ? "text-destructive" : ""}`} title={f.estado ?? undefined}>
          {f.estado ?? "Sin estado"}
        </span>
        {f.fechaEstado && <span className="text-[11px] text-muted-foreground">{textoFecha(f.fechaEstado, c.hoy)}</span>}
      </span>
    ),
  },
  {
    id: "visitas",
    label: "Observación",
    descripcion: "La última visita en que no se pudo entregar y cuántas van.",
    ocultable: true,
    render: (f) =>
      f.visitas > 0 ? (
        <span className="flex max-w-[14rem] flex-col leading-tight">
          <span className="truncate" title={f.motivo ?? undefined}>
            {f.motivo ?? "Sin entregar"}
          </span>
          <span className="text-[11px] text-muted-foreground">
            {f.visitas} {f.visitas === 1 ? "visita sin entregar" : "visitas sin entregar"}
          </span>
        </span>
      ) : (
        gris
      ),
  },
  {
    id: "nota",
    label: "Última nota",
    ocultable: true,
    render: (f) =>
      f.nota ? (
        <span className="flex max-w-[16rem] flex-col leading-tight">
          <span className="truncate" title={f.nota.texto}>
            {f.nota.texto}
          </span>
          <span className="truncate text-[11px] text-muted-foreground">
            {f.nota.autor ? `${f.nota.autor} · ` : ""}
            <FechaHora iso={f.nota.en} />
          </span>
        </span>
      ) : (
        gris
      ),
  },
  { id: "producto", label: "Producto", ocultable: true, render: (f) => <span className="block max-w-[10rem] truncate" title={f.producto ?? undefined}>{f.producto ?? "—"}</span> },
  { id: "total", label: "Total", ocultable: true, clase: "text-right tabular-nums whitespace-nowrap", render: (f, c) => (f.total === null ? "—" : formatearMoneda(f.total, c.codigoPais)) },
  { id: "guia", label: "Guía", ocultable: true, clase: "tabular-nums whitespace-nowrap text-muted-foreground", render: (f) => f.guia },
];

const DEF: DefTabla<FilaServientrega> = {
  clave: "tienda-en-servientrega",
  campos: [
    { id: "buscar", etiqueta: "Buscar", tipo: "texto", sinCsv: true, valor: (f) => [f.numero, f.cliente, f.producto, f.guia, f.estado, f.motivo, f.nota?.texto].filter(Boolean).join(" ") },
    { id: "dias", etiqueta: "Días en Servientrega", tipo: "numero", valor: (f) => f.dias },
    { id: "estado", etiqueta: "Estado en Servientrega", tipo: "seleccion", valores: (f) => [f.estado ?? "Sin estado"], agrupable: true },
    {
      id: "visitas",
      etiqueta: "Visitas sin entregar",
      tipo: "seleccion",
      valores: (f) => [f.visitas > 0 ? "si" : "no"],
      opciones: () => [
        { valor: "si", etiqueta: "Con visitas sin entregar" },
        { valor: "no", etiqueta: "Sin visitas fallidas" },
      ],
    },
  ],
};

const ICONOS: Record<string, IconoComp> = { dias: CalendarioIcon, estado: EnvioIcon, visitas: AlertaIcon };
const NOMBRE: NombreFilas = { singular: "pedido", plural: "pedidos" };

/**
 * «En Servientrega sin entregar» (11 dic 2026, pedido de Jhokser): los pedidos con guía y sin entregar de la tienda que se mira, del que lleva más
 * tiempo al que menos, con lo que dice Servientrega y la última nota. Tocar una fila abre la ficha, con el chat al lado. No depende del periodo.
 */
export function EnServientregaLista({
  filas,
  codigoPais,
  hoy,
  whatsapp,
  alAbrir,
}: {
  filas: FilaServientrega[];
  codigoPais: string;
  hoy: string;
  whatsapp: Record<string, number>;
  /** El pedido tocado y los que se ven, en su orden (para las flechas de la ficha). */
  alAbrir: (id: string, ids: string[]) => void;
}) {
  const leida = filas.reduce<string | null>((max, f) => (f.leidaEn && (!max || f.leidaEn > max) ? f.leidaEn : max), null);
  return (
    <div className="flex flex-col gap-2">
      {leida && (
        <p className="m-0 text-xs text-muted-foreground">
          Última lectura de Servientrega: <FechaHora iso={leida} />
        </p>
      )}
      <TablaDatos
        def={DEF}
        filas={filas}
        columnas={COLUMNAS}
        contexto={{ codigoPais, hoy, whatsapp }}
        iconos={ICONOS}
        nombre={NOMBRE}
        claveFila={(f) => f.id}
        abrirFila={{ etiqueta: (f) => `Abrir el pedido ${f.numero}`, alAbrir: (f, ids) => alAbrir(f.id, ids) }}
        ariaLabel="Pedidos en Servientrega sin entregar"
        anchoMinimo="64rem"
        aspecto="lista"
        densa
        encabezadoMayusculas
        vacio="No hay pedidos en Servientrega esperando entrega."
      />
    </div>
  );
}
