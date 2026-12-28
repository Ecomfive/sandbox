import { interpretarTarjeta } from "@/lib/instagram/biblioteca-lectura";

/**
 * Banco de videos de Selección (Testing Lab, 14 dic 2026, prototipo aprobado por Hernán). Lo que no depende del servidor ni del
 * navegador: el favorito «Guardar videos», la lectura que manda y las señales de Ads Library para la probabilidad de winner.
 *
 * El favorito se pulsa con una búsqueda abierta en la Biblioteca de anuncios de Meta o en TikTok: lee los videos de la página y abre
 * `/seleccion-productos/videos` con la lectura en el fragmento (`#d=…`, que nunca viaja por la red hasta que la página la lee), igual
 * que «Leer Biblioteca» de Instagram. Desde esas páginas no se puede llamar a otro sitio (su CSP lo impide), pero sí abrir una pestaña.
 * Nada de la sesión de la persona sale de la página: solo los enlaces de los videos y el texto de cada anuncio. El archivo lo baja
 * después el servidor (los videos de Meta son enlaces firmados; los de TikTok, desde la página del video).
 */

/** Cuántos videos hacen falta para armar un test (prototipo aprobado, 14 dic 2026). */
/** Videos por test (Hernán, 15 dic 2026): de 7 a 10 por producto. Con menos de 7 no se testea; más de 10 no se eligen. */
export const VIDEOS_MIN_TEST = 7;
export const VIDEOS_MAX_TEST = 10;
/** «de 7 a 10», para los textos. */
export const TEXTO_VIDEOS_TEST = `de ${VIDEOS_MIN_TEST} a ${VIDEOS_MAX_TEST}`;
/** Tope de videos por lectura: una página de la Biblioteca muestra ~30 y TikTok algo más al bajar. */
export const MAX_VIDEOS_LECTURA = 60;

/** «propio»: hecho en el Generador de videos (27 dic 2026). No se lee de ningún sitio: lo pone ese módulo al llevar los aprobados a la landing. */
export type OrigenVideo = "ads_library" | "tiktok" | "propio";
/** Los que se leen de fuera. */
export type OrigenBuscado = Exclude<OrigenVideo, "propio">;
export const ETIQUETA_ORIGEN: Record<OrigenVideo, string> = { ads_library: "Ads Library", tiktok: "TikTok", propio: "Hecho aquí" };

const CODIGO = [
  "(function(){",
  "var O=__ORIGEN__,h=location.hostname,d;",
  "try{",
  "if(/(^|\\.)facebook\\.com$/.test(h)&&location.pathname.indexOf('/ads/library')===0){",
  "var H=[].filter.call(document.querySelectorAll('span,div'),function(e){return !e.children.length&&/^(Identificador de la biblioteca|Library ID)/.test(e.textContent)});",
  "if(!H.length){alert('No encontré anuncios en esta página.');return}",
  "var T=[];",
  "for(var i=0;i<H.length&&i<100;i++){",
  "var n=H[i],u=n;",
  "while(n.parentElement){var p=n.parentElement,c=0;for(var j=0;j<H.length;j++){if(p.contains(H[j]))c++}",
  "if(c>1||p.innerText.length>6000||/Ordenar por|Order by/.test(p.innerText))break;u=p;n=p}",
  "var q=[].filter.call(u.querySelectorAll('a[href]'),function(z){return /^https:\\/\\/www\\.facebook\\.com\\/[^\\/?#]+\\/?$/.test(z.href)})[0];",
  "var w=u.querySelector('video'),s=w?(w.currentSrc||w.src||''):'';",
  "T.push({x:(u.innerText||'').slice(0,1500),p:q?q.href.slice(0,300):null,v:/^https:/.test(s)?s.slice(0,2000):null,d:w&&isFinite(w.duration)?Math.round(w.duration):null})",
  "}",
  "var r=(document.body.innerText.match(/~?\\s*[\\d][\\d.,\\s]*\\s+(resultados?|results?)/i)||[''])[0];",
  "d={v:1,o:'meta',u:location.href.slice(0,600),r:r.slice(0,80),t:T}",
  "}else if(/(^|\\.)tiktok\\.com$/.test(h)){",
  "var L=[],V={};",
  "[].forEach.call(document.querySelectorAll('a[href*=\"/video/\"]'),function(a){var m=a.href.match(/^https:\\/\\/www\\.tiktok\\.com\\/@[^\\/?#]+\\/video\\/\\d+/);if(m&&!V[m[0]]){V[m[0]]=1;L.push({l:m[0]})}});",
  "var k=location.href.match(/^https:\\/\\/www\\.tiktok\\.com\\/@[^\\/?#]+\\/video\\/\\d+/);if(k&&!V[k[0]])L.unshift({l:k[0]});",
  "if(!L.length){alert('No encontré videos en esta página de TikTok. Baja un poco para que carguen y vuelve a pulsar.');return}",
  "d={v:1,o:'tiktok',u:location.href.slice(0,600),r:'',t:L.slice(0,100)}",
  "}else{alert('Abre una búsqueda en la Biblioteca de anuncios de Meta o en TikTok y vuelve a pulsar este favorito.');return}",
  "var b=btoa(unescape(encodeURIComponent(JSON.stringify(d)))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');",
  "var url=O+'/seleccion-productos/videos#d='+b;",
  "if(!window.open(url,'_blank'))location.href=url",
  "}catch(e){alert('No se pudieron leer los videos: '+e.message)}",
  "})();",
].join("");

