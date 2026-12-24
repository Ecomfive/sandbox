// «Crear en Meta (en pausa)»: el orden en que se arma la campaña de un test. Cada pieza creada se guarda al momento (`meta_lanzamiento`), así que si se acaba el tiempo o
// algo falla, «Continuar» sigue donde iba y no duplica. Primero los videos y los creativos y al final la campaña: si un video falla, en Meta no queda una campaña a medias.
// Todo lo que toca Meta y la base entra por `Puertas`, para probarlo sin red.

import { pedirMeta, pedirTodo } from "@/lib/meta-ads/api";
import { crearEnMeta, type TipoMeta } from "@/lib/meta-ads/crear";
import {
  DESTINO_TEST, datosAnuncio, datosCampana, datosConjunto, datosCreativo, estadoVideo, leerModelo, mismoNombre, nombraTienda, revisarCreada, type ModeloTest,
} from "./crear-meta";
import { conjuntosTest } from "./por-lanzar";

type Obj = Record<string, unknown>;

export interface VideoAvance {
  id: string;
  metaId?: string;
  creativoId?: string;
}

export interface Avance {
  nombre: string;
  texto: string;
  landingUrl: string;
  videos: VideoAvance[];
  modelo?: ModeloTest;
  /** Cuándo se le pidió la campaña a Meta: desde aquí el plan ya no cambia. */
  campanaIntento?: string;
  campanaId?: string;
  terminadoEn?: string;
  error?: string | null;
}

/** Lo que se arma ahora, sobre lo que ya se había avanzado. Con la campaña ya pedida manda el plan guardado; antes, el de ahora (y se aprovechan los videos ya subidos). */
export function combinarPlan(previo: Avance | null, nuevo: Avance): Avance {
  if (previo?.campanaIntento) return previo;
  const mismoAnuncio = previo?.texto === nuevo.texto && previo?.landingUrl === nuevo.landingUrl;
  return {
    ...nuevo,
    videos: nuevo.videos.map((v, i) => {
      const antes = previo?.videos.find((x) => x.id === v.id);
      // El creativo lleva el texto, la landing y su número (V1, V2…): si algo de eso cambió, se hace otro.
      return { id: v.id, metaId: antes?.metaId, creativoId: mismoAnuncio && previo?.videos[i]?.id === v.id ? antes?.creativoId : undefined };
    }),
  };
}

export interface Puertas {
  leer: (ruta: string, campos: Record<string, string | number>) => Promise<{ datos: Obj; error?: undefined } | { error: string; datos?: undefined }>;
  listar: (ruta: string, campos: Record<string, string | number>) => Promise<{ filas: Obj[]; error: string | null }>;
  crear: (tipo: TipoMeta, datos: Obj) => Promise<{ id: string; error?: undefined } | { error: string; id?: undefined }>;
  /** Una dirección temporal del archivo del video, para que Meta lo baje. */
  urlVideo: (id: string) => Promise<string | null>;
  /** Guarda el avance. Si falla tiene que lanzar: seguir sin guardar duplicaría piezas. */
  guardar: (a: Avance) => Promise<void>;
  esperar: (ms: number) => Promise<void>;
  ahora: () => number;
}

export const puertasDeMeta = (token: string, hasta: number): Pick<Puertas, "leer" | "listar" | "crear" | "esperar" | "ahora"> => ({
  leer: async (ruta, campos) => {
    const r = await pedirMeta(ruta, campos, token, hasta);
    return r.ok ? { datos: r.datos as Obj } : { error: r.error };
  },
  listar: async (ruta, campos) => {
    const r = await pedirTodo(ruta, campos, token, 10, hasta);
    return { filas: r.filas as Obj[], error: r.error ?? (r.incompleta ? "Meta no alcanzó a mandar la lista completa." : null) };
  },
  crear: (tipo, datos) => crearEnMeta(DESTINO_TEST.act, tipo, datos, token),
  esperar: (ms) => new Promise((ok) => setTimeout(ok, ms)),
  ahora: Date.now,
});

class Alto extends Error {}
const exigir = <T extends { error?: string | null }>(r: T, donde: string): T => {
  if (r.error) throw new Alto(`${donde}: ${r.error}`);
  return r;
};

