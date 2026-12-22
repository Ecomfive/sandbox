import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarAuditoriaLote } from "@/lib/auditoria";
import { ETAPAS_COMPRA_APROBADA, nombreDeFiltro } from "./desde-filtro";

/**
 * Las filas de Filtro de productos enlazadas a estas compras pasan a «Aprobado» cuando la compra se aprueba: al llegar a
 * «04 - En Producción» o a una etapa posterior (22 dic 2026). Mientras solo se cotiza siguen en «Enviado a Cotización». Una
 * fila que ya está Aprobado o Descartado no se toca. Nunca lanza: el cambio de etapa de la compra ya quedó guardado.
 */
export async function aprobarFiltrosDeCompras(supabase: SupabaseClient, etapa: string, compraIds: string[]): Promise<void> {
  if (!ETAPAS_COMPRA_APROBADA.includes(etapa) || compraIds.length === 0) return;
  try {
    const { data } = await supabase
      .from("wms_filtro_productos")
      .update({ estado_registro: "aprobado", actualizado_en: new Date().toISOString() })
      .in("compra_id", compraIds)
      .not("estado_registro", "in", "(aprobado,descartado)")
      .select("id, nombre, skus_maestros(nombre)");
    await registrarAuditoriaLote(
      (data ?? []).map((f) => ({
        accion: "aprobar_filtro_producto",
        entidad: "wms_filtro_productos",
        entidadId: f.id as string,
        detalle: `${nombreDeFiltro(f)}: su compra pasó a producción`,
        despues: { "Estado del Registro": "Aprobado" },
      })),
    );
  } catch {
    // Sin la columna compra_id (migración 1043) o con un fallo puntual: queda el cambio a mano en Filtro.
  }
}
