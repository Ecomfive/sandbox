"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import type { IconoComp } from "@/components/tabla/botones-vista";
import { useFiltros } from "@/components/tabla/ganchos";
import { TablaDatos, type ColumnaTabla } from "@/components/tabla/tabla-datos";
import { GraficaBarrasAF4 } from "@/components/af4/graficas-af4";
import { FilaKpiAF4, KpiAF4 } from "@/components/af4/kpi-af4";
import { FiltrosRapidosAF4, KpiFiltroAF4 } from "@/components/af4/kpi-filtro-af4";
import { MarcoAF4 } from "@/components/af4/marco-af4";
import { anilloFoco } from "@/components/ui/field";
import type { Tono } from "@/components/ui/kpi-card";
import { fechaCorta } from "@/lib/af4/fecha";
import { dinero, dineroKpi, entero, fraccion } from "@/lib/af4/formato";
import { CalendarioIcon, EstadoIcon, ExtractoIcon, PersonaIcon, TiendaIcon, WalletIcon } from "@/lib/nav-icons";
import { alternarAtajo, atajoActivo, type AtajoFiltro } from "@/lib/tabla/atajos";
import type { NombreFilas } from "@/lib/tabla/pie";
import { ETIQUETA_ESTADO, ETIQUETA_TRAMO, type Clase, type ResumenCartera, type Tramo } from "@/lib/finanzas/cxc-cxp";
import type { FilaCartera, Opcion } from "@/lib/finanzas/cargar-cartera";
import { SEGMENTOS } from "@/lib/finanzas/financiamientos";
import { Ventana } from "@/components/ui/ventana";
import { CrearDocumentoPanel } from "./crear-documento-panel";
import { VENCIDO, defDe } from "./def-cartera";
import { FichaDocumento, TONO_ESTADO, usd } from "./ficha-documento";

const NOMBRE: NombreFilas = { singular: "documento", plural: "documentos" };
const ICONOS: Record<string, IconoComp> = {
  estado: EstadoIcon,
  contraparte: PersonaIcon,
  tramo: CalendarioIcon,
  vencido: CalendarioIcon,
  unidad: TiendaIcon,
  documento: ExtractoIcon,
  motivo: ExtractoIcon,
  monto: WalletIcon,
  abonado: WalletIcon,
  saldo: WalletIcon,
  fecha: CalendarioIcon,
  vence: CalendarioIcon,
  origen: ExtractoIcon,
  segmento: ExtractoIcon,
  pais: TiendaIcon,
};

const suma = (filas: FilaCartera[], k: "monto" | "abonado" | "saldo") => usd(filas.reduce((a, f) => a + f[k], 0));

const TONO_TRAMO: Record<Tramo, Tono> = { "0-30": "success", "31-60": "warning", "61-90": "warning", "90+": "destructive", "sin-fecha": "neutral" };

