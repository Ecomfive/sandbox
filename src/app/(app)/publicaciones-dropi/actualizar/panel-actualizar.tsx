"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { anilloFoco } from "@/components/ui/field";
import { pedirExtension, type AvanceLector, type SesionDropi } from "@/lib/dropi-actualizar/extension";
import {
  AUTO_DROPI,
  CUENTAS,
  GRUPOS,
  LECTORES,
  LECTORES_PAIS,
  paisDeSitio,
  PARTES,
  PRIMERA_LECTURA_DESDE,
  VERSION_LECTOR,
  archivoSubido,
  diasPrimeraLectura,
  lectoresDe,
  nombreSitio,
  plataformaDeSitio,
  sesionValida,
  sinExtension,
  sitioDe,
  type ClaveLector,
  type ClaveParte,
  type Sitio,
} from "@/lib/dropi-actualizar/partes";
import { archivosSubidos, empezarActualizacion, marcarPartesConError, ordenesSinDetalle, ordenesViejasSinTerminar, procesarParte, subidasDeLector, terminarActualizacion } from "./actions";
import type { Corrida, UltimaParte } from "./datos";
import { AvisoExtensionVieja } from "@/components/extension/avisos-version";

type EstadoExtension = "buscando" | "lista" | "no_instalada" | "recargar";
/** Los países que se actualizan desde aquí con la cuenta de proveedor. */
type PaisProveedor = "pa" | "cr" | "mx";
const PAISES: PaisProveedor[] = ["pa", "cr", "mx"];
/** Las pestañas cuya sesión se revisa: las de Dropi de cada país y la de Drop (Costa Rica, 7 nov 2026). */
const SITIOS: Sitio[] = ["pa", "cr", "mx", "drop", "duna", "dl"];

/** Costa Rica llegó a la extensión en la 0.3.0 (28 oct 2026), México en la 0.4.0 (30 oct 2026) y Drop en la 0.6.0 (7 nov 2026): una anterior no sabe de ese sitio. Drop pide la
 * 0.6.2 (9 nov 2026): las anteriores solo traían los pedidos de los últimos 30 días. 0.8.1 (18 nov 2026): Drop cambió su página de pedidos y las
 * anteriores se quedaban sin leerlos. 0.8.2 (18 nov 2026, en la tarde): Drop volvió a cambiarla; la 0.8.2 busca la lista por su contenido. */
const VERSION_PARA: Record<Sitio, string> = { pa: "0.0.0", cr: "0.3.0", mx: "0.4.0", drop: "0.8.2", duna: "0.7.1", dl: "0.9.0" };
/** «0.2.3» es anterior a «0.3.0». */
const versionAnterior = (tiene: string | null, pide: string) => {
  if (!tiene) return false;
  const a = tiene.split(".").map(Number);
  const b = pide.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  return false;
};
type EstadoPaso = "espera" | "leyendo" | "procesando" | "listo" | "error";
interface Paso {
  estado: EstadoPaso;
  detalle: string;
}
interface Corriendo {
  id: string;
  pedidas: ClaveParte[];
  pasos: Partial<Record<ClaveParte, Paso>>;
  /** Lo que muestra la barra: «Leyendo pedidos: 4.200…». */
  avance: string;
  /** La pestaña (Dropi de un país, o Drop) cuya sesión falta (queda al frente y se avisa), o null. */
  esperandoSesion: Sitio | null;
  terminado: string | null;
}

