"use server";

import { getUsuarioActual } from "@/lib/auth";
import { esAdministrador } from "@/lib/permisos/acceso";
import { apiZadarma, cuentaZadarma, ErrorZadarma } from "@/lib/llamadas/zadarma";
import { getPaisActual } from "@/lib/pais";
import { createServiceClient } from "@/lib/supabase/server";

// Llamadas (19 dic 2026, pedido de Hernán): la conexión con la central de Zadarma del país. Solo lee: saldo, SIP y extensiones; no llama a nadie.

const MODULOS = ["tienda-pedidos", "tienda-confirmacion", "tienda-logistica"];

export interface EstadoZadarma {
  pais: string;
  conectada: boolean;
  motivo?: string;
  saldo?: number;
  moneda?: string;
  sips?: { id: string; nombre: string; lineas: number }[];
  extensiones?: string[];
  /** La extensión SIP con que se llama en el país y si Zadarma la tiene. */
  sip: string | null;
  sipExiste?: boolean;
  sipEnLinea?: boolean | null;
  /** La hora de la cuenta de Zadarma (con ella se lee su historial). */
  zona?: string | null;
}

export async function probarZadarma(): Promise<EstadoZadarma> {
  const usuario = await getUsuarioActual();
  if (!usuario || !MODULOS.some((m) => usuario.modulos.includes(m))) return { pais: "", conectada: false, motivo: "No tienes acceso a Pedidos de tienda.", sip: null };
  // El saldo y las extensiones son de la empresa, no de una tienda (28 dic 2026).
  if (!esAdministrador(usuario)) return { pais: "", conectada: false, motivo: "La conexión con Zadarma la prueba un administrador.", sip: null };
  const pais = await getPaisActual(createServiceClient());
  const cuenta = await cuentaZadarma(pais.codigo);
  if (!cuenta) return { pais: pais.nombre, conectada: false, motivo: `${pais.nombre} todavía no tiene las claves de Zadarma en Vercel (ZADARMA_${pais.codigo}_KEY y ZADARMA_${pais.codigo}_SECRET).`, sip: null };
  try {
    const saldo = await apiZadarma<{ balance: number; currency: string }>(cuenta, "/v1/info/balance/");
    const [sips, internos, zona] = await Promise.all([
      apiZadarma<{ sips?: { id: string; display_name: string; lines: number }[] }>(cuenta, "/v1/sip/").catch(() => ({ sips: [] })),
      apiZadarma<{ pbx_id?: number; numbers?: (string | number)[] }>(cuenta, "/v1/pbx/internal/").catch(() => ({ pbx_id: undefined, numbers: [] })),
      apiZadarma<{ timezone?: string; datetime?: string }>(cuenta, "/v1/info/timezone/").catch(() => null),
    ]);
    const listaSips = (sips.sips ?? []).map((s) => ({ id: String(s.id), nombre: String(s.display_name ?? ""), lineas: Number(s.lines ?? 0) }));
    const extensiones = (internos.numbers ?? []).map(String);
    const sip = cuenta.sip;
    const sipExiste = sip ? listaSips.some((s) => s.id === sip || s.nombre.includes(sip)) || extensiones.some((e) => e === sip || `${internos.pbx_id}-${e}` === sip) : undefined;
    let sipEnLinea: boolean | null = null;
    if (sip) {
      const ruta = extensiones.includes(sip) ? `/v1/pbx/internal/${encodeURIComponent(sip)}/status/` : `/v1/sip/${encodeURIComponent(sip)}/status/`;
      const st = await apiZadarma<{ is_online?: string | boolean }>(cuenta, ruta).catch(() => null);
      sipEnLinea = st ? st.is_online === true || st.is_online === "true" : null;
    }
    return { pais: pais.nombre, conectada: true, saldo: Number(saldo.balance), moneda: String(saldo.currency ?? ""), sips: listaSips, extensiones, sip, sipExiste, sipEnLinea, zona: zona ? `${zona.timezone ?? ""} (allá son las ${String(zona.datetime ?? "").slice(11, 16)})` : null };
  } catch (e) {
    return { pais: pais.nombre, conectada: false, motivo: e instanceof ErrorZadarma ? e.message : `No se pudo conectar con Zadarma (${e instanceof Error ? e.message : String(e)}).`, sip: cuenta.sip };
  }
}
