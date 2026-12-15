"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BarraAvance } from "@/components/ui/barra-avance";
import { Button } from "@/components/ui/button";
import { anilloFoco, fieldClass, labelClass } from "@/components/ui/field";
import { decodificarLectura } from "@/lib/instagram/marcador";
import { diasDesde, ETIQUETA_ORIGEN, TEXTO_VIDEOS_TEST, validarLecturaVideos, type LecturaVideos, type VideoLeido } from "@/lib/testing/banco-videos";
import { crearSeleccion } from "../actions";
import { FavoritoVideos } from "../favorito-videos";
import { cerrarGuardadoVideos, guardarVideoBanco, revisarVideoBanco, videosYaGuardados } from "../videos-actions";

const caja = "rounded-lg border border-border bg-card px-4 py-3 text-sm";
const NUEVO = "__nuevo__";
const clave = (v: VideoLeido) => `${v.origen}:${v.idExterno}`;
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const duracion = (s: number | null) => (s === null ? null : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);

type Fase = { tipo: "inicio" } | { tipo: "sin_lectura" } | { tipo: "error"; texto: string } | { tipo: "lista"; lectura: LecturaVideos };
interface Resultado {
  seleccionId: string;
  guardados: number;
  sinArchivo: { anunciante: string | null; motivo: string }[];
  repetidos: number;
  errores: string[];
  /** La revisión de los guardados con archivo (sin país, precio, oferta ni otra tienda). */
  aptos: number;
  noAptos: number;
  sinRevisar: number;
  avisoRevision: string | null;
}

/**
 * La lectura del favorito: qué videos trae, a qué producto de Selección van (uno que ya está o uno nuevo) y el guardado uno por uno
 * con su avance. El fragmento se borra de la dirección en cuanto se lee, para que recargar no vuelva a guardar lo mismo.
 */
