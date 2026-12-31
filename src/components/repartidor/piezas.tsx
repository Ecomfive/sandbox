"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useListasEspacio } from "@/components/espacio-contexto";
import type { PedidoPrecio } from "@/lib/despacho/otro-precio";
import type { PedidoAdelanto } from "@/lib/despacho/datos-repartidor";
import { avisoDelivery, type Tono } from "@/lib/despacho/pago-adelanto";
import { plata, primerDiaVisible, tipoReparto } from "@/lib/despacho/panel-repartidor";
import { claveTienda, colorTienda } from "@/lib/despacho/tiendas-app";
import { consultaDia } from "./consulta-dia";
import { useVistaPanel } from "./vista";

// Piezas del panel del repartidor (24 nov 2026), con los colores y medidas del prototipo aprobado: morado del sistema (#8a35c9), suave #f3ecfc, borde
// suave #dcc6f3 y texto morado oscuro #5b2386; tarjetas blancas con borde #e3e3e3 y esquinas de 14 px; botones de al menos 44 px.

/** El teléfono para llamar o para WhatsApp de Panamá (507 + 8 dígitos). */
export function telefonoLimpio(t: string | null | undefined): { tel: string; wa: string; corto: string } | null {
  const d = (t ?? "").replace(/\D/g, "");
  if (d.length < 7) return null;
  const local = d.startsWith("507") && d.length > 8 ? d.slice(3) : d;
  return { tel: `+507${local}`, wa: `https://wa.me/507${local}`, corto: `tel. ••${local.slice(-2)}` };
}

/** Google Maps con la dirección del cliente (en el celular abre la app de mapas o Waze desde ahí). */
export function enlaceMapa(direccion: string | null | undefined, corregimiento: string | null | undefined): string | null {
  const q = [direccion, corregimiento, "Panamá"].filter((x) => x && String(x).trim()).join(", ");
  return direccion || corregimiento ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : null;
}

/** «En línea · guardado» o «Sin señal», según la conexión del celular. */
export function EstadoConexion() {
  const [enLinea, setEnLinea] = useState(true);
  useEffect(() => {
    const actualizar = () => setEnLinea(navigator.onLine);
    actualizar();
    window.addEventListener("online", actualizar);
    window.addEventListener("offline", actualizar);
    return () => {
      window.removeEventListener("online", actualizar);
      window.removeEventListener("offline", actualizar);
    };
  }, []);
  return <span className="rounded-full bg-white/20 px-2.5 py-1.5 text-xs font-semibold">{enLinea ? "En línea · guardado" : "Sin señal"}</span>;
}

export { consultaDia };

/**
 * «Hoy» y el selector de fecha (31 dic 2026, pedido de María José: en lugar de un botón por día). La app abre siempre en hoy; con el selector se vuelve a
 * cualquier día anterior, en Mi ruta y en Cierre del día.
 */
export function SelectorDia({ dia, hoy, ficha = null, ruta = "" }: { dia: string; hoy: string; ficha?: string | null; ruta?: "" | "/cierre" }) {
  const router = useRouter();
  const { base } = useVistaPanel();
  return (
    <div className="flex items-center gap-2">
      <Link
        href={`${base}${ruta}${consultaDia(hoy, hoy, ficha)}`}
        aria-current={dia === hoy ? "date" : undefined}
        className={`flex min-h-11 items-center rounded-xl border px-4 text-sm font-semibold no-underline ${dia === hoy ? "border-primario bg-primario text-white" : "border-[#dcc6f3] bg-white text-[#5b2386]"}`}
      >
        Hoy
      </Link>
      <label className="flex min-h-11 flex-1 items-center justify-between gap-2 rounded-xl border border-[#dcc6f3] bg-white px-3 text-[13px] text-[#636363]">
        Ver otro día
        <input
          type="date"
          value={dia}
          min={primerDiaVisible(hoy)}
          max={hoy}
          onChange={(e) => {
            const d = e.target.value;
            if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d <= hoy && d >= primerDiaVisible(hoy)) router.push(`${base}${ruta}${consultaDia(d, hoy, ficha)}`);
          }}
          className="min-h-10 border-0 bg-transparent text-right text-sm font-semibold text-[#18181b] outline-0"
        />
      </label>
    </div>
  );
}

