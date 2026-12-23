"use client";

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import type { PermisosRep } from "@/lib/reporteria/contexto";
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

export function EnviosReporteria({ pedidos, permisos, conCostos }: { pedidos: PedidoRep[]; permisos: PermisosRep; conCostos: boolean }) {
  const [tipo, setTipo] = useState<TipoSalida | null>(null);
  const [deMas, setDeMas] = useState(false);
  const { abrir, ficha } = useFichaRep(pedidos, permisos, conCostos);
  const todas = useMemo(() => pedidos.flatMap((pedido) => pedido.salidas.map((salida, i): FilaEnvio => ({ pedido, salida, primera: i === 0 }))), [pedidos]);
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
        ]
      : []),
  ];
  return (
    <>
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
            <BotonFiltro activo={deMas} alPulsar={() => setDeMas(!deMas)}>
              Servientrega cobró de más · {cobrados}
            </BotonFiltro>
          </>
        }
      />
      {ficha}
    </>
  );
}
