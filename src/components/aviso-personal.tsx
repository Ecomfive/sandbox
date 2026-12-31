"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePendientesVivos } from "@/components/pendientes-vivos";
import { sonar } from "@/components/tienda/aviso-pedidos-nuevos";
import { anilloFoco } from "@/components/ui/field";
import { conPausaAlVolver } from "@/lib/consulta-con-pausa";
import { RUTA_LISTA_PUERTO } from "@/lib/compras/llegadas-avisos";
import { PREFIJO_ADELANTO } from "@/lib/avisos-urgentes";
import { CLAVE_AVISOS_CERRADOS, acomodarTarjetas, esAvisoDePrecio, juntarAvisosDePuerto, leerAvisosCerrados, MAX_TARJETAS, rutaInterna, sinCerrados, sinMostrar, sumarAvisosCerrados, type AvisoEnPantalla } from "@/lib/avisos-pantalla";
import { leerDelServidor } from "@/lib/lecturas/leer";
import { marcarAvisoLeido } from "@/lib/menciones-actions";
import { CerrarIcon, NotificacionesIcon } from "@/lib/nav-icons";

/** Cada cuánto se pregunta por avisos nuevos (solo con la pestaña a la vista). */
const CADA_MS = 30_000;

/** Los avisos que esta persona cerró con la X en este navegador (no vuelven a salir; siguen en «Avisos › Para ti»). */
const cerradosEnNavegador = () => {
  try {
    return leerAvisosCerrados(window.localStorage.getItem(CLAVE_AVISOS_CERRADOS));
  } catch {
    return [];
  }
};
const recordarCerrados = (ids: string[]) => {
  try {
    window.localStorage.setItem(CLAVE_AVISOS_CERRADOS, JSON.stringify(sumarAvisosCerrados(cerradosEnNavegador(), ids)));
  } catch {
    // Sin almacenamiento (navegación privada): vuelve a salir al recargar, como antes.
  }
};

/**
 * Los avisos personales que alguien tiene que atender salen en una tarjeta arriba a la derecha, en cualquier página (17 nov 2026, pedido de Hernán: Llegada a Puerto para Logística y En Bodega
 * para quien paga). La tarjeta no se va sola: se pulsa para ver todo el detalle y «Ir a gestionarlo» lleva a donde se resuelve (y lo marca como leído). Cerrarla no lo marca leído: sigue en
 * «Avisos › Para ti» y en el contador del menú; las de seguridad sí quedan leídas al cerrarlas (4 dic 2026). Qué tipos de aviso salen aquí: `TIPOS_CON_AVISO_EN_PANTALLA`.
 */
