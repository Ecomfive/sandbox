"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { InstalarExtension } from "@/components/extension/instalar-extension";
import { AvisoExtensionVieja } from "@/components/extension/avisos-version";
import { versionAnterior } from "@/lib/dropi-actualizar/version";
import { Badge, type Tone } from "@/components/ui/badge";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { pedirExtension } from "@/lib/dropi-actualizar/extension";
import { formatearFechaHora, formatearFechaHoraCompleta } from "@/lib/formato";
import { NOMBRE_EMPRESA, TEXTO_SITUACION, type EmpresaRastreo, type SituacionRastreo } from "@/lib/tienda/rastreo-cr";
import { datosParaRastrear, fallarRastreo, guardarRastreo, rastreoGuardado, siguienteRastreo, type DatosRastreo, type RastreoGuardado } from "@/app/(app)/tienda-pedidos/rastreo-actions";

// Costa Rica (19 dic 2026, pedido de Hernán): actualizar el estado de un envío leyéndolo de la página de rastreo de la transportadora (Wyn, Moovin, Puerta a Puerta) con la extensión
// «Ecomfive · Dropi» (0.11.0) de este Chrome. La extensión abre la página en una pestaña de fondo, busca la guía (Moovin también pide el apellido), lee el historial y la cierra. Si la
// página pide una verificación (captcha), la pestaña queda abierta y se le pide a la persona que la pase; después se lee sola.

export const VERSION_EXTENSION_RASTREO = "0.11.0";

/** Los pasos de uso, sin nada de Panamá: van en «instalar la extensión». */
export const PASOS_RASTREO_CR = [
  "Abre el pedido de Costa Rica y, en «Entrega», pulsa «Actualizar estado del envío»: el sistema sabe por el pedido (o por la guía) si lo lleva Wyn, Moovin o Puerta a Puerta.",
  "Se abre sola una pestaña con la página de rastreo de esa empresa: el sistema pone la guía (en Moovin también el apellido de quien recibe), lee todo lo que pasó con el envío y la cierra.",
  "Si esa página pide una verificación (un captcha), el sistema te avisa: ve a esa pestaña, pásala y vuelve; la lectura sigue sola.",
  "En Logística puedes dejar corriendo la «Actualización automática»: va actualizando los pedidos sin entregar, del más viejo al más nuevo. Las pestañas que se abren y se cierran solas son de eso.",
];

export const NOTA_RASTREO_CR =
  "Funciona para los pedidos de Costa Rica que ya tienen guía de Drop. Solo lee las páginas de rastreo: no cambia nada en las transportadoras. Si tu Chrome es de la empresa y no deja activar el «Modo de desarrollador», avísale a quien administra el sistema.";

const TONO: Record<SituacionRastreo, Tone> = { entregado: "success", devuelto: "destructive", cancelado: "destructive", devolucion: "destructive", novedad: "destructive", reparto: "info", transito: "info", creado: "neutral" };

const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const anterior = versionAnterior;

type RespuestaExtension = { ok?: boolean; datos?: unknown; noEncontrada?: boolean; verificacion?: boolean; limite?: boolean; motivo?: string; pestana?: number; error?: string };
export type ResultadoLectura = { ok: true; datos: unknown } | { noEncontrada: string } | { verificacion: string; pestana: number } | { limite: string } | { error: string; extension?: "falta" | "vieja" };

/** Revisa que esté la extensión con el rastreo. */
async function revisarExtension(): Promise<{ error: string; extension: "falta" | "vieja" } | null> {
  const hola = await pedirExtension<{ version: string }>({ tipo: "hola" }, 2500).catch(() => null);
  if (!hola) return { error: "Falta la extensión «Ecomfive · Dropi» en este Chrome (o hay que recargar la página).", extension: "falta" };
  if (anterior(hola.version, VERSION_EXTENSION_RASTREO)) return { error: `La extensión de este Chrome es la ${hola.version}: el rastreo necesita la ${VERSION_EXTENSION_RASTREO}. Ponla al día (abajo) y recarga la página.`, extension: "vieja" };
  return null;
}

function traducir(r: RespuestaExtension | null): ResultadoLectura {
  if (!r) return { error: "La extensión no respondió." };
  if (r.ok) return { ok: true, datos: r.datos };
  if (r.verificacion && typeof r.pestana === "number") return { verificacion: r.motivo ?? "La página pide una verificación.", pestana: r.pestana };
  if (r.noEncontrada) return { noEncontrada: r.motivo ?? "La transportadora no encuentra esa guía." };
  if (r.limite) return { limite: r.motivo ?? "La transportadora pide esperar unos minutos." };
  return { error: r.error ?? "No se pudo leer la página de la transportadora." };
}

