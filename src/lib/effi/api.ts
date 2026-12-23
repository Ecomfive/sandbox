/**
 * Cliente de la API de Effi ERP (`https://effi.com.co/api`, 3 nov 2026). Effi es el ERP de la cuenta ECOMFIVE de Costa Rica
 * (ID Effi 55868; la bodega Effi del inventario). La documentación está dentro de la cuenta, en Integraciones › Documentación API.
 *
 * - Entra con `Authorization: Bearer <EFFI_API_KEY>`: la llave del usuario «Sistema MOM» (perfil «Sistema MOM solo consulta»:
 *   solo «Consultar» en Bodega, Artículos, Artículos (Costos y depreciación), Artículos (Stock global), Órdenes de venta, Guías
 *   de transporte y el catálogo y los convenios de dropshipping). La llave vence a los 360 días y se renueva en Effi
 *   (Administración › Usuarios › Ver más detalles › Renovar API Key); vencida, Effi responde 401. Vive solo en el servidor
 *   (variable de Vercel, nunca `NEXT_PUBLIC_`) y no se escribe en ningún registro.
 * - Respuestas `{ ok, data, paginacion: { pagina, por_pagina, total, total_paginas } }`; error `{ ok: false, mensaje }`.
 * - Hasta 100 por página (1000 en los «detalle_…») y 120 peticiones por minuto por llave (429 con `Retry-After`).
 */

import { credenciales } from "@/lib/espacios/credenciales";
import { tarifasDeArticulo } from "./articulos";

export const EFFI_API = "https://effi.com.co/api";

export type PaginacionEffi = { pagina: number; por_pagina: number; total: number; total_paginas: number };

export type RespuestaEffi<T> = { ok: true; data: T[]; paginacion: PaginacionEffi | null } | { ok: false; error: string; status: number };

/** Qué decirle a una persona según lo que respondió Effi (sin repetir nada de la llave). */
export function mensajeErrorEffi(status: number, mensaje?: string | null): string {
  if (status === 401) return "Effi no aceptó la llave: es inválida, venció (dura 360 días) o el usuario «Sistema MOM» está inactivo. Renuévala en Effi › Administración › Usuarios › Ver más detalles.";
  if (status === 403) return "El perfil del usuario de Effi no tiene permiso de consulta para esto. Revísalo en Effi › Administración › Perfiles de usuario.";
  if (status === 429) return "Effi limitó las consultas (120 por minuto). Prueba de nuevo en un minuto.";
  if (status >= 500) return `Effi no respondió bien (error ${status}). Prueba más tarde.`;
  return mensaje?.trim() || `Effi respondió con el error ${status}.`;
}

