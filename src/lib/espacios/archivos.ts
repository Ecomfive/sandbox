// Los archivos (Supabase Storage) no pasan por las reglas de la base: aquí se separa quién puede abrir, subir o borrar cada uno. `workspace_archivos` (migración 1208)
// dice de quién es cada ruta; lo que no está anotado es del Espacio 1 (todo lo de antes). Las rutas no cambian de forma, así los enlaces guardados siguen valiendo.
// Un archivo de otro espacio contesta igual que uno que no existe.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { ESPACIO_1_ID } from "@/lib/espacios/constantes";

/** Los avatares son de la persona (una sola cuenta en todos los espacios), no de un espacio. */
const BUCKETS_COMUNES: ReadonlySet<string> = new Set(["avatars"]);
const NO_EXISTE = { data: null, error: { name: "StorageApiError", message: "Object not found", status: 404, statusCode: "404" } };
const POR_CONSULTA = 200;

export interface RegistroArchivos {
  /** De quién es cada una de estas rutas (solo las anotadas). */
  duenos(bucket: string, rutas: string[]): Promise<Map<string, string>>;
  /** Las rutas anotadas debajo de una carpeta. */
  enCarpeta(bucket: string, carpeta: string): Promise<Map<string, string>>;
  /** Anota rutas como de este espacio. Falla si alguna ya es de otro. */
  anotar(bucket: string, rutas: string[], espacio: string): Promise<boolean>;
  olvidar(bucket: string, rutas: string[], espacio: string): Promise<void>;
}

/** El registro en la base. `global` = cliente de servicio sin espacio (tiene que ver de quién es cada ruta, también si es de otro). */
export function registroEnBase(global: () => any): RegistroArchivos {
  const exigir = (error: unknown) => {
    if (error) throw new Error("No se pudo comprobar de qué espacio es el archivo.");
  };
  return {
    async duenos(bucket, rutas) {
      const m = new Map<string, string>();
      for (let i = 0; i < rutas.length; i += POR_CONSULTA) {
        const { data, error } = await global().from("workspace_archivos").select("ruta, workspace_id").eq("bucket", bucket).in("ruta", rutas.slice(i, i + POR_CONSULTA));
        exigir(error);
        for (const f of data ?? []) m.set(f.ruta, f.workspace_id);
      }
      return m;
    },
    async enCarpeta(bucket, carpeta) {
      const m = new Map<string, string>();
      const desde = carpeta ? `${carpeta}/` : "";
      for (let i = 0; ; i += 1000) {
        let c = global().from("workspace_archivos").select("ruta, workspace_id").eq("bucket", bucket).order("ruta").range(i, i + 999);
        // «0» es la letra que sigue a «/»: todo lo que empieza por la carpeta, sin comodines que escapar.
        if (desde) c = c.gte("ruta", desde).lt("ruta", `${carpeta}0`);
        const { data, error } = await c;
        exigir(error);
        for (const f of data ?? []) m.set(f.ruta, f.workspace_id);
        if ((data ?? []).length < 1000) return m;
      }
    },
    async anotar(bucket, rutas, espacio) {
      const { error } = await global().from("workspace_archivos").upsert(rutas.map((ruta) => ({ bucket, ruta, workspace_id: espacio })), { onConflict: "bucket,ruta", ignoreDuplicates: true });
      exigir(error);
      const d = await this.duenos(bucket, rutas);
      return rutas.every((r) => d.get(r) === espacio);
    },
    async olvidar(bucket, rutas, espacio) {
      await global().from("workspace_archivos").delete().eq("bucket", bucket).eq("workspace_id", espacio).in("ruta", rutas);
    },
  };
}

/** La misma ruta escrita de otra forma («a//b», «/a/b», «a/./b») no puede pasar por otra: solo se aceptan las formas simples. */
const limpia = (ruta: unknown): string | null => {
  if (typeof ruta !== "string") return null;
  const r = ruta.replace(/^\/+|\/+$/g, "");
  return r && !r.split("/").some((p) => p === "" || p === "." || p === "..") ? r : null;
};

