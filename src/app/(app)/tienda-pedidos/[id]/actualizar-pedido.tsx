"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { InstalarExtension } from "@/components/extension/instalar-extension";
import { anilloFoco } from "@/components/ui/field";
import { pedirExtension, type AvanceLector, type SesionDropi } from "@/lib/dropi-actualizar/extension";
import { formatearTiempoRelativo } from "@/lib/formato";
import { entregaAbierta, lecturaVieja, MINUTOS_ENTRE_LECTURAS_SOLAS } from "@/lib/tienda/guia-rapida";
import type { EntregaOrden } from "@/lib/tienda/orden-detalle";
import { useRecargarFicha } from "./recargar-ficha";
import { actualizarPedidoMonday, fallarActualizarGuia, prepararActualizarGuia, terminarActualizarGuia } from "../actualizar-pedido-actions";
import { AvisoExtensionVieja } from "@/components/extension/avisos-version";

/** Desde la 0.8.3 la extensión salta las guías que se le dan como cerradas: sin ella, «Actualizar este pedido» rastrearía toda la tienda. */
const VERSION_MINIMA = "0.8.3";
const CLAVE_SOLA = "actualizar-pedido-sola";
const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const anterior = (tiene: string, pide: string) => {
  const a = tiene.split(".").map(Number);
  const b = pide.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  return false;
};

const leerLocal = (clave: string) => {
  try {
    return Number(localStorage.getItem(clave) || 0);
  } catch {
    return 0;
  }
};
const guardarLocal = (clave: string) => {
  try {
    localStorage.setItem(clave, String(Date.now()));
  } catch {
    /* sin almacenamiento: no pasa nada */
  }
};

/**
 * «Actualizar este pedido» (1 dic 2026, pedido de Hernán): la asesora habla con el cliente y necesita lo último que Servientrega (interior) o Monday (ciudad)
 * tienen de ese pedido, sin esperar la lectura programada. Ciudad: el servidor vuelve a leer de Monday solo los ítems del pedido. Interior: la extensión
 * «Ecomfive · Dropi» lee en la pestaña de SISCORE (con la sesión de la tienda) solo la guía de este pedido. Si la lectura es vieja y el pedido sigue abierto,
 * al abrir la ficha, Monday se vuelve a leer solo; Servientrega no (la extensión traería al frente la pestaña de SISCORE), ahí queda «leído hace…» en ámbar.
 */
