"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Indicador, TableroIndicadores } from "@/components/panel/piezas-panel";
import { CheckIcon, ConciliacionIcon, HistorialIcon, ReiniciarIcon } from "@/lib/nav-icons";
import { MARCAS, ORIGENES, RESPONSABLES, type OrigenDeposito } from "@/lib/reporteria/cobros";
import type { AutorizacionRep } from "@/lib/reporteria/datos";
import type { PermisosRep } from "@/lib/reporteria/contexto";
import type { CasoRep, PedidoRep } from "@/lib/reporteria/tipos";
import { PorAutorizar } from "../por-autorizar";
import { TONO_MARCA, useFichaRep } from "../ficha";
import { BotonFiltro, cuantos, diaCorto, dinero, EnlacePedido, TablaRep, type ColumnaRep } from "../tabla-rep";

type Vista = "pendientes" | "en_banco" | "acreditados" | "reembolsos";
const suma = (ps: PedidoRep[]) => ps.reduce((a, p) => a + p.total, 0);

export function CobrosReporteria({ pedidos, permisos, conCostos, autorizaciones }: { pedidos: PedidoRep[]; permisos: PermisosRep; conCostos: boolean; autorizaciones: AutorizacionRep[] }) {
  const [vista, setVista] = useState<Vista>("pendientes");
  const [origen, setOrigen] = useState<OrigenDeposito | null>(null);
  const { abrir, ficha } = useFichaRep(pedidos, permisos, conCostos);
  const de = {
    pendientes: pedidos.filter((p) => p.cobro.estado === "por_acreditar"),
    en_banco: pedidos.filter((p) => p.cobro.estado === "en_banco"),
    acreditados: pedidos.filter((p) => p.cobro.estado === "acreditado"),
  };
  const reembolsos = pedidos.flatMap((pedido) => pedido.casos.filter((c) => c.tipos.includes("reembolso")).map((caso) => ({ pedido, caso })));
  const lista = vista === "reembolsos" ? [] : de[vista];
  const filas = lista.filter((p) => !origen || p.cobro.origen === origen);
  const elegir = (v: Vista) => {
    setVista(v);
    setOrigen(null);
  };

  const columnas: ColumnaRep<PedidoRep>[] = [
    { id: "pedido", titulo: "Pedido", valor: (p) => p.numero, celda: (p) => <EnlacePedido numero={p.numero} alAbrir={() => abrir(p.id)} /> },
    { id: "entregado", titulo: "Entregado", valor: (p) => p.entregadaEn, celda: (p) => diaCorto(p.entregadaEn) },
    { id: "total", titulo: "Total", valor: (p) => p.total, celda: (p) => dinero(p.total), derecha: true },
    { id: "marca", titulo: "Pago", valor: (p) => MARCAS[p.cobro.marca], celda: (p) => <Badge tone={TONO_MARCA[p.cobro.marca]}>{MARCAS[p.cobro.marca]}</Badge> },
    { id: "forma", titulo: "Forma de pago", valor: (p) => p.manual.forma_pago_texto },
    { id: "origen", titulo: "De dónde viene", valor: (p) => ORIGENES[p.cobro.origen] },
    ...(vista === "acreditados"
      ? []
      : [
          { id: "traba", titulo: "Dónde está", valor: (p: PedidoRep) => p.cobro.traba, celda: (p: PedidoRep) => <span className="block min-w-56">{p.cobro.traba}</span> },
          { id: "responsable", titulo: "Lo tiene", valor: (p: PedidoRep) => (p.cobro.responsable ? RESPONSABLES[p.cobro.responsable] : null) },
        ]),
    { id: "deposito", titulo: "Depósito", valor: (p) => p.cobro.deposito?.fecha ?? null, celda: (p) => diaCorto(p.cobro.deposito?.fecha) },
    { id: "banco", titulo: "Banco", valor: (p) => p.cobro.deposito?.banco ?? null },
    { id: "referencia", titulo: "Referencia", valor: (p) => p.cobro.deposito?.referencia ?? null },
    { id: "obs", titulo: "Observaciones", valor: (p) => p.observacionesAbiertas || null },
  ];
  const deReembolso: ColumnaRep<{ pedido: PedidoRep; caso: CasoRep }>[] = [
    { id: "pedido", titulo: "Pedido", valor: (f) => f.pedido.numero, celda: (f) => <EnlacePedido numero={f.pedido.numero} alAbrir={() => abrir(f.pedido.id)} /> },
    { id: "desde", titulo: "Desde", valor: (f) => f.caso.desde, celda: (f) => diaCorto(f.caso.desde) },
    { id: "monto", titulo: "Monto", valor: (f) => f.caso.reembolso, celda: (f) => dinero(f.caso.reembolso), derecha: true },
    { id: "estado", titulo: "En Cambios y reembolsos", valor: (f) => f.caso.estado },
    {
      id: "banco",
      titulo: "En el banco",
      valor: (f) => (f.caso.debito ? `Sí ${f.caso.debito.fecha}` : "No"),
      celda: (f) =>
        f.caso.debito ? (
          <span className="flex flex-col items-start gap-1">
            <Badge tone="success">Sí</Badge>
            <span className="text-xs text-muted-foreground">{[diaCorto(f.caso.debito.fecha), f.caso.debito.banco, f.caso.debito.referencia].filter(Boolean).join(" · ")}</span>
          </span>
        ) : (
          <Badge tone="warning">No aparece</Badge>
        ),
    },
    { id: "detalle", titulo: "Detalle", valor: (f) => f.caso.detalle },
  ];
  return (
    <>
      <PorAutorizar
        autorizaciones={autorizaciones}
        puede={permisos.autorizar}
        pedido={(id, numero) => (pedidos.some((p) => p.id === id) ? <EnlacePedido numero={numero} alAbrir={() => abrir(id)} /> : <span className="font-semibold">{numero}</span>)}
      />
      <TableroIndicadores etiqueta="Cobros del mes">
        <Indicador titulo="Por acreditar" icono={HistorialIcon} punto="aviso" valor={dinero(suma(de.pendientes))} detalle={cuantos(de.pendientes.length)} alPulsar={() => elegir("pendientes")} activo={vista === "pendientes"} />
        <Indicador titulo="En el banco, falta acreditar" icono={ConciliacionIcon} color="azul" valor={dinero(suma(de.en_banco))} detalle={cuantos(de.en_banco.length)} alPulsar={() => elegir("en_banco")} activo={vista === "en_banco"} />
        <Indicador titulo="Acreditado" icono={CheckIcon} punto="exito" valor={dinero(suma(de.acreditados))} detalle={cuantos(de.acreditados.length)} alPulsar={() => elegir("acreditados")} activo={vista === "acreditados"} />
        <Indicador titulo="Reembolsos" icono={ReiniciarIcon} valor={dinero(reembolsos.reduce((a, r) => a + (r.caso.reembolso ?? 0), 0))} detalle={`${reembolsos.filter((r) => !r.caso.debito).length} sin débito en el banco`} alPulsar={() => elegir("reembolsos")} activo={vista === "reembolsos"} />
      </TableroIndicadores>
      {vista === "reembolsos" ? (
        <TablaRep key="r" clave="reporteria-reembolsos" etiqueta="Reembolsos" filas={reembolsos} columnas={deReembolso} llave={(f) => f.caso.id} vacio="No hay reembolsos en este mes." />
      ) : (
        <TablaRep
          key={vista}
          clave="reporteria-cobros"
          etiqueta="Cobros"
          filas={filas}
          columnas={columnas}
          llave={(p) => p.id}
          vacio="No hay cobros en esta lista."
          extra={(Object.keys(ORIGENES) as OrigenDeposito[])
            .map((o) => ({ o, n: lista.filter((p) => p.cobro.origen === o).length }))
            .filter((x) => x.n)
            .map(({ o, n }) => (
              <BotonFiltro key={o} activo={origen === o} alPulsar={() => setOrigen(origen === o ? null : o)}>
                {ORIGENES[o]} · {n}
              </BotonFiltro>
            ))}
        />
      )}
      {ficha}
    </>
  );
}
