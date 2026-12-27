"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useToast } from "@/components/ui/toast";
import { acreditarCobros, buscarComprobantesCobros, cruzarCobrosTiendas, leerComprobantesCobros } from "./actions";

export interface AvanceCruce {
  texto: string;
  hecho: number;
  total: number;
}

/** El cruce completo, por partes: buscar comprobantes, leerlos, cruzar y acreditar. Se puede detener: lo hecho queda guardado. */
export function useCruce() {
  const [avance, setAvance] = useState<AvanceCruce | null>(null);
  const [deteniendo, setDeteniendo] = useState(false);
  const parar = useRef(false);
  const router = useRouter();
  const { mostrarToast } = useToast();

  async function acreditar(): Promise<{ hechos: number; fallas: number }> {
    let hechos = 0;
    let fallas = 0;
    let total = 0;
    while (!parar.current) {
      const r = await acreditarCobros();
      if ("error" in r) throw new Error(r.error);
      hechos += r.hechos;
      fallas += r.fallas;
      total = Math.max(total, hechos + fallas + r.quedan);
      setAvance({ texto: "Dejando los pedidos «acreditado» en Shopify", hecho: hechos + fallas, total });
      if (!r.quedan || !(r.hechos + r.fallas)) break;
    }
    return { hechos, fallas };
  }

  async function correr(soloAcreditar = false) {
    if (avance) return;
    parar.current = false;
    setDeteniendo(false);
    try {
      let resumen = "";
      if (!soloAcreditar) {
        setAvance({ texto: "Buscando los comprobantes nuevos", hecho: 0, total: 0 });
        for (let desde: number | null = 0; desde !== null && !parar.current; ) {
          const r: Awaited<ReturnType<typeof buscarComprobantesCobros>> = await buscarComprobantesCobros(desde);
          if ("error" in r) throw new Error(r.error);
          desde = r.siguiente;
        }
        let leidos = 0;
        while (!parar.current) {
          const r = await leerComprobantesCobros();
          if (r.error !== undefined) throw new Error(r.error);
          leidos += r.leidos;
          setAvance({ texto: "Leyendo los comprobantes", hecho: leidos, total: leidos + r.quedan });
          if (r.aviso) {
            mostrarToast(`No se pudieron leer los comprobantes con la IA: ${r.aviso}`, "destructive");
            break;
          }
          if (!r.quedan || !r.leidos) break;
        }
        if (!parar.current) {
          setAvance({ texto: "Cruzando el banco con los comprobantes", hecho: 0, total: 0 });
          const r = await cruzarCobrosTiendas();
          if ("error" in r) throw new Error(r.error);
          resumen = `${r.conciliadas} ${r.conciliadas === 1 ? "línea conciliada" : "líneas conciliadas"}, ${r.porRevisar} por revisar`;
        }
      }
      const a = parar.current ? { hechos: 0, fallas: 0 } : await acreditar();
      if (parar.current) mostrarToast("Se detuvo. Lo que ya se hizo quedó guardado.", "info");
      else mostrarToast([resumen, a.hechos ? `${a.hechos} ${a.hechos === 1 ? "pedido acreditado" : "pedidos acreditados"}` : "", a.fallas ? `${a.fallas} sin acreditar en Shopify` : ""].filter(Boolean).join(", ") || "No había nada nuevo.", a.fallas ? "destructive" : "success");
    } catch (e) {
      mostrarToast(e instanceof Error && e.message ? e.message : "Se cortó la conexión. Lo que ya se hizo quedó guardado.", "destructive");
    } finally {
      setAvance(null);
      setDeteniendo(false);
      router.refresh();
    }
  }

  return {
    avance,
    deteniendo,
    correr,
    detener: () => {
      parar.current = true;
      setDeteniendo(true);
    },
  };
}