/** El código del favorito para la plataforma en ese origen (`https://…`), sin el prefijo `javascript:`. */
export function codigoFavoritoVideos(origen: string): string {
  const o = new URL(origen);
  if (o.protocol !== "https:" && !(o.protocol === "http:" && (o.hostname === "localhost" || o.hostname === "127.0.0.1"))) throw new Error("El origen del favorito debe ser https.");
  return CODIGO.replace("__ORIGEN__", JSON.stringify(o.origin));
}

/** La dirección del favorito (`javascript:…`), lista para un enlace que se arrastra a la barra de favoritos. */
export function favoritoVideos(origen: string): string {
  return `javascript:${encodeURIComponent(codigoFavoritoVideos(origen))}`;
}

/** Un video leído de la página, listo para guardarlo (lo mismo valida el navegador para mostrarlo y el servidor antes de bajarlo). */
export interface VideoLeido {
  origen: OrigenVideo;
  idExterno: string;
  /** Ads Library: el enlace firmado del archivo. TikTok: null (el servidor lo saca de la página del video). */
  urlArchivo: string | null;
  /** Dónde se ve el anuncio o el video. */
  urlOrigen: string;
  anunciante: string | null;
  /** Ads Library: desde cuándo circula (AAAA-MM-DD). */
  activoDesde: string | null;
  anunciosMismoContenido: number | null;
  duracionSeg: number | null;
  /** El texto del anuncio o del video, para ordenar cuál se revisa primero («Buscar 10 videos»). */
  texto?: string | null;
}

/** Lo que dice la página de Ads Library sobre cuánto se anuncia el producto (todos los anuncios leídos, con o sin video). */
export interface SenalesAds {
  anunciantes: number;
  diasMax: number | null;
  resultados: number | null;
}

export interface LecturaVideos {
  origen: OrigenVideo;
  url: string;
  videos: VideoLeido[];
  senales: SenalesAds | null;
}

const HOST_META = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.fbcdn\.net\//i;
const ENLACE_TIKTOK = /^https:\/\/www\.tiktok\.com\/@([A-Za-z0-9._-]{1,60})\/video\/(\d{8,25})$/;

/** ¿Es un enlace de archivo de video de Meta (su CDN, https)? Solo esos los baja el servidor. */
export const esArchivoMeta = (u: unknown): u is string => typeof u === "string" && u.length <= 2000 && HOST_META.test(u);

/** El enlace de un video de TikTok, limpio, con su autor y su número; null si no es uno. */
export function enlaceTiktok(u: unknown): { url: string; autor: string; id: string } | null {
  if (typeof u !== "string") return null;
  const m = ENLACE_TIKTOK.exec(u.trim());
  return m ? { url: m[0], autor: m[1], id: m[2] } : null;
}

/** La duración que Meta pone en el enlace del archivo (`efg`, un JSON en base64 con `duration_s`), o null. */
export function duracionDeEnlaceMeta(u: string): number | null {
  try {
    const efg = new URL(u).searchParams.get("efg");
    if (!efg) return null;
    const json = typeof atob === "function" ? atob(efg) : Buffer.from(efg, "base64").toString("latin1");
    const d = Number(JSON.parse(json).duration_s);
    return Number.isFinite(d) && d > 0 && d < 36000 ? Math.round(d) : null;
  } catch {
    return null;
  }
}

/** Días enteros entre una fecha AAAA-MM-DD y hoy (AAAA-MM-DD); null sin fecha. */
export function diasDesde(fecha: string | null, hoy: string): number | null {
  if (!fecha || !/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !/^\d{4}-\d{2}-\d{2}$/.test(hoy)) return null;
  const d = Math.round((Date.parse(`${hoy}T00:00:00Z`) - Date.parse(`${fecha}T00:00:00Z`)) / 86_400_000);
  return Number.isFinite(d) ? Math.max(0, d) : null;
}

