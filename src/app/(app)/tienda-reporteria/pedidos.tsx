"use client";

// Reportería › Pedidos: a la izquierda, los pedidos por su punto del ciclo; a la derecha, la lista con las columnas que se encienden.

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { CICLOS, type GrupoCiclo } from "@/lib/reporteria/ciclo";
import { MARCAS, ORIGENES } from "@/lib/reporteria/cobros";
import type { PermisosRep } from "@/lib/reporteria/contexto";
import { costoProductos, margenDe } from "@/lib/reporteria/resumen";
import type { PedidoRep } from "@/lib/reporteria/tipos";
import { NOMBRE_ESTADO, TONO_CICLO, TONO_MARCA, useFichaRep } from "./ficha";
import { BotonFiltro, diaCorto, dinero, EnlacePedido, TablaRep, type ColumnaRep } from "./tabla-rep";

const PUNTO: Record<GrupoCiclo, string> = { cerrado: "bg-success", falta: "bg-warning", en_camino: "bg-azul", revisar: "bg-destructive" };
const GRUPOS = { pedido: "Pedido", entrega: "Entrega", cobro: "Cobro y acreditación", costos: "Costos", factura: "Facturación" } as const;
type Grupo = keyof typeof GRUPOS;

const productos = (p: PedidoRep) => p.lineas.map((l) => `${l.vigente} × ${l.nombreSistema ?? l.producto}`).join(" · ");
const COLUMNAS: Record<Grupo, ColumnaRep<PedidoRep>[]> = {
  pedido: [
    { id: "cliente", titulo: "Cliente", valor: (p) => p.cliente },
    { id: "productos", titulo: "Productos", valor: productos, celda: (p) => <span className="line-clamp-2 min-w-48">{productos(p)}</span> },
    { id: "total", titulo: "Total", valor: (p) => p.total, celda: (p) => dinero(p.total), derecha: true },
  ],
  entrega: [
    { id: "estado", titulo: "Estado", valor: (p) => NOMBRE_ESTADO[p.estado] ?? p.estado },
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

export function PedidosReporteria({ pedidos, permisos, conCostos }: { pedidos: PedidoRep[]; permisos: PermisosRep; conCostos: boolean }) {
  const [ciclo, setCiclo] = useState<GrupoCiclo | null>(null);
  const [paso, setPaso] = useState<string | null>(null);
  const [soloObs, setSoloObs] = useState(false);
  const [encendidos, setEncendidos] = useState<Grupo[]>(["pedido", "entrega", "cobro"]);
  const [escrito, setEscrito] = useState("");
  const [busca, setBusca] = useState("");
  const { abrir, ficha } = useFichaRep(pedidos, permisos, conCostos);

  const pasos = useMemo(() => {
    const m = new Map<GrupoCiclo, Map<string, number>>();
    for (const p of pedidos) {
      // «15 días sin moverse» se cuenta junto; el número está en cada pedido.
      const x = m.get(p.ciclo.grupo) ?? new Map<string, number>();
      const k = nombrePaso(p.ciclo.paso);
      x.set(k, (x.get(k) ?? 0) + 1);
      m.set(p.ciclo.grupo, x);
    }
    return m;
  }, [pedidos]);
  const conObs = pedidos.filter((p) => p.observacionesAbiertas).length;
  const filas = useMemo(() => {
    const palabras = sinAcentos(busca).split(/\s+/).filter(Boolean);
    return pedidos.filter((p) => {
      if (ciclo && p.ciclo.grupo !== ciclo) return false;
      if (paso && nombrePaso(p.ciclo.paso) !== paso) return false;
      if (soloObs && !p.observacionesAbiertas) return false;
      if (!palabras.length) return true;
      const t = textoDe(p);
      return palabras.every((w) => t.includes(w));
    });
  }, [pedidos, ciclo, paso, soloObs, busca]);

  const grupos = (Object.keys(GRUPOS) as Grupo[]).filter((g) => conCostos || g !== "costos");
  const columnas: ColumnaRep<PedidoRep>[] = [
    {
      id: "numero",
      titulo: "Pedido",
      valor: (p) => p.numero,
      celda: (p) => (
        <span className="flex flex-col">
          <EnlacePedido numero={p.numero} alAbrir={() => abrir(p.id)} />
          <span className="text-xs text-muted-foreground">{diaCorto(p.fecha)}</span>
        </span>
      ),
    },
    {
      id: "ciclo",
      titulo: "Ciclo",
      valor: (p) => `${CICLOS[p.ciclo.grupo]}: ${p.ciclo.paso}${p.sinRetiro ? " · Reembolsado sin retiro" : ""}`,
      celda: (p) => (
        <span className="flex min-w-36 flex-col items-start gap-1">
          <Badge tone={TONO_CICLO[p.ciclo.grupo]}>{CICLOS[p.ciclo.grupo]}</Badge>
          {p.sinRetiro && <Badge tone="warning">Reembolsado sin retiro</Badge>}
          <span className="text-xs text-muted-foreground">
            {p.ciclo.paso}
            {p.observacionesAbiertas > 0 && ` · ${p.observacionesAbiertas} ${p.observacionesAbiertas === 1 ? "observación" : "observaciones"}`}
          </span>
        </span>
      ),
    },
    ...grupos.filter((g) => encendidos.includes(g)).flatMap((g) => COLUMNAS[g]),
  ];

  const opcion = "flex min-h-10 w-full items-center gap-2 rounded-md px-3 text-left text-sm";
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <nav aria-label="Ciclo de los pedidos" className="flex flex-col gap-1 rounded-xl border border-border bg-card p-2">
        <button type="button" aria-pressed={!ciclo} onClick={() => (setCiclo(null), setPaso(null))} className={`${opcion} ${!ciclo ? "bg-muted font-semibold" : "hover:bg-muted/60"} ${anilloFoco}`}>
          <span className="flex-1">Todos</span>
          <span className="tabular-nums">{pedidos.length}</span>
        </button>
        {(Object.keys(CICLOS) as GrupoCiclo[]).map((g) => {
          const x = pasos.get(g);
          const n = x ? [...x.values()].reduce((a, b) => a + b, 0) : 0;
          return (
            <div key={g} className="flex flex-col">
              <button type="button" aria-pressed={ciclo === g} onClick={() => (setCiclo(ciclo === g ? null : g), setPaso(null))} className={`${opcion} ${ciclo === g ? "bg-muted font-semibold" : "hover:bg-muted/60"} ${anilloFoco}`}>
                <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${PUNTO[g]}`} />
                <span className="flex-1">{CICLOS[g]}</span>
                <span className="tabular-nums">{n}</span>
              </button>
              {ciclo === g &&
                x &&
                [...x]
                  .sort((a, b) => b[1] - a[1])
                  .map(([k, c]) => (
                    <button key={k} type="button" aria-pressed={paso === k} onClick={() => setPaso(paso === k ? null : k)} className={`flex min-h-9 w-full items-center gap-2 rounded-md py-1 pr-3 pl-7 text-left text-xs ${paso === k ? "font-semibold" : "text-muted-foreground hover:text-foreground"} ${anilloFoco}`}>
                      <span className="flex-1">{k}</span>
                      <span className="tabular-nums">{c}</span>
                    </button>
                  ))}
            </div>
          );
        })}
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
          <BotonFiltro activo={soloObs} alPulsar={() => setSoloObs(!soloObs)}>
            Con observación abierta · {conObs}
          </BotonFiltro>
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
                <BotonFiltro key={g} activo={encendidos.includes(g)} alPulsar={() => setEncendidos((e) => (e.includes(g) ? e.filter((x) => x !== g) : [...e, g]))}>
                  {GRUPOS[g]}
                </BotonFiltro>
              ))}
            </div>
          }
        />
      </div>
      {ficha}
    </div>
  );
}

const nombrePaso = (paso: string) => (/días sin moverse/.test(paso) ? "En camino, sin moverse" : paso);
