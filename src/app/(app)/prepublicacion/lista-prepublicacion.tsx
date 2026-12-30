"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useFiltros, useVista } from "@/components/tabla/ganchos";
import { ListaDatos } from "@/components/tabla/lista-datos";
import type { IconoComp } from "@/components/tabla/botones-vista";
import { CodigosProducto } from "@/components/ui/codigos-producto";
import { anilloFoco } from "@/components/ui/field";
import { FotoAmpliable } from "@/components/ui/foto-ampliable";
import { llegadaCorta } from "@/lib/compras/en-camino";
import { hoyPanama } from "@/lib/af4/fecha";
import { montoDePais } from "@/lib/moneda/simbolo";
import { AnalisisCompetenciaIcon, BarcoIcon, ChevronRightIcon, EstadoIcon, InventarioIcon, ListaIcon, MargenIcon, OfertaIcon, ProductoIcon, SinFotoIcon } from "@/lib/nav-icons";
import { plataformaDe, type PlataformaId } from "@/lib/plataformas";
import { contadorFotos, margenBajo, ETIQUETA_FALTA } from "@/lib/publicaciones/prepublicacion";
import type { DatosPagina } from "@/lib/publicaciones/prepublicacion-datos";
import { alternarAtajo, atajoActivo, type AtajoFiltro } from "@/lib/tabla/atajos";
import type { NombreFilas } from "@/lib/tabla/pie";
import { conMargen, DEF_PREPUBLICACION, ETIQUETA_ESTADO, valorEstado, type FilaConMargen } from "./def-prepublicacion";
import { FichaPrepublicacion } from "./ficha-prepublicacion";

const NOMBRE: NombreFilas = { singular: "producto", plural: "productos" };
const ICONOS: Record<string, IconoComp> = {
  estado: EstadoIcon,
  falta: ListaIcon,
  competencia: AnalisisCompetenciaIcon,
  productoVinculado: ProductoIcon,
  llegada: BarcoIcon,
  unidades: InventarioIcon,
  costo: OfertaIcon,
  precio: OfertaIcon,
  margen: MargenIcon,
};
const COLUMNAS = "lg:grid-cols-[minmax(0,2.6fr)_minmax(0,1.5fr)_minmax(0,0.9fr)_minmax(0,1.2fr)_minmax(0,1.1fr)_1rem]";
const entero = (n: number) => n.toLocaleString("es-PA", { maximumFractionDigits: 0 });
export const porciento = (m: number) => `${(Math.round(m * 1000) / 10).toLocaleString("es-PA")} %`;

type Valor = ReturnType<typeof valorEstado>;
const PASOS: { valor: Valor; titulo: string }[] = [
  { valor: "por_aprobar", titulo: "En camino · Por aprobar precio" },
  { valor: "aprobado", titulo: "En camino · Precio aprobado" },
  { valor: "bodega", titulo: "En bodega · Falta completar" },
  { valor: "listo", titulo: "En bodega · Listo para publicar" },
  { valor: "publicado", titulo: "Publicado (30 días)" },
];
const atajoDe = (v: Valor): AtajoFiltro => ({ id: v, etiqueta: ETIQUETA_ESTADO[v], ayuda: `Ver solo: ${ETIQUETA_ESTADO[v]}`, filtro: { campo: "estado", valor: { tipo: "seleccion", valores: [v] } } });

/** Los estados en una sola franja, en el orden en que avanza un producto; cada uno filtra la lista. */
function Pasos({ filas }: { filas: FilaConMargen[] }) {
  const [filtros, cambiar] = useFiltros(DEF_PREPUBLICACION);
  const [vista, cambiarVista] = useVista(DEF_PREPUBLICACION);
  return (
    <section aria-label="Estados" className="grid grid-cols-2 overflow-hidden rounded-xl border border-border bg-card sm:grid-cols-3 lg:grid-cols-5">
      {PASOS.map((p) => {
        const atajo = atajoDe(p.valor);
        const publicado = p.valor === "publicado";
        const activa = publicado ? vista.mostrarCerrados : !vista.mostrarCerrados && atajoActivo(filtros, atajo);
        return (
          <button
            key={p.valor}
            type="button"
            aria-pressed={activa}
            onClick={() => {
              if (publicado) {
                if (!vista.mostrarCerrados) cambiar(filtros.filter((f) => f.campo !== "estado"));
                return cambiarVista({ mostrarCerrados: !vista.mostrarCerrados });
              }
              if (vista.mostrarCerrados) cambiarVista({ mostrarCerrados: false });
              if (!activa) cambiar(alternarAtajo(filtros.filter((f) => f.campo !== "estado"), atajo));
              else cambiar(alternarAtajo(filtros, atajo));
            }}
            className={`flex min-w-0 items-baseline gap-2 px-4 py-2.5 text-left ${activa ? "bg-primario-suave" : "hover:bg-muted/60"} ${anilloFoco}`}
          >
            <span className={`text-xl font-semibold tabular-nums ${activa ? "text-primario" : ""}`}>{entero(filas.filter((f) => valorEstado(f) === p.valor).length)}</span>
            <span className={`min-w-0 text-xs ${activa ? "font-medium text-primario" : "text-muted-foreground"}`}>{p.titulo}</span>
          </button>
        );
      })}
    </section>
  );
}