/** Lee la guía en la página de la transportadora (una pestaña de fondo). */
export async function leerConExtension(d: DatosRastreo): Promise<ResultadoLectura> {
  const falla = await revisarExtension();
  if (falla) return falla;
  const r = await pedirExtension<RespuestaExtension>({ tipo: "rastrear", empresa: d.empresa, guia: d.guia, apellidos: d.apellidos }, 90_000).catch((e: Error) => ({ error: e.message }) as RespuestaExtension);
  return traducir(r);
}

/** Después de una verificación: vuelve a leer la misma pestaña cada pocos segundos hasta que la persona la pase (hasta 5 minutos). */
async function seguirTrasVerificacion(d: DatosRastreo, pestana: number, sigue: () => boolean): Promise<ResultadoLectura> {
  for (let i = 0; i < 60 && sigue(); i++) {
    await esperar(5000);
    const r = traducir(await pedirExtension<RespuestaExtension>({ tipo: "rastrear-seguir", pestana, empresa: d.empresa, guia: d.guia, apellidos: d.apellidos }, 60_000).catch((e: Error) => ({ error: e.message }) as RespuestaExtension));
    if (!("verificacion" in r)) return r;
  }
  await pedirExtension({ tipo: "rastrear-cerrar", pestana }).catch(() => null);
  return { error: "No se pasó la verificación a tiempo: vuelve a pulsar el botón." };
}

function Movimientos({ r }: { r: RastreoGuardado }) {
  if (!r.eventos.length) return null;
  const lista = [...r.eventos].reverse();
  return (
    <details className="text-sm" open={lista.length <= 4}>
      <summary className={`cursor-pointer rounded text-xs font-medium text-primario ${anilloFoco}`}>Lo que pasó con el envío según {NOMBRE_EMPRESA[r.empresa]} ({lista.length})</summary>
      <ol className="m-0 mt-2 flex list-none flex-col gap-1 p-0">
        {lista.map((e, i) => (
          <li key={`${e.fecha}-${i}`} className="flex gap-3 text-xs">
            <span className="w-28 shrink-0 text-muted-foreground tabular-nums">{e.fecha ? formatearFechaHora(e.fecha.slice(0, 16)) : ""}</span>
            <span>
              <b className="font-medium">{e.titulo}</b>
              {e.detalle ? <span className="text-muted-foreground"> · {e.detalle}</span> : null}
            </span>
          </li>
        ))}
      </ol>
    </details>
  );
}

/**
 * La ficha del pedido de Costa Rica: «Actualizar desde Wyn» (o Moovin, Puerta a Puerta) y lo último que dijo la transportadora con sus movimientos. `transportadora`: el nombre que dio
 * Drop, solo para el texto del botón antes de la primera lectura.
 */
