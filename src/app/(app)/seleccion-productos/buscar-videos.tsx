"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AvisoExtensionVieja } from "@/components/extension/avisos-version";
import { InstalarExtension } from "@/components/extension/instalar-extension";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { pedirExtension } from "@/lib/dropi-actualizar/extension";
import { versionAnterior } from "@/lib/dropi-actualizar/version";
import { validarLecturaVideos, VIDEOS_MAX_TEST, type SenalesAds, type VideoLeido } from "@/lib/testing/banco-videos";
import { limpiarBusqueda, textoDescartes, VERSION_EXTENSION_VIDEOS, type ResumenBusqueda, type TerminosVideos } from "@/lib/testing/buscar-videos";
import { crearBusquedaVideos, detenerBusquedaVideos, estadoBusquedaVideos, prepararBusquedaVideos } from "./buscar-videos-actions";

type Sitio = "meta" | "tiktok" | "etiqueta";
type Respuesta = { n?: number; lectura?: unknown; sesion?: "falta"; verificacion?: boolean };
/** Con esto en la cola ya alcanza para llegar a 10: no hace falta abrir más búsquedas de ese sitio. */
const BASTAN = { meta: 45, tiktok: 40 };
const FIN: Record<string, string> = {
  completa: `Listo: ya hay ${VIDEOS_MAX_TEST} videos aptos.`,
  sin_mas: "Se revisaron todos los videos encontrados.",
  sin_videos: "No se encontraron videos nuevos de este producto.",
  detenida: "La búsqueda se detuvo.",
  vencida: "La búsqueda llevaba un día y se cerró con lo que había.",
};
const PASOS = [
  "Abre la ficha del producto en Selección y pulsa «Buscar 10 videos».",
  "Se abre sola una ventana aparte con las búsquedas de Ads Library y de TikTok: déjala abierta; se cierra al terminar (uno o dos minutos).",
  "Para que también busque en TikTok por palabras, ten tu sesión de TikTok abierta en este Chrome. Sin ella solo mira los hashtags.",
];

/**
 * «Buscar 10 videos» (24 dic 2026, Hernán: que todo se haga desde el sistema). La extensión de este Chrome abre las búsquedas y lee los videos; el
 * servidor los revisa y elige los aptos aunque se cierre la ficha. Aquí se ve cómo va.
 */