export function GuardarVideos({ productos, hoy, puedeEscribir, pais }: { productos: { id: string; etiqueta: string }[]; hoy: string; puedeEscribir: boolean; pais: string }) {
  const [fase, setFase] = useState<Fase>({ tipo: "inicio" });
  const [producto, setProducto] = useState("");
  const [nombreNuevo, setNombreNuevo] = useState("");
  const [ya, setYa] = useState<Set<string>>(new Set());
  const [quitados, setQuitados] = useState<Set<string>>(new Set());
  const [avance, setAvance] = useState<{ hecho: number; total: number; revisando?: boolean } | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const iniciada = useRef(false);

  useEffect(() => {
    if (iniciada.current) return;
    iniciada.current = true;
    const hash = window.location.hash;
    window.history.replaceState(null, "", window.location.pathname);
    const crudo = /[#&]d=/.test(hash) ? decodificarLectura(hash) : null;
    void Promise.resolve().then(() => {
      if (!crudo) return setFase({ tipo: "sin_lectura" });
      const l = validarLecturaVideos(crudo, hoy);
      setFase("error" in l ? { tipo: "error", texto: l.error } : { tipo: "lista", lectura: l });
    });
  }, [hoy]);

  // Al elegir un producto que ya está, se marcan los videos que ya tiene en su banco.
  useEffect(() => {
    if (!producto || producto === NUEVO) return;
    let vivo = true;
    void videosYaGuardados(producto).then((r) => {
      if (!vivo) return;
      if ("error" in r) setAviso(r.error);
      else setYa(new Set(r.claves));
    });
    return () => {
      vivo = false;
    };
  }, [producto]);

  const lectura = fase.tipo === "lista" ? fase.lectura : null;
  const aGuardar = useMemo(() => (lectura ? lectura.videos.filter((v) => !ya.has(clave(v)) && !quitados.has(clave(v))) : []), [lectura, ya, quitados]);

  if (fase.tipo === "inicio") return null;
  if (fase.tipo === "sin_lectura" || fase.tipo === "error") {
    return (
      <div className="flex flex-col gap-3">
        {fase.tipo === "error" && (
          <p role="alert" className={`${caja} m-0 text-destructive`}>
            {fase.texto}
          </p>
        )}
        <div className={`${caja} flex flex-col gap-2`}>
          <p className="m-0 font-medium">Cómo se llena el banco de videos</p>
          <ol className="m-0 flex list-decimal flex-col gap-1 pl-5 text-muted-foreground">
            <li>Arrastra el favorito «Guardar videos» a la barra de favoritos de Chrome (una sola vez).</li>
            <li>Abre la búsqueda del producto en la Biblioteca de anuncios de Meta o en TikTok y baja hasta que carguen los videos.</li>
            <li>Pulsa el favorito: se abre esta página con los videos para elegir a qué producto van.</li>
          </ol>
          <FavoritoVideos />
        </div>
        <a href="/seleccion-productos" className={`self-start text-sm text-privado underline underline-offset-2 ${anilloFoco}`}>
          Ir a Selección de productos
        </a>
      </div>
    );
  }

  const l = fase.lectura;
  const repetidos = l.videos.filter((v) => ya.has(clave(v))).length;

  async function guardar() {
    setAviso(null);
    let id = producto;
    if (producto === NUEVO) {
      const nombre = nombreNuevo.trim();
      if (!nombre) return setAviso("Escribe el nombre del producto nuevo.");
      const fd = new FormData();
      fd.set("nombre", nombre);
      fd.set("fecha_captacion", hoy);
      if (l.origen === "ads_library") fd.set("url_ad_library", l.url);
      const r = await crearSeleccion(fd).catch(() => ({ error: "No se pudo crear el producto." }) as { error: string; id?: string });
      if (r.error || !r.id) return setAviso(r.error ?? "No se pudo crear el producto.");
      id = r.id;
    }
    if (!id) return setAviso("Elige a qué producto van los videos.");
    const lista = aGuardar;
    const res: Resultado = { seleccionId: id, guardados: 0, sinArchivo: [], repetidos: 0, errores: [], aptos: 0, noAptos: 0, sinRevisar: 0, avisoRevision: null };
    const porRevisar: string[] = [];
    setAvance({ hecho: 0, total: lista.length });
    for (let i = 0; i < lista.length; i++) {
      const v = lista[i];
      const r = await guardarVideoBanco(id, v).catch(() => ({ error: "Se cortó la conexión." }));
      if ("ok" in r) {
        res.guardados++;
        if (r.sinArchivo) res.sinArchivo.push({ anunciante: v.anunciante, motivo: r.sinArchivo });
        else porRevisar.push(r.id);
      } else if ("repetido" in r) res.repetidos++;
      else {
        res.errores.push(r.error);
        // Sin la migración o sin permiso, ninguno va a entrar: no se insiste.
        if (/migración|país/i.test(r.error)) break;
      }
      setAvance({ hecho: i + 1, total: lista.length });
    }
    await cerrarGuardadoVideos(id, { origen: l.origen, guardados: res.guardados, sinArchivo: res.sinArchivo.length, senales: l.senales }).catch(() => null);
    // Después, la IA revisa cada video guardado: los que nombran un país, un precio, una oferta u otra tienda quedan no aptos.
    res.sinRevisar = porRevisar.length;
    setAvance({ hecho: 0, total: porRevisar.length, revisando: true });
    for (let i = 0; i < porRevisar.length; i++) {
      const r = await revisarVideoBanco(porRevisar[i]).catch(() => ({ error: "Se cortó la conexión." }));
      if ("error" in r) {
        res.avisoRevision = r.error;
        if (/migración/i.test(r.error)) break;
      } else {
        res.sinRevisar--;
        if (r.revision === "apto") res.aptos++;
        else res.noAptos++;
      }
      setAvance({ hecho: i + 1, total: porRevisar.length, revisando: true });
    }
    setResultado(res);
  }

  if (resultado) {
    const conArchivo = resultado.guardados - resultado.sinArchivo.length;
    return (
      <div className="flex flex-col gap-3">
        <p role="status" className={`${caja} m-0`}>
          <span className="font-semibold text-privado">{plural(resultado.guardados, "video guardado", "videos guardados")}</span>
          {conArchivo !== resultado.guardados ? ` (${conArchivo} con archivo)` : ""}
          {resultado.repetidos ? ` · ${plural(resultado.repetidos, "ya estaba", "ya estaban")}` : ""}
          {l.senales ? ` · Ads Library: ${plural(l.senales.anunciantes, "anunciante", "anunciantes")}${l.senales.diasMax !== null ? `, el anuncio más viejo lleva ${l.senales.diasMax} días` : ""}` : ""}.
        </p>
        {resultado.aptos + resultado.noAptos + resultado.sinRevisar > 0 && (
          <p className={`${caja} m-0`}>
            Revisión: <span className="font-semibold text-privado">{plural(resultado.aptos, "apto", "aptos")}</span>
            {resultado.noAptos ? <span className="font-semibold text-destructive">{` · ${plural(resultado.noAptos, "no apto", "no aptos")}`}</span> : ""}
            {resultado.sinRevisar ? ` · ${plural(resultado.sinRevisar, "sin revisar", "sin revisar")}` : ""}
            <span className="block text-muted-foreground">
              {resultado.noAptos ? "Los no aptos nombran un país, un precio, una oferta u otra tienda: en la ficha se ve qué dicen y no se pueden elegir para el test. " : ""}
              {resultado.sinRevisar ? `${resultado.avisoRevision ? `${resultado.avisoRevision} ` : ""}Los que quedaron sin revisar se revisan desde la ficha.` : ""}
            </span>
          </p>
        )}
        {resultado.sinArchivo.length > 0 && (
          <div className={caja}>
            <p className="m-0 mb-1 font-medium">Quedó el enlace, sin el archivo:</p>
            <ul className="m-0 flex flex-col gap-0.5 pl-5 text-muted-foreground">
              {resultado.sinArchivo.slice(0, 10).map((s, i) => (
                <li key={i}>
                  {s.anunciante ?? "Sin anunciante"}: {s.motivo}
                </li>
              ))}
            </ul>
          </div>
        )}
        {resultado.errores.length > 0 && (
          <p role="alert" className={`${caja} m-0 text-destructive`}>
            {[...new Set(resultado.errores)].join(" ")}
          </p>
        )}
        <a href={`/seleccion-productos?abrir=${resultado.seleccionId}`} className={`self-start rounded-md bg-privado px-3 py-2 text-sm font-semibold text-white hover:opacity-90 ${anilloFoco}`}>
          Abrir el producto en Selección
        </a>
      </div>
    );
  }

  const guardando = avance !== null;
  return (
    <div className="flex flex-col gap-4">
      <div className={`${caja} flex flex-col gap-1`}>
        <p className="m-0">
          <span className="font-semibold">{ETIQUETA_ORIGEN[l.origen]}</span> · {plural(l.videos.length, "video", "videos")} en esta página
          {repetidos ? ` (${repetidos} ya en el banco de este producto)` : ""}
        </p>
        {l.senales && (
          <p className="m-0 text-muted-foreground">
            {l.senales.resultados ? `~${l.senales.resultados.toLocaleString("es-PA")} resultados · ` : ""}
            {plural(l.senales.anunciantes, "anunciante activo", "anunciantes activos")}
            {l.senales.diasMax !== null ? ` · el anuncio más viejo lleva ${l.senales.diasMax} días` : ""}
          </p>
        )}
        <p className="m-0 text-muted-foreground">Los videos se ven en la ficha del producto una vez guardados; aquí cada uno abre su anuncio o su video original.</p>
      </div>

      {!puedeEscribir ? (
        <p className={`${caja} m-0 text-muted-foreground`}>Tu rol solo puede ver Selección: no puede guardar videos.</p>
      ) : (
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className={labelClass}>Producto de Selección ({pais})</span>
            <select
              className={fieldClass}
              value={producto}
              disabled={guardando}
              onChange={(e) => {
                setProducto(e.target.value);
                setYa(new Set());
                setAviso(null);
              }}
            >
              <option value="">Elige el producto…</option>
              <option value={NUEVO}>+ Nuevo en Selección</option>
              {productos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.etiqueta}
                </option>
              ))}
            </select>
          </label>
          {producto === NUEVO && (
            <label className="flex flex-col gap-1">
              <span className={labelClass}>Nombre del producto nuevo</span>
              <input className={fieldClass} value={nombreNuevo} maxLength={200} disabled={guardando} onChange={(e) => setNombreNuevo(e.target.value)} placeholder="Masajeador de cuello eléctrico" />
            </label>
          )}
        </div>
      )}

      <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-3">
        {l.videos.map((v) => {
          const k = clave(v);
          const enBanco = ya.has(k);
          const fuera = quitados.has(k);
          const dias = diasDesde(v.activoDesde, hoy);
          return (
            <li key={k} className={`flex flex-col overflow-hidden rounded-lg border bg-card text-xs ${enBanco || fuera ? "border-border opacity-50" : "border-privado/40"}`}>
              {/* Facebook no deja reproducir sus videos dentro de otro sitio (Cross-Origin-Resource-Policy):
                  aquí va el enlace al anuncio; el video se ve en la ficha una vez guardado en el banco. */}
              <a href={v.urlOrigen} target="_blank" rel="noopener noreferrer" className={`flex h-24 flex-col items-center justify-center gap-0.5 bg-privado/5 text-privado underline underline-offset-2 hover:bg-privado/10 ${anilloFoco}`}>
                <span className="font-medium">Ver en {ETIQUETA_ORIGEN[v.origen]}</span>
                {v.origen === "ads_library" && <span className="text-[11px] text-muted-foreground no-underline">anuncio {v.idExterno}</span>}
              </a>
              <div className="flex flex-col gap-0.5 px-2 py-1.5">
                <span className="truncate font-semibold">{v.anunciante ?? "Sin anunciante"}</span>
                <span className="text-muted-foreground">
                  {[dias !== null ? `Activo ${plural(dias, "día", "días")}` : null, v.anunciosMismoContenido && v.anunciosMismoContenido > 1 ? `${v.anunciosMismoContenido} anuncios` : null, duracion(v.duracionSeg)].filter(Boolean).join(" · ") || " "}
                </span>
              </div>
              {enBanco ? (
                <span className="border-t border-border px-2 py-1.5 text-center text-muted-foreground">Ya está en el banco</span>
              ) : (
                <button
                  type="button"
                  disabled={guardando}
                  onClick={() => setQuitados((q) => (q.has(k) ? new Set([...q].filter((x) => x !== k)) : new Set([...q, k])))}
                  className={`border-t border-border px-2 py-1.5 font-medium ${fuera ? "text-muted-foreground" : "text-privado"} hover:bg-muted ${anilloFoco}`}
                >
                  {fuera ? "No se guarda · incluir" : "Se guarda · quitar"}
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {aviso && (
        <p role="alert" className={`${caja} m-0 text-destructive`}>
          {aviso}
        </p>
      )}
      {guardando ? (
        <BarraAvance hecho={avance.hecho} total={avance.total} texto={avance.revisando ? `Revisando ${avance.hecho} de ${avance.total}: la IA mira que no nombre un país, un precio, una oferta ni otra tienda` : `Guardando ${avance.hecho} de ${avance.total}: se baja cada video y se sube al banco`} etiqueta={avance.revisando ? "Revisando videos" : "Guardando videos"} unidad="videos" />
      ) : (
        puedeEscribir && (
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" disabled={!producto || aGuardar.length === 0} onClick={() => void guardar()}>
              Guardar {plural(aGuardar.length, "video", "videos")}
            </Button>
            <span className="text-xs text-muted-foreground">Un test necesita {TEXTO_VIDEOS_TEST} videos.</span>
          </div>
        )
      )}
    </div>
  );
}