export async function llaveEffi(): Promise<string | null> {
  const k = (await credenciales()).EFFI_API_KEY?.trim();
  return k ? k : null;
}

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Una página de un recurso (`articulo`, `bodega`, `orden_v`…). Reintenta una vez si Effi pide esperar (429). */
export async function consultarEffi<T = Record<string, unknown>>(
  recurso: string,
  params: Record<string, string | number> = {},
): Promise<RespuestaEffi<T>> {
  const llave = await llaveEffi();
  if (!llave) return { ok: false, status: 0, error: "Falta la llave de Effi (variable EFFI_API_KEY en Vercel)." };
  const url = new URL(`${EFFI_API}/${recurso}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));

  for (let intento = 0; intento < 2; intento++) {
    let res: Response;
    try {
      res = await fetch(url, { headers: { Authorization: `Bearer ${llave}`, Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(20_000) });
    } catch {
      return { ok: false, status: 0, error: "No se pudo llegar a Effi (sin respuesta o tardó más de 20 s)." };
    }
    if (res.status === 429 && intento === 0) {
      const segundos = Math.min(Number(res.headers.get("retry-after")) || 5, 30);
      await espera(segundos * 1000);
      continue;
    }
    const crudo = await res.text().catch(() => "");
    let cuerpo: { ok?: boolean; data?: T[]; paginacion?: PaginacionEffi; mensaje?: string } | null = null;
    try {
      cuerpo = JSON.parse(crudo);
    } catch {
      cuerpo = null;
    }
    if (!res.ok || !cuerpo?.ok) {
      // Una respuesta 200 sin `ok` (2 dic 2026, los reportes de ventas): se dice qué forma trajo para ver si Effi la cambió. Solo los nombres de los
      // campos (los reportes traen datos de clientes); si no es JSON, el comienzo del texto.
      const forma = res.ok && !cuerpo?.mensaje ? (cuerpo && typeof cuerpo === "object" ? ` Trajo los campos: ${Object.keys(cuerpo).slice(0, 15).join(", ") || "ninguno"}.` : ` No trajo JSON: «${crudo.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 120)}».`) : "";
      return { ok: false, status: res.status, error: mensajeErrorEffi(res.status, cuerpo?.mensaje) + forma };
    }
    return { ok: true, data: cuerpo.data ?? [], paginacion: cuerpo.paginacion ?? null };
  }
  return { ok: false, status: 429, error: mensajeErrorEffi(429) };
}

/**
 * Modifica un registro de Effi (`PUT api/<recurso>`, cuerpo JSON con su `id`). Lo usa «Guardar precios en Effi» de Gestión de IDs
 * Effi (9 nov 2026): exige que el perfil del usuario «Sistema MOM» tenga permiso de **modificar** sobre la función (Artículos); sin
 * él Effi responde 403. No se reintenta: un PUT repetido no hace daño, pero se avisa a la persona en vez de insistir.
 */
export async function modificarEffi<T = Record<string, unknown>>(recurso: string, cuerpo: Record<string, unknown>): Promise<{ ok: true; data: T } | { ok: false; error: string; status: number }> {
  const llave = await llaveEffi();
  if (!llave) return { ok: false, status: 0, error: "Falta la llave de Effi (variable EFFI_API_KEY en Vercel)." };
  let res: Response;
  try {
    res = await fetch(`${EFFI_API}/${recurso}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${llave}`, Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(cuerpo),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return { ok: false, status: 0, error: "No se pudo llegar a Effi (sin respuesta o tardó más de 20 s)." };
  }
  const respuesta = (await res.json().catch(() => null)) as { ok?: boolean; data?: T; mensaje?: string } | null;
  if (res.status === 403)
    return { ok: false, status: 403, error: "Effi no deja modificar: el perfil del usuario «Sistema MOM» necesita permiso de Modificar en Artículos (Effi › Administración › Perfiles de usuario)." };
  if (!res.ok || !respuesta?.ok) return { ok: false, status: res.status, error: mensajeErrorEffi(res.status, respuesta?.mensaje) };
  return { ok: true, data: (respuesta.data ?? {}) as T };
}

/** Todas las páginas de un recurso (de 100 en 100, o `porPagina`). */
export async function consultarTodoEffi<T = Record<string, unknown>>(
  recurso: string,
  params: Record<string, string | number> = {},
  porPagina = 100,
): Promise<{ ok: true; data: T[] } | { ok: false; error: string; status: number }> {
  // La primera página dice cuántas hay; las demás se piden de a 8 a la vez (2 dic 2026: las remisiones ahora vienen de 100 en 100 con sus líneas
  // dentro, y una tras otra no entraban en el minuto de la lectura diaria). Effi deja 600 por minuto por llave.
  const primera = await consultarEffi<T>(recurso, { ...params, pagina: 1, por_pagina: porPagina });
  if (!primera.ok) return primera;
  const todo: T[] = [...primera.data];
  const total = primera.paginacion?.total_paginas ?? 1;
  if (!primera.data.length) return { ok: true, data: todo };
  for (let desde = 2; desde <= total; desde += 8) {
    const paginas = Array.from({ length: Math.min(8, total - desde + 1) }, (_, i) => desde + i);
    const tanda = await Promise.all(paginas.map((pagina) => consultarEffi<T>(recurso, { ...params, pagina, por_pagina: porPagina })));
    for (const r of tanda) {
      if (!r.ok) return r;
      todo.push(...r.data);
    }
  }
  return { ok: true, data: todo };
}

export type ResumenConexionEffi = {
  articulos: number;
  bodegas: string[];
  /** El perfil deja ver los costos (función 155) y el stock (156): sin ese permiso Effi no manda esos campos. */
  conCostos: boolean;
  conStock: boolean;
  ejemplo: { id: string; nombre: string } | null;
  /** El texto de las tarifas tal como lo manda Effi, para revisar la lectura de precios. */
  tarifas: string | null;
  /** Las ventas: cuántas filas de remisiones de venta de ayer y hoy ve la llave, o por qué no (falta el permiso de reportes). */
  ventas: { total: number | null; error: string | null };
  /** Para revisar cómo se enlaza una devolución con su remisión (13 nov 2026): los campos de identificación que manda Effi en cada lista (solo ids, nada del cliente). */
  campos?: { lista: string; campos: string[] }[];
};

/** Prueba la llave con dos consultas livianas: un artículo (y el total) y las bodegas. Solo lee. */
export async function probarConexionEffi(): Promise<{ ok: true; resumen: ResumenConexionEffi } | { ok: false; error: string }> {
  const hace30 = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const [articulos, bodegas, ventas, ...listas] = await Promise.all([
    consultarEffi<Record<string, unknown>>("articulo", { pagina: 1, por_pagina: 1 }),
    consultarEffi<Record<string, unknown>>("bodega", { pagina: 1, por_pagina: 100 }),
    // Desde el 2 dic 2026 las líneas vienen dentro de cada remisión y devolución (`lista_detalles`): Effi quitó los servicios «detalle_…».
    consultarEffi<Record<string, unknown>>("remision_v", { desde: new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10), pagina: 1, por_pagina: 1 }),
    consultarEffi<Record<string, unknown>>("remision_v", { desde: hace30, pagina: 1, por_pagina: 1 }),
    consultarEffi<Record<string, unknown>>("devolucion_v", { desde: hace30, pagina: 1, por_pagina: 1 }),
  ]);
  const NOMBRES = ["remision_v", "devolucion_v"];
  // Solo los campos de identificación y fecha, con su valor (números de documento), para ver cómo se enlazan, y cuántas líneas trae.
  const campos = listas.map((l, i) => ({
    lista: NOMBRES[i],
    campos: !l.ok
      ? [`error: ${l.error}`]
      : !l.data[0]
        ? ["sin filas"]
        : [
            ...Object.entries(l.data[0])
              .filter(([k]) => /^(id|id_[a-z_]*v|id_remision[a-z_]*|id_devolucion[a-z_]*|prefijo[a-z_]*|sucursal[a-z_]*|fecha_trans|vigente|nombre_bodega)$/.test(k))
              .map(([k, v]) => `${k}=${String(v ?? "null").slice(0, 20)}`),
            `líneas en lista_detalles=${Array.isArray(l.data[0].lista_detalles) ? l.data[0].lista_detalles.length : typeof l.data[0].lista_detalles}`,
          ],
  }));
  if (!articulos.ok) return { ok: false, error: articulos.error };
  const a = articulos.data[0];
  // Los campos del artículo (2 dic 2026: el stock por bodega y las tarifas llegaron vacíos en los 127 artículos). Solo los nombres; los de
  // stock, precio y bodega con el comienzo de su valor, para ver si Effi los cambió de nombre o de forma.
  if (a)
    campos.unshift({
      lista: "articulo",
      campos: Object.entries(a).map(([k, v]) => (/stock|precio|tarifa|bodega/i.test(k) ? `${k}=${(typeof v === "string" ? v : (JSON.stringify(v) ?? "null")).slice(0, 120)}` : k)),
    });
  return {
    ok: true,
    resumen: {
      articulos: articulos.paginacion?.total ?? articulos.data.length,
      bodegas: bodegas.ok ? bodegas.data.map((b) => String(b.nombre ?? b.descripcion ?? b.id ?? "")).filter(Boolean) : [],
      conCostos: !!a && "p_costo" in a,
      conStock: !!a && "stock_empresa" in a,
      ejemplo: a ? { id: String(a.id ?? ""), nombre: String(a.descripcion ?? "") } : null,
      tarifas: a ? [...tarifasDeArticulo(a)].map(([nombre, monto]) => `${nombre}: ${monto}`).join("; ").slice(0, 300) || null : null,
      ventas: ventas.ok ? { total: ventas.paginacion?.total ?? ventas.data.length, error: null } : { total: null, error: ventas.error },
      campos,
    },
  };
}
