"use client";

import { useActionState } from "react";
import { iniciarSesion, type LoginState } from "@/app/login/actions";
import { PasswordInput } from "@/components/password-input";

const inicial: LoginState = {};

/** La pantalla de entrada de «Deliveries»: el ícono de la moto, el nombre y correo + contraseña. */
export function EntrarDeliveries() {
  const [estado, accion, pendiente] = useActionState(iniciarSesion, inicial);
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-6">
      <div className="flex flex-col items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element -- ícono fijo de la app */}
        <img src="/pwa/deliveries-192.png" alt="" width={96} height={96} className="size-24 rounded-[22px]" />
        <b className="text-2xl text-[#18181b]">Deliveries</b>
        <span className="text-sm text-[#636363]">Entra con la cuenta que te dio Despacho.</span>
      </div>
      <form action={accion} className="flex w-full max-w-[340px] flex-col gap-3.5">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-[#3f3f46]">Correo</span>
          <input type="email" name="email" required autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="email" className="min-h-12 rounded-[10px] border border-[#8a8a8a] bg-white px-3 text-base" />
        </label>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="clave" className="text-xs font-semibold text-[#3f3f46]">
            Contraseña
          </label>
          <PasswordInput id="clave" name="password" required autoComplete="current-password" />
        </div>
        {estado.error && <p className="m-0 text-sm text-destructive">{estado.error}</p>}
        <button type="submit" disabled={pendiente} className="min-h-[52px] rounded-xl bg-primario text-base font-bold text-white disabled:opacity-60">
          {pendiente ? "Entrando…" : "Entrar"}
        </button>
      </form>
    </main>
  );
}
