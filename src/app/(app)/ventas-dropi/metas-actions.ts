"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { requireModuloEscritura } from "@/lib/auth";
import { NOMBRE_PAIS, PAISES_PROVEEDURIA, leerMeta, nombreMes, type CodigoPais } from "@/lib/desempeno/proveeduria";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { createServiceClient } from "@/lib/supabase/server";

const SIN_MIGRACION = "Falta correr en Supabase la migración 1280 (metas de Proveeduría).";

/** Pone la meta de unidades netas de un país desde un mes (vacía = quita la de ese mes y vuelve a valer la anterior). */
export async function guardarMeta(pais: unknown, mes: unknown, texto: unknown): Promise<{ error?: string }> {
  try {
    const usuario = await requireModuloEscritura("ventas-dropi");
    if (typeof pais !== "string" || !(PAISES_PROVEEDURIA as readonly string[]).includes(pais)) return { error: "País inválido." };
    if (!puedeVerPais(usuario.paisesPermitidos, pais)) return { error: "No tienes acceso a ese país." };
    if (typeof mes !== "string" || !/^20\d\d-(0[1-9]|1[0-2])$/.test(mes)) return { error: "Mes inválido." };
    const meta = leerMeta(texto);
    if ("error" in meta) return meta;
    const supabase = createServiceClient();
    const { data: p } = await supabase.from("paises").select("id").eq("codigo", pais).maybeSingle();
    if (!p) return { error: "País inválido." };
    const fecha = `${mes}-01`;
    const { data: previa, error: e1 } = await supabase.from("desempeno_metas").select("netas").eq("pais_id", p.id).eq("mes", fecha).maybeSingle();
    if (e1) return { error: SIN_MIGRACION };
    const antes = previa ? Number(previa.netas) : null;
    if (antes === meta.netas) return {};
    const { error } =
      meta.netas === null
        ? await supabase.from("desempeno_metas").delete().eq("pais_id", p.id).eq("mes", fecha)
        : await supabase.from("desempeno_metas").upsert({ pais_id: p.id, mes: fecha, netas: meta.netas, actualizado_por: usuario.id, actualizado_en: new Date().toISOString() }, { onConflict: "pais_id,mes" });
    if (error) return { error: "No se pudo guardar la meta." };
    const t = (n: number | null) => (n === null ? "sin meta" : `${n.toLocaleString("es-PA")} unidades`);
    await registrarAuditoria({
      accion: "guardar_meta_proveeduria",
      entidad: "desempeno_metas",
      detalle: `Meta de ${NOMBRE_PAIS[pais as CodigoPais]} desde ${nombreMes(mes)} ${mes.slice(0, 4)}: ${t(meta.netas)}`,
      antes: { meta: t(antes) },
      despues: { meta: t(meta.netas) },
    });
    revalidatePath("/ventas-dropi");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar la meta." };
  }
}