const textoCorto = (x: unknown): string | null => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, 300) || null : null);

const objeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * La lectura del favorito, validada: los videos que se pueden guardar y, de Ads Library, las señales de toda la página. Todo lo que
 * no tenga la forma esperada se descarta (la dirección puede venir de cualquier página). `hoy` para contar los días.
 */
export function validarLecturaVideos(valor: unknown, hoy: string): LecturaVideos | { error: string } {
  if (!objeto(valor) || valor.v !== 1 || !Array.isArray(valor.t) || typeof valor.u !== "string") return { error: "La lectura no es válida: vuelve a pulsar el favorito." };
  if (valor.o === "meta") {
    const videos: VideoLeido[] = [];
    const paginas = new Set<string>();
    let diasMax: number | null = null;
    const vistos = new Set<string>();
    for (const t of valor.t.slice(0, 100)) {
      if (!objeto(t) || typeof t.x !== "string") continue;
      const a = interpretarTarjeta({ x: t.x.slice(0, 1500), l: null, p: typeof t.p === "string" ? t.p.slice(0, 300) : null });
      if (!a) continue;
      if (a.activo && a.pagina) paginas.add(a.pagina.toLowerCase());
      const dias = diasDesde(a.desde, hoy);
      if (a.activo && dias !== null) diasMax = Math.max(diasMax ?? 0, dias);
      if (!esArchivoMeta(t.v) || vistos.has(a.id) || videos.length >= MAX_VIDEOS_LECTURA) continue;
      vistos.add(a.id);
      const d = typeof t.d === "number" && Number.isFinite(t.d) && t.d > 0 && t.d < 36000 ? Math.round(t.d) : duracionDeEnlaceMeta(t.v);
      videos.push({
        origen: "ads_library",
        idExterno: a.id,
        urlArchivo: t.v,
        urlOrigen: `https://www.facebook.com/ads/library/?id=${a.id}`,
        anunciante: a.pagina ? a.pagina.slice(0, 120) : null,
        activoDesde: a.desde,
        anunciosMismoContenido: a.cantidad,
        duracionSeg: d,
        texto: textoCorto(a.copy),
      });
    }
    const r = typeof valor.r === "string" ? Number((valor.r.match(/([\d][\d.,\s]*)/)?.[1] ?? "").replace(/\D/g, "")) : NaN;
    const resultados = Number.isFinite(r) && r > 0 ? r : null;
    if (videos.length === 0 && paginas.size === 0) return { error: "No se reconoció ningún anuncio en la página. Abre la búsqueda en la Biblioteca y vuelve a pulsar el favorito." };
    return { origen: "ads_library", url: valor.u.slice(0, 600), videos, senales: { anunciantes: paginas.size, diasMax, resultados } };
  }
  if (valor.o === "tiktok") {
    const videos: VideoLeido[] = [];
    const vistos = new Set<string>();
    for (const t of valor.t.slice(0, 100)) {
      const e = objeto(t) ? enlaceTiktok(t.l) : null;
      if (!e || vistos.has(e.id) || videos.length >= MAX_VIDEOS_LECTURA) continue;
      vistos.add(e.id);
      videos.push({ origen: "tiktok", idExterno: e.id, urlArchivo: null, urlOrigen: e.url, anunciante: `@${e.autor}`, activoDesde: null, anunciosMismoContenido: null, duracionSeg: null, texto: textoCorto((t as Record<string, unknown>).x) });
    }
    if (videos.length === 0) return { error: "No se reconoció ningún video de TikTok en la página." };
    return { origen: "tiktok", url: valor.u.slice(0, 600), videos, senales: null };
  }
  return { error: "La lectura no es de Ads Library ni de TikTok." };
}

/** Lo que trae la página de un video de TikTok (de su JSON `__UNIVERSAL_DATA_FOR_REHYDRATION__`); null si no se encuentra. */
export interface VideoTiktok {
  archivos: string[];
  autor: string | null;
  duracionSeg: number | null;
  vistas: number | null;
  publicado: string | null;
}

export function videoDePaginaTiktok(html: string): VideoTiktok | null {
  const m = html.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    const d = JSON.parse(m[1]);
    const it = d?.__DEFAULT_SCOPE__?.["webapp.video-detail"]?.itemInfo?.itemStruct;
    if (!it?.video) return null;
    // Primero playAddr: es el video sin la marca de agua de TikTok (con su @usuario), que haría no apto al video (15 dic 2026).
    const archivos = [it.video.playAddr, it.video.downloadAddr].filter((u): u is string => typeof u === "string" && /^https:\/\//.test(u));
    if (!archivos.length) return null;
    const dur = Number(it.video.duration);
    const vistas = Number(it.stats?.playCount ?? it.statsV2?.playCount);
    const creado = Number(it.createTime);
    return {
      archivos,
      autor: typeof it.author?.uniqueId === "string" ? `@${it.author.uniqueId}` : null,
      duracionSeg: Number.isFinite(dur) && dur > 0 ? Math.round(dur) : null,
      vistas: Number.isFinite(vistas) && vistas >= 0 ? Math.round(vistas) : null,
      publicado: Number.isFinite(creado) && creado > 0 ? new Date(creado * 1000).toISOString().slice(0, 10) : null,
    };
  } catch {
    return null;
  }
}

