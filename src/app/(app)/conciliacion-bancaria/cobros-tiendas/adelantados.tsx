"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { TablaRep, type ColumnaRep } from "@/app/(app)/tienda-reporteria/tabla-rep";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { fieldClass, labelClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { Ventana } from "@/components/ui/ventana";
import type { AdelantadoVista } from "@/lib/conciliacion/adelantados";
import { plata } from "@/lib/conciliacion/cobros-tiendas";
import { diaEnPanama } from "@/lib/dia-panama";
import { anotarDescargaBancos } from "../registro-actions";
import { noAparecePago } from "./actions";
import { claseBoton, EnlacesPedido, VerComprobante } from "./piezas";

const dia = (iso: string) => {
  const d = diaEnPanama(new Date(iso));
  return `${d.slice(8, 10)}/${d.slice(5, 7)}`;
};
const estado = (p: AdelantadoVista) => (!p.pregunta ? "Falta ver el dinero" : p.pregunta.respuesta ? "El asesor contestó" : "Preguntado al asesor");

/** Los pedidos pagados por adelantado que no salen a despacho hasta que su dinero aparezca en el banco (27 dic 2026). Al conciliar su depósito, salen de aquí solos. */
export function Adelantados({ pedidos, puedeEscribir }: { pedidos: AdelantadoVista[]; puedeEscribir: boolean }) {
  const [preguntar, setPreguntar] = useState<AdelantadoVista | null>(null);
  const columnas: ColumnaRep<AdelantadoVista>[] = [
    { id: "pedido", titulo: "Pedido", valor: (p) => `#${p.numero}`, celda: (p) => <span className="flex flex-col"><b className="font-medium">#{p.numero}</b><EnlacesPedido p={p} /></span> },
    { id: "tienda", titulo: "Tienda", valor: (p) => p.tienda },
    { id: "marcado", titulo: "Marcado", valor: (p) => p.marcadoEn, celda: (p) => <span className="flex flex-col whitespace-nowrap"><span className="tabular-nums">{dia(p.marcadoEn)}</span><span className="text-xs text-muted-foreground">{p.marcadoPor}</span></span> },
    { id: "total", titulo: "Vale", valor: (p) => p.total, celda: (p) => plata(p.total), derecha: true },
    {
      id: "comprobante",
      titulo: "Comprobante",
      valor: (p) => p.comprobantes.length,
      celda: (p) => (p.comprobantes.length ? <span className="flex flex-wrap gap-2">{p.comprobantes.map((c) => <VerComprobante key={c.id} id={c.id} pdf={c.pdf} nombre={`pedido ${p.numero}`} />)}</span> : <span className="text-muted-foreground">Está en la ficha del pedido</span>),
    },
    {
      id: "estado",
      titulo: "Estado",
      valor: estado,
      celda: (p) => (
        <span className="flex min-w-56 flex-col items-start gap-1">
          <Badge tone={p.pregunta?.respuesta ? "azul" : "warning"}>{estado(p)}</Badge>
          {p.pregunta?.respuesta && <span className="text-sm break-words">{p.pregunta.respuesta}{p.pregunta.por ? <span className="text-muted-foreground"> · {p.pregunta.por}</span> : null}</span>}
        </span>
      ),
    },
    ...(puedeEscribir
      ? [{ id: "accion", titulo: "", valor: () => null, celda: (p: AdelantadoVista) => <button type="button" onClick={() => setPreguntar(p)} className={`${claseBoton} whitespace-nowrap`}>No encuentro el dinero<span className="sr-only"> del pedido {p.numero}</span></button> }]
      : []),
  ];
  return (
    <>
      <TablaRep antesDeDescargar={async (formato, n) => (await anotarDescargaBancos("Pagos por adelantado", formato, n)).ok} clave="adelantados-en-espera" etiqueta="Pagos por adelantado en espera" filas={pedidos} columnas={columnas} llave={(p) => p.ordenId} vacio="Ningún pedido está esperando su pago por adelantado." />
      {preguntar && <Preguntar p={preguntar} alCerrar={() => setPreguntar(null)} />}
    </>
  );
}

function Preguntar({ p, alCerrar }: { p: AdelantadoVista; alCerrar: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const router = useRouter();
  const { mostrarToast } = useToast();
  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const nota = String(new FormData(e.currentTarget).get("nota") ?? "");
    setEnviando(true);
    setError(null);
    const r = await noAparecePago(p.ordenId, nota).catch(() => ({ error: "Se cortó la conexión. Vuelve a intentarlo." }));
    setEnviando(false);
    if ("error" in r) return setError(r.error);
    mostrarToast(`El asesor ya tiene la pregunta del pedido #${p.numero}.`);
    alCerrar();
    router.refresh();
  }
  return (
    <Ventana abierto alCerrar={alCerrar} titulo="No encuentro el dinero">
      <form onSubmit={enviar} className="flex flex-col gap-4 p-4">
        <p className="m-0 text-sm">
          El pedido <b className="font-semibold">#{p.numero}</b> de {p.tienda}, por {plata(p.total)}, sigue en espera. Al asesor le llega la pregunta para que lo revise con el cliente.
        </p>
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Qué revisaste (opcional)</span>
          <textarea name="nota" maxLength={300} rows={2} data-enfocar className={fieldClass} />
        </label>
        {error && <p role="alert" className="m-0 text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={alCerrar} disabled={enviando}>Cancelar</Button>
          <Button type="submit" disabled={enviando}>{enviando ? "Enviando…" : "Preguntar al asesor"}</Button>
        </div>
      </form>
    </Ventana>
  );
}