const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const n = (x: unknown) => Number(x ?? 0).toLocaleString("es-PA");
const fechaHora = (iso: string) => new Date(iso).toLocaleString("es-PA", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Panama" });
const hora = (iso: string) => new Date(iso).toLocaleTimeString("es-PA", { hour: "numeric", minute: "2-digit", timeZone: "America/Panama" });
const boton = `inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold disabled:opacity-50 ${anilloFoco}`;
const botonSecundario = `${boton} border border-border-control bg-card hover:bg-muted`;
const botonPrincipal = `${boton} bg-foreground text-background hover:bg-foreground/85`;
// Lo mismo que usa el servidor: una que lleva más de 40 minutos «corriendo» ya no se retoma ni bloquea.
const VIGENCIA_MS = 40 * 60000;

/** Lo que dice la barra mientras un lector trabaja en la pestaña de Dropi. */
function textoAvance(lector: ClaveLector, a: AvanceLector | null): string {
  if (lector === "dunamixfy_cr") {
    if (!a) return "Arrancando en la pestaña de Dunamixfy…";
    if (a.fase === "productos") return `Leyendo los productos de Dunamixfy: ${n(a.productos)}…`;
    if (a.fase === "pedidos") return `Leyendo los pedidos de Dunamixfy: ${n(a.pedidos)}…`;
    if (a.fase === "subida") return "Pasando lo leído de Dunamixfy al sistema…";
    return "Leyendo en Dunamixfy…";
  }
  if (lector === "drop_cr") {
    if (!a) return "Arrancando en la pestaña de Drop…";
    if (a.fase === "productos") return `Leyendo «Mis productos» en Drop: ${n(a.productos)}…`;
    if (a.fase === "pedidos") return `Leyendo los pedidos de Drop: ${n(a.pedidos)}…`;
    if (a.fase === "subida") return "Pasando lo leído al sistema…";
    return "Leyendo en Drop…";
  }
  if (!a) return "Arrancando en la pestaña de Dropi…";
  if (lector.startsWith("competencia")) {
    if (a.fase === "subida") return "Pasando el catálogo de la competencia al sistema…";
    return `Leyendo el catálogo de Dropi (competencia): ${n(a.productos)} productos…`;
  }
  if (lector.startsWith("proveedor")) {
    if (a.fase === "pedidos") return `Leyendo pedidos en Dropi: ${n(a.pedidos)}…`;
    if (a.fase === "viejas") {
      const v = (a as { viejas?: { pedidas?: number; leidas?: number; noEncontradas?: number } }).viejas;
      return `Releyendo órdenes viejas sin terminar: ${n((v?.leidas ?? 0) + (v?.noEncontradas ?? 0))} de ${n(v?.pedidas)}…`;
    }
    if (a.fase === "detalle") {
      const v = (a as { detalle?: { pedidas?: number; leidas?: number; noEncontradas?: number } }).detalle;
      return `Leyendo el detalle de cada orden (cantidad y pago esperado): ${n((v?.leidas ?? 0) + (v?.noEncontradas ?? 0))} de ${n(v?.pedidas)}…`;
    }
    if (a.fase === "cartera") return `Leyendo la cartera: ${n(a.cartera)} movimientos…`;
    if (a.fase === "retiros") return "Leyendo los retiros…";
    if (a.fase === "stock") return `Leyendo el stock: ${n(a.productos)} productos…`;
    if (a.fase === "subida") return "Pasando lo leído al sistema…";
    return "Leyendo en Dropi…";
  }
  if (a.fase === "productos") return `Listando los productos: ${n(a.productos)}…`;
  if (a.productos) return `Leyendo las ventas: producto ${n(a.hechos)} de ${n(a.productos)}…`;
  return "Leyendo las ventas en Dropi…";
}

/**
 * El panel «Actualizar Dropi» (boceto aprobado el 26 oct 2026): las cuentas de Dropi con su sesión, qué se actualiza y cuándo fue
 * la última vez, y el botón que lo corre con la extensión «Ecomfive · Dropi». Mientras corre: el avance de cada parte y, si falta
 * iniciar sesión, la pestaña de Dropi al frente y un aviso; al entrar, sigue sola. La que manda es esta página: si se recarga (o se
 * recarga la extensión) a medias, al volver la retoma sola con la barra y lo que está haciendo (27 oct 2026, pedido de Hernán).
 * Costa Rica (28 oct 2026) y México (30 oct 2026, con su cuenta de proveedor): su propia tarjeta y sus propias partes; cada lector usa la
 * pestaña y la sesión de su país. Cada país se
 * actualiza por separado (Hernán: los dos juntos es mucha carga y tarda mucho más), con su botón; no hay «Actualizar todo».
 */
export function PanelActualizarDropi({
  disponible,
  corridas,
  ultima,
  iniciar = null,
  alCambiarEnMarcha,
  paises = null,
  automatica = false,
}: {
  /**
   * La abrió la extensión sola (`?auto=pa`, 16 dic 2026): arranca sin preguntar, no espera a que alguien inicie sesión ni retoma la de otra persona, y al
   * terminar (o si no tocaba) le avisa a la extensión para que cierre la pestaña.
   */
  automatica?: boolean;
  /** Los países que la persona puede actualizar (11 dic 2026: ya no es solo Hernán); null = todos. Las demás cuentas no salen. */
  paises?: PaisProveedor[] | null;
  disponible: boolean;
  corridas: Corrida[];
  ultima: Partial<Record<ClaveParte, UltimaParte>>;
  /** Desde el panel «Datos» (19 nov 2026): los lectores de la cuenta elegida, que arrancan solos en cuanto la extensión responde. */
  iniciar?: ClaveLector[] | null;
  /** Avisa a quien lo muestra en una ventana si hay una actualización en marcha (cerrarla la cortaría). */
  alCambiarEnMarcha?: (enMarcha: boolean) => void;
}) {
  const router = useRouter();
  const clavePaises = (paises ?? PAISES).join(",");
  const paisesVis = useMemo(() => PAISES.filter((p) => clavePaises.split(",").includes(p)), [clavePaises]);
  const sitiosVis = useMemo(() => SITIOS.filter((s) => paisesVis.includes(paisDeSitio(s))), [paisesVis]);
  const [extension, setExtension] = useState<EstadoExtension>("buscando");
  const [version, setVersion] = useState<string | null>(null);
  const [sesiones, setSesiones] = useState<Record<Sitio, SesionDropi | null>>({ pa: null, cr: null, mx: null, drop: null, duna: null, dl: null });
  /** Por qué no se pudo revisar la sesión de un país (la extensión no respondió); antes se callaba y la tarjeta quedaba en «Revisando…». */
  const [fallos, setFallos] = useState<Record<Sitio, string | null>>({ pa: null, cr: null, mx: null, drop: null, duna: null, dl: null });
  const [corriendo, setCorriendo] = useState<Corriendo | null>(null);
  const [eligiendo, setEligiendo] = useState(false);
  const [elegidos, setElegidos] = useState<ClaveLector[]>(() => paisesVis.flatMap((p) => LECTORES_PAIS[p]));
  const [error, setError] = useState<string | null>(null);
  const detener = useRef(false);
  // Mientras arranca (antes de que el servidor responda) los botones ya no sirven: un doble clic arrancaba dos.
  const arrancando = useRef(false);
  /** El país al que se le trae todo el historial en esta actualización («Traer historial»), o null para los días de siempre. */
  const historial = useRef<PaisProveedor | null>(null);
  const [empezando, setEmpezando] = useState(false);
  const retomada = useRef(false);

  const revisarSesion = useCallback(async (pais: Sitio, abrir: boolean) => {
    try {
      const s = await pedirExtension<SesionDropi>({ tipo: "sesion", pais, abrir }, abrir ? 45000 : 10000);
      setSesiones((x) => ({ ...x, [pais]: s }));
      setFallos((x) => ({ ...x, [pais]: null }));
      return s;
    } catch (e) {
      setFallos((x) => ({ ...x, [pais]: e instanceof Error ? e.message : "La extensión no respondió." }));
      throw e;
    }
  }, []);

  // ¿Está la extensión? (el puente puede tardar un instante en cargar: se pregunta unas veces).
  useEffect(() => {
    let vivo = true;
    void (async () => {
      for (let i = 0; i < 4 && vivo; i++) {
        try {
          const r = await pedirExtension<{ version: string }>({ tipo: "hola" }, 1500);
          if (!vivo) return;
          setVersion(r.version);
          setExtension("lista");
          for (const p of sitiosVis) await revisarSesion(p, false).catch(() => null);
          return;
        } catch (e) {
          // La extensión se recargó con esta página abierta: el puente viejo ya no llega a ella.
          if (e instanceof Error && e.message === "EXTENSION_ACTUALIZADA") {
            if (vivo) setExtension("recargar");
            return;
          }
          await esperar(500);
        }
      }
      if (vivo) setExtension("no_instalada");
    })();
    return () => {
      vivo = false;
    };
  }, [revisarSesion, sitiosVis]);

  const ponerPaso = (clave: ClaveParte, paso: Paso) => setCorriendo((c) => (c ? { ...c, pasos: { ...c.pasos, [clave]: paso } } : c));
  const ponerAvance = (avance: string, esperandoSesion: Sitio | null = null) => setCorriendo((c) => (c ? { ...c, avance, esperandoSesion } : c));

  /** Espera a que la pestaña del país (o la de Drop) tenga la sesión de proveedor: si falta, la pone al frente y avisa. */
  async function asegurarSesion(pais: Sitio): Promise<boolean> {
    // La automática no espera ni trae Dropi al frente: si la sesión no está lista, esa parte queda con error y sigue.
    if (automatica) return sesionValida(pais, await revisarSesion(pais, false).catch(() => null)) === "ok";
    let mostrada = false;
    while (!detener.current) {
      const s = await revisarSesion(pais, true).catch(() => null);
      if (sesionValida(pais, s) === "ok") {
        ponerAvance(`Sesión de ${nombreSitio(pais)} lista.`);
        return true;
      }
      if (!mostrada) {
        await pedirExtension({ tipo: "mostrar", pais }).catch(() => null);
        mostrada = true;
      }
      // Drop en el mismo Chrome (24 nov 2026): si la pestaña tiene la sesión de dropshipper (la de «Drop dropshipper» en Datos), se dice cuál cerrar.
      ponerAvance(
        pais === "drop" && s?.hay && s.tipoUsuario === "DROPSHIPPER"
          ? "La pestaña de Drop tiene la sesión de dropshipper: ciérrala (abajo a la izquierda › Cerrar sesión) y entra con la cuenta de proveedor…"
          : `Esperando que inicies sesión en ${nombreSitio(pais)}…`,
        pais,
      );
      await esperar(3000);
    }
    return false;
  }

  async function actualizar(lectores: ClaveLector[], conHistorial: PaisProveedor | null = null) {
    if (arrancando.current || (corriendo && !corriendo.terminado)) return;
    historial.current = conHistorial;
    arrancando.current = true;
    setEmpezando(true);
    setError(null);
    detener.current = false;
    const partes = PARTES.filter((p) => lectores.includes(p.lector)).map((p) => p.clave);
    const r: Awaited<ReturnType<typeof empezarActualizacion>> = await empezarActualizacion(partes, automatica).catch(() => ({ error: "No se pudo empezar la actualización." }));
    setEmpezando(false);
    if (r.omitida) {
      arrancando.current = false;
      setError(`No tocaba: la próxima automática es a las ${r.proxima ? hora(r.proxima) : "?"}.`);
      return finAutomatica(r.proxima ?? null);
    }
    if (r.error || !r.id || !r.subidas) {
      arrancando.current = false;
      setError(r.error ?? "No se pudo empezar la actualización.");
      if (automatica) void finAutomatica(null);
      return;
    }
    setCorriendo({ id: r.id, pedidas: partes, pasos: Object.fromEntries(partes.map((p) => [p, { estado: "espera", detalle: "En espera" }])), avance: "Revisando la sesión de Dropi…", esperandoSesion: null, terminado: null });
    await correr(r.id, partes, r.subidas, [], false);
  }

  /**
   * Corre (o retoma) una actualización: por cada lector, lee en Dropi con la extensión y guarda cada parte. Al retomar se saltan las
   * partes que ya quedaron guardadas; si la extensión ya subió lo leído, se guarda sin volver a leer; si la pestaña de Dropi sigue
   * leyendo, se espera; y si no, se vuelve a lanzar la lectura con direcciones de subida nuevas.
   */
  async function correr(id: string, partes: ClaveParte[], subidas: Partial<Record<ClaveLector, Record<string, string>>>, hechas: ClaveParte[], retomando: boolean) {
    for (const lector of lectoresDe(partes)) {
      if (detener.current) break;
      const suyas = PARTES.filter((p) => p.lector === lector && partes.includes(p.clave) && !hechas.includes(p.clave)).map((p) => p.clave);
      if (!suyas.length) continue;
      let fallo: string | null = null;
      // Al retomar: ¿la extensión ya subió todo lo de este lector? Entonces solo falta guardarlo.
      const subidos = retomando ? ((await archivosSubidos(id).catch(() => null))?.archivos ?? []) : [];
      const yaLeido = retomando && LECTORES[lector].archivos.every((a) => subidos.includes(archivoSubido(lector, a)));
      const pais = LECTORES[lector].pais as PaisProveedor;
      const sitio = sitioDe(lector);
      try {
        // Un lector nuevo con una extensión vieja: la extensión no lo conoce. Se avisa qué hacer y siguen los demás (1 dic 2026, la competencia pide la 0.8.5).
        const pide = VERSION_LECTOR[lector];
        if (pide && versionAnterior(version, pide)) throw new Error(`Hace falta la extensión «Ecomfive · Dropi» ${pide} (tienes la ${version ?? "?"}): recárgala en chrome://extensions y vuelve a pulsar «Actualizar».`);
        // Effi no pasa por la extensión: el servidor lo lee por la API al guardar su parte.
        if (!yaLeido && !sinExtension(lector)) {
          // Al retomar: ¿la pestaña de Dropi sigue leyendo? Entonces se espera sin lanzar otra lectura.
          const previo = retomando ? await pedirExtension<AvanceLector | null>({ tipo: "avance", lector }).catch(() => null) : null;
          if (!previo || previo.fin) {
            if (!(await asegurarSesion(sitio))) break;
            let subida = subidas[lector];
            if (!subida) {
              const s = await subidasDeLector(id, lector).catch(() => ({ error: "No se pudo preparar la subida.", subida: undefined }));
              if (s.error || !s.subida) throw new Error(s.error ?? "No se pudo preparar la subida.");
              subida = s.subida;
            }
            for (const p of suyas) ponerPaso(p, { estado: "leyendo", detalle: `Leyendo en ${plataformaDeSitio(sitio)}…` });
            // La primera vez que se leen los pedidos de un país, o con «Traer historial», desde su fecha de arranque (Costa Rica: 1 abr 2026;
            // México: 1 jul 2024).
            // Droplatam (4 dic 2026): su primera lectura también trae todo el historial de México.
            const primera =
              (lector.startsWith("proveedor") && (historial.current === pais || !ultima[pais === "pa" ? "pedidos" : (`pedidos_${pais}` as ClaveParte)])) ||
              (lector === "droplatam_mx" && !ultima.droplatam_pedidos_mx)
                ? diasPrimeraLectura(pais)
                : null;
            // Las órdenes de más de 30 días que siguen sin terminar en el sistema (extensión 0.13.0; una anterior no las lee): el lector las vuelve a pedir una por una.
            const viejas = lector.startsWith("proveedor") ? (await ordenesViejasSinTerminar(pais).catch(() => ({ viejas: [] }))).viejas : [];
            // Panamá (0.15.0): las órdenes que todavía no se han leído al detalle (cantidad por producto y pago esperado).
            const detalles = lector === "proveedor" ? (await ordenesSinDetalle(pais).catch(() => ({ detalles: [] }))).detalles : [];
            await pedirExtension({ tipo: "lanzar", lector, subida, dias: primera, viejas, detalles }, 45000);
          } else {
            for (const p of suyas) ponerPaso(p, { estado: "leyendo", detalle: "Leyendo en Dropi…" });
            ponerAvance(textoAvance(lector, previo));
          }
          fallo = await esperarLector(lector);
        }
      } catch (e) {
        fallo = e instanceof Error ? e.message : String(e);
      }
      if (fallo) {
        const sesion = /401|sesi[oó]n/i.test(fallo);
        for (const p of suyas) ponerPaso(p, { estado: "error", detalle: sesion ? `La sesión de ${plataformaDeSitio(sitio)} venció en medio: vuelve a pulsar «Actualizar».` : fallo });
        await marcarPartesConError(id, suyas, fallo).catch(() => null);
        continue;
      }
      for (const p of suyas) {
        ponerPaso(p, { estado: "procesando", detalle: "Guardando en el sistema…" });
        ponerAvance(`Guardando ${PARTES.find((x) => x.clave === p)?.etiqueta.toLowerCase()}…`);
        const res = await procesarParte(id, p).catch(() => ({ error: "No se pudo guardar (tardó demasiado o se cortó).", resumen: undefined, avisos: undefined }));
        ponerPaso(p, res.error ? { estado: "error", detalle: res.error } : { estado: "listo", detalle: res.resumen ?? "Listo" });
      }
    }
    const fin = await terminarActualizacion(id, detener.current).catch(() => ({ estado: undefined }));
    setCorriendo((c) => (c ? { ...c, avance: "", esperandoSesion: null, terminado: fin.estado ?? "con_fallos" } : c));
    arrancando.current = false;
    if (automatica) return finAutomatica(new Date(Date.now() + AUTO_DROPI.cadaHoras * 3_600_000).toISOString());
    router.refresh();
  }

  /** La automática terminó o no tocaba: la extensión cierra esta pestaña y vuelve a intentar a la hora `proxima`. */
  async function finAutomatica(proxima: string | null) {
    if (!automatica) return;
    await pedirExtension({ tipo: "auto-fin", proxima }).catch(() => null);
  }

  /** Espera a que el lector termine en la pestaña del sitio, mostrando lo que va leyendo. Devuelve el error o null. */
  async function esperarLector(lector: ClaveLector): Promise<string | null> {
    let perdido = 0;
    // Lo último que dijo la extensión cuando no pudo leer el avance (18 nov 2026: antes se tragaba y salía siempre «se perdió la pestaña de Dropi»,
    // también con Drop): si dice por qué, eso es lo que se muestra.
    let motivo: string | null = null;
    const nombre = plataformaDeSitio(sitioDe(lector));
    for (;;) {
      await esperar(3000);
      if (detener.current) return "Detenida.";
      const a = await pedirExtension<AvanceLector | null>({ tipo: "avance", lector }).catch((e: unknown) => {
        motivo = e instanceof Error ? e.message : null;
        return null;
      });
      // Sin respuesta de la pestaña durante un minuto (se cerró o se recargó): se corta en vez de esperar para siempre.
      perdido = a ? 0 : perdido + 1;
      if (perdido >= 20) return motivo && !/no respondió/.test(motivo) ? motivo : `Se perdió la pestaña de ${nombre} mientras se leía (se cerró o se recargó): vuelve a pulsar «Actualizar» y deja esa pestaña abierta.`;
      if (a) ponerAvance(textoAvance(lector, a));
      if (a?.fin) return a.error ?? null;
    }
  }

  // Al abrir la página con una actualización todavía en curso (se recargó a medias), se retoma: barra, lo que hace y lo que falta.
  // Solo la que empezó quien mira (23 dic 2026): Hernán abrió la página mientras corría la de Solmaira, su Chrome la retomó y las dos se
  // pisaron (subidas con error 400 y «Esa actualización ya terminó»). La de otra persona sigue en su Chrome.
  useEffect(() => {
    // La automática nunca retoma: la que está a medias puede ser de otro Chrome.
    if (automatica || extension !== "lista" || retomada.current || arrancando.current) return;
    const c = corridas.find((x) => x.propia && x.estado === "corriendo" && Date.now() - new Date(x.inicio).getTime() < VIGENCIA_MS);
    if (!c) return;
    retomada.current = true;
    arrancando.current = true;
    detener.current = false;
    const hechas = c.pedidas.filter((p) => c.partes[p]?.estado === "listo" || c.partes[p]?.estado === "error");
    const pasos = Object.fromEntries(
      c.pedidas.map((p): [ClaveParte, Paso] => {
        const x = c.partes[p];
        if (x?.estado === "listo") return [p, { estado: "listo", detalle: x.resumen ?? "Listo" }];
        if (x?.estado === "error") return [p, { estado: "error", detalle: x.error ?? "No se pudo" }];
        return [p, { estado: "espera", detalle: "En espera" }];
      }),
    );
    void Promise.resolve().then(() => {
      setCorriendo({ id: c.id, pedidas: c.pedidas, pasos, avance: `Retomando la actualización de las ${hora(c.inicio)}…`, esperandoSesion: null, terminado: null });
      void correr(c.id, c.pedidas, {}, hechas, true);
    });
    // `correr` usa el estado más reciente por sus propios setters; solo importa que la extensión ya respondió.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extension, corridas]);

  // Desde «Datos»: arranca sola la cuenta elegida, una vez, si no hay otra actualización en marcha (si es propia, se retoma esa; si es de
  // otra persona, se avisa y no se toca).
  const iniciada = useRef(false);
  useEffect(() => {
    if (!iniciar?.length || iniciada.current || extension !== "lista") return;
    iniciada.current = true;
    const otra = corridas.find((x) => x.estado === "corriendo" && Date.now() - new Date(x.inicio).getTime() < VIGENCIA_MS);
    if (arrancando.current || otra) {
      if (automatica) void finAutomatica(new Date(Date.now() + 30 * 60_000).toISOString());
      else if (otra && !otra.propia) setError(`${otra.quien} está actualizando desde las ${hora(otra.inicio)}: espera a que termine (sale en el Historial, abajo).`);
      return;
    }
    void Promise.resolve().then(() => actualizar(iniciar));
    // `actualizar` usa el estado más reciente por sus propios setters; solo importa que la extensión ya respondió.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extension, iniciar]);

  // Mientras corre, cerrar o recargar la página la interrumpe: el navegador pregunta antes.
  const enMarcha = !!corriendo && !corriendo.terminado;
  useEffect(() => {
    alCambiarEnMarcha?.(enMarcha || empezando);
  }, [enMarcha, empezando, alCambiarEnMarcha]);
  useEffect(() => {
    if (!enMarcha) return;
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [enMarcha]);

  if (!disponible)
    return (
      <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
        Falta correr en Supabase la migración 0154 para usar «Actualizar datos».
      </p>
    );

  const estadoDe = (p: Sitio) => {
    const s = sesiones[p];
    return s ? (s.pestana ? sesionValida(p, s) : "sin_pestana") : null;
  };
  const ocupado = empezando || (!!corriendo && !corriendo.terminado);
  const hechos = corriendo ? corriendo.pedidas.filter((p) => ["listo", "error"].includes(corriendo.pasos[p]?.estado ?? "")).length : 0;

  return (
    <div className="flex flex-col gap-6">
      <AvisoExtensionVieja />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-3xl flex-col gap-1">
          <Link href="/publicaciones-dropi" className="w-fit text-sm text-muted-foreground hover:text-foreground">
            ← Gestión de IDs Dropi
          </Link>
          <h1 className="m-0 text-2xl font-bold">{ocupado ? "Actualizando datos…" : "Actualizar datos"}</h1>
          <p className="m-0 text-sm text-muted-foreground">
            Trae de Dropi los pedidos, la cartera, los retiros, el stock y las ventas, de un país a la vez; en Costa Rica, también Drop y Dunamixfy (productos, stock y
            pedidos) y Effi (por su API). Solo lee: no crea ni cambia nada en Dropi, Drop, Dunamixfy, Effi ni en tus publicaciones (la primera vez de un país crea sus publicaciones).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {ocupado ? (
            <button type="button" className={botonSecundario} onClick={() => (detener.current = true)}>
              Detener
            </button>
          ) : (
            <>
              <button type="button" className={botonSecundario} aria-expanded={eligiendo} onClick={() => setEligiendo((v) => !v)} disabled={extension !== "lista"}>
                Elegir qué actualizar
              </button>
              {paisesVis.map((p, i) => (
                <button key={p} type="button" className={i === 0 ? botonPrincipal : botonSecundario} onClick={() => void actualizar(LECTORES_PAIS[p])} disabled={extension !== "lista"}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M21 12a9 9 0 1 1-3-6.7" />
                    <path d="M21 3v6h-6" />
                  </svg>
                  Actualizar {CUENTAS[p].nombre}
                </button>
              ))}
            </>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      )}

      {extension === "recargar" && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-warning/40 bg-warning/10 px-5 py-4 text-sm">
          <span>
            <span className="font-semibold">La extensión «Ecomfive · Dropi» se actualizó.</span> Recarga esta página para seguir.
          </span>
          <button type="button" className={botonPrincipal} onClick={() => window.location.reload()}>
            Recargar
          </button>
        </div>
      )}

      {extension === "no_instalada" && (
        <div role="alert" className="flex flex-col gap-2 rounded-2xl border border-warning/40 bg-warning/10 px-5 py-4 text-sm">
          <span className="font-semibold">Falta la extensión «Ecomfive · Dropi» en este Chrome.</span>
          <span>
            Se instala una vez: en Chrome abre <code className="rounded bg-muted px-1">chrome://extensions</code>, activa «Modo de desarrollador», pulsa «Cargar
            descomprimida» y elige la carpeta <code className="rounded bg-muted px-1">extension/ecomfive-dropi</code> del sistema. Después vuelve a cargar esta página.
          </span>
        </div>
      )}

      {eligiendo && !ocupado && (
        <div className="flex flex-col gap-3">
          {paisesVis.map((p) => {
            const suyos = elegidos.filter((l) => LECTORES[l].pais === p);
            return (
              <fieldset key={p} className="m-0 flex flex-wrap items-end gap-4 rounded-2xl border border-border bg-card px-5 py-4">
                <legend className="sr-only">Qué actualizar de {CUENTAS[p].nombre}</legend>
                <span className="flex min-h-11 w-28 items-center text-sm font-semibold">{CUENTAS[p].nombre}</span>
                {GRUPOS.filter((g) => LECTORES[g.lector].pais === p).map((g) => (
                  <label key={g.lector} className="flex min-h-11 items-center gap-3 text-sm">
                    <input
                      type="checkbox"
                      className="h-5 w-5 accent-foreground"
                      checked={elegidos.includes(g.lector)}
                      onChange={(e) => setElegidos((x) => (e.target.checked ? [...x, g.lector] : x.filter((y) => y !== g.lector)))}
                    />
                    <span className="flex flex-col">
                      <span className="font-semibold">{g.etiqueta}</span>
                      <span className="text-xs text-muted-foreground">{g.detalle}</span>
                    </span>
                  </label>
                ))}
                <button type="button" className={botonPrincipal} disabled={!suyos.length} onClick={() => void actualizar(suyos)}>
                  Actualizar lo elegido de {CUENTAS[p].nombre}
                </button>
              </fieldset>
            );
          })}
        </div>
      )}

      {corriendo && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap justify-between gap-2 text-sm text-muted-foreground">
            <span>
              {hechos} de {corriendo.pedidas.length} partes
            </span>
            <span aria-live="polite">{corriendo.terminado ? `Terminó: ${corriendo.terminado === "listo" ? "todo al día" : corriendo.terminado === "detenido" ? "detenida" : "con fallos"}` : corriendo.avance}</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={corriendo.pedidas.length} aria-valuenow={hechos}>
            <div className="h-full rounded-full bg-foreground transition-[width]" style={{ width: `${(hechos / Math.max(1, corriendo.pedidas.length)) * 100}%` }} />
          </div>
        </div>
      )}

      {corriendo?.esperandoSesion && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-warning/50 bg-warning/10 px-5 py-4">
          <div className="flex flex-col gap-1 text-sm">
            <span className="font-semibold">Falta iniciar sesión en {nombreSitio(corriendo.esperandoSesion)}</span>
            <span>
              {corriendo.esperandoSesion === "drop" && sesiones.drop?.hay && sesiones.drop.tipoUsuario === "DROPSHIPPER"
                ? "Te dejamos la pestaña de Drop al frente. Tiene abierta la cuenta de dropshipper: ciérrala (abajo a la izquierda › Cerrar sesión) y entra con la cuenta de proveedor de Costa Rica. La actualización sigue sola."
                : corriendo.esperandoSesion === "drop" || corriendo.esperandoSesion === "duna"
                ? `Te dejamos la pestaña de ${CUENTAS[corriendo.esperandoSesion].nombre} al frente. Entra con la ${CUENTAS[corriendo.esperandoSesion].cuenta} (no la de dropshipper) y la actualización sigue sola.`
                : `Te dejamos la pestaña de ${corriendo.esperandoSesion === "dl" ? "Droplatam" : "Dropi"} al frente. Entra con la ${CUENTAS[corriendo.esperandoSesion].cuenta} (con el código de dos pasos) y la actualización sigue sola.`}
            </span>
          </div>
          <button type="button" className={botonPrincipal} onClick={() => void pedirExtension({ tipo: "mostrar", pais: corriendo.esperandoSesion! }).catch(() => null)}>
            Ir a la pestaña de {CUENTAS[corriendo.esperandoSesion].nombre}
          </button>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {sitiosVis.map((p) => (
          <TarjetaCuenta
            key={p}
            sigla={p === "drop" || p === "duna" ? "CR" : p === "dl" ? "MX" : p.toUpperCase()}
            titulo={p === "drop" || p === "duna" ? `${CUENTAS[p].nombre} · Costa Rica` : p === "dl" ? "Droplatam · México" : CUENTAS[p].nombre}
            detalle={`${CUENTAS[p].origen.replace("https://", "")} · ${CUENTAS[p].cuenta}`}
            cuenta={CUENTAS[p].cuenta}
            estado={estadoDe(p)}
            vence={sesiones[p]?.vence ?? null}
            fallo={fallos[p]}
            historial={
              p !== "drop" && p !== "duna" && p !== "dl" && PRIMERA_LECTURA_DESDE[p] && extension === "lista" && !ocupado
                ? { desde: PRIMERA_LECTURA_DESDE[p]!, alPulsar: () => void actualizar([p === "pa" ? "proveedor" : (`proveedor_${p}` as ClaveLector)], p) }
                : null
            }
            extensionVieja={extension === "lista" && versionAnterior(version, VERSION_PARA[p]) ? { tiene: version ?? "", pide: VERSION_PARA[p] } : null}
            origen={CUENTAS[p].origen}
            alAbrir={
              extension === "lista"
                ? () =>
                    void pedirExtension({ tipo: "mostrar", pais: p }, 10000)
                      .then(() => revisarSesion(p, false))
                      .catch((e) => setFallos((x) => ({ ...x, [p]: e instanceof Error ? e.message : "La extensión no respondió." })))
                : undefined
            }
            alRevisar={extension === "lista" ? () => void revisarSesion(p, false).catch(() => null) : undefined}
            que={
              p === "drop"
                ? "Mis productos (precio y stock) y los pedidos (ventas por día). Effi se lee solo, por su API"
                : p === "duna"
                ? "Los productos (precio y stock) y los pedidos (ventas por día y los dropshippers que venden)"
                : p === "dl"
                ? "Los productos (precio, stock y privatizaciones), pedidos, cartera, retiros y las ventas por dropshipper. La primera vez trae todo el historial"
                : p !== "pa" && PRIMERA_LECTURA_DESDE[p] && !ultima[`pedidos_${p}` as ClaveParte]
                ? `La primera vez trae todo el historial: pedidos y cartera desde el ${new Date(`${PRIMERA_LECTURA_DESDE[p]}T12:00:00`).toLocaleDateString("es-PA", { day: "numeric", month: "long", year: "numeric" })}, retiros, stock y ventas · tarda más`
                : "Pedidos, cartera, retiros, stock y ventas"
            }
          />
        ))}
      </div>

      <section aria-labelledby="que-se-actualiza" className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3">
          <h2 id="que-se-actualiza" className="m-0 text-base font-semibold">
            Qué se actualiza
          </h2>
          {extension === "lista" && <span className="text-xs text-muted-foreground">Extensión «Ecomfive · Dropi» {version} conectada</span>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-sm">
            <thead>
              <tr className="bg-muted/40 text-left text-xs tracking-wide text-muted-foreground uppercase">
                <th scope="col" className="px-5 py-2.5 font-semibold">
                  Parte
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  País
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  Dónde se ve
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  {corriendo ? "Ahora" : "Última vez"}
                </th>
                <th scope="col" className="px-5 py-2.5 font-semibold">
                  Resultado
                </th>
              </tr>
            </thead>
            <tbody>
              {PARTES.map((p) => {
                const paso = corriendo?.pasos[p.clave];
                const u = ultima[p.clave];
                return (
                  <tr key={p.clave} className="border-t border-border">
                    <td className="px-5 py-3 font-semibold">{p.etiqueta}</td>
                    <td className="px-3 py-3">{p.pais.toUpperCase()}</td>
                    <td className="px-3 py-3 text-muted-foreground">
                      <Link href={p.ruta} className="hover:text-foreground hover:underline">
                        {p.donde}
                      </Link>
                    </td>
                    <td className="px-3 py-3 text-muted-foreground">{paso ? <EtiquetaPaso estado={paso.estado} /> : u ? `${fechaHora(u.fecha)}${u.porTarea ? " · tarea" : ""}` : "—"}</td>
                    <td className="px-5 py-3">
                      {paso ? (
                        <span className={paso.estado === "error" ? "text-destructive" : ""}>{paso.detalle}</span>
                      ) : u ? (
                        <span className={u.estado === "error" ? "text-destructive" : ""}>{u.detalle || (u.estado === "listo" ? "Listo" : "Error")}</span>
                      ) : (
                        <span className="text-muted-foreground">Todavía no se actualizó desde aquí</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="historial" className="flex flex-col gap-2 rounded-2xl border border-border bg-card px-5 py-4">
        <h2 id="historial" className="m-0 text-base font-semibold">
          Historial
        </h2>
        {corridas.length === 0 ? (
          <span className="text-sm text-muted-foreground">Todavía no se usó «Actualizar datos».</span>
        ) : (
          <ul className="m-0 flex list-none flex-col divide-y divide-border p-0">
            {corridas.slice(0, 10).map((c) => {
              const listas = c.pedidas.filter((p) => c.partes[p]?.estado === "listo").length;
              const minutos = c.fin ? Math.max(1, Math.round((new Date(c.fin).getTime() - new Date(c.inicio).getTime()) / 60000)) : null;
              return (
                <li key={c.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                  <span>
                    {fechaHora(c.inicio)} · {c.origen === "automatica" ? "automática" : c.quien}
                    {c.pedidas.length < PARTES.length
                      ? ` · ${c.pedidas
                          .map((p) => {
                            const x = PARTES.find((y) => y.clave === p);
                            return x ? `${x.etiqueta.split(" (")[0]} ${x.pais.toUpperCase()}` : p;
                          })
                          .join(", ")}`
                      : ""}
                  </span>
                  <span className={c.estado === "listo" ? "text-success" : c.estado === "corriendo" ? "text-muted-foreground" : "text-warning"}>
                    {c.estado === "corriendo" ? `En curso desde las ${hora(c.inicio)}` : c.estado === "detenido" ? "Detenida" : `${listas} de ${c.pedidas.length} partes`}
                    {minutos ? ` · ${minutos} min` : ""}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function EtiquetaPaso({ estado }: { estado: EstadoPaso }) {
  const t: Record<EstadoPaso, [string, string]> = {
    espera: ["En espera", "text-muted-foreground"],
    leyendo: ["Leyendo en Dropi", "text-foreground"],
    procesando: ["Guardando", "text-foreground"],
    listo: ["Listo", "text-success font-semibold"],
    error: ["No se pudo", "text-destructive font-semibold"],
  };
  return <span className={t[estado][1]}>{t[estado][0]}</span>;
}

function TarjetaCuenta({
  sigla,
  titulo,
  detalle,
  cuenta,
  estado,
  vence,
  que,
  alAbrir,
  alRevisar,
  fallo = null,
  extensionVieja = null,
  origen,
  historial = null,
}: {
  sigla: string;
  titulo: string;
  detalle: string;
  cuenta: string;
  estado: ReturnType<typeof sesionValida> | "sin_pestana" | null;
  vence: string | null;
  que: string;
  alAbrir?: () => void;
  alRevisar?: () => void;
  /** Por qué no se pudo revisar (la extensión no respondió). */
  fallo?: string | null;
  /** La extensión es anterior a la que pide este país. */
  extensionVieja?: { tiene: string; pide: string } | null;
  /** La página de Dropi del país, para abrirla aunque la extensión no responda. */
  origen: string;
  /** «Traer historial»: pedidos y cartera desde la fecha de arranque del país (una vez, o cuando falte algo). */
  historial?: { desde: string; alPulsar: () => void } | null;
}) {
  const chip: Record<string, [string, string]> = {
    ok: ["Sesión activa", "bg-success/10 text-success"],
    sin_sesion: ["Sin sesión", "bg-destructive/10 text-destructive"],
    vencida: ["Sesión vencida", "bg-destructive/10 text-destructive"],
    otra_cuenta: ["Otra cuenta", "bg-warning/10 text-warning"],
    sin_pestana: ["Dropi no está abierto", "bg-muted text-muted-foreground"],
  };
  const sinRespuesta = !!(extensionVieja || fallo) && estado !== "ok";
  const [texto, clase] = sinRespuesta ? ["Sin respuesta", "bg-destructive/10 text-destructive"] : estado ? chip[estado] : ["Revisando…", "bg-muted text-muted-foreground"];
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#FFE9DB] text-sm font-bold text-[#9A3412]">{sigla}</span>
          <div className="flex flex-col">
            <span className="font-semibold">{titulo}</span>
            <span className="text-sm text-muted-foreground">{detalle}</span>
          </div>
        </div>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${clase}`}>
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-current" />
          {texto}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <span>
          {extensionVieja && estado !== "ok"
            ? `Tu extensión «Ecomfive · Dropi» es la ${extensionVieja.tiene} y ${titulo} necesita la ${extensionVieja.pide}: en chrome://extensions pulsa «Recargar» en ella y después recarga esta página.`
            : fallo && estado !== "ok"
              ? `${fallo} Recarga la extensión en chrome://extensions y esta página. Mientras tanto puedes abrir Dropi ${titulo} con el enlace.`
              : estado === "ok" && vence
            ? `Vence ${fechaHora(vence)}.`
            : estado === "otra_cuenta"
              ? `La pestaña tiene otra cuenta: entra con la ${cuenta}.`
              : estado === "sin_pestana"
                ? "Se abre solo al actualizar."
                : estado
                  ? `Inicia sesión con la ${cuenta}.`
                  : ""}
        </span>
        <span className="flex gap-2">
          {alRevisar && (
            <button type="button" className={botonSecundario} onClick={alRevisar}>
              Revisar
            </button>
          )}
          {sinRespuesta ? (
            // Sin respuesta de la extensión, el botón igual abre Dropi del país (en una pestaña nueva) para iniciar sesión.
            <a href={`${origen}/dashboard/home`} target="_blank" rel="noreferrer" className={botonSecundario}>
              Abrir Dropi {titulo}
            </a>
          ) : (
            alAbrir &&
            estado !== "ok" && (
              <button type="button" className={botonSecundario} onClick={alAbrir}>
                Abrir Dropi {titulo}
              </button>
            )
          )}

        </span>
      </div>
      <span className="text-xs text-muted-foreground">{que}</span>
      {historial && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 text-sm">
          <span className="text-muted-foreground">
            Trae todos los pedidos y la cartera desde el {new Date(`${historial.desde}T12:00:00`).toLocaleDateString("es-PA", { day: "numeric", month: "long", year: "numeric" })}, sin repetir lo que ya está. Tarda más que la de todos los días.
          </span>
          <button type="button" className={botonSecundario} onClick={historial.alPulsar}>
            Traer historial completo
          </button>
        </div>
      )}
    </div>
  );
}
