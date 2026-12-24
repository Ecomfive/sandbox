"use client";

// Reportería › Pedidos: a la izquierda, los pedidos por su punto del ciclo; a la derecha, la lista con las columnas que se encienden.

import { useMemo, useState } from "react";
import { Indicador, TableroIndicadores } from "@/components/panel/piezas-panel";
import { Badge } from "@/components/ui/badge";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { CheckIcon, ConciliacionIcon, PedidoIcon } from "@/lib/nav-icons";
import { ALERTAS, type Alerta } from "@/lib/reporteria/alertas";
import { CICLOS, type GrupoCiclo } from "@/lib/reporteria/ciclo";
import { MARCAS, ORIGENES } from "@/lib/reporteria/cobros";
import type { PermisosRep } from "@/lib/reporteria/contexto";
import { costoProductos, margenDe, reembolsosDe } from "@/lib/reporteria/resumen";
import type { PedidoRep } from "@/lib/reporteria/tipos";
import { NOMBRE_ESTADO, TONO_MARCA, useFichaRep } from "./ficha";
import { BotonFiltro, cuantos, diaCorto, dinero, EnlacePedido, porciento, TablaRep, type ColumnaRep } from "./tabla-rep";

const PUNTO: Record<GrupoCiclo, string> = { cerrado: "bg-success", falta: "bg-warning", en_camino: "bg-azul", revisar: "bg-destructive" };
const GRUPOS = { pedido: "Pedido", entrega: "Entrega", cobro: "Cobro y acreditación", costos: "Costos", factura: "Facturación" } as const;
type Grupo = keyof typeof GRUPOS;

const productos = (p: PedidoRep) => p.lineas.map((l) => `${l.vigente} × ${l.nombreSistema ?? l.producto}`).join(" · ");
const motivoDe = (p: PedidoRep) => p.etiquetas.filter((e) => /^MOT-/i.test(e)).join(", ") || p.manual.motivo_cancelacion;
const COLUMNAS: Record<Grupo, ColumnaRep<PedidoRep>[]> = {
  pedido: [
    { id: "productos", titulo: "Producto", valor: productos, celda: (p) => <span className="line-clamp-2 min-w-48">{productos(p)}</span> },
    { id: "cliente", titulo: "Cliente", valor: (p) => p.cliente },
    { id: "provincia", titulo: "Provincia", valor: (p) => p.provincia },
    { id: "total", titulo: "Venta", valor: (p) => p.total, celda: (p) => dinero(p.total), derecha: true },
    { id: "motivo", titulo: "Motivo (MOT-)", valor: motivoDe },
  ],
  entrega: [
    { id: "zona", titulo: "Zona", valor: (p) => p.zona },
    { id: "courier", titulo: "Courier", valor: (p) => p.salidas.at(-1)?.courier ?? null },
    { id: "guia", titulo: "Guía", valor: (p) => p.salidas.at(-1)?.guia ?? null },
    { id: "entregado", titulo: "Entregado", valor: (p) => p.entregadaEn, celda: (p) => diaCorto(p.entregadaEn) },
    { id: "salidas", titulo: "Salidas", valor: (p) => p.salidas.length, derecha: true },
  ],
  cobro: [
    { id: "marca", titulo: "Pago", valor: (p) => MARCAS[p.cobro.marca], celda: (p) => <Badge tone={TONO_MARCA[p.cobro.marca]}>{MARCAS[p.cobro.marca]}</Badge> },
    { id: "origen", titulo: "De dónde viene", valor: (p) => (p.cobro.estado === "no_aplica" ? null : ORIGENES[p.cobro.origen]) },
    { id: "deposito", titulo: "Depósito", valor: (p) => p.cobro.deposito?.fecha ?? null, celda: (p) => diaCorto(p.cobro.deposito?.fecha) },
    { id: "banco", titulo: "Banco", valor: (p) => p.cobro.deposito?.banco ?? null },
    { id: "referencia", titulo: "Referencia", valor: (p) => p.cobro.deposito?.referencia ?? null },
  ],
  costos: [
    { id: "costo", titulo: "Productos", valor: costoProductos, celda: (p) => (costoProductos(p) === null ? "Sin costo" : dinero(costoProductos(p))), derecha: true },
    { id: "envios", titulo: "Envíos", valor: (p) => p.costoEnvios, celda: (p) => dinero(p.costoEnvios), derecha: true },
    { id: "reembolsos", titulo: "Reembolsos fuera de Shopify", valor: reembolsosDe, celda: (p) => dinero(reembolsosDe(p)), derecha: true },
    { id: "margen", titulo: "Margen", valor: margenDe, celda: (p) => dinero(margenDe(p)), derecha: true },
  ],
  factura: [
    { id: "facturado", titulo: "Facturado", valor: (p) => (p.facturado ? "Sí" : "No") },
    { id: "factura", titulo: "N.º factura", valor: (p) => p.manual.factura_numero },
    { id: "bloque", titulo: "Bloque", valor: (p) => p.manual.bloque_facturado },
  ],
};