function Celda({ nombre, principal, apoyo, derecha }: { nombre: string; principal: ReactNode; apoyo?: ReactNode; derecha?: boolean }) {
  return (
    <span className={`flex min-w-0 flex-col gap-0.5 ${derecha ? "lg:items-end lg:text-right" : ""}`}>
      <span className="text-xs text-muted-foreground lg:sr-only">{nombre}</span>
      <span className="min-w-0 max-w-full text-sm">{principal}</span>
      {apoyo && <span className="min-w-0 max-w-full text-xs text-muted-foreground">{apoyo}</span>}
    </span>
  );
}

function Encabezado() {
  return (
    <div className={`hidden items-center gap-x-4 px-4 py-2.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase lg:grid ${COLUMNAS}`}>
      <span>Producto</span>
      <span>Estado</span>
      <span className="text-right">Costo</span>
      <span className="text-right">Competencia</span>
      <span className="text-right">Precio y margen</span>
      <span aria-hidden="true" />
    </div>
  );
}

function Fila({ f, pais, margenMinimo, alAbrir }: { f: FilaConMargen; pais: string; margenMinimo: number; alAbrir: () => void }) {
  const plata = (n: number) => montoDePais(n, pais);
  const fotos = contadorFotos(f.fotos.length);
  const bajo = margenBajo(f.margen, margenMinimo);
  const parecidos = f.competidores.filter((c) => !c.mismo).length;
  // En camino lo que más importa es el precio: «que llegue» ya lo dice el estado.
  const falta = f.falta.filter((x) => x !== "llegada");
  const [lugar, paso] = ETIQUETA_ESTADO[valorEstado(f)].split(" · ");
  return (
    <button type="button" onClick={alAbrir} aria-label={`Abrir ${f.datos.nombre}`} className={`group grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_1rem] items-center gap-x-4 gap-y-3 px-4 py-3 text-left transition-colors hover:bg-muted/50 ${COLUMNAS} ${anilloFoco}`}>
      <span className="flex min-w-0 items-center gap-3">
        <span className="relative shrink-0">
          {f.fotos[0] ? (
            <FotoAmpliable src={f.fotos[0]} toque={false} className="h-14 w-14 rounded-lg border border-border object-cover" />
          ) : (
            <span className="flex h-14 w-14 items-center justify-center rounded-lg border border-dashed border-border-control text-muted-foreground">
              <SinFotoIcon aria-hidden="true" className="h-5 w-5" />
            </span>
          )}
          <span className={`absolute -right-1.5 -bottom-1.5 rounded-full border border-card px-1.5 text-[11px] leading-[18px] font-semibold tabular-nums ${fotos.completo ? "bg-primario text-white" : "bg-muted text-foreground"}`}>
            <span className="sr-only">Fotos: </span>
            {fotos.texto}
          </span>
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="line-clamp-2 text-sm font-medium">{f.datos.nombre}</span>
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">
            <span className="font-mono font-semibold text-foreground">{f.codigo}</span>
            <CodigosProducto numero={f.numero} />
          </span>
        </span>
      </span>
      <span className="order-last col-span-2 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4 lg:order-none lg:contents">
        <Celda
          nombre="Estado"
          principal={<span className="font-medium">{lugar}</span>}
          apoyo={
            <>
              {paso && <span className={`block ${valorEstado(f) === "listo" || valorEstado(f) === "aprobado" ? "font-medium text-primario" : "text-foreground"}`}>{paso}</span>}
              {entero(f.unidades)} u.
              {f.lugar === "en_camino" && (f.llegada ? ` · llega ${llegadaCorta(f.llegada, hoyPanama())}` : " · sin fecha de llegada")}
              {f.envio && f.envio.estado !== "borrador" ? (
                <span className={`block ${f.envio.estado === "error" ? "text-destructive" : "text-primario"}`}>{f.envio.estado === "error" ? "Dropi no la aceptó" : "Esperando «Aplicar en Dropi»"}</span>
              ) : (
                f.estado !== "publicado" && falta.length > 0 && <span className="block">Falta: {falta.map((x) => ETIQUETA_FALTA[x]).join(", ")}</span>
              )}
              {f.publicadoId && <span className="block">ID {f.publicadoId}</span>}
            </>
          }
        />
        <Celda nombre="Costo de mercancía" derecha principal={f.costo === null ? "Sin costo" : <span className="tabular-nums">{plata(f.costo)}</span>} apoyo={f.costoRealUsd === null ? undefined : `Real US$${f.costoRealUsd.toFixed(2)}`} />
        <Celda
          nombre="Competencia más baja"
          derecha
          principal={f.masBarato ? <span className="font-medium tabular-nums">{plata(f.masBarato.equivalente!)}</span> : <span className="text-muted-foreground">{parecidos ? `${parecidos} por revisar` : "Sin competencia"}</span>}
          apoyo={f.masBarato ? `${f.masBarato.stock === null ? "stock sin leer" : `${entero(f.masBarato.stock)} u.`} · ${f.masBarato.proveedor}` : undefined}
        />
        <Celda
          nombre="Precio y margen"
          derecha
          principal={
            f.precio !== null ? (
              <span className="font-semibold tabular-nums">{plata(f.precio)}</span>
            ) : f.sugerencia ? (
              <span className="text-muted-foreground tabular-nums">Sugerido {plata(f.sugerencia.precio)}</span>
            ) : (
              <span className="text-muted-foreground">—</span>
            )
          }
          apoyo={f.margen !== null ? <span className={bajo ? "font-semibold text-destructive" : undefined}>Margen {porciento(f.margen)}{bajo ? " · bajo" : ""}</span> : undefined}
        />
      </span>
      <ChevronRightIcon aria-hidden="true" className="h-4 w-4 text-muted-foreground lg:order-last" />
    </button>
  );
}