function columnas(clase: Clase): ColumnaTabla<FilaCartera>[] {
  return [
    {
      id: "documento",
      label: "Documento",
      ocultable: false,
      render: (f) => (
        <span className="flex items-center gap-1.5 whitespace-nowrap font-medium">
          {f.vencido && <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-destructive" />}
          {f.documento || "Sin número"}
          {f.vencido && <span className="sr-only"> (vencido)</span>}
        </span>
      ),
    },
    { id: "contraparte", label: clase === "cobrar" ? "Cliente / deudor" : "Acreedor", ocultable: true, clase: "max-w-56 truncate", render: (f) => f.contraparte },
    { id: "motivo", label: "Motivo", ocultable: true, oculta: true, clase: "max-w-64 truncate text-muted-foreground", render: (f) => f.motivo || "—" },
    { id: "segmento", label: "Segmento", ocultable: true, clase: "whitespace-nowrap", render: (f) => f.segmentoNombre },
    { id: "pais", label: "País", ocultable: true, oculta: true, clase: "whitespace-nowrap", render: (f) => f.pais },
    { id: "unidad", label: "Tienda", ocultable: true, clase: "whitespace-nowrap text-muted-foreground", render: (f) => f.unidad },
    { id: "fecha", label: "Fecha", ocultable: true, clase: "whitespace-nowrap", render: (f) => (f.fecha ? fechaCorta(f.fecha) : "—") },
    { id: "vence", label: "Vence", ocultable: true, clase: "whitespace-nowrap text-muted-foreground", render: (f) => (f.vence ? fechaCorta(f.vence) : "—") },
    { id: "tramo", label: "Antigüedad", ocultable: true, clase: "whitespace-nowrap", render: (f) => ETIQUETA_TRAMO[f.tramo] },
    { id: "monto", label: "Monto", ocultable: true, clase: "text-right tabular-nums whitespace-nowrap", render: (f) => usd(f.monto), total: (fs) => suma(fs, "monto") },
    { id: "abonado", label: "Abonado", ocultable: true, clase: "text-right tabular-nums whitespace-nowrap text-muted-foreground", render: (f) => usd(f.abonado), total: (fs) => suma(fs, "abonado") },
    { id: "saldo", label: "Saldo", ocultable: false, clase: "text-right tabular-nums whitespace-nowrap font-medium", render: (f) => usd(f.saldo), total: (fs) => suma(fs, "saldo") },
    { id: "estado", label: "Estado", ocultable: true, render: (f) => <Badge tone={TONO_ESTADO[f.estado]}>{ETIQUETA_ESTADO[f.estado]}</Badge> },
  ];
}
const COLUMNAS_COBRAR = columnas("cobrar");
const COLUMNAS_PAGAR = columnas("pagar");

/**
 * Una cartera completa: indicadores (total, vencido, antigüedad e incobrable; cada uno filtra la tabla), la concentración
 * por contraparte (las 5 primeras, también filtran), la tabla con «Agregar» y la ficha de cada documento.
 */
export function VistaCartera({
  clase,
  filas,
  resumen,
  unidades,
  cuentas,
  contrapartes,
  puedeEscribir,
  paises,
  paisElegido,
  conSegmentos,
}: {
  clase: Clase;
  filas: FilaCartera[];
  resumen: ResumenCartera;
  unidades: Opcion[];
  cuentas: Opcion[];
  contrapartes: string[];
  puedeEscribir: boolean;
  paises: { codigo: string; nombre: string; abiertos: number }[];
  paisElegido: string | null;
  conSegmentos: boolean;
}) {
  const def = defDe(clase);
  const [abierta, setAbierta] = useState<string | null>(null);
  const atajoVencido: AtajoFiltro = { id: "vencido", etiqueta: "Vencidos", ayuda: "Filtrar la tabla: solo lo vencido", filtro: { campo: "vencido", valor: { tipo: "seleccion", valores: [VENCIDO] } } };
  const tramos: Tramo[] = ["0-30", "31-60", "61-90", "90+", ...(resumen.tramos["sin-fecha"] > 0 ? (["sin-fecha"] as Tramo[]) : [])];

  const pctDelTotal = (v: number) => (resumen.total > 0 ? fraccion(v / resumen.total, { decimales: 0 }) : null);
  const atajoTramo = (t: Tramo): AtajoFiltro => ({
    id: `tramo-${t}`,
    etiqueta: ETIQUETA_TRAMO[t],
    ayuda: `Filtrar la tabla: antigüedad ${ETIQUETA_TRAMO[t].toLowerCase()}`,
    filtro: { campo: "tramo", valor: { tipo: "seleccion", valores: [ETIQUETA_TRAMO[t]] } },
    suma: true,
  });
  const vencidoPct = pctDelTotal(resumen.vencido);
  const segmentos = SEGMENTOS.filter((x) => filas.some((f) => f.segmento === x.clave)).map(
    (x): AtajoFiltro => ({ id: `segmento-${x.clave}`, etiqueta: x.etiqueta, ayuda: `Filtrar la tabla: ${x.etiqueta}`, filtro: { campo: "segmento", valor: { tipo: "seleccion", valores: [x.etiqueta] } }, suma: true }),
  );
  const abierta_ = filas.find((f) => f.id === abierta);

  return (
    <>
      {conSegmentos && paises.length > 1 && (
        <nav aria-label="País" className="flex flex-wrap items-center gap-1">
          {[{ codigo: null as string | null, nombre: "Todos los países", abiertos: paises.reduce((a, p) => a + p.abiertos, 0) }, ...paises].map((p) => {
            const activo = p.codigo === paisElegido;
            return (
              <Link
                key={p.codigo ?? "todos"}
                href={`?pais=${p.codigo ?? "todos"}`}
                aria-current={activo ? "page" : undefined}
                className={`h-8 rounded-md border px-3 text-sm font-medium leading-8 whitespace-nowrap ${anilloFoco} ${activo ? "border-foreground bg-foreground text-background" : "border-border-control bg-card hover:bg-accent"}`}
              >
                {p.nombre}
                <span className={`ml-1.5 tabular-nums text-xs ${activo ? "text-background/80" : "text-muted-foreground"}`}>{entero(p.abiertos)}</span>
              </Link>
            );
          })}
        </nav>
      )}
      <FilaKpiAF4>
        <KpiAF4
          titulo={clase === "cobrar" ? "Total por cobrar" : "Total por pagar"}
          destacado
          valor={dineroKpi(resumen.total)}
          subtexto={`${entero(resumen.documentosAbiertos)} ${resumen.documentosAbiertos === 1 ? "documento abierto" : "documentos abiertos"}`}
        />
        <KpiFiltroAF4
          def={def}
          atajo={atajoVencido}
          titulo="Vencido"
          tono={resumen.vencido > 0 ? "destructive" : "success"}
          valor={dineroKpi(resumen.vencido)}
          subtexto={`${vencidoPct ? `${vencidoPct} del total · ` : ""}${entero(resumen.documentosVencidos)} ${resumen.documentosVencidos === 1 ? "documento" : "documentos"}`}
        />
        <KpiFiltroAF4
          def={def}
          atajo={atajoTramo("90+")}
          titulo={ETIQUETA_TRAMO["90+"]}
          tono={resumen.tramos["90+"] > 0 ? TONO_TRAMO["90+"] : "neutral"}
          valor={dineroKpi(resumen.tramos["90+"])}
          subtexto={pctDelTotal(resumen.tramos["90+"]) ? `${pctDelTotal(resumen.tramos["90+"])} del total` : undefined}
        />
        {clase === "cobrar" && resumen.incobrable > 0 && (
          <KpiFiltroAF4
            def={def}
            atajo={{ id: "incobrable", etiqueta: "Incobrable", ayuda: "Filtrar la tabla: lo marcado incobrable", filtro: { campo: "estado", valor: { tipo: "seleccion", valores: [ETIQUETA_ESTADO.incobrable] } } }}
            tono="destructive"
            titulo="Incobrable"
            valor={dineroKpi(resumen.incobrable)}
          />
        )}
      </FilaKpiAF4>

      <div className="flex flex-wrap gap-6">
        <div className="min-w-0 flex-[3_1_34rem]">
          <GraficaBarrasAF4
            id={`grafica-antiguedad-${clase}`}
            titulo="Antigüedad del saldo"
            detalle="USD"
            alto={220}
            etiquetaEje="Antigüedad"
            datos={tramos.map((t) => ({ etiqueta: ETIQUETA_TRAMO[t], saldo: resumen.tramos[t] }))}
            series={[{ clave: "saldo", nombre: "Saldo abierto", color: 1 }]}
            notas={Object.fromEntries(tramos.map((t) => [ETIQUETA_TRAMO[t], pctDelTotal(resumen.tramos[t]) ? `${pctDelTotal(resumen.tramos[t])} del total` : ""]))}
            accion={<FiltrosRapidosAF4 def={def} atajos={tramos.map(atajoTramo)} etiqueta="Filtrar la tabla por antigüedad" />}
          />
        </div>
        <Concentracion clase={clase} resumen={resumen} />
      </div>

      {conSegmentos && segmentos.length > 1 && <FiltrosRapidosAF4 def={def} atajos={segmentos} etiqueta="Filtrar la tabla por segmento" />}

      <TablaDatos
        def={def}
        filas={filas}
        columnas={clase === "cobrar" ? COLUMNAS_COBRAR : COLUMNAS_PAGAR}
        iconos={ICONOS}
        nombre={NOMBRE}
        claveFila={(f) => f.id}
        formatearTotal={usd}
        anchoMinimo="60rem"
        accionPrincipal={puedeEscribir ? <CrearDocumentoPanel clase={clase} unidades={unidades} contrapartes={contrapartes} pais={conSegmentos ? paisElegido : null} /> : undefined}
        abrirFila={{ etiqueta: (f) => `Abrir ${f.documento || "el documento"} de ${f.contraparte}`, alAbrir: (f) => setAbierta(f.id) }}
        ariaLabel={clase === "cobrar" ? "Cuentas por cobrar" : "Cuentas por pagar"}
        vacio={clase === "cobrar" ? "No hay cuentas por cobrar. Agrégalas o importa el Excel." : "No hay cuentas por pagar. Agrégalas o importa el Excel."}
      />
      {abierta_?.origen === "grupo" ? (
        <FichaDelGrupo clase={clase} fila={abierta_} alCerrar={() => setAbierta(null)} />
      ) : (
        <FichaDocumento clase={clase} fila={abierta_} unidades={unidades} cuentas={cuentas} puedeEscribir={puedeEscribir} conSegmentos={conSegmentos} alCerrar={() => setAbierta(null)} />
      )}
    </>
  );
}

/** Las 5 contrapartes con más saldo abierto, con su parte del total; pulsar una filtra la tabla por ella. */
function Concentracion({ clase, resumen }: { clase: Clase; resumen: ResumenCartera }) {
  const def = defDe(clase);
  const [filtros, cambiar] = useFiltros(def);
  return (
    <MarcoAF4
      id={`concentracion-${clase}`}
      titulo={clase === "cobrar" ? "Clientes con más saldo" : "Acreedores con más saldo"}
      detalle={resumen.top.length ? `Top ${resumen.top.length}: ${fraccion(resumen.parteTop, { decimales: 0 })}` : undefined}
      className="flex-[1_1_20rem]"
    >
      {resumen.top.length === 0 ? (
        <p className="px-1 py-2 text-sm text-muted-foreground">Sin saldo abierto.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {resumen.top.map((c) => {
            const atajo: AtajoFiltro = { id: `contraparte-${c.contraparte}`, etiqueta: c.contraparte, ayuda: `Filtrar la tabla: ${c.contraparte}`, filtro: { campo: "contraparte", valor: { tipo: "seleccion", valores: [c.contraparte] } }, suma: true };
            const activo = atajoActivo(filtros, atajo);
            return (
              <li key={c.contraparte}>
                <button
                  type="button"
                  aria-pressed={activo}
                  onClick={() => cambiar(alternarAtajo(filtros, atajo))}
                  className={`flex w-full flex-col gap-1 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted ${activo ? "bg-muted ring-1 ring-foreground" : ""} ${anilloFoco}`}
                >
                  <span className="flex w-full items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate">{c.contraparte}</span>
                    <span className="tabular-nums font-medium">{dinero(c.saldo)}</span>
                    <span className="w-14 text-right tabular-nums text-xs text-muted-foreground">{fraccion(c.parte)}</span>
                  </span>
                  <span aria-hidden="true" className="h-1 w-full overflow-hidden rounded-full bg-border">
                    <span className={`block h-full rounded-full ${c.parte >= 0.5 ? "bg-warning" : "bg-[var(--grafica-1)]"}`} style={{ width: `${Math.max(2, c.parte * 100)}%` }} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </MarcoAF4>
  );
}

/** Un documento que sale de Préstamos del grupo: se ve aquí, pero los abonos y los cambios se hacen allá. */
function FichaDelGrupo({ clase, fila, alCerrar }: { clase: Clase; fila: FilaCartera; alCerrar: () => void }) {
  return (
    <Ventana
      abierto
      alCerrar={alCerrar}
      lado="derecha"
      ancho="lg"
      titulo={
        <>
          <span className="text-lg font-semibold">{fila.documento}</span>
          <Badge tone={TONO_ESTADO[fila.estado]}>{ETIQUETA_ESTADO[fila.estado]}</Badge>
        </>
      }
    >
      <div className="flex flex-col gap-4 p-5 text-sm">
        <dl className="grid grid-cols-3 gap-3">
          <div>
            <dt className="text-xs text-muted-foreground">Monto</dt>
            <dd className="font-medium tabular-nums">{usd(fila.monto)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Abonado</dt>
            <dd className="tabular-nums">{usd(fila.abonado)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Saldo</dt>
            <dd className="font-semibold tabular-nums">{usd(fila.saldo)}</dd>
          </div>
          <div className="col-span-3">
            <dt className="text-xs text-muted-foreground">{clase === "cobrar" ? "Le debe" : "Se le debe a"}</dt>
            <dd>{fila.contraparte}</dd>
          </div>
          <div className="col-span-3">
            <dt className="text-xs text-muted-foreground">Concepto</dt>
            <dd>{fila.motivo}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Segmento</dt>
            <dd>{fila.segmentoNombre}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Fecha</dt>
            <dd>{fila.fecha ? fechaCorta(fila.fecha) : "—"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">País</dt>
            <dd>{fila.pais}</dd>
          </div>
        </dl>
        {fila.abonos.length > 0 && (
          <div>
            <h3 className="text-xs font-semibold">Abonos que lo pagaron</h3>
            <ul className="mt-1 divide-y divide-border rounded-md border border-border">
              {fila.abonos.map((a) => (
                <li key={a.id} className="flex justify-between px-3 py-1.5">
                  <span>{a.fecha ? fechaCorta(a.fecha) : "—"}</span>
                  <span className="tabular-nums">{usd(a.monto)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-muted-foreground">Los abonos entre dos empresas pagan primero lo que vence antes.</p>
          </div>
        )}
        <p className="text-muted-foreground">Sale de Préstamos del grupo: los abonos y los cambios se registran allá.</p>
        <div className="flex flex-wrap gap-2">
          <Link href={fila.segmento === "financiamientos" ? "/tesoreria/grupo/financiamientos" : "/tesoreria/grupo"} className={`rounded-md bg-foreground px-3 py-2 text-sm font-medium text-background ${anilloFoco}`}>
            {fila.segmento === "financiamientos" ? "Ir a Financiamientos" : "Ir a Préstamos del grupo"}
          </Link>
        </div>
      </div>
    </Ventana>
  );
}
