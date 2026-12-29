"use client";

import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ResumenConexionLilibot } from "@/lib/lilibot/api";
import { probarLilibot } from "./lilibot-actions";

/** Prueba la API de Lilibot (el chat de Oferta VE) con el token guardado en Vercel. Solo lee: no cambia nada en Lilibot. */
export function ConexionLilibot({ hayToken }: { hayToken: boolean }) {
  const [pending, startTransition] = useTransition();
  const [resultado, setResultado] = useState<{ resumen?: ResumenConexionLilibot; error?: string } | null>(null);
  const productos = resultado?.resumen?.productos ?? [];
  const conPrecio = productos.filter((p) => p.precio).length;
  const conError = productos.filter((p) => p.error).length;

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-sm">API de Lilibot (chat de Oferta VE): lee los campos «Producto NN» del bot con su precio en bolívares.</p>
          <p className="text-xs text-muted-foreground">{hayToken ? "El token está guardado en el servidor." : "Falta el token: variable LILIBOT_API_TOKEN en Vercel."}</p>
        </div>
        <Button variant="secondary" disabled={pending || !hayToken} onClick={() => startTransition(async () => setResultado(await probarLilibot()))}>
          {pending ? "Probando…" : "Probar conexión con Lilibot"}
        </Button>
      </div>

      {resultado?.error && (
        <p role="alert" className="text-sm text-destructive">
          {resultado.error}
        </p>
      )}
      {resultado?.resumen && (
        <div role="status" className="flex min-w-0 flex-col gap-2 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={conError ? "warning" : "success"}>{conError ? "Conectado, con errores" : "Conectado"}</Badge>
            <span>
              {productos.length - conError} de {productos.length} campos leídos · {conPrecio} con precio
            </span>
          </div>
          {resultado.resumen.cuenta.length > 0 && <p className="break-words text-xs text-muted-foreground">Datos de la cuenta que manda Lilibot: {resultado.resumen.cuenta.join(", ")}</p>}
          <div className="max-w-full overflow-x-auto">
            <table className="w-full min-w-[34rem] border-collapse text-left text-xs">
              <caption className="sr-only">Campos de producto del bot de Lilibot</caption>
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th scope="col" className="py-1 pr-3 font-medium">Campo</th>
                  <th scope="col" className="py-1 pr-3 font-medium">Producto</th>
                  <th scope="col" className="py-1 pr-3 font-medium">Precio (bs)</th>
                  <th scope="col" className="py-1 font-medium">Como está escrito</th>
                </tr>
              </thead>
              <tbody>
                {productos.map((p) => (
                  <tr key={p.numero} className="border-b border-border align-top">
                    <td className="py-1 pr-3 tabular-nums">Producto {String(p.numero).padStart(2, "0")}</td>
                    <td className="py-1 pr-3">{p.error ? <span className="text-destructive">{p.error}</span> : p.nombre}</td>
                    <td className="py-1 pr-3 tabular-nums">{p.precio ?? "—"}</td>
                    <td className="break-words py-1 text-muted-foreground">{p.bloque ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