export function ActualizarPedido({ ordenId, entrega, interior, puedeEscribir }: { ordenId: string; entrega: EntregaOrden | null; interior: boolean; puedeEscribir: boolean }) {
  const router = useRouter();
  const recargarFicha = useRecargarFicha();
  /** Vuelve a leer el pedido (ficha lateral) o la página (pedido completo) para que se vea lo recién leído. */
  const mostrarLoLeido = async () => {
    if (recargarFicha) await recargarFicha();
    else router.refresh();
  };
  const [estado, setEstado] = useState<{ texto: string; tipo: "info" | "mal" | "bien" } | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  /** Lo que falta en este Chrome para leer SISCORE: la extensión (`falta`) o una versión vieja (`vieja`): se muestra cómo instalarla o ponerla al día. */
  const [extension, setExtension] = useState<"falta" | "vieja" | null>(null);
  const corriendo = useRef(false);
  // De dónde sale lo que se ve: la guía de Servientrega manda (interior), después Monday; sin nada registrado, según la zona.
  const porSiscore = entrega ? entrega.fuente === "siscore" : interior;
  const abierta = entregaAbierta(entrega?.grupo);

  async function monday(sola: boolean) {
    const r = await actualizarPedidoMonday(ordenId);
    if ("error" in r) {
      if (!sola) setEstado({ texto: r.error, tipo: "mal" });
      return;
    }
    if (!sola || r.filas > 0) setEstado({ texto: r.texto, tipo: "bien" });
    await mostrarLoLeido();
  }

  async function siscore(sola: boolean) {
    const hola = await pedirExtension<{ version: string }>({ tipo: "hola" }, 2500).catch(() => null);
    if (!hola) {
      if (!sola) {
        setExtension("falta");
        setEstado({ texto: "Falta la extensión «Ecomfive · Dropi» en este Chrome (o hay que recargar la página). Abajo está cómo instalarla.", tipo: "mal" });
      }
      return;
    }
    if (anterior(hola.version, VERSION_MINIMA)) {
      if (!sola) {
        setExtension("vieja");
        setEstado({ texto: `La extensión es la ${hola.version}: se necesita la ${VERSION_MINIMA} o más. Abajo está cómo ponerla al día.`, tipo: "mal" });
      }
      return;
    }
    if (!sola) setEstado({ texto: "Abriendo SISCORE…", tipo: "info" });
    let s = await pedirExtension<SesionDropi>({ tipo: "sesion", pais: "siscore", abrir: !sola }, 45000);
    // Sola (hoy no se usa con SISCORE): sin pestaña o sin sesión no se abre nada ni se pide nada.
    if (sola && !s.hay) return;
    if (!s.hay) {
      await pedirExtension({ tipo: "mostrar", pais: "siscore" }).catch(() => null);
      setEstado({ texto: "Entra a SISCORE con la cuenta de la tienda en la pestaña que abrimos: la lectura sigue sola.", tipo: "info" });
      for (let i = 0; i < 60 && !s.hay; i++) {
        await esperar(3000);
        s = await pedirExtension<SesionDropi>({ tipo: "sesion", pais: "siscore", abrir: false }, 10000).catch(() => s);
      }
      if (!s.hay) throw new Error("No se inició sesión en SISCORE.");
    }
    if (!sola) setEstado({ texto: "Leyendo la guía en Servientrega…", tipo: "info" });
    const r = await prepararActualizarGuia(ordenId, s.tienda);
    if ("error" in r) {
      if (!sola) throw new Error(r.error);
      return;
    }
    let lanzada = false;
    try {
      await pedirExtension({ tipo: "lanzar", lector: "siscore", subida: r.subida, dias: { pedidos: r.dias, cartera: r.dias }, saltar: r.saltar }, 45000);
      lanzada = true;
      let a: (AvanceLector & { hechos?: number }) | null = null;
      // Una guía y el informe de unos días: segundos. Hasta 3 minutos por si SISCORE está lento.
      for (let i = 0; i < 90; i++) {
        await esperar(2000);
        a = await pedirExtension<(AvanceLector & { hechos?: number }) | null>({ tipo: "avance", lector: "siscore" }).catch(() => a);
        if (a?.fin) break;
      }
      if (!a?.fin) throw new Error("SISCORE tardó demasiado en responder.");
      if (a.error) throw new Error(a.error);
      const t = await terminarActualizarGuia(ordenId, r.id);
      if ("error" in t) throw new Error(t.error);
      setEstado({ texto: t.texto, tipo: "bien" });
      await mostrarLoLeido();
    } catch (e) {
      await fallarActualizarGuia(ordenId, r.id, e instanceof Error ? e.message : "No se pudo leer SISCORE.").catch(() => null);
      if (!lanzada && sola) return;
      throw e;
    }
  }

  async function actualizar(sola = false) {
    if (corriendo.current) return;
    corriendo.current = true;
    if (!sola) setLeyendo(true);
    try {
      if (porSiscore) await siscore(sola);
      else await monday(sola);
    } catch (e) {
      if (!sola) setEstado({ texto: e instanceof Error ? e.message : "No se pudo actualizar el pedido.", tipo: "mal" });
    } finally {
      corriendo.current = false;
      setLeyendo(false);
    }
  }

  // Al abrir la ficha: si la lectura es vieja y el pedido sigue abierto, se lee sola (una vez cada 10 minutos por pedido y, de Servientrega, cada 3 por navegador).
  useEffect(() => {
    // La de Servientrega no se lee sola: la extensión trae al frente la pestaña de SISCORE y estorbaría al abrir cada ficha; ahí queda el aviso en ámbar.
    if (!puedeEscribir || !abierta || porSiscore || !lecturaVieja(entrega?.leidoEn)) return;
    const clave = `${CLAVE_SOLA}:${ordenId}`;
    if (Date.now() - leerLocal(clave) < MINUTOS_ENTRE_LECTURAS_SOLAS * 60_000) return;
    guardarLocal(clave);
    const t = setTimeout(() => void actualizar(true), 1500);
    return () => clearTimeout(t);
    // Solo al abrir cada pedido.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ordenId]);

  if (!puedeEscribir && !entrega?.leidoEn) return null;
  const vieja = lecturaVieja(entrega?.leidoEn);
  return (
    <div className="flex flex-col gap-2">
      {puedeEscribir && <AvisoExtensionVieja />}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
        {puedeEscribir && (
          <button
            type="button"
            onClick={() => void actualizar(false)}
            disabled={leyendo}
            aria-busy={leyendo}
            className={`min-h-8 rounded-md border border-primario/40 bg-card px-3 font-semibold text-primario hover:bg-primario-suave disabled:opacity-60 ${anilloFoco}`}
          >
            {leyendo ? "Actualizando…" : porSiscore ? "Actualizar este pedido (Servientrega)" : "Actualizar este pedido (Monday)"}
          </button>
        )}
        <span className={vieja && abierta ? "text-warning" : "text-muted-foreground"}>
          {entrega?.leidoEn ? `${porSiscore ? "Servientrega" : "Monday"} leído ${formatearTiempoRelativo(entrega.leidoEn)}` : "Sin lectura todavía"}
        </span>
        {estado && (
          <span role="status" className={estado.tipo === "mal" ? "text-destructive" : estado.tipo === "bien" ? "text-success" : "text-muted-foreground"}>
            {estado.texto}
          </span>
        )}
      </div>
      {puedeEscribir && porSiscore && <InstalarExtension key={extension ?? "ninguna"} abierto={extension !== null} vieja={extension === "vieja"} />}
    </div>
  );
}
