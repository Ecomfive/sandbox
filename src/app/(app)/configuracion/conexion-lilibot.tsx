"use client";

import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ResultadoEscrituraLilibot, ResumenConexionLilibot } from "@/lib/lilibot/api";
import { probarEscrituraEnLilibot, probarLilibot } from "./lilibot-actions";

/** «950,05», «950.05» o «950» → 950.05; null si no es un número. */
const numeroDeTexto = (t: string): number | null => {
  const limpio = t.trim().replace(/\s/g, "");
  if (!limpio) return null;
  const n = Number(limpio.includes(",") ? limpio.replace(/\./g, "").replace(",", ".") : limpio);
  return Number.isFinite(n) ? n : null;
};

const bs = (n: number, dec = 2) => new Intl.NumberFormat("de-DE", { minimumFractionDigits: dec, maximumFractionDigits: dec }).format(n);

/** Prueba la API de Lilibot (el chat de Oferta VE) con el token guardado en Vercel. La lectura no cambia nada; la prueba de escritura cambia un instante un campo sin uso y lo devuelve. */
export function ConexionLilibot({ hayToken, puedeEscribir }: { hayToken: boolean; puedeEscribir: boolean }) {
  const [pending, startTransition] = useTransition();
  const [resultado, setResultado] = useState<{ resumen?: ResumenConexionLilibot; error?: string } | null>(null);
  const [tasaTexto, setTasaTexto] = useState("");
  const [confirmando, setConfirmando] = useState(false);
  const [escribiendo, startEscritura] = useTransition();
  const [escritura, setEscritura] = useState<{ resultado?: ResultadoEscrituraLilibot; error?: string } | null>(null);
  const resumen = resultado?.resumen;
  const productos = resumen?.productos ?? [];
  const conPrecio = productos.filter((p) => p.precio).length;
  const conError = productos.filter((p) => p.error).length;

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-sm">API de Lilibot (el chat de la tienda de Venezuela): lee los campos «Producto NN» del bot con su precio en bolívares y calcula cuánto serían con la tasa del BCV de hoy.</p>
          <p className="text-xs text-muted-foreground">{hayToken ? "El token está guardado en el servidor." : "Falta el token: variable LILIBOT_API_TOKEN en Vercel."} Solo calcula: no cambia ningún precio.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>Tasa a mano (bs por dólar)</span>
            <input
              inputMode="decimal"
              value={tasaTexto}
              onChange={(e) => setTasaTexto(e.target.value)}
              placeholder="Ej: 950,05"
              aria-label="Tasa del dólar escrita a mano, en bolívares por dólar. Si la dejas vacía se usa la del BCV."
              className="w-28 rounded-md border border-border-control bg-card px-2 py-1.5 text-sm text-foreground tabular-nums"
            />
          </label>
          <Button
            variant="secondary"
            disabled={pending || !hayToken}
            onClick={() => startTransition(async () => setResultado(await probarLilibot(numeroDeTexto(tasaTexto) ?? undefined)))}
          >
            {pending ? "Probando…" : "Probar conexión con Lilibot"}
          </Button>
          {puedeEscribir && !confirmando && (
            <Button variant="secondary" disabled={escribiendo || !hayToken} onClick={() => setConfirmando(true)}>
              Probar escribir en Lilibot
            </Button>
          )}
        </div>
      </div>

      {confirmando && (
        <div role="alertdialog" aria-label="Confirmar la prueba de escritura" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-muted p-3 text-sm">
          <p className="min-w-0">
            Cambia un instante el campo «Producto 09» (Bandas de resistencia, sin producto activo en la tienda): le agrega « .» al final, comprueba que Lilibot lo muestre y lo devuelve a su texto original.
          </p>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              disabled={escribiendo}
              onClick={() =>
                startEscritura(async () => {
                  setEscritura(await probarEscrituraEnLilibot());
                  setConfirmando(false);
                })
              }
            >
              {escribiendo ? "Probando…" : "Sí, probar"}
            </Button>
            <Button variant="ghost" disabled={escribiendo} onClick={() => setConfirmando(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}

      {escritura?.error && (
        <p role="alert" className="text-sm text-destructive">
          {escritura.error}
        </p>
      )}
      {escritura?.resultado && (
        <div role="status" className="flex min-w-0 flex-col gap-2 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={escritura.resultado.ok ? "success" : escritura.resultado.restaurado ? "warning" : "destructive"}>
              {escritura.resultado.ok ? "Se puede escribir y devolver" : escritura.resultado.restaurado ? "El campo quedó como estaba, pero algo falló" : "El campo NO volvió a su texto original"}
            </Badge>
          </div>
          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-xs">
            {escritura.resultado.pasos.map((p) => (
              <li key={p.paso} className="break-words">
                <span className={p.ok ? "text-success" : "text-destructive"}>{p.ok ? "Hecho" : "Falló"}</span> · {p.paso}
                {p.detalle ? ` (${p.detalle})` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}

      {resultado?.error && (
        <p role="alert" className="text-sm text-destructive">
          {resultado.error}
        </p>
      )}
      {resumen && (
        <div role="status" className="flex min-w-0 flex-col gap-2 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={conError ? "warning" : "success"}>{conError ? "Conectado, con errores" : "Conectado"}</Badge>
            <span>
              {productos.length - conError} de {productos.length} campos leídos · {conPrecio} con precio
            </span>
          </div>
          {resumen.cuenta.length > 0 && <p className="break-words text-xs text-muted-foreground">Datos de la cuenta que manda Lilibot: {resumen.cuenta.join(", ")}</p>}
          {resumen.tasa ? (
            <p className="break-words text-xs text-muted-foreground">
              Tasa del dólar del BCV con fecha valor {resumen.tasa.fechaValor}: {bs(resumen.tasa.usd, 4)} bs ({resumen.tasa.origen === "guardada" ? "guardada por el sistema" : resumen.tasa.origen === "manual" ? "escrita a mano" : "leída ahora de la página del BCV"}). Los precios de hoy se calculan como si se hubieran escrito a{" "}
              {bs(resumen.tasaBase)} bs por dólar (es una suposición: con esa tasa {resumen.encajan.n} de {resumen.encajan.de} montos quedan en «x,99 dólares»; con la del BCV, ninguno).
            </p>
          ) : (
            <p className="break-words text-xs text-warning">
              No se consiguió la tasa del BCV: no se calcularon los precios nuevos.{resumen.tasaError ? ` ${resumen.tasaError}` : ""} Puedes escribirla a mano arriba y volver a probar.
            </p>
          )}
          <div className="max-w-full overflow-x-auto">
            <table className="w-full min-w-[44rem] border-collapse text-left text-xs">
              <caption className="sr-only">Campos de producto del bot de Lilibot, con su precio de hoy y el calculado con la tasa del BCV</caption>
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th scope="col" className="py-1 pr-3 font-medium">Campo</th>
                  <th scope="col" className="py-1 pr-3 font-medium">Producto</th>
                  <th scope="col" className="py-1 pr-3 font-medium">Precio hoy (bs)</th>
                  <th scope="col" className="py-1 pr-3 font-medium">Con la tasa de hoy (bs)</th>
                  <th scope="col" className="py-1 font-medium">Como quedaría escrito</th>
                </tr>
              </thead>
              <tbody>
                {productos.map((p) => (
                  <tr key={p.numero} className="border-b border-border align-top">
                    <td className="py-1 pr-3 tabular-nums">Producto {String(p.numero).padStart(2, "0")}</td>
                    <td className="py-1 pr-3">{p.error ? <span className="text-destructive">{p.error}</span> : p.nombre}</td>
                    <td className="py-1 pr-3 tabular-nums">{p.precio ?? "—"}</td>
                    <td className="py-1 pr-3 tabular-nums">
                      {p.nuevoPrecio ?? "—"}
                      {p.nuevoPrecio && p.encaja === false ? <span className="text-warning"> · aprox.</span> : null}
                    </td>
                    <td className="break-words py-1 text-muted-foreground">{p.nuevoBloque ?? p.bloque ?? "—"}</td>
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