/** Los servidores de archivos de TikTok desde los que el servidor acepta bajar (nunca otro sitio). */
export function esArchivoTiktok(u: string): boolean {
  try {
    const x = new URL(u);
    return x.protocol === "https:" && /(^|\.)(tiktok\.com|tiktokcdn\.com|tiktokcdn-us\.com|tiktokv\.com|tiktokcdn-eu\.com)$/i.test(x.hostname);
  } catch {
    return false;
  }
}

/**
 * La señal de Ads Library para la probabilidad de winner: muchos anunciantes y un anuncio con semanas activo dicen que se está
 * vendiendo; casi nadie y anuncios nuevos, que no. Todavía no hay tests con estas señales para medir cuánto pesan: es un ajuste
 * prudente (±15 % como mucho por cada una) que se recalibra cuando haya historia. Devuelve el factor y el motivo de cada ajuste.
 */
export function ajusteAdsLibrary(s: { anunciantes: number | null; diasMax: number | null }): { factor: number; motivos: string[] } {
  if (s.anunciantes === null && s.diasMax === null) return { factor: 1, motivos: [] };
  let factor = 1;
  const motivos: string[] = [];
  const a = s.anunciantes ?? 0;
  const d = s.diasMax ?? 0;
  if (a >= 5) {
    factor *= 1.15;
    motivos.push(`Ads Library: ${a} anunciantes lo venden (sube).`);
  }
  if (d >= 30) {
    factor *= 1.15;
    motivos.push(`Ads Library: un anuncio lleva ${d} días activo (sube).`);
  }
  if (a <= 1 && d < 7) {
    factor *= 0.85;
    motivos.push("Ads Library: casi nadie lo anuncia y los anuncios son nuevos (baja).");
  }
  return { factor, motivos };
}

const fechaValida = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(`${v}T00:00:00Z`));
const enteroOpcional = (v: unknown, max: number): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max ? v : null);

/**
 * Un video que el navegador manda a guardar, revisado de nuevo en el servidor (nunca se confía en lo que llega): solo de Meta o de
 * TikTok, con su identificador y enlaces en la forma que arma `validarLecturaVideos`. null si algo no cuadra.
 */
export function validarVideoLeido(v: unknown): VideoLeido | null {
  if (!objeto(v) || typeof v.idExterno !== "string") return null;
  const anunciante = typeof v.anunciante === "string" && v.anunciante.trim() ? v.anunciante.trim().slice(0, 120) : null;
  if (v.origen === "ads_library") {
    if (!/^\d{6,25}$/.test(v.idExterno) || !esArchivoMeta(v.urlArchivo)) return null;
    return {
      origen: "ads_library",
      idExterno: v.idExterno,
      urlArchivo: v.urlArchivo,
      urlOrigen: `https://www.facebook.com/ads/library/?id=${v.idExterno}`,
      anunciante,
      activoDesde: fechaValida(v.activoDesde) ? v.activoDesde : null,
      anunciosMismoContenido: enteroOpcional(v.anunciosMismoContenido, 500),
      duracionSeg: enteroOpcional(v.duracionSeg, 36000),
      texto: textoCorto(v.texto),
    };
  }
  if (v.origen === "tiktok") {
    const e = enlaceTiktok(v.urlOrigen);
    if (!e || e.id !== v.idExterno) return null;
    return { origen: "tiktok", idExterno: e.id, urlArchivo: null, urlOrigen: e.url, anunciante: `@${e.autor}`, activoDesde: null, anunciosMismoContenido: null, duracionSeg: null, texto: textoCorto(v.texto) };
  }
  return null;
}

/** Las señales de Ads Library que manda el navegador, revisadas; null si no tienen la forma esperada. */
export function validarSenales(s: unknown): SenalesAds | null {
  if (!objeto(s)) return null;
  const anunciantes = enteroOpcional(s.anunciantes, 1000);
  if (anunciantes === null) return null;
  return { anunciantes, diasMax: enteroOpcional(s.diasMax, 20000), resultados: enteroOpcional(s.resultados, 10_000_000) };
}