export function AvisoPersonal() {
  const [tarjetas, setTarjetas] = useState<AvisoEnPantalla[]>([]);
  const [abierta, setAbierta] = useState<string | null>(null);
  const vistos = useRef(new Set<string>());
  const desde = useRef<string | null>(null);
  const cola = useRef<AvisoEnPantalla[]>([]);
  // Cuando sale un aviso nuevo, el número de «Avisos» del menú se actualiza en el momento.
  const { refrescar } = usePendientesVivos();
  const refrescarAhora = useRef(refrescar);
  useEffect(() => {
    refrescarAhora.current = refrescar;
  }, [refrescar]);

  useEffect(() => {
    let vivo = true;
    let temporizador: ReturnType<typeof setTimeout> | null = null;
    async function revisar() {
      if (document.visibilityState !== "visible") return;
      try {
        const r = await leerDelServidor("avisos", desde.current);
        if (!vivo) return;
        desde.current = r.hasta;
        // Un precio que ya se respondió se quita solo de la pantalla.
        const vivos = r.preciosVivos ? new Set(r.preciosVivos) : null;
        if (vivos) setTarjetas((actuales) => (actuales.some((t) => esAvisoDePrecio(t) && !vivos.has(t.id)) ? actuales.filter((t) => !esAvisoDePrecio(t) || vivos.has(t.id)) : actuales));
        const nuevos = sinCerrados(sinMostrar(r.avisos, vistos.current), new Set(cerradosEnNavegador()));
        if (!nuevos.length) return;
        for (const a of nuevos) vistos.current.add(a.id);
        cola.current = [...cola.current, ...juntarAvisosDePuerto(nuevos)];
        const enCola = cola.current;
        cola.current = [];
        setTarjetas((actuales) => {
          const r2 = acomodarTarjetas(actuales, enCola, vivos ?? new Set([...actuales, ...enCola].map((t) => t.id)));
          cola.current = r2.esperan;
          return r2.tarjetas;
        });
        sonar();
        refrescarAhora.current();
      } catch {
        // Sin red: se vuelve a intentar en la próxima vuelta.
      }
    }
    // Al volver a la pestaña solo si la última consulta fue hace 20 s o más.
    const pausa = conPausaAlVolver(() => void revisar());
    function ciclo() {
      temporizador = setTimeout(() => {
        pausa.ahora();
        if (vivo) ciclo();
      }, CADA_MS);
    }
    pausa.ahora();
    ciclo();
    const alVolver = pausa.alVolver;
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      vivo = false;
      if (temporizador) clearTimeout(temporizador);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, []);

  // Al cerrar una tarjeta entra la siguiente que esperaba.
  function quitar(id: string) {
    setTarjetas((actuales) => {
      const quedan = actuales.filter((t) => t.id !== id);
      return [...quedan, ...cola.current.splice(0, Math.max(0, MAX_TARJETAS - quedan.length))];
    });
    setAbierta((a) => (a === id ? null : a));
  }

  /** La X. Un aviso de seguridad cerrado queda leído: no vuelve a salir al recargar ni en otro equipo (sigue en «Avisos» y en la bitácora). */
  function cerrar(t: AvisoEnPantalla) {
    quitar(t.id);
    recordarCerrados(t.ids ?? [t.id]);
    if (t.tipo !== "seguridad") return;
    void Promise.all((t.ids ?? [t.id]).map((id) => marcarAvisoLeido(id)))
      .then(() => refrescarAhora.current())
      .catch(() => {
        // Sin red: el aviso volverá a salir y se podrá cerrar otra vez.
      });
  }

  if (!tarjetas.length) return null;
  return (
    <div aria-live="polite" className="fixed top-16 right-4 z-50 flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2">
      {tarjetas.map((t) => {
        const desplegada = abierta === t.id;
        if (esAvisoDePrecio(t))
          return (
            <div key={t.id} role="alert" className="flex flex-col gap-2 rounded-xl border-2 border-destructive bg-card p-3.5 shadow-lg">
              <div className="flex items-start gap-2">
                <span className="min-w-0 flex-1 text-base font-bold text-destructive">{t.titulo}</span>
                {/* El de un pago por adelantado de un delivery no se cierra: se va cuando alguien responde (pedido de María José, 31 dic 2026). */}
                {!t.titulo.startsWith(PREFIJO_ADELANTO) && (
                  <button type="button" aria-label={`Cerrar el aviso: ${t.titulo}`} onClick={() => cerrar(t)} className={`shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted ${anilloFoco}`}>
                    <CerrarIcon className="h-4 w-4" />
                  </button>
                )}
              </div>
              {t.texto && <span className="text-sm">{t.texto}</span>}
              {/* No se marca leído al abrirlo: el rojo se quita cuando alguien responde. */}
              <Link href={rutaInterna(t.href)} onClick={() => !t.titulo.startsWith(PREFIJO_ADELANTO) && quitar(t.id)} className={`rounded-md bg-destructive px-3 py-2.5 text-center text-sm font-bold text-white ${anilloFoco}`}>
                Responder ahora
              </Link>
            </div>
          );
        return (
          <div key={t.id} role="status" className="rounded-xl border border-primario/40 bg-card shadow-lg">
            <div className="flex items-start gap-3 px-3.5 py-3">
              <span aria-hidden="true" className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primario-suave text-primario">
                <NotificacionesIcon className="h-4.5 w-4.5" />
              </span>
              <button type="button" aria-expanded={desplegada} onClick={() => setAbierta(desplegada ? null : t.id)} className={`min-w-0 flex-1 cursor-pointer rounded text-left text-sm ${anilloFoco}`}>
                <span className="block font-semibold">{t.titulo}</span>
                {t.texto && <span className={`mt-0.5 block text-muted-foreground ${desplegada ? "whitespace-pre-wrap" : "line-clamp-2"}`}>{t.texto}</span>}
                {!desplegada && <span className="mt-1 block text-xs font-medium text-primario">Ver el detalle</span>}
              </button>
              <button type="button" aria-label={`Cerrar el aviso: ${t.titulo}`} onClick={() => cerrar(t)} className={`shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted ${anilloFoco}`}>
                <CerrarIcon className="h-4 w-4" />
              </button>
            </div>
            {desplegada && (
              <div className="flex justify-end gap-2 border-t border-border px-3.5 py-2.5">
                <Link
                  href={rutaInterna(t.href)}
                  onClick={() => {
                    for (const id of t.ids ?? [t.id]) void marcarAvisoLeido(id);
                    quitar(t.id);
                  }}
                  className={`rounded-md bg-foreground px-3 py-2 text-sm font-semibold text-background ${anilloFoco}`}
                >
                  {t.href === RUTA_LISTA_PUERTO ? "Ver lista" : "Ir a gestionarlo"}
                </Link>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
