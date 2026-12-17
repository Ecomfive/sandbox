"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { claseCifra } from "@/components/af4/estilos-af4";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { fechaCorta } from "@/lib/af4/fecha";
import { dinero2, SIN_DATO } from "@/lib/af4/formato";
import { cambiarSuscripcion } from "../actions";
import { costoMensual, ETIQUETA_PERIODICIDAD, type FilaSuscripcion } from "../datos";

const diasEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export function TablaSuscripciones({
  filas,
  hoy,
  tiendas,
  tipos,
  puedeEscribir,
}: {
  filas: FilaSuscripcion[];
  hoy: string;
  tiendas: Record<string, string>;
  tipos: Record<string, string>;
  puedeEscribir: boolean;
}) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [ocupado, empezar] = useTransition();
  const [verBajas, setVerBajas] = useState(false);
  const lista = useMemo(
    () =>
      filas
        .filter((s) => verBajas || s.activa)
        // Por fecha: primero la que cobra antes; las que no tienen próximo cobro, al final, de la que cobró último a la más vieja.
        .sort(
          (a, b) =>
            (a.proximoCobro ?? "9999").localeCompare(b.proximoCobro ?? "9999") ||
            (b.ultimoCobro ?? "").localeCompare(a.ultimoCobro ?? "") ||
            a.servicio.localeCompare(b.servicio),
        ),
    [filas, verBajas],
  );
  const activas = filas.filter((s) => s.activa);
  const alMes = activas.reduce((t, s) => t + costoMensual(s), 0);
  const semana = activas.filter((s) => s.proximoCobro && diasEntre(hoy, s.proximoCobro) >= 0 && diasEntre(hoy, s.proximoCobro) <= 7);
  const solas = activas.filter((s) => s.registrarSolo).length;

  const cambiar = (id: string, cambio: { registrarSolo?: boolean; activa?: boolean }) =>
    empezar(async () => {
      const r = await cambiarSuscripcion(id, cambio);
      if (r.error) mostrarToast(r.error, "destructive");
      else router.refresh();
    });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-stretch gap-2 text-sm">
        <div className="rounded-md border border-border bg-card px-3 py-2">
          <p className="text-xs text-muted-foreground">Activas</p>
          <p className={`text-lg font-semibold ${claseCifra}`}>{activas.length}</p>
        </div>
        <div className="rounded-md border border-border bg-card px-3 py-2">
          <p className="text-xs text-muted-foreground">Cuestan al mes (USD)</p>
          <p className={`text-lg font-semibold ${claseCifra}`}>{dinero2(alMes)}</p>
        </div>
        <div className="rounded-md border border-border bg-card px-3 py-2">
          <p className="text-xs text-muted-foreground">Cobran en los próximos 7 días</p>
          <p className={`text-lg font-semibold ${claseCifra}`}>{semana.length}</p>
        </div>
        <div className="rounded-md border border-border bg-card px-3 py-2">
          <p className="text-xs text-muted-foreground">Entran solas al libro</p>
          <p className={`text-lg font-semibold ${claseCifra}`}>{solas}</p>
        </div>
        <label className="ml-auto flex items-center gap-1.5 self-end text-xs text-muted-foreground">
          <input type="checkbox" checked={verBajas} onChange={(e) => setVerBajas(e.target.checked)} /> Ver las dadas de baja
        </label>
      </div>

      {lista.length === 0 ? (
        <p className="rounded-md border border-border bg-card px-4 py-6 text-sm text-muted-foreground">Todavía no hay suscripciones: aparecen solas al leer los correos.</p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted text-left text-xs text-muted-foreground">
                <th className="px-3 py-2 font-medium">Servicio</th>
                <th className="px-3 py-2 font-medium">Cuenta</th>
                <th className="px-3 py-2 font-medium">Cobra</th>
                <th className="px-3 py-2 text-right font-medium">Monto</th>
                <th className="px-3 py-2 font-medium">Último</th>
                <th className="px-3 py-2 font-medium">Próximo</th>
                <th className="px-3 py-2 font-medium">Va al libro como</th>
                <th className="px-3 py-2 font-medium">Solas</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {lista.map((s) => {
                const faltan = s.proximoCobro ? diasEntre(hoy, s.proximoCobro) : null;
                return (
                  <tr key={s.id} className={`border-t border-border/60 ${s.activa ? "" : "text-muted-foreground"}`}>
                    <td className="px-3 py-1.5">
                      <span className="font-medium">{s.servicio}</span>
                      <span className="block text-xs text-muted-foreground">
                        {s.facturas} {s.facturas === 1 ? "factura" : "facturas"}
                        {s.tarjeta4 ? ` · •••• ${s.tarjeta4}` : ""}
                      </span>
                    </td>
                    <td className="px-3 py-1.5 text-xs">
                      {s.correoCuenta}
                      {s.responsable && <span className="block text-muted-foreground">{s.responsable}</span>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5">
                      {s.periodicidad ? ETIQUETA_PERIODICIDAD[s.periodicidad] : SIN_DATO}
                      {s.diaCobro && s.periodicidad !== "semanal" && s.periodicidad !== "irregular" ? <span className="block text-xs text-muted-foreground">día {s.diaCobro}</span> : null}
                    </td>
                    <td className={`whitespace-nowrap px-3 py-1.5 text-right ${claseCifra}`}>{dinero2(s.montoHabitual, s.moneda)}</td>
                    <td className="whitespace-nowrap px-3 py-1.5">{s.ultimoCobro ? fechaCorta(s.ultimoCobro) : SIN_DATO}</td>
                    <td className="whitespace-nowrap px-3 py-1.5">
                      {s.activa && s.proximoCobro ? (
                        <>
                          {fechaCorta(s.proximoCobro)}
                          <span className={`block text-xs ${faltan !== null && faltan < 0 ? "text-destructive" : "text-muted-foreground"}`}>
                            {faltan === null ? "" : faltan < 0 ? `no llegó (hace ${-faltan} d)` : faltan === 0 ? "hoy" : `en ${faltan} d`}
                          </span>
                        </>
                      ) : (
                        SIN_DATO
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-xs">{s.unidadId && s.tipoId ? `${tiendas[s.unidadId] ?? "?"} · ${tipos[s.tipoId] ?? "?"}` : <span className="text-muted-foreground">Al verificar la primera</span>}</td>
                    <td className="px-3 py-1.5">
                      <input
                        type="checkbox"
                        aria-label={`Registrar solas las próximas de ${s.servicio}`}
                        checked={s.registrarSolo}
                        disabled={!puedeEscribir || ocupado || !s.activa}
                        onChange={(e) => cambiar(s.id, { registrarSolo: e.target.checked })}
                        title="Las próximas facturas de este servicio entran solas al libro si son en dólares y cerca del monto de siempre (±20 %)."
                      />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      {puedeEscribir && (
                        <button
                          type="button"
                          disabled={ocupado}
                          onClick={() => cambiar(s.id, { activa: !s.activa })}
                          className={`rounded border border-border px-1.5 py-0.5 text-xs hover:bg-accent ${anilloFoco}`}
                        >
                          {s.activa ? "Dar de baja" : "Reactivar"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        El día de cobro sale de las facturas: el día que más se repite entre las últimas y el ritmo (mensual, anual, semanal) por el tiempo entre una y otra. «No llegó» avisa cuando pasó la fecha y no apareció la factura.
      </p>
    </div>
  );
}
