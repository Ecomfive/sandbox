"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { BarraAvance } from "@/components/ui/barra-avance";
import { BotonAccion } from "@/components/ui/boton-accion";
import { useToast } from "@/components/ui/toast";
import { ActualizarIcon, EnlaceIcon } from "@/lib/nav-icons";
import { conectarTiendaShopify, revisarTiendaShopify, type AvanceTienda } from "./actions";

/**
 * «Conectar» (la primera vez) o «Revisar ahora» de una tienda en Tiendas Shopify (12 nov 2026). Solo lo ve un administrador. Conectar prueba el acceso, pide a
 * Shopify los avisos de pedidos y trae lo que faltaba desde el Excel de Finanzas.
 *
 * Una tienda con mucho historial (Oferta VE, 29 dic 2026) no se lee en una sola llamada: la lectura avanza por fecha y cada llamada trae un tramo. Antes había que
 * pulsar una y otra vez, y una llamada que pasaba del tiempo de la página terminaba en «This page couldn't load». Ahora el botón repite las pasadas solo, con una
 * barra que dice hasta qué día llegó, se puede detener, y si una llamada se corta la reintenta en vez de mostrar el error.
 */
const MAX_PASADAS = 60;
const REINTENTOS = 3;
const DIA_MS = 86_400_000;

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

function diaCorto(iso: string): string {
  const f = new Date(iso);
  return Number.isFinite(f.getTime()) ? f.toLocaleDateString("es", { day: "numeric", month: "short", timeZone: "America/Caracas" }) : "";
}

export function ConectarTienda({ tiendaId, conectada }: { tiendaId: string; conectada: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [trabajando, setTrabajando] = useState(false);
  const [avance, setAvance] = useState<{ hecho: number; total: number; texto: string } | null>(null);
  const [deteniendo, setDeteniendo] = useState(false);
  const detener = useRef(false);

  /** Una pasada. Si la llamada se corta (el servidor tardó de más o se fue la conexión) se reintenta; lo ya leído quedó guardado. */
  async function una(primera: boolean): Promise<AvanceTienda> {
    let fallos = 0;
    for (;;) {
      try {
        return primera && !conectada ? await conectarTiendaShopify(tiendaId) : await revisarTiendaShopify(tiendaId);
      } catch {
        fallos++;
        if (fallos >= REINTENTOS) return { error: "La lectura se cortó varias veces. Lo que ya se leyó quedó guardado: vuelve a pulsar para seguir." };
        await esperar(4000);
      }
    }
  }

  async function hacer() {
    detener.current = false;
    setDeteniendo(false);
    setTrabajando(true);
    setAvance({ hecho: 0, total: 1, texto: conectada ? "Leyendo los pedidos de Shopify…" : "Conectando la tienda…" });
    let inicio: number | null = null;
    let leidas = 0;
    let resumen = "";
    let termino = false;
    try {
      for (let i = 0; i < MAX_PASADAS; i++) {
        const r = await una(i === 0);
        if (r.error) {
          mostrarToast(r.error, "destructive");
          break;
        }
        leidas += r.leidas ?? 0;
        resumen = r.resumen ?? resumen;
        if (r.completa) {
          termino = true;
          break;
        }
        const hasta = r.hasta ? Date.parse(r.hasta) : NaN;
        if (Number.isFinite(hasta)) {
          if (inicio === null) inicio = hasta;
          const total = Math.max(1, Math.ceil((Date.now() - inicio) / DIA_MS));
          const hecho = Math.min(total, Math.max(0, Math.floor((hasta - inicio) / DIA_MS)));
          setAvance({ hecho, total, texto: `Leyendo pedidos de Shopify · va por el ${diaCorto(r.hasta as string)} · ${leidas} leídos` });
        } else {
          setAvance((a) => (a ? { ...a, texto: `Leyendo pedidos de Shopify · ${leidas} leídos` } : a));
        }
        if (detener.current) {
          mostrarToast(`Detenido. Lo leído (${leidas} pedidos) quedó guardado; pulsa «Revisar ahora» para seguir.`);
          break;
        }
        if (i === MAX_PASADAS - 1) mostrarToast(`Se hicieron ${MAX_PASADAS} pasadas y todavía falta una parte: pulsa «Revisar ahora» otra vez.`);
      }
      if (termino) mostrarToast(`Listo: ${leidas} pedidos leídos. ${resumen}`);
    } finally {
      setTrabajando(false);
      setAvance(null);
      router.refresh();
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <BotonAccion icono={conectada ? ActualizarIcon : EnlaceIcon} onClick={hacer} disabled={trabajando} aria-busy={trabajando}>
        {trabajando ? (conectada ? "Revisando…" : "Conectando…") : conectada ? "Revisar ahora" : "Conectar"}
      </BotonAccion>
      {avance && (
        <div className="w-64 max-w-full">
          <BarraAvance
            hecho={avance.hecho}
            total={avance.total}
            texto={avance.texto}
            etiqueta="Lectura de los pedidos de la tienda en Shopify"
            unidad="días"
            deteniendo={deteniendo}
            alDetener={() => {
              detener.current = true;
              setDeteniendo(true);
            }}
          />
        </div>
      )}
    </div>
  );
}
