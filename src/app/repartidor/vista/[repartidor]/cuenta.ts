// Vista de demostración del panel del repartidor (4 dic 2026, pedido de Hernán): la ruta real de un delivery, como la ve en su celular, sin guardar
// nada. Solo para administradores con Envíos Delivery (los mismos que crean las cuentas de repartidores). Solo servidor.

import { notFound } from "next/navigation";
import { requireModulo } from "@/lib/auth";
import { couriersDelDelivery, type CuentaRepartidor } from "@/lib/despacho/cuenta-repartidor";
import { rangoDespacho } from "@/lib/despacho/datos";
import { elegibles, etiquetasDe } from "@/lib/despacho/etiquetas";
import { inicioSemana, nombreRepartidor } from "@/lib/despacho/panel-repartidor";
import { esAdministrador } from "@/lib/permisos/acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { listasDelEspacio } from "@/lib/espacios/listas-servidor";

function leer(valor: string): string {
  try {
    return decodeURIComponent(valor).trim();
  } catch {
    return valor.trim();
  }
}

const titulo = (t: string) => t.toLowerCase().replace(/(^|\s)\p{L}/gu, (l) => l.toUpperCase());

/** Exige un administrador y arma una cuenta de repartidor «de mentira» para leer la ruta de ese delivery. No crea ni toca ninguna cuenta. */
export async function cuentaDeVista(params: Promise<{ repartidor: string }>): Promise<CuentaRepartidor> {
  const usuario = await requireModulo("despacho-ciudad");
  if (!esAdministrador(usuario)) notFound();
  const courier = leer((await params).repartidor);
  if (!courier || courier.length > 60) notFound();
  // Con todos sus nombres (Deimibel: sus zonas), como su cuenta real. El cliente del espacio ya filtra por el espacio de quien mira.
  return { id: "vista", usuarioId: "", courier, couriers: await couriersDelDelivery(createServiceClient(), courier, null), nombre: titulo(courier) };
}

export const baseVista = (courier: string) => `/repartidor/vista/${encodeURIComponent(courier)}`;

/** Los repartidores para el selector: los que tienen pedidos esta semana (con cuántos) y, después, los demás de Envíos Delivery. */
export async function repartidoresParaVista(): Promise<{ nombre: string; pedidos: number }[]> {
  const hoy = rangoDespacho(1).hoy;
  const { data } = await createServiceClient()
    .from("mon_despachos")
    .select("courier")
    .eq("clase", "ciudad")
    .is("archivado_en", null)
    .gte("fecha_despacho", inicioSemana(hoy))
    .lte("fecha_despacho", hoy)
    .limit(5000);
  const porClave = new Map<string, { nombre: string; pedidos: number }>();
  for (const f of data ?? []) {
    const nombre = ((f.courier as string | null) ?? "").trim();
    if (!nombre) continue;
    const r = porClave.get(nombreRepartidor(nombre)) ?? { nombre, pedidos: 0 };
    r.pedidos += 1;
    porClave.set(nombreRepartidor(nombre), r);
  }
  for (const o of elegibles(etiquetasDe(await listasDelEspacio()).courier.opciones)) if (!porClave.has(nombreRepartidor(o.nombre))) porClave.set(nombreRepartidor(o.nombre), { nombre: o.nombre, pedidos: 0 });
  return [...porClave.values()].sort((a, b) => b.pedidos - a.pedidos || a.nombre.localeCompare(b.nombre));
}