/** Comprueba la cuenta, la página y el píxel por su nombre y copia la configuración de la campaña modelo. */
async function prepararModelo(p: Puertas): Promise<ModeloTest> {
  const cuenta = exigir(await p.leer(`/${DESTINO_TEST.act}`, { fields: "name,currency,account_status" }), "Cuenta").datos!;
  if (!mismoNombre(cuenta.name, DESTINO_TEST.cuenta)) throw new Alto(`La cuenta ${DESTINO_TEST.act} se llama «${String(cuenta.name)}», no «${DESTINO_TEST.cuenta}».`);
  if (cuenta.currency !== "USD") throw new Alto(`La cuenta está en ${String(cuenta.currency)}, no en USD: el presupuesto quedaría mal.`);
  if (Number(cuenta.account_status) !== 1) throw new Alto("La cuenta publicitaria no está activa en Meta.");
  const campanas = exigir(
    await p.listar(`/${DESTINO_TEST.act}/campaigns`, { fields: "id,name,created_time", filtering: JSON.stringify([{ field: "name", operator: "CONTAIN", value: DESTINO_TEST.modelo }]), limit: 50 }),
    "Campaña modelo",
  ).filas;
  const modelo = [...campanas].sort((a, b) => String(b.created_time).localeCompare(String(a.created_time)))[0];
  if (!modelo) throw new Alto(`No se encontró la campaña modelo «${DESTINO_TEST.modelo}…» en la cuenta.`);
  const conjuntos = exigir(await p.listar(`/${String(modelo.id)}/adsets`, { fields: "name,targeting,promoted_object", limit: 50 }), "Campaña modelo").filas;
  const anuncios = exigir(await p.listar(`/${String(modelo.id)}/ads`, { fields: "creative{effective_object_story_id,object_story_spec,instagram_user_id}", limit: 50 }), "Campaña modelo").filas;
  const r = leerModelo(conjuntos, anuncios);
  if (!r.modelo) throw new Alto(r.error);
  for (const [que, id] of [["La página", r.modelo.pageId], ["El píxel", r.modelo.pixelId]] as const) {
    const { datos } = exigir(await p.leer(`/${id}`, { fields: "name" }), que);
    if (!nombraTienda(datos!.name)) throw new Alto(`${que} de la campaña modelo es «${String(datos!.name)}», no el de ${DESTINO_TEST.tienda}.`);
  }
  return r.modelo;
}

/** La campaña de este test: la guardada, la que Meta alcanzó a crear sin contestar, o una nueva. */
async function asegurarCampana(a: Avance, p: Puertas): Promise<string> {
  if (a.campanaId) {
    const { datos } = exigir(await p.leer(`/${a.campanaId}`, { fields: "status,effective_status" }), "Campaña");
    if (datos!.status === "PAUSED") return a.campanaId;
    if (datos!.status !== "DELETED" && datos!.status !== "ARCHIVED") throw new Alto("La campaña ya no está en pausa: el sistema no le agrega nada a una campaña encendida. Termínala en Ads Manager.");
    // La borraron en Ads Manager: se hace otra.
    a.campanaId = undefined;
    a.campanaIntento = undefined;
  }
  if (a.campanaIntento) {
    const desde = Date.parse(a.campanaIntento) - 120_000;
    const { filas } = exigir(
      await p.listar(`/${DESTINO_TEST.act}/campaigns`, { fields: "id,name,created_time,status", filtering: JSON.stringify([{ field: "name", operator: "EQUAL", value: a.nombre }]), limit: 50 }),
      "Campaña",
    );
    const hecha = filas.find((c) => c.status === "PAUSED" && Date.parse(String(c.created_time)) >= desde);
    if (hecha) {
      a.campanaId = String(hecha.id);
      await p.guardar(a);
      return a.campanaId;
    }
  }
  a.campanaIntento = new Date(p.ahora()).toISOString();
  await p.guardar(a);
  const r = exigir(await p.crear("campaigns", datosCampana(a.nombre)), "Campaña");
  a.campanaId = r.id!;
  await p.guardar(a);
  return a.campanaId;
}

