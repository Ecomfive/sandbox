"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Paginacion } from "@/components/tabla/paginacion";
import { useFilasPorPagina } from "@/components/tabla/usar-filas-por-pagina";
import { BarraAvance } from "@/components/ui/barra-avance";
import { Button } from "@/components/ui/button";
import { EstadoVacio } from "@/components/ui/estado-vacio";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { NOMBRE_METODO, plata, type CuentaCobros, type Metodo } from "@/lib/conciliacion/cobros-tiendas";
import type { AdelantadoVista } from "@/lib/conciliacion/adelantados";
import type { DatosCobros, LineaVista, PedidoVista } from "@/lib/conciliacion/cobros-tiendas-datos";
import { tamanoDePagina } from "@/lib/tabla/filas-por-pagina";
import { calcularPagina } from "@/lib/tabla/paginacion";
import { reintentarAcreditarCobros } from "./actions";
import { DetalleLinea } from "./detalle-linea";
import { Adelantados } from "./adelantados";
import { ComprobantesSueltos, PorMarcarPagado, Transacciones } from "./bandejas";
import { claseBoton, EstadoLinea } from "./piezas";
import { SubirArchivos } from "./subir-archivos";
import { useCruce } from "./usar-cruce";

type Bandeja = "todas" | "conciliado" | "por_revisar" | "adelantados" | "transacciones" | "pagado" | "pendientes";
const FUENTE: Record<string, string> = { yappy: "Yappy", mipos: "MiPOS", servientrega: "Servientrega" };
const dia = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export interface PendienteTienda {
  tienda: { id: string; nombre: string };
  pedidos: number;
  monto: number;
}