export function BuscarVideos({ seleccionId, aptos, puedeEscribir, alCambiarBanco }: { seleccionId: string; aptos: number; puedeEscribir: boolean; alCambiarBanco: () => Promise<void> }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [resumen, setResumen] = useState<ResumenBusqueda | null>(null);
  const [paso, setPaso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [extension, setExtension] = useState<"falta" | "vieja" | null>(null);
  const [palabras, setPalabras] = useState("");
  /** null: lo de la última búsqueda de este producto. */
  const [marcada, setMarcada] = useState<boolean | null>(null);
  const marcaLibre = marcada ?? resumen?.marcaLibre ?? false;
  /** TikTok o Meta pidió una verificación: la pasa la persona y se sigue. */
  const [verificar, setVerificar] = useState<{ sitio: string; seguir: (paso: boolean) => void } | null>(null);
  const guardados = useRef(0);
  const banco = useRef(alCambiarBanco);
  useEffect(() => {
    banco.current = alCambiarBanco;
  });

  const activa = resumen?.estado === "procesando";
  useEffect(() => {
    let vivo = true;
    let reloj: ReturnType<typeof setTimeout> | undefined;
    const mirar = async () => {
      const r = await estadoBusquedaVideos(seleccionId).catch(() => null);
      if (!vivo) return;
      if (r && "resumen" in r) {
        setResumen(r.resumen);
        const n = r.resumen ? r.resumen.cuenta.apto + r.resumen.cuenta.no_apto : 0;
        if (n !== guardados.current) {
          guardados.current = n;
          void banco.current();
        }
        if (r.resumen?.estado !== "procesando") {
          if (activa) router.refresh();
          return;
        }
      }
      reloj = setTimeout(mirar, 7000);
    };
    void mirar();
    return () => {
      vivo = false;
      clearTimeout(reloj);
    };
  }, [seleccionId, activa, router]);

  async function buscar() {
    setError(null);
    setExtension(null);
    setPaso("Comprobando la extensión…");
    let abierta = false;
    try {
      const hola = await pedirExtension<{ version: string }>({ tipo: "hola" }, 2500).catch(() => null);
      if (!hola) return setExtension("falta");
      if (versionAnterior(hola.version, VERSION_EXTENSION_VIDEOS)) return setExtension("vieja");
      setPaso("Leyendo la etiqueta del producto…");
      const p = await prepararBusquedaVideos(seleccionId, marcaLibre);
      if ("error" in p) return setError(p.error);
      const suyas = palabras.split(",").map((x) => limpiarBusqueda(x)).filter((x): x is string => !!x);
      const terminos: TerminosVideos = suyas.length ? { ...p.terminos, meta: suyas.slice(0, 3), tiktok: suyas.slice(0, 2) } : p.terminos;

      const videos = new Map<string, VideoLeido>();
      const avisos: string[] = [];
      let senales: SenalesAds | null = null;
      let sinTiktok = false;
      const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Panama" });
      const deMeta = () => [...videos.values()].filter((v) => v.origen === "ads_library").length;
      const deTiktok = () => videos.size - deMeta();

      /** Una búsqueda. Devuelve cuántos anuncios o videos mostró la página; null si no se pudo leer. */
      const leer = async (sitio: Sitio, q: string, inactivos = false): Promise<number | null> => {
        const nombre = sitio === "meta" ? "Ads Library" : "TikTok";
        setPaso(`Buscando en ${nombre}: «${sitio === "etiqueta" ? `#${q}` : q}» · ${videos.size} videos encontrados`);
        abierta = true;
        const r = await pedirExtension<Respuesta>({ tipo: "buscar-videos", sitio, q, inactivos }, 100_000).catch((e) => {
          avisos.push(`${nombre}: ${e instanceof Error ? e.message : "no respondió"}`);
          return null;
        });
        if (!r) return null;
        if (r.verificacion) {
          const seguir = await new Promise<boolean>((ok) => setVerificar({ sitio: nombre, seguir: ok }));
          setVerificar(null);
          if (seguir) return leer(sitio, q, inactivos);
          avisos.push(`${nombre} pidió una verificación y se siguió sin él.`);
          if (sitio !== "meta") sinTiktok = true;
          return null;
        }
        if (r.sesion) {
          if (sitio === "tiktok") avisos.push("TikTok pide iniciar sesión para buscar: solo se miraron los hashtags.");
          else avisos.push(`${nombre} pide iniciar sesión.`);
          return null;
        }
        const l = validarLecturaVideos(r.lectura, hoy);
        if (!("error" in l)) {
          for (const v of l.videos) if (!videos.has(`${v.origen}:${v.idExterno}`)) videos.set(`${v.origen}:${v.idExterno}`, v);
          if (l.senales && !inactivos && l.senales.anunciantes > (senales?.anunciantes ?? -1)) senales = l.senales;
        }
        return r.n ?? 0;
      };

      // Primero Ads Library, en español. TikTok completa (regla de Hernán).
      let vistosMeta = 0;
      let leidasMeta = 0;
      for (const q of terminos.meta) {
        // Sin exigir la marca se hacen todas: la primera va con la marca y sola llenaría la cola.
        if (!marcaLibre && deMeta() >= BASTAN.meta) break;
        const n = await leer("meta", q);
        if (n !== null) leidasMeta++;
        vistosMeta += n ?? 0;
      }
      if (leidasMeta && !vistosMeta) {
        // Meta limita en silencio (páginas vacías): una búsqueda que siempre trae anuncios dice si es eso o que de verdad no hay.
        const antes = new Set(videos.keys());
        const control = await leer("meta", "colageno");
        for (const k of videos.keys()) if (!antes.has(k)) videos.delete(k);
        senales = null;
        avisos.push(control ? "Ads Library no tiene anuncios en español con esas palabras." : "Ads Library no está mostrando resultados ahora (Meta limita las búsquedas seguidas): vuelve a buscar más tarde.");
      } else if (vistosMeta && deMeta() < VIDEOS_MAX_TEST) await leer("meta", terminos.meta[0], true);
      for (const q of terminos.tiktok) if (!sinTiktok && deTiktok() < BASTAN.tiktok && (await leer("tiktok", q)) === null) break;
      for (const q of terminos.hashtags) if (!sinTiktok && deTiktok() < BASTAN.tiktok) await leer("etiqueta", q);

      setPaso(`Guardando ${videos.size} videos para revisar…`);
      const c = await crearBusquedaVideos(seleccionId, { terminos, videos: [...videos.values()], senales, avisos });
      if ("error" in c) return setError(c.error);
      guardados.current = 0;
      setResumen(c.resumen);
      mostrarToast(c.resumen.porRevisar ? "Ya puedes cerrar esta ficha: el sistema sigue revisando los videos." : "No se encontraron videos nuevos.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo buscar.");
    } finally {
      setPaso(null);
      if (abierta) await pedirExtension({ tipo: "buscar-videos-fin" }, 5000).catch(() => null);
    }
  }

  async function detener() {
    const r = await detenerBusquedaVideos(seleccionId).catch(() => ({ error: "No se pudo detener." }));
    if ("error" in r) mostrarToast(r.error, "destructive");
    else setResumen(r.resumen);
  }

  if (!resumen && !paso && (!puedeEscribir || aptos >= VIDEOS_MAX_TEST)) return null;
  const revisados = resumen ? Object.values(resumen.cuenta).reduce((a, b) => a + b, 0) : 0;
  const descartes = resumen ? textoDescartes(resumen.cuenta) : "";
  const boton = `rounded-md bg-privado px-3 py-1.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60 ${anilloFoco}`;

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-privado/30 bg-privado/5 px-3 py-2.5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2" aria-live="polite">
        <span className="min-w-0">
          {paso ? (
            <b className="text-privado">{paso}</b>
          ) : activa ? (
            <b className="text-privado">
              Revisando videos: {aptos} de {VIDEOS_MAX_TEST} aptos · faltan {resumen.porRevisar} por mirar
            </b>
          ) : resumen ? (
            <span>{FIN[resumen.fin ?? ""] ?? "La búsqueda terminó."}</span>
          ) : (
            <span>El sistema busca en Ads Library y TikTok, revisa cada video y elige los {VIDEOS_MAX_TEST} válidos.</span>
          )}
        </span>
        {puedeEscribir &&
          (activa ? (
            <button type="button" onClick={() => void detener()} className={`text-xs font-semibold text-muted-foreground underline underline-offset-2 ${anilloFoco}`}>
              Detener
            </button>
          ) : (
            <button type="button" disabled={!!paso} onClick={() => void buscar()} className={boton}>
              {paso ? "Buscando…" : resumen ? "Buscar más" : `Buscar ${VIDEOS_MAX_TEST} videos`}
            </button>
          ))}
      </div>

      {verificar && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-md border border-privado/40 bg-card px-3 py-2 text-xs">
          <span>{verificar.sitio} pide una verificación: pásala tú en la ventana que se abrió y vuelve aquí.</span>
          <button type="button" onClick={() => verificar.seguir(true)} className={`font-semibold text-privado underline underline-offset-2 ${anilloFoco}`}>
            Ya la pasé
          </button>
          <button type="button" onClick={() => verificar.seguir(false)} className={`text-muted-foreground underline underline-offset-2 ${anilloFoco}`}>
            Seguir sin {verificar.sitio}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {error}
        </p>
      )}
      {extension === "falta" && (
        <>
          <p role="alert" className="m-0 text-xs text-destructive">
            Falta la extensión «Ecomfive · Dropi» en este Chrome (o hay que recargar la página).
          </p>
          <InstalarExtension abierto pasosCadaVez={PASOS} queHace="buscar los videos de un producto" />
        </>
      )}
      {extension === "vieja" && <AvisoExtensionVieja minima={VERSION_EXTENSION_VIDEOS} />}

      {resumen && !paso && (
        <div className="flex flex-col gap-0.5 text-xs text-muted-foreground">
          <span>
            Encontró {resumen.leidos.ads_library} en Ads Library y {resumen.leidos.tiktok} en TikTok · revisó {revisados}: {resumen.cuenta.apto} {resumen.cuenta.apto === 1 ? "apto" : "aptos"}
            {descartes ? ` · ${descartes}` : ""}
          </span>
          <span>
            Buscó «{resumen.producto}»{resumen.marcaLibre ? " de cualquier marca" : ""} con: {resumen.busquedas.join(", ")}
          </span>
          {resumen.pausa && <span className="font-semibold text-privado">En pausa: {resumen.pausa} Sigue solo en unos minutos.</span>}
          {resumen.avisos.map((a) => (
            <span key={a}>{a}</span>
          ))}
        </div>
      )}
      {puedeEscribir && !activa && !paso && (
        <label className="flex w-fit cursor-pointer items-center gap-2 text-xs">
          <input type="checkbox" checked={marcaLibre} onChange={(e) => setMarcada(e.target.checked)} className="h-4 w-4 accent-privado" />
          <span>
            <b>La marca no importa</b> <span className="text-muted-foreground">· producto genérico: sirve el mismo artículo con otro logo o sin logo</span>
          </span>
        </label>
      )}
      {puedeEscribir && !activa && !paso && (
        <details className="text-xs text-muted-foreground">
          <summary className={`cursor-pointer rounded ${anilloFoco}`}>Buscar con otras palabras</summary>
          <input
            aria-label="Palabras para buscar los videos, separadas por comas"
            value={palabras}
            onChange={(e) => setPalabras(e.target.value)}
            placeholder="Ej: hismile, enjuague hismile (si lo dejas vacío, las elige el sistema)"
            className={`${fieldClassSm} mt-1.5 w-full`}
          />
        </details>
      )}
    </div>
  );
}