export type Resultado = { fin: "listo" | "falta" } | { fin: "error"; error: string };

/** Avanza hasta terminar o hasta `hasta` (milisegundos de reloj). «falta»: se acabó el tiempo y hay que volver a llamar. */
export async function armarCampana(a: Avance, p: Puertas, hasta: number): Promise<Resultado> {
  // Deja lugar para la llamada más larga (45 s) y para guardar.
  const sinTiempo = () => p.ahora() > hasta - 50_000;
  try {
    if (!a.modelo) {
      a.modelo = await prepararModelo(p);
      await p.guardar(a);
    }
    for (const [i, v] of a.videos.entries()) {
      if (v.metaId) continue;
      if (sinTiempo()) return { fin: "falta" };
      const url = await p.urlVideo(v.id);
      if (!url) throw new Alto(`Video V${i + 1}: no se encontró su archivo.`);
      v.metaId = exigir(await p.crear("advideos", { file_url: url, name: `${a.nombre} · V${i + 1}`.slice(0, 250) }), `Video V${i + 1}`).id!;
      await p.guardar(a);
    }
    for (const [i, v] of a.videos.entries()) {
      while (!v.creativoId) {
        if (sinTiempo()) return { fin: "falta" };
        const e = estadoVideo(exigir(await p.leer(`/${v.metaId}`, { fields: "status,picture,thumbnails{uri,is_preferred}" }), `Video V${i + 1}`).datos);
        if (!e) {
          await p.esperar(5_000);
          continue;
        }
        if ("error" in e) {
          // Se olvida la subida mala: «Continuar» la vuelve a subir.
          v.metaId = undefined;
          await p.guardar(a);
          throw new Alto(`Video V${i + 1}: ${e.error}`);
        }
        v.creativoId = exigir(await p.crear("adcreatives", datosCreativo({ nombre: `${a.nombre} · V${i + 1}`, videoId: v.metaId!, miniatura: e.listo, texto: a.texto, landingUrl: a.landingUrl }, a.modelo)), `Anuncio V${i + 1}`).id!;
        await p.guardar(a);
      }
    }
    if (sinTiempo()) return { fin: "falta" };
    const campanaId = await asegurarCampana(a, p);

    // Lo que ya hay se le pregunta a Meta (no solo a lo guardado): así una pieza que se creó sin que llegara la respuesta no se repite.
    const leerConjuntos = async () => exigir(await p.listar(`/${campanaId}/adsets`, { fields: "id,name,status", limit: 100 }), "Conjuntos").filas;
    const leerAnuncios = async () => exigir(await p.listar(`/${campanaId}/ads`, { fields: "id,name,adset_id,status", limit: 200 }), "Anuncios").filas;
    const conjuntos = new Map((await leerConjuntos()).map((c) => [String(c.name), String(c.id)]));
    const anuncios = new Set((await leerAnuncios()).map((x) => `${String(x.adset_id)}|${String(x.name)}`));
    for (const c of conjuntosTest()) {
      let id = conjuntos.get(c.nombre);
      if (!id) {
        if (sinTiempo()) return { fin: "falta" };
        id = exigir(await p.crear("adsets", datosConjunto(c, campanaId, a.modelo)), `Conjunto «${c.nombre}»`).id!;
      }
      for (const [i, v] of a.videos.entries()) {
        if (anuncios.has(`${id}|V${i + 1}`)) continue;
        if (sinTiempo()) return { fin: "falta" };
        exigir(await p.crear("ads", datosAnuncio(`V${i + 1}`, id, v.creativoId!)), `Anuncio V${i + 1} de «${c.nombre}»`);
      }
    }
    const { datos } = exigir(await p.leer(`/${campanaId}`, { fields: "status" }), "Revisión");
    const mal = revisarCreada(datos, await leerConjuntos(), await leerAnuncios(), a.videos.length);
    if (mal) throw new Alto(mal);
    a.terminadoEn = new Date(p.ahora()).toISOString();
    a.error = null;
    await p.guardar(a);
    return { fin: "listo" };
  } catch (e) {
    return { fin: "error", error: e instanceof Alto ? e.message : e instanceof Error ? e.message : "No se pudo crear la campaña." };
  }
}
