"use server";

import { revalidatePath } from "next/cache";
import { hoyPanama } from "@/lib/af4/fecha";
import { getUsuarioActual, motivoSinModulo, type UsuarioActual } from "@/lib/auth";
import { registrarAuditoria } from "@/lib/auditoria";
import { getPaisActual } from "@/lib/pais";
import { GESTION_IDS, PLATAFORMAS, plataformaDe, plataformaDisponible, plataformasDePais, type PlataformaId } from "@/lib/plataformas";
import { esUuid } from "@/lib/seguridad/ruta-almacen";
import { createServiceClient } from "@/lib/supabase/server";
import { revisarEspera } from "./por-publicar";

type Resultado = { error?: string };

const esPlataforma = (v: unknown): v is PlataformaId => typeof v === "string" && PLATAFORMAS.some((p) => p.id === v);

/** Quien escribe en la Gestión de IDs de la plataforma, en el país de la barra (que debe tener esa plataforma). */
async function contexto(plataforma: unknown): Promise<{ error: string } | { usuario: UsuarioActual; pais: { id: string; codigo: string; nombre: string }; plataforma: PlataformaId }> {
  if (!esPlataforma(plataforma)) return { error: "Plataforma no válida." };
  const usuario = await getUsuarioActual();
  const motivo = motivoSinModulo(usuario, GESTION_IDS[plataforma].modulo, true);
  if (motivo || !usuario) return { error: motivo ?? "No hay sesión activa." };
  const pais = await getPaisActual(createServiceClient());
  if (!plataformaDisponible(plataforma, pais.codigo)) return { error: `${plataformaDe(plataforma).nombre} no existe en ${pais.nombre}.` };
  return { usuario, pais, plataforma };
}

function refrescar(codigoPais: string) {
  for (const p of plataformasDePais(codigoPais)) revalidatePath(`${GESTION_IDS[p.id].ruta}/por-publicar`);
}

/**
 * Pone un producto «En espera» en «Por publicar» (21 dic 2026, pedido de Alcides): con su motivo y, si se quiere, hasta cuándo; `todas` = en todas
 * las plataformas del país de la barra, si no solo en esta. Si ya estaba en espera ahí, se actualiza el motivo y la fecha.
 */
export async function ponerEnEspera(skuId: string, plataforma: string, entrada: { motivo: string; hasta: string; todas: boolean }): Promise<Resultado> {
  const c = await contexto(plataforma);
  if ("error" in c) return c;
  if (!esUuid(skuId)) return { error: "Producto no válido." };
  const datos = revisarEspera(entrada, hoyPanama());
  if ("error" in datos) return datos;
  const supabase = createServiceClient();
  const { data: producto } = await supabase.from("skus_maestros").select("codigo, nombre").eq("id", skuId).maybeSingle();
  if (!producto) return { error: "El producto ya no existe." };

  const plataformaFila = datos.todas ? null : c.plataforma;
  const quien = c.usuario.nombre || c.usuario.email;
  let consulta = supabase.from("por_publicar_espera").select("id").eq("sku_maestro_id", skuId).eq("pais_id", c.pais.id).is("quitado_en", null);
  consulta = plataformaFila === null ? consulta.is("plataforma", null) : consulta.eq("plataforma", plataformaFila);
  const { data: ya, error: errorLeer } = await consulta.maybeSingle();
  if (errorLeer) return { error: errorLeer.code === "42P01" || errorLeer.code === "PGRST205" ? "Falta correr la migración 1058 en Supabase." : "No se pudo leer la espera." };
  const { error } = ya
    ? await supabase.from("por_publicar_espera").update({ motivo: datos.motivo, hasta: datos.hasta }).eq("id", ya.id)
    : await supabase.from("por_publicar_espera").insert({ sku_maestro_id: skuId, pais_id: c.pais.id, plataforma: plataformaFila, motivo: datos.motivo, hasta: datos.hasta, creado_por: c.usuario.id, creado_por_nombre: quien });
  if (error) return { error: "No se pudo poner en espera." };

  const donde = datos.todas ? "todas las plataformas" : plataformaDe(c.plataforma).nombre;
  await registrarAuditoria({
    accion: "poner_en_espera_por_publicar",
    entidad: "skus_maestros",
    entidadId: skuId,
    detalle: `${producto.codigo}: no se publica por ahora en ${donde} («${datos.motivo}»)${datos.hasta ? ` hasta el ${datos.hasta}` : ""} · ${c.pais.nombre}`,
  });
  refrescar(c.pais.codigo);
  return {};
}

/** Saca un producto de «En espera»: vuelve a salir en «Por publicar». La fila no se borra (queda quién y cuándo). */
export async function quitarEspera(esperaId: string, plataforma: string): Promise<Resultado> {
  const c = await contexto(plataforma);
  if ("error" in c) return c;
  if (!esUuid(esperaId)) return { error: "Espera no válida." };
  const supabase = createServiceClient();
  const { data: fila } = await supabase.from("por_publicar_espera").select("id, sku_maestro_id, pais_id, plataforma, motivo, quitado_en").eq("id", esperaId).maybeSingle();
  if (!fila || fila.pais_id !== c.pais.id) return { error: "Ese producto ya no está en espera." };
  if (fila.plataforma !== null && fila.plataforma !== c.plataforma) return { error: "Esa espera es de otra plataforma." };
  if (fila.quitado_en) return {};
  const { error } = await supabase.from("por_publicar_espera").update({ quitado_en: new Date().toISOString(), quitado_por_nombre: c.usuario.nombre || c.usuario.email }).eq("id", esperaId);
  if (error) return { error: "No se pudo sacar de la espera." };
  const { data: producto } = await supabase.from("skus_maestros").select("codigo").eq("id", fila.sku_maestro_id).maybeSingle();
  const donde = fila.plataforma === null ? "todas las plataformas" : plataformaDe(fila.plataforma as PlataformaId).nombre;
  await registrarAuditoria({
    accion: "quitar_espera_por_publicar",
    entidad: "skus_maestros",
    entidadId: fila.sku_maestro_id as string,
    detalle: `${producto?.codigo ?? "Producto"}: vuelve a «Por publicar» en ${donde} (estaba en espera: «${fila.motivo}») · ${c.pais.nombre}`,
  });
  refrescar(c.pais.codigo);
  return {};
}
