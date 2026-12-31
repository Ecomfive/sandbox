"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { BarraAvance } from "@/components/ui/barra-avance";
import { Button } from "@/components/ui/button";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { Ventana } from "@/components/ui/ventana";
import { plata, type CuentaCobros } from "@/lib/conciliacion/cobros-tiendas";
import { NOMBRE_CUENTA as CUENTA, coincide, filaDeLinea, filaDeTransaccion, type FilaCobro } from "@/lib/conciliacion/cobros-vista";
import type { AdelantadoVista } from "@/lib/conciliacion/adelantados";
import type { DatosCobros, PedidoVista } from "@/lib/conciliacion/cobros-tiendas-datos";
import { reintentarAcreditarCobros } from "./actions";
import { Adelantados } from "./adelantados";
import { ComprobantesSueltos, PorMarcarPagado } from "./bandejas";
import { DetalleLinea } from "./detalle-linea";
import { DetalleTransaccion } from "./detalle-transaccion";
import { Filtros, type Bandeja } from "./filtros";
import { claseBoton } from "./piezas";
import { SubirArchivos } from "./subir-archivos";
import { TablaCobros } from "./tabla-cobros";
import { useCruce } from "./usar-cruce";

const FUENTE: Record<string, string> = { yappy: "Yappy", mipos: "MiPOS", servientrega: "Servientrega" };
const dia = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const suma = (fs: FilaCobro[]) => fs.reduce((t, f) => t + f.monto, 0);

export interface PendienteTienda {
  tienda: { id: string; nombre: string };
  pedidos: number;
  monto: number;
}

