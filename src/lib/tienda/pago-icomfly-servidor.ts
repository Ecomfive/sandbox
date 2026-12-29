// Cambia el método de pago de un pedido en iComfly (29 dic 2026, pedido de Jhokser): un pedido de pago por adelantado que iComfly tiene como «Contraentrega» hace que su bot le diga al cliente
// que paga al recibir. Solo servidor. Nunca lanza: el pedido y su análisis ya se guardaron y un fallo se deja en el historial del pedido. No toca nada más del pedido (`actualizar_pedido`
// solo cambia los campos que se le pasan).

import type { SupabaseClient } from "@supabase/supabase-js";
import { errorDeIcomfly, idPedidoIcomfly } from "./estado-icomfly";
import { herramientaIcomfly, herramientasIcomfly } from "./icomfly";
import { armarCambioDeMetodo, esContraEntrega, metodoDePagoDe } from "./pago-icomfly";

export type ResultadoMetodoPago = { estado: "cambiado"; antes: string | null; ahora: string } | { estado: "ya_estaba"; metodo: string } | { estado: "omitido"; motivo: string } | { estado: "error"; motivo: string };

const AUTOR = "Sistema";
const SIN_ICOMFLY = /migraci|no está conectad|sin conectar|conector/i;

/**
 * Pone el pedido como pagado por adelantado (`quiere = "adelantado"`) o de cobrar al recibir (`"contra_entrega"`) en iComfly. Solo cambia si hace falta (un pedido que ya está como se quiere
 * se deja) y comprueba después, leyendo el pedido otra vez, que iComfly lo guardó. Deja una línea en el historial del pedido.
 */
export async function cambiarMetodoDePagoEnIcomfly(
  supabase: SupabaseClient,
  d: { ordenId: string; tiendaId: string | null; numero: string | null; quiere: "adelantado" | "contra_entrega"; motivo: string },
): Promise<ResultadoMetodoPago> {
  try {
    if (!d.tiendaId || !d.numero) return { estado: "omitido", motivo: "El pedido no tiene tienda o número." };
    const identificador = d.numero.replace(/^#+/, "");
    const leer = () => herramientaIcomfly(supabase, d.tiendaId!, "detalle_pedido", { identificador });
    const det = await leer();
    if ("error" in det) return SIN_ICOMFLY.test(det.error) ? { estado: "omitido", motivo: "La tienda no tiene iComfly conectado." } : { estado: "error", motivo: det.error.slice(0, 250) };
    const antes = metodoDePagoDe(det.datos);
    // Ya está como se quiere: nada que hacer. Sin saber el método, se intenta igual.
    if (antes && esContraEntrega(antes) === (d.quiere === "contra_entrega")) return { estado: "ya_estaba", metodo: antes };
    const id = idPedidoIcomfly(det.datos);
    if (!id) return { estado: "omitido", motivo: "iComfly no encontró el pedido." };

    const lista = await herramientasIcomfly(supabase, d.tiendaId);
    if ("error" in lista) return { estado: "error", motivo: lista.error.slice(0, 250) };
    const h = lista.herramientas.find((x) => x.name === "actualizar_pedido");
    if (!h) return { estado: "omitido", motivo: "iComfly no tiene «actualizar_pedido» en este conector." };
    const armado = armarCambioDeMetodo(h, { pedidoId: id, quiere: d.quiere });
    if ("error" in armado) return { estado: "error", motivo: armado.error };
    const metodo = String(Object.values(armado.args)[1]);

    const r = await herramientaIcomfly(supabase, d.tiendaId, "actualizar_pedido", armado.args);
    if ("error" in r) return { estado: "error", motivo: r.error.slice(0, 250) };
    const no = errorDeIcomfly(r.datos);
    if (no) return { estado: "error", motivo: no };
    // Se comprueba leyendo otra vez: si iComfly dice «ok» y el método sigue igual, no se da por hecho.
    const despues = await leer();
    const quedo = "error" in despues ? null : metodoDePagoDe(despues.datos);
    if (quedo && esContraEntrega(quedo) !== (d.quiere === "contra_entrega")) return { estado: "error", motivo: `iComfly respondió que sí, pero el pedido sigue como «${quedo}».` };

    await supabase.from("ven_orden_eventos").insert({ orden_id: d.ordenId, tipo: "nota", detalle: `iComfly: método de pago de «${antes ?? "?"}» a «${metodo}» (${d.motivo})`.slice(0, 300), usuario: AUTOR });
    return { estado: "cambiado", antes, ahora: metodo };
  } catch (e) {
    return { estado: "error", motivo: (e instanceof Error ? e.message : "No se pudo cambiar en iComfly.").slice(0, 250) };
  }
}

/** Lo que se deja en el historial del pedido cuando no se pudo (un «omitido» no deja nada: es lo normal en una tienda sin iComfly). */
export async function anotarFalloDeMetodo(supabase: SupabaseClient, ordenId: string, r: ResultadoMetodoPago): Promise<void> {
  if (r.estado !== "error") return;
  await supabase.from("ven_orden_eventos").insert({ orden_id: ordenId, tipo: "nota", detalle: `iComfly: no se pudo cambiar el método de pago: ${r.motivo}`.slice(0, 300), usuario: AUTOR });
}
