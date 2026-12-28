"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cambiarMipos, guardarCuentaPago } from "@/app/(app)/despacho-ciudad/como-pagar-actions";
import type { CuentaConQr } from "@/components/repartidor/como-pagar";
import { Button } from "@/components/ui/button";
import { fieldClass, labelClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { avisoDe } from "@/lib/despacho/como-pagar";

export interface RepartidorMipos {
  id: string;
  nombre: string;
  usaMipos: boolean;
}

/**
 * Envíos Delivery › Cuentas de repartidores › Cobro en la app (28 dic 2026, pedido de María José): lo que sale en «Cómo pagar» de la app (QR de Yappy y
 * cuenta de cada grupo de tiendas, sin pedirlo a técnica) y a qué repartidores les sale MiPOS al entregar. «Cobra por Yappy» apagado también quita Yappy
 * de las formas de pago de esas tiendas (Nuvo).
 */
export function CobroApp({ cuentas, repartidores, faltaMigracion, actualizado }: { cuentas: CuentaConQr[]; repartidores: RepartidorMipos[]; faltaMigracion: boolean; actualizado: string | null }) {
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-col gap-0.5">
        <h2 className="m-0 text-base font-semibold">Cobro en la app</h2>
        <p className="m-0 text-sm text-muted-foreground">
          Lo que el repartidor le muestra al cliente en «Cómo pagar» y las formas de pago que le salen al entregar.
          {actualizado ? ` Último cambio: ${actualizado}.` : ""}
        </p>
      </div>
      {faltaMigracion && (
        <p role="alert" className="m-0 rounded-lg border border-border bg-primario-suave px-3 py-2 text-sm text-[#5b2386]">
          Falta correr en Supabase la migración 1243: la app muestra las cuentas de siempre y MiPOS les sale a todos; todavía no se pueden cambiar aquí.
        </p>
      )}
      <div className="grid gap-3 lg:grid-cols-3">
        {cuentas.map((c) => (
          <FormCuenta key={c.grupo} cuenta={c} bloqueado={faltaMigracion} />
        ))}
      </div>
      <Mipos repartidores={repartidores} bloqueado={faltaMigracion} />
    </section>
  );
}

function FormCuenta({ cuenta, bloqueado }: { cuenta: CuentaConQr; bloqueado: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, empezar] = useTransition();
  const [yappy, setYappy] = useState(cuenta.yappy);
  const [banco, setBanco] = useState(cuenta.banco ?? "");
  const [aviso, setAviso] = useState(cuenta.aviso ?? "");

  return (
    <form
      className="flex flex-col gap-2.5 rounded-lg border border-[#dcc6f3] p-3"
      onSubmit={(e) => {
        e.preventDefault();
        const datos = new FormData(e.currentTarget);
        empezar(async () => {
          const r = await guardarCuentaPago(cuenta.grupo, datos);
          if (r.error) return mostrarToast(r.error, "destructive");
          mostrarToast(`${cuenta.nombre}: guardado. Los repartidores lo ven al abrir «Cómo pagar».`);
          router.refresh();
        });
      }}
    >
      <label className="flex flex-col gap-1">
        <span className={labelClass}>Tiendas</span>
        <input name="nombre" defaultValue={cuenta.nombre} maxLength={60} required className={fieldClass} />
      </label>
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" name="yappy" checked={yappy} onChange={(e) => setYappy(e.target.checked)} className="size-4 accent-primario" />
        Cobra por Yappy
      </label>
      {yappy ? (
        <div className="flex items-start gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- QR propio (archivo del sistema o enlace firmado) */}
          {cuenta.qrUrl ? <img src={cuenta.qrUrl} alt={`QR de ${cuenta.nombre}`} className="size-24 rounded border border-border object-contain" /> : <span className="flex size-24 items-center justify-center rounded border border-dashed border-border text-center text-xs text-muted-foreground">Sin QR</span>}
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <label className="flex flex-col gap-1">
              <span className={labelClass}>Usuario de Yappy</span>
              <input name="yappy_usuario" defaultValue={cuenta.yappyUsuario ?? ""} maxLength={60} placeholder="@usuario" className={fieldClass} />
            </label>
            <label className="flex flex-col gap-1">
              <span className={labelClass}>Cambiar el QR (imagen)</span>
              <input name="qr" type="file" accept="image/png,image/jpeg,image/webp" className="text-xs" />
            </label>
          </div>
        </div>
      ) : (
        <p className="m-0 rounded-md bg-[#ffe4e6] px-2.5 py-1.5 text-xs font-semibold text-[#9f1239]">El repartidor ve «{cuenta.nombre} no cobra por Yappy» y no puede marcar Yappy en estos pedidos.</p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Banco</span>
          <input name="banco" value={banco} onChange={(e) => setBanco(e.target.value)} maxLength={60} className={fieldClass} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Tipo</span>
          <input name="tipo_cuenta" defaultValue={cuenta.tipoCuenta ?? ""} maxLength={30} placeholder="ahorros" className={fieldClass} />
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>Número de cuenta</span>
        <input name="numero" defaultValue={cuenta.numero ?? ""} maxLength={40} className={fieldClass} />
      </label>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>A nombre de</span>
        <input name="titular" defaultValue={cuenta.titular ?? ""} maxLength={120} className={fieldClass} />
      </label>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>Aviso en rojo (vacío = el de siempre)</span>
        <input name="aviso" value={aviso} onChange={(e) => setAviso(e.target.value)} maxLength={200} placeholder={avisoDe({ banco, aviso: null }) ?? ""} className={fieldClass} />
      </label>
      <Button type="submit" disabled={pendiente || bloqueado} className="self-start">
        {pendiente ? "Guardando…" : "Guardar"}
      </Button>
    </form>
  );
}

function Mipos({ repartidores, bloqueado }: { repartidores: RepartidorMipos[]; bloqueado: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, empezar] = useTransition();
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-[#dcc6f3] p-3">
      <span className="text-sm font-semibold">MiPOS (punto de venta)</span>
      <span className="text-xs text-muted-foreground">Solo a los marcados les sale MiPOS al entregar, y nunca en las tiendas de clientes de fulfillment (el punto de venta es nuestro).</span>
      <div className="flex flex-wrap gap-x-5 gap-y-1.5">
        {repartidores.map((r) => (
          <label key={r.id} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              defaultChecked={r.usaMipos}
              disabled={pendiente || bloqueado}
              onChange={(e) => {
                const valor = e.target.checked;
                empezar(async () => {
                  const res = await cambiarMipos(r.id, valor);
                  if (res.error) return mostrarToast(res.error, "destructive");
                  mostrarToast(`${r.nombre}: MiPOS ${valor ? "activado" : "quitado"}.`);
                  router.refresh();
                });
              }}
              className="size-4 accent-primario"
            />
            {r.nombre}
          </label>
        ))}
      </div>
    </div>
  );
}
