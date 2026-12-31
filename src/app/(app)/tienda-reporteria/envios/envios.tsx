"use client";

import { useMemo, useState } from "react";
import { Indicador, TableroIndicadores } from "@/components/panel/piezas-panel";
import { AlertaIcon, EnvioIcon, ExtractoIcon } from "@/lib/nav-icons";
import { anilloFoco } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import type { PermisosRep } from "@/lib/reporteria/contexto";
import type { GuiaRepetida } from "@/lib/reporteria/prefactura";
import { TIPOS_SALIDA, type Salida, type TipoSalida } from "@/lib/reporteria/salidas";
import type { PedidoRep } from "@/lib/reporteria/tipos";
import { NOMBRE_GRUPO, useFichaRep } from "../ficha";
import { BotonFiltro, diaCorto, dinero, EnlacePedido, TablaRep, type ColumnaRep } from "../tabla-rep";

interface FilaEnvio {
  pedido: PedidoRep;
  salida: Salida;
  /** Es la primera fila del pedido: ahí va el aviso de Servientrega. */
  primera: boolean;
}
const TONO = { entregado: "success", devuelto: "destructive", novedad: "warning", en_ruta: "azul" } as const;

const COLUMNAS_DOS_VECES: ColumnaRep<GuiaRepetida & { archivo: string }>[] = [
  { id: "guia", titulo: "Guía", valor: (g) => g.guia },
  { id: "pedido", titulo: "Pedido", valor: (g) => g.pedido },
  { id: "antes", titulo: "Ya cobrada en", valor: (g) => g.antes },
  { id: "valorAntes", titulo: "Cobró", valor: (g) => g.valorAntes, celda: (g) => dinero(g.valorAntes), derecha: true },
  { id: "archivo", titulo: "Otra vez en", valor: (g) => g.archivo },
  { id: "valor", titulo: "Cobró otra vez", valor: (g) => g.valor, celda: (g) => dinero(g.valor), derecha: true },
];