const sinAcentos = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const textoDe = (p: PedidoRep) => sinAcentos([p.numero, p.cliente, p.telefono, ...p.salidas.map((s) => s.guia), ...p.lineas.flatMap((l) => [l.producto, l.nombreSistema, l.codigo])].filter(Boolean).join(" "));

const DETALLE: Record<Exclude<GrupoCiclo, "revisar">, string> = { cerrado: "Entran al cierre del mes", falta: "Terminó la entrega, falta el dinero o la bodega", en_camino: "Pasan al próximo cierre" };
type Filtro = { ciclo: GrupoCiclo; paso?: string } | { alerta: Alerta | "todas" } | null;
const PRIMERO_Y_ULTIMO = (ps: PedidoRep[]) => {
  const f = ps.map((p) => p.fecha).sort();
  return [f[0] ?? "", f.at(-1) ?? ""] as const;
};

export function PedidosReporteria({ pedidos: delMes, permisos, conCostos }: { pedidos: PedidoRep[]; permisos: PermisosRep; conCostos: boolean }) {
  const [filtro, setFiltro] = useState<Filtro>(null);
  const [grupo, setGrupo] = useState<Grupo>("pedido");
  const [escrito, setEscrito] = useState("");
  const [busca, setBusca] = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const { abrir, ficha } = useFichaRep(delMes, permisos, conCostos);
  const [primero, ultimo] = PRIMERO_Y_ULTIMO(delMes);
  const pedidos = useMemo(() => (desde || hasta ? delMes.filter((p) => (!desde || p.fecha >= desde) && (!hasta || p.fecha <= hasta)) : delMes), [delMes, desde, hasta]);

  const pasos = useMemo(() => {
    const m = new Map<GrupoCiclo, Map<string, number>>();
    for (const p of pedidos) {
      const x = m.get(p.ciclo.grupo) ?? new Map<string, number>();
      x.set(p.ciclo.paso, (x.get(p.ciclo.paso) ?? 0) + 1);
      m.set(p.ciclo.grupo, x);
    }
    return m;
  }, [pedidos]);
  const alertas = useMemo(() => {
    const m = new Map<Alerta, number>();
    for (const p of pedidos) for (const a of p.alertas) m.set(a, (m.get(a) ?? 0) + 1);
    return m;
  }, [pedidos]);
  const porRevisar = pedidos.filter((p) => p.alertas.length).length;
  const filas = useMemo(() => {
    const palabras = sinAcentos(busca).split(/\s+/).filter(Boolean);
    return pedidos.filter((p) => {
      if (filtro && "ciclo" in filtro && (p.ciclo.grupo !== filtro.ciclo || (filtro.paso && p.ciclo.paso !== filtro.paso))) return false;
      if (filtro && "alerta" in filtro && (filtro.alerta === "todas" ? !p.alertas.length : !p.alertas.includes(filtro.alerta))) return false;
      if (!palabras.length) return true;
      const t = textoDe(p);
      return palabras.every((w) => t.includes(w));
    });
  }, [pedidos, filtro, busca]);

  const entregados = pedidos.filter((p) => p.estado === "entregada");
  const acreditados = pedidos.filter((p) => p.cobro.estado === "acreditado");
  const costos = entregados.map(costoProductos);
  const sinCosto = costos.filter((c) => c === null).length;
  const suma = (ns: (number | null)[]) => ns.reduce<number>((a, n) => a + (n ?? 0), 0);

  const grupos = (Object.keys(GRUPOS) as Grupo[]).filter((g) => conCostos || g !== "costos");
  const columnas: ColumnaRep<PedidoRep>[] = [
    { id: "fecha", titulo: "Fecha", valor: (p) => p.fecha, celda: (p) => <span className="whitespace-nowrap">{diaCorto(p.fecha)}</span> },
    { id: "numero", titulo: "Pedido", valor: (p) => p.numero, celda: (p) => <EnlacePedido numero={p.numero} alAbrir={() => abrir(p.id)} /> },
    {
      id: "estado",
      titulo: "Estado",
      valor: (p) => [`${NOMBRE_ESTADO[p.estado] ?? p.estado}: ${p.ciclo.paso}`, p.sinRetiro && "Reembolsado sin retiro", ...p.alertas.map((a) => ALERTAS[a])].filter(Boolean).join(" · "),
      celda: (p) => (
        <span className="flex min-w-44 flex-col items-start gap-1">
          <span className="flex items-center gap-2 font-medium">
            <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${PUNTO[p.ciclo.grupo]}`} />
            {NOMBRE_ESTADO[p.estado] ?? p.estado}
          </span>
          {!(p.ciclo.paso === NOMBRE_ESTADO[p.estado]) && <span className="text-xs text-muted-foreground">{p.ciclo.paso}</span>}
          {p.sinRetiro && <Badge tone="warning">Reembolsado sin retiro</Badge>}
          {p.alertas.map((a) => (
            <span key={a} className="text-xs text-destructive">
              {ALERTAS[a]}
            </span>
          ))}
        </span>
      ),
    },
    ...COLUMNAS[grupo],
  ];

  const opcion = "flex min-h-10 w-full items-center gap-2 rounded-md px-3 text-left text-sm";
  const sub = "flex min-h-9 w-full items-center gap-2 rounded-md py-1 pr-3 pl-7 text-left text-xs";
  const enCiclo = (g: GrupoCiclo, paso?: string) => !!filtro && "ciclo" in filtro && filtro.ciclo === g && filtro.paso === paso;
  const enAlerta = (a: Alerta | "todas") => !!filtro && "alerta" in filtro && filtro.alerta === a;
  const poner = (f: Filtro, puesto: boolean) => setFiltro(puesto ? null : f);
  return (
    <>
      <TableroIndicadores etiqueta="Resumen de los pedidos">
        <Indicador titulo={desde || hasta ? "Pedidos de esas fechas" : "Pedidos del mes"} valor={String(pedidos.length)} detalle="todos los de Shopify" />
        <Indicador titulo="% de entrega" icono={CheckIcon} valor={porciento(entregados.length, pedidos.length)} detalle="entregados ÷ pedidos" />
        <Indicador titulo="Ventas entregadas" icono={PedidoIcon} valor={dinero(suma(entregados.map((p) => p.total)))} detalle={cuantos(entregados.length)} />
        <Indicador titulo="Acreditado en el banco" icono={ConciliacionIcon} valor={dinero(suma(acreditados.map((p) => p.total)))} detalle={cuantos(acreditados.length)} />
        {conCostos && <Indicador titulo="Costo de producto" punto={sinCosto ? "aviso" : undefined} valor={dinero(suma(costos))} detalle={sinCosto ? `faltan ${cuantos(sinCosto)} sin costo` : "solo entregados"} />}
      </TableroIndicadores>
      <div className="grid items-start gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <nav aria-label="Ciclo de los pedidos" className="flex flex-col gap-1 rounded-xl border border-border bg-card p-2">
          <button type="button" aria-pressed={!filtro} onClick={() => setFiltro(null)} className={`${opcion} ${!filtro ? "bg-muted font-semibold" : "hover:bg-muted/60"} ${anilloFoco}`}>
            <span className="flex-1">Todos los pedidos</span>
            <span className="tabular-nums">{pedidos.length}</span>
          </button>
          {(["cerrado", "falta", "en_camino"] as const).map((g) => {
            const x = pasos.get(g) ?? new Map<string, number>();
            return (
              <div key={g} className="mt-1 flex flex-col">
                <button type="button" aria-pressed={enCiclo(g)} onClick={() => poner({ ciclo: g }, enCiclo(g))} className={`${opcion} ${enCiclo(g) ? "bg-muted" : "hover:bg-muted/60"} ${anilloFoco}`}>
                  <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${PUNTO[g]}`} />
                  <span className="flex flex-1 flex-col py-1">
                    <span className="font-semibold">{CICLOS[g]}</span>
                    <span className="text-xs text-muted-foreground">{DETALLE[g]}</span>
                  </span>
                  <span className="font-semibold tabular-nums">{[...x.values()].reduce((a, b) => a + b, 0)}</span>
                </button>
                {[...x]
                  .sort((a, b) => b[1] - a[1])
                  .map(([k, c]) => (
                    <button key={k} type="button" aria-pressed={enCiclo(g, k)} onClick={() => poner({ ciclo: g, paso: k }, enCiclo(g, k))} className={`${sub} ${enCiclo(g, k) ? "bg-muted font-semibold" : "text-muted-foreground hover:text-foreground"} ${anilloFoco}`}>
                      <span className="flex-1">{k}</span>
                      <span className="tabular-nums">{c}</span>
                    </button>
                  ))}
              </div>
            );
          })}
          <div className="mt-1 flex flex-col">
            <button type="button" aria-pressed={enAlerta("todas")} onClick={() => poner({ alerta: "todas" }, enAlerta("todas"))} className={`${opcion} ${enAlerta("todas") ? "bg-muted" : "hover:bg-muted/60"} ${anilloFoco}`}>
              <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${porRevisar ? "bg-destructive" : "bg-success"}`} />
              <span className="flex flex-1 flex-col py-1">
                <span className="font-semibold">Por revisar</span>
                <span className="text-xs text-muted-foreground">Un pedido puede tener varias alertas</span>
              </span>
              <span className="font-semibold tabular-nums">{porRevisar}</span>
            </button>
            {(Object.keys(ALERTAS) as Alerta[])
              .filter((a) => conCostos || a !== "sin_costo")
              .map((a) => (
                <button key={a} type="button" aria-pressed={enAlerta(a)} onClick={() => poner({ alerta: a }, enAlerta(a))} className={`${sub} ${enAlerta(a) ? "bg-muted font-semibold" : "text-muted-foreground hover:text-foreground"} ${anilloFoco}`}>
                  <span className="flex-1">{ALERTAS[a]}</span>
                  <span className="tabular-nums">{alertas.get(a) ?? 0}</span>
                </button>
              ))}
          </div>
        </nav>
        <div className="flex min-w-0 flex-col gap-3">
          <form
            role="search"
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setBusca(escrito.trim());
            }}
          >
            <input type="search" aria-label="Buscar pedido" className={`min-h-10 w-full max-w-sm ${fieldClassSm}`} value={escrito} placeholder="N.º, cliente, guía o producto, y Enter" onChange={(e) => (setEscrito(e.target.value), !e.target.value && setBusca(""))} />
            <button type="submit" className={`min-h-10 rounded-md border border-border-control bg-card px-3 text-[13px] font-medium hover:bg-muted ${anilloFoco}`}>
              Buscar
            </button>
            <label className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">Desde</span>
              <input type="date" className={`min-h-10 ${fieldClassSm}`} value={desde} min={primero} max={hasta || ultimo} onChange={(e) => setDesde(e.target.value)} />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">Hasta</span>
              <input type="date" className={`min-h-10 ${fieldClassSm}`} value={hasta} min={desde || primero} max={ultimo} onChange={(e) => setHasta(e.target.value)} />
            </label>
            {(desde || hasta) && (
              <button type="button" onClick={() => (setDesde(""), setHasta(""))} className={`min-h-10 rounded-md px-2 text-[13px] font-medium text-primario hover:underline ${anilloFoco}`}>
                Todo el mes
              </button>
            )}
          </form>
          <TablaRep
            clave="reporteria-pedidos"
            etiqueta="Pedidos"
            filas={filas}
            columnas={columnas}
            llave={(p) => p.id}
            vacio={pedidos.length ? "Ningún pedido coincide." : "No hay pedidos en este mes."}
            extra={
              <div role="group" aria-label="Columnas" className="flex flex-wrap gap-2">
                {grupos.map((g) => (
                  <BotonFiltro key={g} activo={grupo === g} alPulsar={() => setGrupo(g)}>
                    {GRUPOS[g]}
                  </BotonFiltro>
                ))}
              </div>
            }
          />
        </div>
      </div>
      {ficha}
    </>
  );
}
