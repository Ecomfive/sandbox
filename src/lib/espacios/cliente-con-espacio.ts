// Capa 2 del aislamiento (servidor): envuelve el cliente de Supabase para que TODA consulta a una tabla con datos propios lleve el espacio de la petición,
// aunque quien la escribió se haya olvidado del filtro. «Todos» significa «todos los de este espacio». No cambia la forma de escribir consultas:
// sigue siendo `supabase.from("tabla").select().eq(...)`. La capa 1 es la base (migración 1208, con la cabecera que pone `peticion-base.ts`): separa también vistas y funciones.
//
// Cómo funciona: `from(tabla)` de una tabla propia devuelve un constructor que solo ANOTA las llamadas (`select`, `eq`, `order`…). Al esperarlo
// (`await`), pregunta el espacio, rehace las mismas llamadas sobre el constructor real y pone el filtro `workspace_id = espacio` justo después de la
// operación (select/update/delete) o el espacio en cada fila (insert/upsert). Si la tabla no es propia, no se toca nada.
/* eslint-disable @typescript-eslint/no-explicit-any */

export type ResolverEspacio = () => Promise<string | null>;

export interface OpcionesEspacio {
  /** ¿La tabla lleva `workspace_id`? */
  esPropia: (tabla: string) => boolean;
  /** El espacio de esta petición, o null si no hay petición (cron, webhook sin espacio). */
  resolver: ResolverEspacio;
  /** Completa el `onConflict` de un upsert con `workspace_id` cuando la llave pasó a ser única por espacio (migración 1207). */
  ajustarOnConflict?: (tabla: string, columnas: string[]) => string[];
  /** De dónde se LEE una tabla en este espacio (las personas, con el rol que tienen en él). Las escrituras van siempre a la tabla. */
  leerDe?: (tabla: string, espacio: string) => string;
  /** Tablas que no se filtran aquí pero sí cambian de sitio al leer (`leerDe`). */
  seLeeAparte?: (tabla: string) => boolean;
  /** Lo que reemplaza a otras partes del cliente (`rpc`, `storage`, `auth`). */
  partes?: Record<string, unknown>;
  /** Sin espacio y en modo estricto, se rechaza en vez de consultar sin filtro. */
  estricto?: boolean;
  /** Para las pruebas: se llama cada vez que se consulta una tabla propia sin espacio (modo no estricto). */
  alSinEspacio?: (tabla: string) => void;
}

const OPERACIONES = new Set(["select", "insert", "update", "delete", "upsert"]);

function conEspacioEnFilas(valores: unknown, espacio: string): unknown {
  const poner = (fila: unknown) => (fila && typeof fila === "object" && !Array.isArray(fila) ? { ...(fila as object), workspace_id: espacio } : fila);
  return Array.isArray(valores) ? valores.map(poner) : poner(valores);
}

function constructorAnotado(real: any, tabla: string, op: OpcionesEspacio) {
  const llamadas: [string, unknown[]][] = [];

  const ejecutar = async () => {
    const espacio = await op.resolver();
    if (!espacio) {
      if (op.estricto) throw new Error(`Consulta a «${tabla}» sin espacio de trabajo.`);
      op.alSinEspacio?.(tabla);
    }
    const lee = llamadas.find(([nombre]) => OPERACIONES.has(nombre))?.[0] === "select";
    let b = real.from(espacio && lee && op.leerDe ? op.leerDe(tabla, espacio) : tabla);
    let operacionHecha = !op.esPropia(tabla);
    for (const [nombre, args] of llamadas) {
      if (espacio && !operacionHecha && OPERACIONES.has(nombre)) {
        operacionHecha = true;
        if (nombre === "insert" || nombre === "upsert") {
          let resto = args.slice(1);
          const opciones = resto[0] as { onConflict?: string } | undefined;
          if (nombre === "upsert" && op.ajustarOnConflict && typeof opciones?.onConflict === "string") {
            const columnas = op.ajustarOnConflict(tabla, opciones.onConflict.split(",").map((c) => c.trim()));
            resto = [{ ...opciones, onConflict: columnas.join(",") }, ...resto.slice(1)];
          }
          b = b[nombre](conEspacioEnFilas(args[0], espacio), ...resto);
        } else {
          b = b[nombre](...args);
          // update y delete NO pueden cambiar el espacio de una fila ni tocar filas de otro espacio; select solo ve el suyo.
          b = b.eq("workspace_id", espacio);
        }
        continue;
      }
      b = b[nombre](...args);
    }
    return b;
  };

  const proxy: any = new Proxy(function () {}, {
    get(_t, prop) {
      if (prop === "then") return (ok: any, no: any) => ejecutar().then(ok, no);
      if (prop === "catch") return (no: any) => (proxy as PromiseLike<unknown>).then(undefined, no);
      if (prop === "finally") return (fn: any) => (proxy as PromiseLike<unknown>).then((v) => (fn?.(), v), (e) => (fn?.(), Promise.reject(e)));
      if (typeof prop === "symbol") return undefined;
      return (...args: unknown[]) => {
        llamadas.push([prop, args]);
        return proxy;
      };
    },
  });
  return proxy;
}

/** Devuelve un cliente igual al de Supabase pero que filtra por espacio las tablas propias. Lo demás (rpc, storage, auth) pasa sin cambios. */
export function conEspacio<T extends object>(cliente: T, op: OpcionesEspacio): T {
  return new Proxy(cliente, {
    get(destino: any, prop) {
      if (prop === "from") return (tabla: string) => (op.esPropia(tabla) || op.seLeeAparte?.(tabla) ? constructorAnotado(destino, tabla, op) : destino.from(tabla));
      if (op.partes && typeof prop === "string" && Object.hasOwn(op.partes, prop)) return op.partes[prop];
      const valor = Reflect.get(destino, prop, destino);
      return typeof valor === "function" ? valor.bind(destino) : valor;
    },
  });
}
