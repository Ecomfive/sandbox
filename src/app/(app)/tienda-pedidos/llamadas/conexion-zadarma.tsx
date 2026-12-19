"use client";

import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { anilloFoco } from "@/components/ui/field";
import { probarZadarma, type EstadoZadarma } from "./actions";

/** La conexión con la central de Zadarma del país: prueba las claves y muestra saldo, SIP y extensiones (solo lee). */
export function ConexionZadarma({ pais }: { pais: string }) {
  const [estado, setEstado] = useState<EstadoZadarma | null>(null);
  const [pendiente, empezar] = useTransition();
  const probar = () => empezar(async () => setEstado(await probarZadarma().catch((e: Error) => ({ pais, conectada: false, motivo: e.message, sip: null }))));
  return (
    <section aria-labelledby="t-zadarma" className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="t-zadarma" className="m-0 text-sm font-semibold">
          Central de Zadarma · {pais}
        </h2>
        {estado && (estado.conectada ? <Badge tone="success">Conectada</Badge> : <Badge tone="destructive">Sin conexión</Badge>)}
        <button type="button" onClick={probar} disabled={pendiente} aria-busy={pendiente} className={`ms-auto min-h-8 rounded-md bg-primario px-3 text-xs font-semibold text-white disabled:opacity-50 ${anilloFoco}`}>
          {pendiente ? "Probando…" : "Probar conexión"}
        </button>
      </div>
      {!estado && <p className="m-0 text-xs text-muted-foreground">Prueba las claves de Zadarma del país: solo lee el saldo y las extensiones, no llama a nadie.</p>}
      {estado && !estado.conectada && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {estado.motivo}
        </p>
      )}
      {estado?.conectada && (
        <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
          <dt className="text-muted-foreground">Saldo</dt>
          <dd className="m-0">
            {estado.saldo?.toFixed(2)} {estado.moneda}
          </dd>
          <dt className="text-muted-foreground">SIP para llamar</dt>
          <dd className="m-0">
            {estado.sip ?? "sin elegir"}
            {estado.sip && (estado.sipExiste ? " · la tiene Zadarma" : " · Zadarma no la tiene")}
            {estado.sipEnLinea === true ? " · en línea" : estado.sipEnLinea === false ? " · desconectada" : ""}
          </dd>
          <dt className="text-muted-foreground">SIP de la cuenta</dt>
          <dd className="m-0">{estado.sips?.length ? estado.sips.map((s) => `${s.id}${s.nombre ? ` (${s.nombre})` : ""}`).join(" · ") : "ninguno"}</dd>
          <dt className="text-muted-foreground">Hora de la cuenta</dt>
          <dd className="m-0">{estado.zona ?? "no la dice"}</dd>
          <dt className="text-muted-foreground">Extensiones de la central</dt>
          <dd className="m-0">{estado.extensiones?.length ? estado.extensiones.join(" · ") : "ninguna"}</dd>
        </dl>
      )}
    </section>
  );
}