/** El `storage.from(bucket)` de siempre, pero que solo deja tocar los archivos del espacio de la petición. */
export function bucketDelEspacio(real: any, bucket: string, resolver: () => Promise<string | null>, registro: RegistroArchivos): any {
  if (BUCKETS_COMUNES.has(bucket)) return real;

  const espacio = async () => {
    const e = await resolver();
    if (!e) throw new Error("Archivo sin espacio de trabajo.");
    return e;
  };
  const esMia = (dueno: string | undefined, e: string) => (dueno ?? ESPACIO_1_ID) === e;
  const mias = async (rutas: unknown[]): Promise<boolean> => {
    const l = rutas.map(limpia);
    if (l.some((r) => r === null)) return false;
    const e = await espacio();
    const d = await registro.duenos(bucket, l as string[]);
    return (l as string[]).every((r) => esMia(d.get(r), e));
  };
  /** Antes de escribir en una ruta: que sea de este espacio, o que esté libre (y entonces queda anotada). */
  const reservar = async (ruta: unknown): Promise<boolean> => {
    const r = limpia(ruta);
    if (!r) return false;
    const e = await espacio();
    const dueno = (await registro.duenos(bucket, [r])).get(r);
    if (dueno) return dueno === e;
    if (e === ESPACIO_1_ID) return true; // sin anotar = del Espacio 1
    if (!(await registro.anotar(bucket, [r], e))) return false;
    // Una ruta sin anotar que ya tiene archivo es del Espacio 1: no se pisa.
    const { data: existe } = await real.exists(r);
    if (existe !== true) return true;
    await registro.olvidar(bucket, [r], e);
    return false;
  };

  const guardias: Record<string, (...a: any[]) => Promise<any>> = {
    upload: async (ruta, ...x) => ((await reservar(ruta)) ? real.upload(ruta, ...x) : NO_EXISTE),
    update: async (ruta, ...x) => ((await reservar(ruta)) ? real.update(ruta, ...x) : NO_EXISTE),
    createSignedUploadUrl: async (ruta, ...x) => ((await reservar(ruta)) ? real.createSignedUploadUrl(ruta, ...x) : NO_EXISTE),
    uploadToSignedUrl: async (ruta, ...x) => ((await reservar(ruta)) ? real.uploadToSignedUrl(ruta, ...x) : NO_EXISTE),
    download: async (ruta, ...x) => ((await mias([ruta])) ? real.download(ruta, ...x) : NO_EXISTE),
    info: async (ruta, ...x) => ((await mias([ruta])) ? real.info(ruta, ...x) : NO_EXISTE),
    exists: async (ruta, ...x) => ((await mias([ruta])) ? real.exists(ruta, ...x) : { ...NO_EXISTE, data: false }),
    createSignedUrl: async (ruta, ...x) => ((await mias([ruta])) ? real.createSignedUrl(ruta, ...x) : NO_EXISTE),
    createSignedUrls: async (rutas: string[], ...x) => {
      const e = await espacio();
      const d = await registro.duenos(bucket, rutas.map(limpia).filter((r): r is string => !!r));
      const ok = rutas.filter((r) => { const l = limpia(r); return !!l && esMia(d.get(l), e); });
      const r = ok.length ? await real.createSignedUrls(ok, ...x) : { data: [], error: null };
      if (r.error || ok.length === rutas.length) return r;
      // En el orden pedido, como contesta Supabase; las ajenas, igual que las que no existen.
      const porRuta = new Map<string, any>((r.data ?? []).map((f: any, i: number) => [ok[i], f]));
      return { data: rutas.map((p) => porRuta.get(p) ?? { path: p, signedUrl: null, error: "Either the object does not exist or you do not have access to it" }), error: null };
    },
    remove: async (rutas: string[], ...x) => {
      if (!(await mias(rutas))) return NO_EXISTE;
      const r = await real.remove(rutas, ...x);
      const e = await espacio();
      if (!r.error && e !== ESPACIO_1_ID) await registro.olvidar(bucket, rutas.map(limpia) as string[], e);
      return r;
    },
    move: async (de, a, ...x) => {
      if (!(await mias([de])) || !(await reservar(a))) return NO_EXISTE;
      const r = await real.move(de, a, ...x);
      const e = await espacio();
      if (!r.error && e !== ESPACIO_1_ID) await registro.olvidar(bucket, [limpia(de)!], e);
      return r;
    },
    copy: async (de, a, ...x) => ((await mias([de])) && (await reservar(a)) ? real.copy(de, a, ...x) : NO_EXISTE),
    list: async (carpeta = "", ...x) => {
      const e = await espacio();
      const c = String(carpeta ?? "").replace(/^\/+|\/+$/g, "");
      const r = await real.list(carpeta, ...x);
      if (r.error || !r.data) return r;
      const anotadas = await registro.enCarpeta(bucket, c);
      const total = (nombre: string) => (c ? `${c}/${nombre}` : nombre);
      const deCarpeta = (nombre: string) => [...anotadas].filter(([ruta]) => ruta.startsWith(`${total(nombre)}/`)).map(([, d]) => d);
      const seVe = async (f: any): Promise<boolean> => {
        if (f.id) return esMia(anotadas.get(total(f.name)), e);
        // Una carpeta se ve si tiene algo propio. En el Espacio 1 lo propio puede no estar anotado: si otro espacio también guarda ahí, hay que mirar dentro.
        const d = deCarpeta(f.name);
        if (d.includes(e)) return true;
        if (e !== ESPACIO_1_ID) return false;
        if (d.length === 0) return true;
        const dentro = await guardias.list(total(f.name), { limit: 1000 });
        return !dentro.error && dentro.data.length > 0;
      };
      const ver = await Promise.all(r.data.map(seVe));
      return { ...r, data: r.data.filter((_: any, i: number) => ver[i]) };
    },
  };

  return new Proxy(real, {
    get(destino, prop, receptor) {
      if (typeof prop === "string" && guardias[prop]) return guardias[prop];
      const v = Reflect.get(destino, prop, receptor);
      return typeof v === "function" ? v.bind(destino) : v;
    },
  });
}