export function EnviosReporteria({ pedidos, permisos, conCostos, prefactura, dosVeces }: { pedidos: PedidoRep[]; permisos: PermisosRep; conCostos: boolean; prefactura: { archivo: string; cuando: string; guias: number; conPedido: number } | null; dosVeces: (GuiaRepetida & { archivo: string })[] }) {
  const [tipo, setTipo] = useState<TipoSalida | null>(null);
  const [deMas, setDeMas] = useState(false);
  const { abrir, ficha } = useFichaRep(pedidos, permisos, conCostos);
  const todas = useMemo(() => pedidos.flatMap((pedido) => pedido.salidas.map((salida, i): FilaEnvio => ({ pedido, salida, primera: i === 0 }))), [pedidos]);
  const de = (via: Salida["via"], grupo: Salida["grupo"]) => todas.filter((f) => f.salida.via === via && f.salida.grupo === grupo).length;
  const sinPrefactura = todas.filter((f) => f.salida.via === "servientrega" && f.salida.costo === null).length;
  const cobrados = pedidos.filter((p) => p.cobrosDeMas > 0).length;
  const filas = todas.filter((f) => (!tipo || f.salida.tipo === tipo) && (!deMas || f.pedido.cobrosDeMas > 0));

  const columnas: ColumnaRep<FilaEnvio>[] = [
    {
      id: "pedido",
      titulo: "Pedido",
      valor: (f) => f.pedido.numero,
      celda: (f) => (
        <span className="flex flex-col">
          <EnlacePedido numero={f.pedido.numero} alAbrir={() => abrir(f.pedido.id)} />
          {f.primera && f.pedido.cobrosDeMas > 0 && <span className="text-xs text-destructive">Servientrega cobró {f.pedido.cobrosDeMas} de más</span>}
        </span>
      ),
    },
    { id: "tipo", titulo: "Salida", valor: (f) => TIPOS_SALIDA[f.salida.tipo] },
    { id: "fecha", titulo: "Fecha", valor: (f) => f.salida.fecha, celda: (f) => diaCorto(f.salida.fecha) },
    { id: "courier", titulo: "Courier", valor: (f) => f.salida.courier },
    { id: "guia", titulo: "Guía", valor: (f) => f.salida.guia },
    {
      id: "resultado",
      titulo: "Resultado",
      valor: (f) => NOMBRE_GRUPO[f.salida.grupo],
      celda: (f) => (
        <span className="flex flex-col items-start gap-1">
          <Badge tone={TONO[f.salida.grupo]}>{NOMBRE_GRUPO[f.salida.grupo]}</Badge>
          <span className="text-xs text-muted-foreground">{[f.salida.estado, f.salida.causa].filter(Boolean).join(" · ")}</span>
        </span>
      ),
    },
    ...(conCostos
      ? [
          {
            id: "costo",
            titulo: "Costo",
            valor: (f: FilaEnvio) => f.salida.costo,
            celda: (f: FilaEnvio) => (f.salida.costo === null ? (f.salida.via === "servientrega" ? "Sin prefactura" : "—") : dinero(f.salida.costo)),
            derecha: true,
          },
          { id: "fuente", titulo: "De dónde sale el costo", valor: (f: FilaEnvio) => f.salida.fuente },
        ]
      : []),
  ];
  return (
    <>
      <TableroIndicadores etiqueta="Envíos del mes">
        {conCostos && <Indicador titulo="Costo de envío del mes" valor={dinero(pedidos.reduce((a, p) => a + (p.costoEnvios ?? 0), 0))} detalle={sinPrefactura ? `${sinPrefactura} salidas esperan la prefactura` : "delivery y Servientrega"} />}
        <Indicador titulo="Delivery (ciudad)" icono={EnvioIcon} color="azul" valor={`${de("ciudad", "entregado")} + ${de("ciudad", "devuelto")}`} detalle="entregas + devoluciones" />
        <Indicador titulo="Servientrega (interior)" icono={EnvioIcon} color="ambar" valor={`${de("servientrega", "entregado")} + ${de("servientrega", "devuelto")}`} detalle="entregas + devoluciones" />
        <Indicador titulo="Facturado de más" icono={AlertaIcon} punto={cobrados ? "peligro" : "exito"} valor={String(cobrados)} detalle={cobrados === 1 ? "pedido con más cobros que salidas" : "pedidos con más cobros que salidas"} alPulsar={() => setDeMas(!deMas)} activo={deMas} />
        {prefactura && <Indicador titulo="Última prefactura (las 3 tiendas)" icono={ExtractoIcon} punto={prefactura.conPedido < prefactura.guias ? "aviso" : "exito"} valor={`${prefactura.conPedido} de ${prefactura.guias}`} detalle={`guías con su pedido · ${prefactura.archivo}`} />}
      </TableroIndicadores>
      {dosVeces.length > 0 && (
        <details className="rounded-xl border border-border bg-card">
          <summary className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-4 text-sm font-medium ${anilloFoco}`}>
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-destructive" />
            {dosVeces.length} {dosVeces.length === 1 ? "guía cobrada" : "guías cobradas"} en dos prefacturas · {dinero(dosVeces.reduce((a, g) => a + g.valor, 0))} por revisar
          </summary>
          <div className="border-t border-border p-4">
            <TablaRep clave="reporteria-guias-dos-veces" etiqueta="Guías cobradas en dos prefacturas" filas={dosVeces} columnas={COLUMNAS_DOS_VECES} llave={(g) => `${g.guia}|${g.archivo}|${g.antes}`} vacio="No hay guías repetidas." />
          </div>
        </details>
      )}
      <TablaRep
        clave="reporteria-envios"
        etiqueta="Envíos"
        filas={filas}
        columnas={columnas}
        llave={(f) => f.salida.clave}
        vacio={todas.length ? "Ninguna salida coincide." : "No hay salidas en este mes."}
        extra={
          <>
            {(Object.keys(TIPOS_SALIDA) as TipoSalida[]).map((t) => (
              <BotonFiltro key={t} activo={tipo === t} alPulsar={() => setTipo(tipo === t ? null : t)}>
                {TIPOS_SALIDA[t]} · {todas.filter((f) => f.salida.tipo === t).length}
              </BotonFiltro>
            ))}
          </>
        }
      />
      {ficha}
    </>
  );
}
