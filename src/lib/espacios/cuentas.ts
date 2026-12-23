// Las cuentas (Supabase Auth) son una por persona en toda la plataforma. Quien administra UN espacio no puede cambiarle la clave, el correo o los dos pasos a alguien que
// también está en otro (entraría con su cuenta a los datos de ese otro espacio), ni saber que existe alguien que no es del suyo.
// La plataforma (`admin_plataforma`) sí puede con las personas de varios espacios. Cada quien, con su propia cuenta, siempre.
/* eslint-disable @typescript-eslint/no-explicit-any */

export const PERSONA_COMPARTIDA = "Esta persona también está en otro espacio: su cuenta la cambia quien administra la plataforma.";
/** Igual para cualquier falla: decir «ese correo ya existe» revelaría que la persona está en otro espacio. */
export const NO_SE_CREO = "No se pudo crear la cuenta. Si la persona ya usa el sistema, quien administra la plataforma la agrega a este espacio.";
const NO_ENCONTRADA = "User not found";

export interface QuienSoy {
  usuarioId: string | null;
  adminPlataforma: boolean;
}
export interface OpcionesCuentas {
  resolver: () => Promise<string | null>;
  quien: () => Promise<QuienSoy>;
  /** Los espacios en los que está cada cuenta (equipo, proveedores y repartidores). Una cuenta que no está en ninguno no aparece. */
  espaciosDe: (ids: string[] | null) => Promise<Map<string, Set<string>>>;
}

/** Los espacios de cada cuenta, leídos de la base. `global` = cliente de servicio sin espacio. */
export function espaciosDeCuentas(global: () => any): OpcionesCuentas["espaciosDe"] {
  return async (ids) => {
    const m = new Map<string, Set<string>>();
    for (const [tabla, columna] of [["workspace_miembros", "perfil_id"], ["proveedor_usuarios", "usuario_id"], ["despacho_repartidores", "usuario_id"]] as const) {
      for (let i = 0; ; i += 1000) {
        let c = global().from(tabla).select(`${columna}, workspace_id`).order(columna).range(i, i + 999);
        if (ids) c = c.in(columna, ids);
        const { data, error } = await c;
        if (error) throw new Error("No se pudo comprobar de qué espacio es la cuenta.");
        for (const f of data ?? []) if (f[columna]) m.set(f[columna], (m.get(f[columna]) ?? new Set()).add(f.workspace_id));
        if ((data ?? []).length < 1000) break;
      }
    }
    return m;
  };
}

/** null = se puede; si no, el mensaje. `escribe`: cambia la cuenta (clave, correo, bloqueo, dos pasos, borrarla). */
export async function negarCuenta(id: string, escribe: boolean, op: OpcionesCuentas): Promise<string | null> {
  const [espacio, yo] = await Promise.all([op.resolver(), op.quien()]);
  if (yo.usuarioId && yo.usuarioId === id) return null;
  if (!espacio) return NO_ENCONTRADA;
  const suyos = (await op.espaciosDe([id])).get(id);
  // Una cuenta recién creada que todavía no está en ningún espacio (se borra si algo falla al crearla).
  if (!suyos || suyos.size === 0) return null;
  if (!suyos.has(espacio)) return NO_ENCONTRADA;
  if (!escribe || suyos.size === 1 || yo.adminPlataforma) return null;
  return PERSONA_COMPARTIDA;
}

const falla = (message: string, data: unknown) => ({ data, error: { name: "AuthApiError", message, status: message === NO_ENCONTRADA ? 404 : 403 } });

/** El `auth.admin` de siempre, con esas reglas. */
export function administradorDelEspacio(real: any, op: OpcionesCuentas): any {
  const con = (escribe: boolean, idDe: (a: any[]) => string, vacio: unknown, f: (...a: any[]) => Promise<any>) => async (...a: any[]) => {
    const no = await negarCuenta(idDe(a), escribe, op);
    return no ? falla(no, vacio) : f(...a);
  };
  const guardias: Record<string, unknown> = {
    createUser: async (...a: any[]) => {
      const r = await real.createUser(...a);
      return r.error ? { ...r, error: { name: "AuthApiError", message: NO_SE_CREO, status: 422 } } : r;
    },
    getUserById: con(false, (a) => a[0], { user: null }, (...a) => real.getUserById(...a)),
    updateUserById: con(true, (a) => a[0], { user: null }, (...a) => real.updateUserById(...a)),
    deleteUser: con(true, (a) => a[0], { user: null }, (...a) => real.deleteUser(...a)),
    listUsers: async (...a: any[]) => {
      const [espacio, r] = await Promise.all([op.resolver(), real.listUsers(...a)]);
      if (r.error || !r.data?.users) return r;
      const de = await op.espaciosDe(null);
      return { ...r, data: { ...r.data, users: espacio ? r.data.users.filter((u: any) => de.get(u.id)?.has(espacio)) : [] } };
    },
    mfa: {
      listFactors: con(false, (a) => a[0]?.userId, null, (...a) => real.mfa.listFactors(...a)),
      deleteFactor: con(true, (a) => a[0]?.userId, null, (...a) => real.mfa.deleteFactor(...a)),
    },
  };
  return new Proxy(real, {
    get(destino, prop, receptor) {
      if (typeof prop === "string" && prop in guardias) return guardias[prop];
      // Lo demás (enlaces, cierres por token…) no se usa: se corta para que nadie lo agregue sin pasar por aquí.
      const v = Reflect.get(destino, prop, receptor);
      return typeof v === "function" ? async () => falla("Esa operación de cuentas no está permitida con espacios.", null) : v;
    },
  });
}
