"use client";

import Link from "next/link";
import { useState } from "react";
import { useToast } from "@/components/ui/toast";
import { useListasEspacio } from "@/components/espacio-contexto";
import { avisoDe, cobraConPuntoDeVenta, opcionesDePago, textoParaCompartir, type CuentaPago, type GrupoPago } from "@/lib/despacho/como-pagar";
import { colorTienda } from "@/lib/despacho/tiendas-app";
import { REGLAS_ADELANTO } from "@/lib/despacho/pago-adelanto";
import { NavRepartidor } from "./piezas";

export type CuentaConQr = CuentaPago & { qrUrl: string | null };

/**
 * App del delivery › Cómo pagar (28 dic 2026, pedido de María José; diseño de su PDF «Deliveries 8 Cómo pagar»): lo que el repartidor le muestra al
 * cliente. Un botón por tienda, en su color; con Yappy, el QR para escanear; si no, el aviso grande «… no cobra por Yappy»; la cuenta para
 * transferencia con «Copiar», el aviso en rojo de ACH Express y «Compartir por WhatsApp». Desde un pedido sale solo su tienda (31 dic 2026): que nadie cobre un Yappy en Nuvo.
 */
export function ComoPagar({ cuentas, delPedido, volver, puntoVenta, reglasAdelanto = false }: { /** Las reglas del pago por adelantado (31 dic 2026): solo con el interruptor encendido para esta cuenta. */ reglasAdelanto?: boolean; cuentas: CuentaConQr[]; /** Las tiendas y la cuenta del pedido del que viene; null desde el menú. */ delPedido: { tiendas: string[]; grupo: GrupoPago } | null; volver: string | null; /** Tiene punto de venta: cobra con tarjeta en todas menos ClickSi. */ puntoVenta: boolean }) {
  const { mostrarToast } = useToast();
  const { principal } = useListasEspacio();
  const opciones = opcionesDePago(cuentas, delPedido);
  const [elegida, setElegida] = useState(0);
  const opcion = opciones[elegida] ?? opciones[0];
  const cuenta = cuentas.find((x) => x.grupo === opcion?.grupo) ?? cuentas[0];
  // Con el nombre de su tienda: la cuenta de Oferfy y Kenku es la misma, pero al cliente se le muestra la suya.
  const c = { ...cuenta, nombre: opcion?.titulo ?? cuenta.nombre };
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
        {opciones.length > 1 ? (
          <div role="tablist" aria-label="Tienda" className="grid grid-cols-2 gap-2.5 p-0.5">
            {opciones.map((x, i) => (
              <button
                key={x.titulo}
                type="button"
                role="tab"
                aria-selected={i === elegida}
                onClick={() => setElegida(i)}
                className={`min-h-11 rounded-xl px-1.5 text-[15px] leading-tight font-bold ${colorTienda(x.tienda, principal)} ${i === elegida ? "ring-2 ring-primario ring-offset-2" : ""}`}
              >
                {x.titulo}
              </button>
            ))}
          </div>
        ) : (
          cuentas.length > 1 && <span className={`rounded-xl py-2.5 text-center text-base font-bold ${colorTienda(opcion?.tienda, principal)}`}>{c.nombre}</span>
        )}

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

        {/* Las reglas del pago por adelantado (31 dic 2026, pedido de María José), en la app y no solo en el grupo. */}
        {reglasAdelanto && (
          <details className="rounded-[14px] border border-primario bg-primario-suave px-3.5 py-3 text-[#5b2386]">
            <summary className="cursor-pointer text-sm font-bold">Reglas: el cliente pagó por adelantado</summary>
            <ol className="m-0 mt-2 flex flex-col gap-1.5 pl-5 text-[13px]">
              {REGLAS_ADELANTO.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ol>
          </details>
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