export function ActualizarRastreo({ ordenId, guia, transportadora, puedeEscribir }: { ordenId: string; guia: string | null; transportadora: string | null; puedeEscribir: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [rastreo, setRastreo] = useState<RastreoGuardado | null>(null);
  const [estado, setEstado] = useState<{ texto: string; tipo: "info" | "mal" | "bien"; pestana?: number } | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [extension, setExtension] = useState<"falta" | "vieja" | null>(null);
  const vivo = useRef(true);

  useEffect(() => {
    vivo.current = true;
    rastreoGuardado(ordenId).then((r) => vivo.current && setRastreo(r)).catch(() => null);
    return () => {
      vivo.current = false;
    };
  }, [ordenId]);

  const nombre = rastreo ? NOMBRE_EMPRESA[rastreo.empresa] : /wyn/i.test(transportadora ?? "") || /^MLCR/i.test(guia ?? "") ? "Wyn" : /moovin/i.test(transportadora ?? "") ? "Moovin" : /puerta/i.test(transportadora ?? "") || /^EPAP/i.test(guia ?? "") ? "Puerta a Puerta" : "la transportadora";

  const actualizar = useCallback(async () => {
    setLeyendo(true);
    setExtension(null);
    try {
      const d = await datosParaRastrear(ordenId);
      if ("error" in d) throw new Error(d.error);
      setEstado({ texto: `Leyendo la guía ${d.guia} en la página de ${NOMBRE_EMPRESA[d.empresa]}…`, tipo: "info" });
      let r = await leerConExtension(d);
      if ("verificacion" in r) {
        setEstado({ texto: `${r.verificacion} Ve a la pestaña de ${NOMBRE_EMPRESA[d.empresa]}, pásala y vuelve: la lectura sigue sola.`, tipo: "mal", pestana: r.pestana });
        r = await seguirTrasVerificacion(d, r.pestana, () => vivo.current);
      }
      if ("error" in r) {
        if (r.extension) setExtension(r.extension);
        throw new Error(r.error);
      }
      // Wyn frena las consultas seguidas: no es una falla del pedido, solo hay que esperar.
      if ("limite" in r) throw new Error(`${r.limite} Vuelve a intentarlo en un rato.`);
      if ("noEncontrada" in r) {
        await fallarRastreo(ordenId, r.noEncontrada).catch(() => null);
        throw new Error(r.noEncontrada);
      }
      if (!("ok" in r)) throw new Error("No se pudo leer la página de la transportadora.");
      const g = await guardarRastreo(ordenId, d.empresa, d.guia, r.datos);
      if ("error" in g) throw new Error(g.error);
      if (!vivo.current) return;
      setRastreo(g.rastreo);
      setEstado({ texto: g.texto, tipo: "bien" });
      mostrarToast(g.texto, "success");
      if (g.entregado) router.refresh();
    } catch (e) {
      if (vivo.current) setEstado({ texto: (e as Error).message, tipo: "mal" });
    } finally {
      if (vivo.current) setLeyendo(false);
    }
  }, [ordenId, mostrarToast, router]);

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
      {puedeEscribir && !extension && <AvisoExtensionVieja minima={VERSION_EXTENSION_RASTREO} />}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {/* Un solo botón para las tres: la transportadora sale del pedido (lo que dice Drop) o, si no lo dice, de la forma de la guía. */}
        <b>{nombre}</b>
        {guia && <span className="text-xs text-muted-foreground tabular-nums">guía {guia}</span>}
        {rastreo?.situacion && <Badge tone={TONO[rastreo.situacion]}>{TEXTO_SITUACION[rastreo.situacion]}</Badge>}
        {rastreo?.estado && rastreo.estado !== (rastreo.situacion ? TEXTO_SITUACION[rastreo.situacion] : "") && <span className="text-muted-foreground">{rastreo.estado}</span>}
        {puedeEscribir && guia && (
          <button
            type="button"
            onClick={() => void actualizar()}
            disabled={leyendo}
            className={`ml-auto inline-flex min-h-8 items-center rounded-md border border-border-control bg-card px-3 text-xs font-medium text-primario hover:bg-primario-suave disabled:opacity-60 ${anilloFoco}`}
          >
            {leyendo ? "Leyendo…" : "Actualizar estado del envío"}
          </button>
        )}
      </div>
      {rastreo?.leidoEn ? (
        <span className="text-xs text-muted-foreground">
          Leído de la página de {NOMBRE_EMPRESA[rastreo.empresa]} el {formatearFechaHoraCompleta(rastreo.leidoEn, "CR")}
          {rastreo.leidoPor ? ` por ${rastreo.leidoPor}` : ""}.
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">{guia ? `Todavía no se ha leído de la página de ${nombre}.` : "Cuando Drop cargue la guía se podrá leer de la transportadora."}</span>
      )}
      {rastreo?.ultimoError && !estado && <span className="text-xs text-warning">La última vez no se pudo leer: {rastreo.ultimoError}</span>}
      {estado && (
        <p role={estado.tipo === "mal" ? "alert" : "status"} className={`m-0 flex flex-wrap items-center gap-2 text-xs ${estado.tipo === "mal" ? "text-destructive" : estado.tipo === "bien" ? "text-success" : "text-muted-foreground"}`}>
          {estado.texto}
          {estado.pestana !== undefined && leyendo && (
            <button type="button" onClick={() => void pedirExtension({ tipo: "rastrear-mostrar", pestana: estado.pestana! }).catch(() => null)} className={`rounded border border-border-control bg-card px-2 py-0.5 font-medium text-primario ${anilloFoco}`}>
              Ir a esa pestaña
            </button>
          )}
        </p>
      )}
      {rastreo && <Movimientos r={rastreo} />}
      {puedeEscribir && extension && (
        <InstalarExtension
          key={extension}
          abierto
          vieja={extension === "vieja"}
          titulo={extension === "vieja" ? "Poner al día la extensión para el rastreo de Costa Rica" : "Rastreo de Costa Rica: instalar la extensión y cómo actualizar"}
          queHace="actualizar un pedido desde su transportadora"
          pasosCadaVez={PASOS_RASTREO_CR}
          nota={NOTA_RASTREO_CR}
        />
      )}
    </div>
  );
}

