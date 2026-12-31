"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useToast } from "@/components/ui/toast";
import type { PagoDelivery } from "@/lib/despacho/adelanto-delivery-datos";
import { avisoDelivery, etiquetaFormaAdelanto, type DecisionAdelanto } from "@/lib/despacho/pago-adelanto";
import { responderPagoDelivery } from "./adelanto-delivery-actions";

// Cobros de tiendas › «Pagos por adelantado de los deliverys» (31 dic 2026, pedido de María José). Compacto, en un solo tono: arriba lo que espera respuesta.

const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleString("es-PA", { timeZone: "America/Panama", weekday: "short", hour: "numeric", minute: "2-digit" }) : "");
const minutos = (iso: string | null) => (iso ? Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000)) : 0);

const OPCIONES: { id: DecisionAdelanto; texto: string; clase: string }[] = [
  { id: "confirmado", texto: "Confirmado", clase: "bg-primario text-white" },
  { id: "no_cayo", texto: "El dinero no ha caído", clase: "border border-destructive text-destructive" },
  { id: "en_proceso", texto: "Transferencia en proceso", clase: "border border-primario/40 text-primario" },
];

function Fila({ p, puedeResponder }: { p: PagoDelivery; puedeResponder: boolean }) {
  const router = useRouter();
  const { mostrarToast: toast } = useToast();
  const [eleccion, setEleccion] = useState<DecisionAdelanto | null>(null);
  const [nota, setNota] = useState("");
  const [enviando, iniciar] = useTransition();
  const espera = p.estado === "por_confirmar" || p.estado === "en_proceso" || p.estado === "fin_semana";
  const opciones = OPCIONES.filter((o) => (o.id === "en_proceso" ? p.estado === "por_confirmar" : true));
  const enviar = () => {
    if (!eleccion) return;
    iniciar(async () => {
      const r = await responderPagoDelivery(p.itemId, eleccion, nota);
      if (r.error) return toast(r.error, "destructive");
      toast(`#${p.numero}: respondido. ${p.delivery} ya lo ve.`);
      setEleccion(null);
      setNota("");
      router.refresh();
    });
  };
  const aviso = avisoDelivery(p.estado);
  return (
    <li className="flex flex-col gap-1.5 border-t border-primario/15 py-2 first:border-t-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <b className="font-semibold">#{p.numero}</b>
        {p.tienda && <span className="text-muted-foreground">{p.tienda}</span>}
        <span>{p.delivery}</span>
        <b className="tabular-nums">${p.monto.toFixed(2)}</b>
        <span className="text-muted-foreground">{etiquetaFormaAdelanto(p.forma)}</span>
        <span className="text-xs text-muted-foreground">
          {hora(p.pedidoEn)}
          {p.estado === "por_confirmar" ? ` · hace ${minutos(p.pedidoEn)} min` : ""}
        </span>
        {p.prueba && <span className="rounded bg-primario-suave px-1.5 py-px text-[11px] font-bold text-primario">PRUEBA</span>}
        {p.foto && (
          <a href={p.foto} target="_blank" rel="noreferrer" className="text-primario underline">
            Ver comprobante
          </a>
        )}
        {p.fotoBanco && (
          <a href={p.fotoBanco} target="_blank" rel="noreferrer" className="text-primario underline">
            Pago en el banco del cliente
          </a>
        )}
        <span className={`rounded px-1.5 py-px text-[11px] font-bold ${p.estado === "no_cayo" ? "bg-destructive/10 text-destructive" : "bg-primario-suave text-primario"}`}>
          {p.estado === "fin_semana" ? (p.entregado ? "Entregado el fin de semana · valida que entró" : "Fin de semana · todavía no se entrega") : aviso.titulo}
        </span>
      </div>
      {(p.observacion || p.resueltoPor) && (
        <span className="text-xs text-muted-foreground">
          {p.resueltoPor ? `${p.resueltoPor}${p.resueltoEn ? `, ${hora(p.resueltoEn)}` : ""}` : ""}
          {p.observacion ? `: ${p.observacion}` : ""}
          {p.estado === "no_cayo" && p.finDeSemana ? ` · Se entregó sin que entrara el dinero: ${p.delivery}, pedido #${p.numero}.` : ""}
        </span>
      )}
      {espera && puedeResponder && (
        <div className="flex flex-wrap items-center gap-1.5">
          {opciones.map((o) => (
            <button
              key={o.id}
              type="button"
              aria-pressed={eleccion === o.id}
              onClick={() => setEleccion(eleccion === o.id ? null : o.id)}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold ${o.clase} ${eleccion === o.id ? "ring-2 ring-primario ring-offset-1" : ""}`}
            >
              {p.estado === "fin_semana" && o.id === "confirmado" ? "Entró" : p.estado === "fin_semana" && o.id === "no_cayo" ? "No entró" : o.texto}
            </button>
          ))}
          {eleccion && (
            <>
              <input
                value={nota}
                onChange={(e) => setNota(e.target.value)}
                maxLength={300}
                aria-label="Observación para el delivery"
                placeholder={eleccion === "confirmado" ? "Observación (opcional)" : "Observación (la ve el delivery)"}
                className="min-w-48 flex-1 rounded-md border border-primario/30 bg-background px-2 py-1 text-sm"
              />
              <button type="button" disabled={enviando} onClick={enviar} className="rounded-md bg-primario px-3 py-1 text-xs font-bold text-white disabled:opacity-60">
                {enviando ? "Guardando…" : "Responder"}
              </button>
            </>
          )}
        </div>
      )}
    </li>
  );
}

/** Lo que esperan los deliverys arriba; los del fin de semana para validar el lunes; lo respondido hoy, abajo y cerrado. */
export function PagosDeliverys({ pagos, puedeResponder }: { pagos: PagoDelivery[]; puedeResponder: boolean }) {
  const esperan = pagos.filter((p) => p.estado === "por_confirmar" || p.estado === "en_proceso");
  const finDeSemana = pagos.filter((p) => p.estado === "fin_semana");
  const hoy = pagos.filter((p) => p.estado === "confirmado" || p.estado === "no_cayo");
  if (!pagos.length) return null;
  return (
    <section aria-labelledby="pagos-deliverys" className="rounded-xl border border-primario/30 bg-card px-4 py-3">
      <h2 id="pagos-deliverys" className="text-sm font-bold text-primario">
        Pagos por adelantado de los deliverys
        {esperan.length > 0 && <span className="ml-2 rounded-full bg-destructive px-2 py-px text-xs text-white">{esperan.length} esperando</span>}
      </h2>
      <p className="text-xs text-muted-foreground">El delivery está en la puerta esperando. Mira que entró el dinero y responde: lo ve al momento en su app. Un Yappy o un ACH Express cae al momento.</p>
      {esperan.length > 0 && <ul className="mt-1">{esperan.map((p) => <Fila key={p.itemId} p={p} puedeResponder={puedeResponder} />)}</ul>}
      {finDeSemana.length > 0 && (
        <>
          <h3 className="mt-2 text-xs font-bold text-primario">Del fin de semana · por validar ({finDeSemana.length})</h3>
          <ul>{finDeSemana.map((p) => <Fila key={p.itemId} p={p} puedeResponder={puedeResponder} />)}</ul>
        </>
      )}
      {hoy.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs font-semibold text-muted-foreground">Respondidos hoy ({hoy.length})</summary>
          <ul>{hoy.map((p) => <Fila key={p.itemId} p={p} puedeResponder={false} />)}</ul>
        </details>
      )}
    </section>
  );
}
