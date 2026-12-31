"use client";

import Link from "next/link";
import { useState } from "react";
import { useToast } from "@/components/ui/toast";
import { avisoDe, cobraConPuntoDeVenta, textoParaCompartir, type CuentaPago, type GrupoPago } from "@/lib/despacho/como-pagar";
import { NavRepartidor } from "./piezas";

export type CuentaConQr = CuentaPago & { qrUrl: string | null };

/**
 * App del delivery › Cómo pagar (28 dic 2026, pedido de María José; diseño de su PDF «Deliveries 8 Cómo pagar»): lo que el repartidor le muestra al
 * cliente. Una pestaña por grupo de tiendas; con Yappy, el QR para escanear; si no, el aviso grande «… no cobra por Yappy»; la cuenta para
 * transferencia con «Copiar», el aviso en rojo de ACH Express y «Compartir por WhatsApp». Desde un pedido abre directo la de su tienda.
 */
export function ComoPagar({ cuentas, inicial, volver, puntoVenta }: { cuentas: CuentaConQr[]; inicial: GrupoPago; volver: string | null; /** Tiene punto de venta: cobra con tarjeta en todas menos ClickSi. */ puntoVenta: boolean }) {
  const { mostrarToast } = useToast();
  const [grupo, setGrupo] = useState<GrupoPago>(inicial);
  const c = cuentas.find((x) => x.grupo === grupo) ?? cuentas[0];
  const aviso = avisoDe(c);

  async function copiar() {
    if (!c.numero) return;
    try {
      await navigator.clipboard.writeText(c.numero.replace(/\s+/g, ""));
      mostrarToast("Número de cuenta copiado.");
    } catch {
      mostrarToast(`Cuenta: ${c.numero}`);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center gap-2.5 bg-primario px-[18px] pt-[18px] pb-4 text-white">
        {volver && (
          <Link href={volver} aria-label="Volver al pedido" className="-ml-2 flex h-10 w-10 items-center justify-center rounded-[10px] text-white">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </Link>
        )}
        <div className="flex flex-col gap-0.5">
          <span className="text-[13px] opacity-90">Muéstraselo al cliente</span>
          <b className="text-xl">Cómo pagar</b>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-3 p-3.5">
        <div role="tablist" aria-label="Tienda" className={cuentas.length > 1 ? "grid grid-cols-3 gap-2" : "hidden"}>
          {cuentas.map((x) => (
            <button
              key={x.grupo}
              type="button"
              role="tab"
              aria-selected={x.grupo === grupo}
              onClick={() => setGrupo(x.grupo)}
              className={`min-h-11 rounded-xl px-1.5 text-[13px] leading-tight font-semibold ${x.grupo === grupo ? "bg-primario text-white" : "border border-[#e3e3e3] bg-white text-[#3f3f46]"}`}
            >
              {x.nombre}
            </button>
          ))}
        </div>

        {c.yappy ? (
          <section className="flex flex-col items-center gap-2 rounded-[14px] border border-[#e3e3e3] bg-white px-3.5 py-4">
            <b className="text-[15px]">Yappy</b>
            {c.qrUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- el QR puede venir de un enlace firmado del almacén
              <img src={c.qrUrl} alt={`QR de Yappy de ${c.nombre}`} className="h-auto w-full max-w-[260px] rounded-lg" />
            ) : (
              <span className="rounded-lg bg-[#fafafa] px-3 py-6 text-center text-sm text-[#636363]">Todavía no está el QR de {c.nombre}. Avísale a Despacho.</span>
            )}
            {c.yappyUsuario && <span className="text-xs text-[#636363]">{c.yappyUsuario}</span>}
            <span className="text-sm">El cliente lo escanea y paga</span>
          </section>
        ) : (
          <section role="alert" className="flex flex-col items-center gap-1.5 rounded-[14px] bg-[#9f1239] px-4 py-5 text-center text-white">
            <b className="text-2xl leading-tight">{c.nombre} no cobra por Yappy</b>
            <span className="text-sm opacity-95">El cliente paga en efectivo o por transferencia{puntoVenta ? ", o con tarjeta en tu punto de venta" : ""}.</span>
          </section>
        )}

        {puntoVenta && cobraConPuntoDeVenta(c.grupo) && (
          <section className="flex flex-col gap-0.5 rounded-[14px] border border-[#e3e3e3] bg-white px-3.5 py-3">
            <b className="text-sm">Punto de venta (tarjeta)</b>
            <span className="text-sm">El cliente puede pagar con tarjeta en tu punto de venta. Toma la foto del comprobante.</span>
          </section>
        )}

        {c.numero ? (
          <>
            <section className="flex items-center justify-between gap-3 rounded-[14px] border border-[#e3e3e3] bg-white px-3.5 py-3">
              <div className="flex min-w-0 flex-col gap-0.5">
                <b className="text-sm">Transferencia</b>
                <span className="text-sm">{[c.banco, c.tipoCuenta].filter(Boolean).join(", ")}</span>
                <span className="text-lg font-bold tracking-wide text-[#18181b]">{c.numero}</span>
                {c.titular && <span className="text-xs text-[#636363]">{c.titular}</span>}
              </div>
              <button type="button" onClick={copiar} className="min-h-11 shrink-0 rounded-[10px] border border-primario px-3.5 text-sm font-bold text-[#5b2386]">
                Copiar
              </button>
            </section>
            {aviso && <p className="m-0 rounded-[14px] border border-[#f3b4c2] bg-[#ffe4e6] px-3.5 py-3 text-[13px] font-semibold text-[#9f1239]">{aviso}</p>}
          </>
        ) : (
          <p className="m-0 rounded-[14px] border border-[#e3e3e3] bg-white px-3.5 py-3 text-sm text-[#636363]">Todavía no está la cuenta de {c.nombre} para transferencia. Avísale a Despacho.</p>
        )}
      </div>

      <div className="sticky bottom-14 border-t border-[#e3e3e3] bg-white px-3.5 pt-3 pb-3">
        <a
          href={`https://wa.me/?text=${encodeURIComponent(textoParaCompartir(c))}`}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-[50px] items-center justify-center rounded-xl bg-primario text-base font-bold text-white no-underline"
        >
          Compartir por WhatsApp
        </a>
      </div>
      <NavRepartidor activa="pagar" />
    </div>
  );
}