const CLAVE_AUTO = "rastreo-cr-automatico";

/**
 * Logística de Costa Rica: «Actualización automática» (19 dic 2026). Mientras está en marcha (y esta página abierta), va leyendo de la transportadora los pedidos sin entregar con guía,
 * del más viejo al más nuevo, uno a la vez; varios Chrome se reparten la lista (el servidor reserva cada pedido). Lo que pide verificación o no se encuentra se salta y se reintenta más tarde.
 * Se pone en pausa con el botón; el estado (en marcha o en pausa) se recuerda en este navegador.
 */
export function RastreoAutomatico({ tiendaId, puedeEscribir }: { tiendaId: string | null; puedeEscribir: boolean }) {
  const router = useRouter();
  const [enMarcha, setEnMarcha] = useState(false);
  const [texto, setTexto] = useState<string | null>(null);
  const [cuenta, setCuenta] = useState({ leidos: 0, saltados: 0, entregados: 0, pendientes: null as number | null });
  const [extension, setExtension] = useState<"falta" | "vieja" | null>(null);
  const marcha = useRef(false);
  const corriendo = useRef(false);

  const ciclo = useCallback(async () => {
    if (corriendo.current) return;
    corriendo.current = true;
    try {
      const falla = await revisarExtension();
      if (falla) {
        setExtension(falla.extension);
        setTexto(falla.error);
        marcha.current = false;
        setEnMarcha(false);
        localStorage.setItem(CLAVE_AUTO, "pausa");
        return;
      }
      setExtension(null);
      let huboEntregas = false;
      // Wyn frena las consultas seguidas (19 dic 2026: a la 11.ª en menos de un minuto respondió 403 a todas): entre dos de Wyn pasan al menos 12 s y, si frena,
      // Wyn descansa 5 minutos (10, 20… hasta 30) mientras se siguen las demás transportadoras.
      const descanso: Partial<Record<EmpresaRastreo, { hasta: number; veces: number }>> = {};
      let ultimaWyn = 0;
      while (marcha.current) {
        const ahora = Date.now();
        const descansan = (Object.keys(descanso) as EmpresaRastreo[]).filter((e) => (descanso[e]?.hasta ?? 0) > ahora);
        const s = await siguienteRastreo(tiendaId, descansan);
        if ("error" in s) {
          setTexto(s.error);
          await esperar(60_000);
          continue;
        }
        setCuenta((c) => ({ ...c, pendientes: s.pendientes }));
        if ("nada" in s) {
          if (huboEntregas) router.refresh();
          huboEntregas = false;
          setTexto(descansan.length ? `Al día con las demás; ${descansan.map((e) => NOMBRE_EMPRESA[e]).join(" y ")} pidió esperar: se vuelve a revisar en 5 minutos.` : "Todo al día: se vuelve a revisar en 5 minutos.");
          // Por hora y no por vueltas: con la pestaña de fondo Chrome espacia los relojes (hasta 1 por minuto) y 60 vueltas de 5 s serían una hora.
          const hasta = Date.now() + 5 * 60_000;
          while (marcha.current && Date.now() < hasta) await esperar(5000);
          continue;
        }
        const d = s.datos;
        if (d.empresa === "wyn") {
          const falta = ultimaWyn + 12_000 - Date.now();
          if (falta > 0) await esperar(falta);
          ultimaWyn = Date.now();
        }
        setTexto(`Leyendo ${d.numero} (${NOMBRE_EMPRESA[d.empresa]}, guía ${d.guia})…`);
        const r = await leerConExtension(d);
        if ("limite" in r) {
          // No es una falla del pedido: vuelve a la lista y esa transportadora descansa.
          const veces = (descanso[d.empresa]?.veces ?? 0) + 1;
          const min = Math.min(30, 5 * 2 ** (veces - 1));
          descanso[d.empresa] = { hasta: Date.now() + min * 60_000, veces };
          setTexto(`${NOMBRE_EMPRESA[d.empresa]} pidió esperar: descansa ${min} minutos y mientras tanto se siguen las demás.`);
          await esperar(1500);
          continue;
        }
        if (d.empresa in descanso) descanso[d.empresa] = { hasta: 0, veces: 0 };
        if ("ok" in r) {
          const g = await guardarRastreo(d.ordenId, d.empresa, d.guia, r.datos);
          if ("error" in g) {
            await fallarRastreo(d.ordenId, g.error).catch(() => null);
            setCuenta((c) => ({ ...c, saltados: c.saltados + 1 }));
          } else {
            if (g.entregado) huboEntregas = true;
            setCuenta((c) => ({ ...c, leidos: c.leidos + 1, entregados: c.entregados + (g.entregado ? 1 : 0) }));
          }
        } else {
          // Verificación, no encontrada o error: se salta (la pestaña de la verificación se cierra) y se reintenta más tarde.
          if ("verificacion" in r) await pedirExtension({ tipo: "rastrear-cerrar", pestana: r.pestana }).catch(() => null);
          const motivo = "verificacion" in r ? r.verificacion : "noEncontrada" in r ? r.noEncontrada : "error" in r ? r.error : "No se pudo leer.";
          await fallarRastreo(d.ordenId, motivo).catch(() => null);
          setCuenta((c) => ({ ...c, saltados: c.saltados + 1 }));
          if ("error" in r && r.extension) {
            setExtension(r.extension);
            marcha.current = false;
            setEnMarcha(false);
          }
        }
        await esperar(1500);
      }
      if (huboEntregas) router.refresh();
    } finally {
      corriendo.current = false;
    }
  }, [tiendaId, router]);

  useEffect(() => {
    if (!puedeEscribir) return;
    if (localStorage.getItem(CLAVE_AUTO) === "marcha") {
      marcha.current = true;
      // Al arrancar la página: el estado se pone fuera del efecto (en la siguiente vuelta) y la lectura sigue sola.
      void Promise.resolve().then(() => {
        setEnMarcha(true);
        return ciclo();
      });
    }
    return () => {
      marcha.current = false;
    };
  }, [ciclo, puedeEscribir]);

  if (!puedeEscribir) return null;

  const alternar = () => {
    const nueva = !marcha.current;
    marcha.current = nueva;
    setEnMarcha(nueva);
    localStorage.setItem(CLAVE_AUTO, nueva ? "marcha" : "pausa");
    if (nueva) {
      setTexto("Arrancando…");
      void ciclo();
    } else setTexto("En pausa.");
  };

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3 text-sm">
      {!extension && <AvisoExtensionVieja minima={VERSION_EXTENSION_RASTREO} />}
      <div className="flex flex-wrap items-center gap-2">
        <b>Actualización automática</b>
        <Badge tone={enMarcha ? "success" : "neutral"}>{enMarcha ? "En marcha" : "En pausa"}</Badge>
        <span className="text-xs text-muted-foreground">
          {cuenta.leidos} leídos · {cuenta.entregados} entregados · {cuenta.saltados} saltados{cuenta.pendientes !== null ? ` · faltan ${cuenta.pendientes}` : ""}
        </span>
        <button
          type="button"
          onClick={alternar}
          className={`ml-auto inline-flex min-h-8 items-center rounded-md px-3 text-xs font-semibold ${enMarcha ? "border border-border-control bg-card text-foreground hover:bg-muted" : "bg-foreground text-background hover:opacity-90"} ${anilloFoco}`}
        >
          {enMarcha ? "Pausar" : "Poner a correr"}
        </button>
      </div>
      <p className="m-0 text-xs text-muted-foreground">
        Va leyendo de la página de rastreo de cada transportadora (Wyn, Moovin, Puerta a Puerta) los pedidos sin entregar, del más viejo al más nuevo, y actualiza su estado y sus movimientos en el
        sistema. Las pestañas que se abren y se cierran solas son de esto. Si una pide verificación o no encuentra la guía, se salta y se vuelve a intentar más tarde. Sigue mientras esta página esté
        abierta.
      </p>
      {texto && (
        <p role="status" className="m-0 text-xs">
          {texto}
        </p>
      )}
      <InstalarExtension
        key={extension ?? "ninguna"}
        abierto={extension !== null}
        vieja={extension === "vieja"}
        titulo={extension === "vieja" ? "Poner al día la extensión para el rastreo de Costa Rica" : "Rastreo de Costa Rica: instalar la extensión y cómo funciona"}
        queHace="actualizar los pedidos desde su transportadora"
        pasosCadaVez={PASOS_RASTREO_CR}
        nota={NOTA_RASTREO_CR}
      />
    </div>
  );
}