export function CobrosTiendas({ datos, pendientes, adelantados, aMano, abrirAdelantados, cuentas, tiendas, mes, meses, puedeEscribir, lineaInicial }: { datos: DatosCobros; pendientes: PendienteTienda[]; adelantados: AdelantadoVista[]; aMano: (PedidoVista & { fechaBanco: string | null })[]; abrirAdelantados: boolean; cuentas: CuentaCobros[]; tiendas: { id: string; nombre: string }[]; mes: string; meses: { mes: string; nombre: string }[]; puedeEscribir: boolean; lineaInicial: string | null }) {
  const [cuenta, setCuenta] = useState("");
  const [fecha, setFecha] = useState("");
  const [bandeja, setBandeja] = useState<Bandeja>(abrirAdelantados ? "adelantados" : "todas");
  const [abierta, setAbierta] = useState<string | null>(lineaInicial);
  const [pedida, setPedida] = useState(1);
  const [subiendo, setSubiendo] = useState(false);
  const [cargando, iniciar] = useTransition();
  const [porPagina] = useFilasPorPagina();
  const detalle = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const cruce = useCruce();

  const delFiltro = useMemo(() => datos.lineas.filter((l) => (!cuenta || l.cuentaId === cuenta) && (!fecha || l.fecha === fecha)), [datos.lineas, cuenta, fecha]);
  const revisa = (l: LineaVista) => l.estado === "por_revisar" || l.estado === "sin_cruzar";
  const deBandeja = (b: Bandeja) => (b === "conciliado" ? delFiltro.filter((l) => !revisa(l)) : b === "por_revisar" ? delFiltro.filter(revisa) : delFiltro);
  const visibles = deBandeja(bandeja);
  const linea = abierta ? (datos.lineas.find((l) => l.id === abierta) ?? null) : null;
  const pagina = calcularPagina(visibles.length, tamanoDePagina(porPagina, 50), pedida);

  const transacciones = datos.transacciones.filter((t) => !fecha || t.fecha === fecha);
  const reales = delFiltro.flatMap((l) => l.pedidos.filter((p) => !p.propuesto).map((p) => ({ ...p, lineaId: l.id, fechaBanco: l.fecha })));
  // Los acreditados a mano no tienen línea del banco ni dependen del mes: se marcan «Pagado» en la misma bandeja.
  const sinPagar = [...reales.filter((p) => p.acreditado && !p.pagado), ...(cuenta || fecha ? [] : aMano)];
  const conFalla = reales.filter((p): p is typeof p & { error: string } => !!p.error);
  const sinAcreditar = datos.lineas.flatMap((l) => l.pedidos.filter((p) => !p.propuesto && !p.acreditado && !p.error)).length;
  const pendientesN = pendientes.reduce((t, p) => t + p.pedidos, 0);
  const suma = (ls: LineaVista[]) => ls.reduce((t, l) => t + l.monto, 0);

  // En una pantalla angosta el detalle queda arriba de la lista: se lleva la vista hasta él.
  const primera = useRef(true);
  useEffect(() => {
    if (primera.current) {
      primera.current = false;
      if (!lineaInicial) return;
    }
    if (abierta && window.innerWidth < 1280) detalle.current?.scrollIntoView({ block: "start" });
  }, [abierta, lineaInicial]);

  const bandejas: { id: Bandeja; texto: string; n: number }[] = [
    { id: "todas", texto: "Todas", n: delFiltro.length },
    { id: "conciliado", texto: "Conciliado", n: deBandeja("conciliado").length },
    { id: "por_revisar", texto: "Por revisar", n: deBandeja("por_revisar").length },
    { id: "adelantados", texto: "Por adelantado, en espera", n: adelantados.length },
    { id: "transacciones", texto: "Transacciones Yappy y MiPOS", n: transacciones.length },
    { id: "pagado", texto: "Por marcar «Pagado»", n: sinPagar.length },
    { id: "pendientes", texto: "Pendientes de cobro", n: pendientesN },
  ];
  const conLista = bandeja === "todas" || bandeja === "conciliado" || bandeja === "por_revisar";
  const elegir = (b: Bandeja) => {
    setBandeja(b);
    setPedida(1);
  };

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Mes
            <select value={mes} disabled={cargando} onChange={(e) => iniciar(() => router.push(`/conciliacion-bancaria/cobros-tiendas?mes=${e.target.value}`))} className={`min-h-10 ${fieldClassSm}`}>
              {meses.map((m) => (
                <option key={m.mes} value={m.mes}>
                  {m.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Cuenta
            <select
              value={cuenta}
              onChange={(e) => {
                setCuenta(e.target.value);
                setPedida(1);
              }}
              className={`min-h-10 ${fieldClassSm}`}
            >
              <option value="">Todas</option>
              {cuentas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Día
            <input
              type="date"
              value={fecha}
              min={`${mes}-01`}
              max={`${mes}-31`}
              onChange={(e) => {
                setFecha(e.target.value);
                setPedida(1);
              }}
              className={`min-h-10 ${fieldClassSm}`}
            />
          </label>
          {(cuenta || fecha) && (
            <button
              type="button"
              onClick={() => {
                setCuenta("");
                setFecha("");
              }}
              className={claseBoton}
            >
              Ver todo el mes
            </button>
          )}
        </div>
        {puedeEscribir && (
          <div className="flex gap-2">
            <Button type="button" variant="secondary" disabled={!!cruce.avance} onClick={() => cruce.correr()} className="min-h-10">
              Cruzar
            </Button>
            <Button type="button" disabled={!!cruce.avance} onClick={() => setSubiendo(true)} className="min-h-10">
              Subir archivos
            </Button>
          </div>
        )}
      </div>

      {cruce.avance &&
        (cruce.avance.total ? (
          <BarraAvance hecho={cruce.avance.hecho} total={cruce.avance.total} texto={cruce.avance.texto} etiqueta="Avance del cruce" alDetener={cruce.detener} deteniendo={cruce.deteniendo} />
        ) : (
          <div role="status" className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm font-medium">
            {cruce.avance.texto}…
            <button type="button" onClick={cruce.detener} disabled={cruce.deteniendo} className={claseBoton}>
              {cruce.deteniendo ? "Deteniendo…" : "Detener"}
            </button>
          </div>
        ))}

      <dl className="m-0 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-3 xl:grid-cols-6">
        {cuentas
          .filter((c) => !cuenta || c.id === cuenta)
          .map((c) => {
            const suyas = delFiltro.filter((l) => l.cuentaId === c.id);
            const faltan = suyas.filter(revisa);
            return (
              <div key={c.id} className="flex flex-col bg-card px-4 py-3">
                <dt className="truncate text-xs text-muted-foreground">{c.nombre}</dt>
                <dd className="m-0 text-lg font-semibold tabular-nums">{plata(suma(suyas))}</dd>
                <dd className="m-0 text-xs text-muted-foreground">
                  {!suyas.length ? "Sin entradas" : faltan.length ? `${plata(suma(faltan))} por revisar` : "Todo conciliado"}
                </dd>
              </div>
            );
          })}
        {datos.archivos.map((a) => (
          <div key={a.fuente} className="flex flex-col bg-card px-4 py-3">
            <dt className="truncate text-xs text-muted-foreground">{FUENTE[a.fuente] ?? a.fuente}</dt>
            <dd className="m-0 text-lg font-semibold tabular-nums">{plata(a.monto)}</dd>
            <dd className="m-0 text-xs text-muted-foreground">
              {a.cuantos} {a.cuantos === 1 ? "cobro" : "cobros"}, hasta el {dia(a.hasta)}
            </dd>
          </div>
        ))}
      </dl>

      <div role="group" aria-label="Bandejas" className="flex flex-wrap gap-2">
        {bandejas.map((b) => (
          <button
            key={b.id}
            type="button"
            aria-pressed={bandeja === b.id}
            onClick={() => elegir(b.id)}
            className={`min-h-10 rounded-md border px-3 text-[13px] font-medium ${bandeja === b.id ? "border-foreground bg-foreground text-background" : "border-border-control bg-card hover:bg-muted"} ${anilloFoco}`}
          >
            {b.texto} <span className="tabular-nums opacity-80">{b.n}</span>
          </button>
        ))}
      </div>

      {(bandeja === "todas" || bandeja === "por_revisar") && (conFalla.length > 0 || sinAcreditar > 0) && <SinAcreditar fallas={conFalla} faltan={sinAcreditar} puedeEscribir={puedeEscribir} ocupado={!!cruce.avance} alCorrer={() => cruce.correr(true)} />}

      {conLista && (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]">
          <section aria-label="Entradas del banco" className="flex min-w-0 flex-col rounded-xl border border-border bg-card">
            {visibles.length ? (
              <ul className="m-0 flex list-none flex-col p-0">
                {visibles.slice(pagina.inicio, pagina.fin).map((l) => (
                  <li key={l.id} className="border-b border-border/60 last:border-0">
                    <button type="button" aria-pressed={abierta === l.id} onClick={() => setAbierta(l.id)} className={`grid w-full grid-cols-[3.25rem_minmax(0,1fr)_auto] items-start gap-3 px-4 py-2.5 text-left hover:bg-muted/50 aria-pressed:bg-accent ${anilloFoco}`}>
                      <span className="pt-0.5 text-sm tabular-nums text-muted-foreground">{dia(l.fecha)}</span>
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="truncate text-sm font-medium">{l.descripcion}</span>
                        <span className="text-xs text-muted-foreground">{resumenDe(l)}</span>
                      </span>
                      <span className="flex flex-col items-end gap-1">
                        <span className="text-sm font-semibold tabular-nums">{plata(l.monto)}</span>
                        <EstadoLinea estado={l.estado} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <EstadoVacio mensaje={datos.lineas.length ? "Nada en esta bandeja." : "Todavía no hay entradas del banco en este mes. Sube los archivos del banco."} />
            )}
            <Paginacion pagina={pagina} nombre={{ singular: "entrada", plural: "entradas" }} alIrA={setPedida} />
          </section>
          <div ref={detalle} className="order-first scroll-mt-4 xl:sticky xl:top-4 xl:order-none xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto">
            {linea ? (
              <DetalleLinea key={`${linea.id}-${linea.estado}`} l={linea} cuenta={cuentas.find((c) => c.id === linea.cuentaId)?.nombre ?? ""} comprobantes={datos.comprobantes.filter((c) => linea.comprobantes.includes(c.id))} tiendas={tiendas} puedeEscribir={puedeEscribir} alAcreditar={() => cruce.correr(true)} />
            ) : (
              <div className="hidden rounded-xl border border-border bg-card xl:block">
                <EstadoVacio mensaje="Elige una entrada para ver su comprobante y sus pedidos." />
              </div>
            )}
          </div>
        </div>
      )}
      {bandeja === "por_revisar" && <ComprobantesSueltos sinLeer={datos.sinLeer} sinCobro={datos.sinCobro} puedeEscribir={puedeEscribir} />}
      {bandeja === "adelantados" && <Adelantados pedidos={adelantados} puedeEscribir={puedeEscribir} />}
      {bandeja === "transacciones" && <Transacciones transacciones={transacciones} puedeEscribir={puedeEscribir} alAcreditar={() => cruce.correr(true)} />}
      {bandeja === "pagado" && <PorMarcarPagado pedidos={sinPagar} puedeEscribir={puedeEscribir} />}
      {bandeja === "pendientes" && <Pendientes pendientes={pendientes} mes={mes} />}

      {subiendo && <SubirArchivos cuentas={cuentas} tiendas={tiendas.map((t) => t.nombre)} abierto alCerrar={() => setSubiendo(false)} alTerminar={() => cruce.correr()} />}
    </>
  );
}

function resumenDe(l: LineaVista): string {
  if (l.tipoIngreso) return `${l.tipoIngreso}${l.tienda ? ` de ${l.tienda}` : ""}`;
  if (l.estado === "conciliado") {
    const ps = l.pedidos;
    const cuales = ps.length === 1 ? `#${ps[0].numero} ${ps[0].tienda}` : ps.length ? `${ps.length} pedidos${l.tienda ? ` de ${l.tienda}` : ""}` : l.cobros ? "sin pedidos todavía" : "";
    return [l.metodo ? NOMBRE_METODO[l.metodo as Metodo] : l.motivo, cuales].filter(Boolean).join(", ");
  }
  return l.motivo;
}

/** Los pedidos de líneas ya conciliadas que Shopify no dejó acreditar, y los que siguen en la cola. */
function SinAcreditar({ fallas, faltan, puedeEscribir, ocupado, alCorrer }: { fallas: (PedidoVista & { error: string })[]; faltan: number; puedeEscribir: boolean; ocupado: boolean; alCorrer: () => void }) {
  const [error, setError] = useState<string | null>(null);
  async function reintentar() {
    setError(null);
    if (fallas.length) {
      const r = await reintentarAcreditarCobros(fallas.map((p) => p.ordenId)).catch(() => ({ error: "Se cortó la conexión. Vuelve a intentarlo." }));
      if ("error" in r) return setError(r.error);
    }
    alCorrer();
  }
  return (
    <section aria-label="Pedidos sin acreditar" className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm">
      <div className="flex min-w-0 gap-2">
        <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-warning" />
        <div className="flex min-w-0 flex-col gap-1">
          {faltan > 0 && <span>{faltan} {faltan === 1 ? "pedido conciliado falta" : "pedidos conciliados faltan"} por acreditar en Shopify.</span>}
          {fallas.slice(0, 6).map((p) => (
            <span key={p.ordenId} className="break-words">
              <b className="font-medium">#{p.numero} {p.tienda}</b>: {p.error}
            </span>
          ))}
          {fallas.length > 6 && <span className="text-muted-foreground">Y {fallas.length - 6} más.</span>}
          {error && <span role="alert" className="text-destructive">{error}</span>}
        </div>
      </div>
      {puedeEscribir && (
        <button type="button" onClick={reintentar} disabled={ocupado} className={claseBoton}>
          Acreditar ahora
        </button>
      )}
    </section>
  );
}

/** Entregados sin acreditar, por tienda: se trabajan en la Reportería. */
function Pendientes({ pendientes, mes }: { pendientes: PendienteTienda[]; mes: string }) {
  return (
    <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-3">
      {pendientes.map((p) => (
        <li key={p.tienda.id} className="flex flex-col gap-1 rounded-xl border border-border bg-card px-4 py-3">
          <h2 className="m-0 text-sm font-medium text-muted-foreground">{p.tienda.nombre}</h2>
          <p className="m-0 text-xl font-semibold tabular-nums">{plata(p.monto)}</p>
          <p className="m-0 text-sm text-muted-foreground">{p.pedidos ? `${p.pedidos} ${p.pedidos === 1 ? "pedido entregado" : "pedidos entregados"} hace más de dos días sin acreditar` : "Nada pendiente"}</p>
          {p.pedidos > 0 && (
            <Link href={`/tienda-reporteria/cobros?tienda=${p.tienda.id}&mes=${mes}`} className={`mt-1 self-start rounded text-sm font-medium text-primario underline-offset-2 hover:underline ${anilloFoco}`}>
              Ver en Cobros y acreditación
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}
