"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, type ReactNode } from "react";
import { useToast } from "@/components/ui/toast";
import { TEXTO_PRACTICA } from "@/lib/despacho/practica";

// Vista de demostración del panel del repartidor (4 dic 2026, pedido de Hernán: «quiero mostrarla… con datos reales, sin tocar nada de Envíos
// Delivery»). Un administrador abre la ruta real de cualquier delivery, tal como la ve él en el celular, pero nada se guarda: los botones que
// guardan avisan y no llaman al servidor. Las acciones del panel, además, exigen una cuenta de repartidor, así que tampoco aceptarían esta sesión.

export interface VistaPanel {
  /** Dónde empiezan los enlaces del panel: «/repartidor» o «/repartidor/vista/<repartidor>». */
  base: string;
  /** true en la demostración: nada se guarda ni se contacta al cliente. */
  soloVista: boolean;
  /** true hasta el lunes 4 de enero (31 dic 2026): el delivery entra con su cuenta a conocer la app y nada se guarda. Llamar y escribir sí funcionan. */
  practica: boolean;
}

const Contexto = createContext<VistaPanel>({ base: "/repartidor", soloVista: false, practica: false });

export const useVistaPanel = () => useContext(Contexto);

export const AVISO_VISTA = "Es una demostración: no se guardó nada.";

export function ProveedorVista({ base, children }: { base: string; children: ReactNode }) {
  return <Contexto.Provider value={{ base, soloVista: true, practica: false }}>{children}</Contexto.Provider>;
}

/** El modo práctica del panel: la franja de arriba, siempre a la vista, y las pantallas sin guardar. */
export function ProveedorPractica({ children }: { children: ReactNode }) {
  return (
    <Contexto.Provider value={{ base: "/repartidor", soloVista: false, practica: true }}>
      <p role="status" className="sticky top-0 z-40 m-0 border-b border-[#f4d58a] bg-[#fef3c7] px-3.5 py-2 text-xs leading-snug text-[#8a4b08]">
        <b>Modo práctica.</b> {TEXTO_PRACTICA}
      </p>
      {children}
    </Contexto.Provider>
  );
}

/** La franja de arriba de la demostración: qué es y a qué delivery se está mirando. */
export function BarraVista({ actual, repartidores }: { actual: string; repartidores: { nombre: string; pedidos: number }[] }) {
  const router = useRouter();
  return (
    <div className="flex items-center justify-between gap-2 border-b border-[#dcc6f3] bg-primario-suave px-3.5 py-2 text-[#5b2386]">
      <span className="flex flex-col text-[11px] leading-tight">
        <b className="text-xs">Vista de demostración</b>
        Datos reales de Monday · no se guarda nada
      </span>
      <label className="flex items-center gap-1.5 text-[11px]">
        <span className="sr-only">Repartidor</span>
        <select
          value={actual}
          onChange={(e) => router.push(`/repartidor/vista/${encodeURIComponent(e.target.value)}`)}
          className="max-w-[170px] rounded-lg border border-[#dcc6f3] bg-white px-2 py-1.5 text-xs font-semibold text-[#5b2386]"
        >
          {repartidores.map((r) => (
            <option key={r.nombre} value={r.nombre}>
              {r.nombre}
              {r.pedidos ? ` (${r.pedidos})` : ""}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/**
 * «Llamar» y «WhatsApp» al cliente. En la demostración no abren nada: es un cliente real y no se le escribe ni se le llama por una prueba.
 */
export function EnlaceCliente({ href, nueva = false, className, children }: { href: string; nueva?: boolean; className?: string; children: ReactNode }) {
  const { soloVista } = useVistaPanel();
  const { mostrarToast } = useToast();
  if (soloVista) {
    return (
      <button type="button" onClick={() => mostrarToast("En la demostración no se contacta al cliente.")} className={className}>
        {children}
      </button>
    );
  }
  return (
    <a href={href} {...(nueva ? { target: "_blank", rel: "noreferrer" } : {})} className={className}>
      {children}
    </a>
  );
}