export function CobrosTiendas({ datos, pendientes, adelantados, aMano, abrirAdelantados, cuentas, tiendas, mes, meses, puedeEscribir, filaInicial }: { datos: DatosCobros; pendientes: PendienteTienda[]; adelantados: AdelantadoVista[]; aMano: (PedidoVista & { fechaBanco: string | null })[]; abrirAdelantados: boolean; cuentas: CuentaCobros[]; tiendas: { id: string; nombre: string }[]; mes: string; meses: { mes: string; nombre: string }[]; puedeEscribir: boolean; filaInicial: string | null }) {
  // Yappy y MiPOS se eligen en Cuenta como un banco más (30 dic 2026, pedido de María José).
  const [cuenta, setCuenta] = useState("");
  const [fecha, setFecha] = useState("");
  const [texto, setTexto] = useState("");
  const [bandeja, setBandeja] = useState<Bandeja>(abrirAdelantados ? "adelantados" : "por_revisar");
  const [abierta, setAbierta] = useState<{ id: string; mano: boolean } | null>(filaInicial ? { id: filaInicial, mano: false } : null);
  const [subiendo, setSubiendo] = useState(false);
  const [cargando, iniciar] = useTransition();
  const router = useRouter();
  const cruce = useCruce();

  const opciones = useMemo(() => [...cuentas.map((c) => ({ id: c.id, nombre: CUENTA[c.clave] })), { id: "yappy", nombre: "Yappy" }, { id: "mipos", nombre: "MiPOS" }], [cuentas]);
  const comprobanteDe = useMemo(() => new Map(datos.comprobantes.map((c) => [c.id, c])), [datos.comprobantes]);
  const todas = useMemo(() => {
    const nombre = new Map(opciones.map((o) => [o.id, o.nombre]));
    const origen = new Map(datos.comprobantes.map((c) => [c.id, c.origen]));
    return [...datos.lineas.map((l) => filaDeLinea(l, nombre.get(l.cuentaId) ?? "")), ...datos.transacciones.map((t) => filaDeTransaccion(t, origen))].sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.hora ?? "").localeCompare(a.hora ?? ""));
  }, [datos, opciones]);
  const filas = useMemo(() => todas.filter((f) => (!cuenta || f.cuenta === cuenta) && (!fecha || f.fecha === fecha)), [todas, cuenta, fecha]);
  const encontradas = useMemo(() => filas.filter((f) => coincide(f, texto)), [filas, texto]);
  // El depósito de Yappy repite los pagos de sus transacciones: se ve la transacción.
  const incompleta = (f: FilaCobro) => f.pedidos.some((p) => p.parcial && (!!f.transaccion || !todas.some((t) => t.transaccion && t.pedidos.some((x) => x.id === p.id))));
  const deBandeja = (fs: FilaCobro[]) => (bandeja === "conciliado" ? fs.filter((f) => f.estado !== "por_revisar") : bandeja === "por_revisar" ? fs.filter((f) => f.estado === "por_revisar") : bandeja === "incompletos" ? fs.filter(incompleta) : fs);
  const visibles = deBandeja(encontradas);
  const fila = abierta ? (todas.find((f) => f.id === abierta.id) ?? null) : null;

  // El depósito de Yappy trae los mismos pedidos que sus transacciones: cada pedido cuenta una vez.
  const reales = [...new Map(filas.flatMap((f) => f.pedidos.map((p) => [p.ordenId, { ...p, cobrado: p.cobrado < p.esperado ? p.esperado - p.falta : p.cobrado, fechaBanco: f.fecha as string | null }] as const))).values()];
  // Los acreditados a mano no tienen línea del banco ni dependen del mes: se marcan «Pagado» en la misma bandeja.
  const sinPagar = [...reales.filter((p) => p.acreditado && !p.pagado), ...(cuenta || fecha ? [] : aMano)];
  const conFalla = reales.filter((p): p is typeof p & { error: string } => !!p.error);
  const sinAcreditar = datos.lineas.flatMap((l) => l.pedidos.filter((p) => !p.propuesto && !p.parcial && !p.acreditado && !p.error)).length;
  const porRevisar = filas.filter((f) => f.estado === "por_revisar").length;
  const cuantas: Record<Bandeja, number> = {
    adelantados: adelantados.length,
    por_revisar: porRevisar,
    incompletos: reales.filter((p) => p.parcial).length,
    pendientes: pendientes.reduce((t, p) => t + p.pedidos, 0),
    pagado: sinPagar.length,
    conciliado: filas.length - porRevisar,
    todas: filas.length,
  };
  const conLista = bandeja === "todas" || bandeja === "conciliado" || bandeja === "por_revisar" || bandeja === "incompletos";
  const acreditar = () => {
    setAbierta(null);
    void cruce.correr(true);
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
              onChange={(e) => setCuenta(e.target.value)}
              className={`min-h-10 ${fieldClassSm}`}
            >
              <option value="">Todas</option>
              {opciones.map((c) => (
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
              onChange={(e) => setFecha(e.target.value)}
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
        {opciones
          .filter((c) => !cuenta || c.id === cuenta)
          .map((c) => {
            const suyas = filas.filter((f) => f.cuenta === c.id);
            const faltan = suyas.filter((f) => f.estado === "por_revisar");
            return (
              <div key={c.id} className="flex flex-col bg-card px-4 py-3">
                <dt className="truncate text-xs text-muted-foreground">{c.nombre}</dt>
                <dd className="m-0 text-lg font-semibold tabular-nums">{plata(suma(suyas))}</dd>
                <dd className="m-0 text-xs text-muted-foreground">{!suyas.length ? "Sin entradas" : faltan.length ? `${plata(suma(faltan))} por revisar` : "Todo conciliado"}</dd>
              </div>
            );
          })}
        {!cuenta &&
          datos.archivos
            .filter((a) => a.fuente === "servientrega")
            .map((a) => (
              <div key={a.fuente} className="flex flex-col bg-card px-4 py-3">
                <dt className="truncate text-xs text-muted-foreground">{FUENTE[a.fuente]}</dt>
                <dd className="m-0 text-lg font-semibold tabular-nums">{plata(a.monto)}</dd>
                <dd className="m-0 text-xs text-muted-foreground">
                  {a.cuantos} {a.cuantos === 1 ? "guía" : "guías"}, hasta el {dia(a.hasta)}
                </dd>
              </div>
            ))}
      </dl>

      <Filtros elegida={bandeja} cuantas={cuantas} alElegir={setBandeja} />

      {(bandeja === "todas" || bandeja === "por_revisar") && (conFalla.length > 0 || sinAcreditar > 0) && <SinAcreditar fallas={conFalla} faltan={sinAcreditar} puedeEscribir={puedeEscribir} ocupado={!!cruce.avance} alCorrer={() => cruce.correr(true)} />}

      {conLista && (
        <TablaCobros
          key={`${bandeja}|${cuenta}|${fecha}`}
          filas={visibles}
          comprobantes={comprobanteDe}
          texto={texto}
          alBuscar={setTexto}
          vacio={
            !todas.length
              ? "Todavía no hay entradas en este mes. Sube los archivos del banco."
              : texto.trim()
                ? encontradas.length
                  ? `No está en este filtro: en «Todas» hay ${encontradas.length}.`
                  : "Nada coincide en este mes."
                : "Nada en este filtro."
          }
          puedeEscribir={puedeEscribir}
          alAbrir={(id, mano) => setAbierta({ id, mano })}
        />
      )}
      {bandeja === "por_revisar" && <ComprobantesSueltos sinLeer={datos.sinLeer} sinCobro={datos.sinCobro} puedeEscribir={puedeEscribir} />}
      {bandeja === "adelantados" && <Adelantados pedidos={adelantados} puedeEscribir={puedeEscribir} />}
      {bandeja === "pagado" && <PorMarcarPagado pedidos={sinPagar} puedeEscribir={puedeEscribir} />}
      {bandeja === "pendientes" && <Pendientes pendientes={pendientes} mes={mes} />}

      {fila && (
        <Ventana key={`${fila.id}-${fila.estado}-${abierta?.mano}`} abierto alCerrar={() => setAbierta(null)} titulo={`${fila.de} · ${dia(fila.fecha)}`} lado="derecha" ancho="lg">
          {fila.linea ? (
            <DetalleLinea
              l={fila.linea}
              cuenta={fila.de}
              comprobantes={datos.comprobantes.filter((c) => fila.linea!.comprobantes.includes(c.id))}
              tiendas={tiendas}
              puedeEscribir={puedeEscribir}
              abrirMano={abierta?.mano}
              separaTiendas={cuentas.find((c) => c.id === fila.cuenta)?.clave !== "mipos"}
              alAcreditar={acreditar}
            />
          ) : (
            <DetalleTransaccion
              f={fila}
              comprobantes={datos.comprobantes}
              tiendas={tiendas}
              puedeEscribir={puedeEscribir}
              abrirMano={!!abierta?.mano}
              alVerDeposito={todas.some((f) => f.id === fila.transaccion!.lineaId) ? () => setAbierta({ id: fila.transaccion!.lineaId!, mano: false }) : null}
              alAcreditar={acreditar}
            />
          )}
        </Ventana>
      )}
      {subiendo && <SubirArchivos cuentas={cuentas} tiendas={tiendas.map((t) => t.nombre)} abierto alCerrar={() => setSubiendo(false)} alTerminar={() => cruce.correr()} />}
    </>
  );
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