export interface ContextoPagina {
  plataforma: PlataformaId;
  pais: { codigo: string; nombre: string };
  /** La ruta de su Gestión de IDs, si la persona la puede abrir. */
  rutaGestion: string | null;
  puedeEscribir: boolean;
  puedePublicar: boolean;
}

export function ListaPrepublicacion({ datos, ...ctx }: { datos: DatosPagina } & ContextoPagina) {
  const filas = useMemo(() => datos.filas.map((f) => conMargen(f, datos.fulfillment.cuenta)), [datos]);
  const [abierto, setAbierto] = useState<string | null>(null);
  const fila = filas.find((f) => f.id === abierto) ?? null;
  const nombre = plataformaDe(ctx.plataforma).nombre;
  const { monto, paga } = datos.fulfillment;
  return (
    <>
      <p className="m-0 text-xs text-muted-foreground">
        Costo de mercancía = costo real + 20 %. Fulfillment en {nombre}:{" "}
        {paga === "dropshipper" ? "lo paga el dropshipper, no se descuenta" : monto === null ? <strong className="font-semibold text-warning">falta ponerlo en Configuración, hoy cuenta 0</strong> : `${montoDePais(monto, ctx.pais.codigo)}, lo pagamos nosotros`}. Margen mínimo{" "}
        {porciento(datos.margenMinimo)}.
      </p>
      <Pasos filas={filas} />
      <ListaDatos
        def={DEF_PREPUBLICACION}
        filas={filas}
        iconos={ICONOS}
        nombre={NOMBRE}
        claveFila={(f) => f.id}
        variante="filas"
        encabezado={<Encabezado />}
        renderFila={(f) => <Fila f={f} pais={ctx.pais.codigo} margenMinimo={datos.margenMinimo} alAbrir={() => setAbierto(f.id)} />}
        vacio={`No hay compras en camino ni recién llegadas sin publicar en ${nombre} de ${ctx.pais.nombre}.`}
      />
      {fila && <FichaPrepublicacion key={fila.id} f={fila} datos={datos} ctx={ctx} alCerrar={() => setAbierto(null)} />}
    </>
  );
}