/** El nombre de la tienda en su color (31 dic 2026, pedido de María José): así en toda la app. Los colores, en `tiendas-app.ts`. */
export function PastillaTienda({ tienda }: { tienda: string | null }) {
  const { principal } = useListasEspacio();
  return <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] leading-[1.35] font-bold ${colorTienda(tienda, principal)}`}>{claveTienda(tienda) || "SIN TIENDA"}</span>;
}

/** «RETIRO», «CAMBIO» o «COMPLEMENTO» en rojo, en la lista de Mi ruta: se ve sin abrir el pedido. */
export function PastillaReparto({ formaPago }: { formaPago: string | null }) {
  const tipo = tipoReparto(formaPago);
  return tipo ? <span className="rounded-full bg-[#be123c] px-2 py-0.5 text-[11px] font-bold text-white">{tipo}</span> : null;
}

/** Cómo va «El cliente dice otro precio», junto a la tienda (31 dic 2026): en revisión o la respuesta de atención al cliente, sin abrir el pedido. */
export function PastillaPrecio({ precio }: { precio: PedidoPrecio | null }) {
  if (!precio) return null;
  const [texto, clase] =
    precio.estado === "pendiente"
      ? ["Precio en revisión", "bg-[#fef3c7] text-[#8a4b08]"]
      : precio.estado === "aprobado"
        ? [`Aprobado: cobra ${plata(precio.aprobado)}`, "bg-[#dcfce7] text-[#15803d]"]
        : [`No aprobado: cobra ${plata(precio.original)}`, "bg-[#ffe4e6] text-[#be123c]"];
  return <span className={`self-start rounded-md px-1.5 py-0.5 text-[11px] font-bold ${clase}`}>{texto}</span>;
}

const COLOR_TONO: Record<Tono, string> = {
  amarillo: "bg-[#fef3c7] text-[#8a4b08]",
  verde: "bg-[#dcfce7] text-[#15803d]",
  rojo: "bg-[#ffe4e6] text-[#be123c]",
  morado: "bg-primario-suave text-[#5b2386]",
};

/** Cómo va «El cliente pagó por adelantado» (31 dic 2026), en la lista de Mi ruta: amarillo esperando, verde confirmado, rojo no cayó. */
export function PastillaAdelanto({ adelanto }: { adelanto: PedidoAdelanto | null }) {
  if (!adelanto) return null;
  const a = avisoDelivery(adelanto.estado);
  return <span className={`self-start rounded-md px-1.5 py-0.5 text-[11px] font-bold ${COLOR_TONO[a.tono]}`}>{a.titulo}</span>;
}

/**
 * La barra de abajo: «Mi ruta» y «Cierre del día» (del día que se está mirando), «Cómo pagar» (28 dic 2026: el QR y la cuenta de cada tienda para
 * mostrarle al cliente) y «Mis pagos» (25 nov 2026: la semana y el recibo para firmar).
 */
export function NavRepartidor({ activa, consulta = "" }: { activa: "ruta" | "cierre" | "pagar" | "pagos"; consulta?: string }) {
  const { base } = useVistaPanel();
  const clase = (a: boolean) => `flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] leading-tight no-underline ${a ? "font-semibold text-primario" : "font-medium text-[#636363]"}`;
  return (
    <nav aria-label="Secciones" className="sticky bottom-0 z-10 grid grid-cols-4 border-t border-[#e3e3e3] bg-white">
      <Link href={`${base}${consulta}`} aria-current={activa === "ruta" ? "page" : undefined} className={clase(activa === "ruta")}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 7h13l5 5v5h-2" />
          <path d="M3 7v10h2" />
          <circle cx="7.5" cy="17.5" r="2" />
          <circle cx="17" cy="17.5" r="2" />
        </svg>
        Mi ruta
      </Link>
      <Link href={`${base}/cierre${consulta}`} aria-current={activa === "cierre" ? "page" : undefined} className={clase(activa === "cierre")}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="4" y="3" width="16" height="18" rx="2" />
          <path d="M8 8h8M8 12h8M8 16h5" />
        </svg>
        Cierre del día
      </Link>
      <Link href={`${base}/como-pagar`} aria-current={activa === "pagar" ? "page" : undefined} className={clase(activa === "pagar")}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="3" y="14" width="7" height="7" rx="1" />
          <path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3" />
        </svg>
        Cómo pagar
      </Link>
      <Link href={`${base}/pagos`} aria-current={activa === "pagos" ? "page" : undefined} className={clase(activa === "pagos")}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="6" width="18" height="13" rx="2" />
          <path d="M3 10h18M7 15h3" />
        </svg>
        Mis pagos
      </Link>
    </nav>
  );
}

/**
 * La pastilla del estado de un pedido. Un entregado que cobró el repartidor dice «Entregado · por acreditar» (28 dic 2026, pedido de María José: el dinero
 * todavía no está verificado; queda acreditado cuando Conciliación lo cruza con el banco). Uno que el cliente ya había pagado, solo «Entregado».
 */
export function PastillaEstado({ estado, formaPago = null }: { estado: string | null; formaPago?: string | null }) {
  const e = (estado ?? "").toUpperCase();
  const [texto, clase] =
    e === "ENTREGADO"
      ? [
          // Los mismos nombres que ve Despacho (29 dic 2026): un cambio, retiro o complemento dice lo que se hizo.
          ({ CAMBIO: "Cambio entregado", RETIRO: "Retiro realizado", COMPLEMENTO: "Complemento entregado", "PREVIO PAGO": "Entregado" } as Record<string, string>)[(formaPago ?? "").trim().toUpperCase()] ?? "Entregado · por acreditar",
          "bg-[#dcfce7] text-[#15803d]",
        ]
      : e === "FALLIDO"
        ? ["Fallido", "bg-[#ffe4e6] text-[#be123c]"]
        : e === "POSPUESTO"
          ? ["Por devolver a bodega", "bg-[#fef3c7] text-[#8a4b08]"]
          : ["En ruta", "bg-primario-suave text-[#5b2386]"];
  return <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${clase}`}>{texto}</span>;
}
