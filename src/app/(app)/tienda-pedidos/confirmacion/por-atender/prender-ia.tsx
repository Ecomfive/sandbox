"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { anilloFoco } from "@/components/ui/field";
import { prenderIAConfirmados, type ResumenPrenderIA } from "./ia-masivo-actions";

const SUMAR: (keyof ResumenPrenderIA)[] = ["revisados", "yaActivos", "conMensajePorResponder", "conversacionEnCurso", "sinPedido", "pedidoNoConfirmado", "conPedidoCancelado", "candidatos", "prendidos", "errores"];

/**
 * Prender la IA en los chats confirmados que quedaron apagados (solo administradores, 23 dic 2026). «Ver cuántos» solo cuenta; «Prender la IA» la prende en los que tienen el pedido confirmado, ningún
 * mensaje por responder y ninguna conversación en curso. Va por tandas y muestra el avance; los demás se dejan para las asesoras.
 */
export function PrenderIAConfirmados({ tiendaId }: { tiendaId: string | null }) {
  const [corriendo, setCorriendo] = useState(false);
  const [total, setTotal] = useState<number | null>(null);
  const [suma, setSuma] = useState<Record<string, number> | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ultimo, setUltimo] = useState<"ver" | "prender" | null>(null);

  async function correr(soloVer: boolean) {
    setCorriendo(true);
    setUltimo(soloVer ? "ver" : "prender");
    setAviso(null);
    setSuma(null);
    const acumulado: Record<string, number> = Object.fromEntries(SUMAR.map((k) => [k, 0]));
    let desde = 0;
    try {
      for (;;) {
        const r = await prenderIAConfirmados(tiendaId, soloVer, desde);
        if ("error" in r) {
          setAviso(r.error);
          break;
        }
        setTotal(r.total);
        for (const k of SUMAR) acumulado[k] += Number(r[k]);
        setSuma({ ...acumulado });
        if (r.primerError && r.errores) setAviso(`Hubo errores: ${r.primerError}`);
        if (r.detenido) {
          setAviso("iComfly puso su límite de seguridad: se detuvo. Se puede seguir más tarde.");
          break;
        }
        if (r.siguiente === null) break;
        desde = r.siguiente;
      }
    } catch {
      setAviso("No se pudo comunicar con el servidor.");
    } finally {
      setCorriendo(false);
    }
  }

  return (
    <details className="rounded-lg border border-border bg-card px-3 py-2 text-sm">
      <summary className={`cursor-pointer font-medium ${anilloFoco}`}>Prender la IA en los chats confirmados (administrador)</summary>
      <div className="mt-2 flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="secondary" disabled={corriendo} aria-busy={corriendo && ultimo === "ver"} onClick={() => void correr(true)}>
            {corriendo && ultimo === "ver" ? "Contando…" : "Ver cuántos"}
          </Button>
          <Button type="button" disabled={corriendo} aria-busy={corriendo && ultimo === "prender"} onClick={() => void correr(false)}>
            {corriendo && ultimo === "prender" ? "Prendiendo…" : "Prender la IA"}
          </Button>
        </div>
        {suma && (
          <p role="status" className="m-0 leading-relaxed">
            Revisados <strong>{suma.revisados}</strong>{total !== null ? ` de ${total}` : ""} con la IA apagada · cumplen <strong>{suma.candidatos}</strong>{suma.conPedidoCancelado ? ` (${suma.conPedidoCancelado} con pedido cancelado)` : ""}
            {ultimo === "prender" ? ` · prendidos ${suma.prendidos}` : ""} · ya estaban activos {suma.yaActivos} · con mensaje por responder {suma.conMensajePorResponder} · en conversación {suma.conversacionEnCurso} · sin pedido {suma.sinPedido} · pedido por gestionar {suma.pedidoNoConfirmado}
            {suma.errores ? ` · con error ${suma.errores}` : ""}
          </p>
        )}
        {aviso && (
          <p role="alert" className="m-0 text-destructive">
            {aviso}
          </p>
        )}
      </div>
    </details>
  );
}
