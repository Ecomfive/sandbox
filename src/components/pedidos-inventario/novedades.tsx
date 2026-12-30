"use client";

import { useState } from "react";
import { deshacerEntregaItemPedido, gestionarNovedadPedido, reabrirNovedadPedido } from "@/app/(app)/despacho-ciudad/pedir-inventario/actions";
import { FichaStock, type SkuFicha } from "@/app/(app)/inventario/ficha-stock";
import { Badge } from "@/components/ui/badge";
import { anilloFoco, fieldClass } from "@/components/ui/field";
import { FechaHora } from "@/components/ui/fecha-hora";
import { MiniaturaFoto } from "@/components/ui/miniatura-foto";
import type { Novedad } from "@/lib/pedidos-inventario/novedades";
import { fechaCorta, numeroPedido, type PedidoInventario } from "@/lib/pedidos-inventario/reglas";
import type { OpcionSkuMaestro } from "@/components/ui/selector-sku-maestro";
import { CapturasGuardadas, CapturasNovedad, useCapturasNovedad } from "./capturas-novedad";
import { BOTON_PEDIDO, useAccion } from "./comun";
import { ConfirmarRecepcion } from "./envio";

const num = (n: number) => n.toLocaleString("es-PA");

/** Lo que llegó distinto a lo pedido o con un comentario de despacho, con lo que inventario hizo con cada cosa. */
export function NovedadesPedidos({
  novedades,
  puedeEscribir,
  fotos,
  fichas,
  capturas = {},
  pedidos = {},
  opciones = [],
  puedeCorregir = false,
}: {
  novedades: Novedad[];
  /** Gestionar la novedad («qué se hizo») es de inventario. */
  puedeEscribir: boolean;
  /** Despacho (29 dic 2026): corrige lo que confirmó o devuelve la recepción si se equivocó. */
  puedeCorregir?: boolean;
  /** Los pedidos de las novedades, por id, para corregir lo que despacho confirmó. */
  pedidos?: Record<string, PedidoInventario>;
  opciones?: OpcionSkuMaestro[];
  fotos: Record<string, string>;
  /** Los enlaces de las capturas de lo que se hizo, por su ruta en el almacén. */
  capturas?: Record<string, string>;
  fichas: Record<string, SkuFicha> | null;
}) {
  const [vista, setVista] = useState<"pendientes" | "gestionadas">("pendientes");
  const [ficha, setFicha] = useState<string | null>(null);
  const pendientes = novedades.filter((n) => !n.gestion);
  const gestionadas = novedades.filter((n) => n.gestion);
  const lista = vista === "pendientes" ? pendientes : gestionadas;
  const chip = (activo: boolean) =>
    `inline-flex min-h-9 items-center rounded-full border px-3.5 text-[13px] font-medium ${anilloFoco} ${activo ? "border-primario bg-primario-suave text-primario" : "border-border bg-card text-foreground-soft hover:bg-muted"}`;

  return (
    <section aria-label="Novedades" className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5">
        <button type="button" aria-pressed={vista === "pendientes"} onClick={() => setVista("pendientes")} className={chip(vista === "pendientes")}>
          Por gestionar ({num(pendientes.length)})
        </button>
        <button type="button" aria-pressed={vista === "gestionadas"} onClick={() => setVista("gestionadas")} className={chip(vista === "gestionadas")}>
          Gestionadas ({num(gestionadas.length)})
        </button>
      </div>
      {lista.length === 0 ? (
        <p className="m-0 rounded-lg border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">
          {vista === "pendientes" ? "No hay novedades por gestionar." : "Todavía no hay novedades gestionadas."}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-card p-0">
          {lista.map((n) => (
            <FilaNovedad key={n.itemId} n={n} foto={fotos[n.skuId] ?? null} fotos={fotos} capturas={capturas} puedeEscribir={puedeEscribir} pedido={puedeCorregir ? (pedidos[n.pedidoId] ?? null) : null} opciones={opciones} abrirFicha={fichas?.[n.skuId] ? () => setFicha(n.skuId) : null} />
          ))}
        </ul>
      )}
      {fichas && (
        // Solo para consultar cómo está repartido el stock: los movimientos se hacen en Inventario.
        <FichaStock
          sku={ficha ? fichas[ficha] : undefined}
          bodegasPropias={[]}
          bodegasExternas={[]}
          ubicaciones={[]}
          puedeEscribir={false}
          puedeComentar={false}
          codigoPais="PA"
          alCerrar={() => setFicha(null)}
          alCambiar={() => undefined}
        />
      )}
    </section>
  );
}

function FilaNovedad({ n, foto, fotos, capturas, puedeEscribir, pedido, opciones, abrirFicha }: { n: Novedad; foto: string | null; fotos: Record<string, string>; capturas: Record<string, string>; puedeEscribir: boolean; pedido: PedidoInventario | null; opciones: OpcionSkuMaestro[]; abrirFicha: (() => void) | null }) {
  const { ocupado, correr } = useAccion();
  const subidas = useCapturasNovedad(n.itemId);
  const [escribiendo, setEscribiendo] = useState(false);
  const [texto, setTexto] = useState("");
  const diferencia = n.llego === null ? null : n.llego - n.pedida;
  return (
    <li className="grid gap-3 px-4 py-3 lg:grid-cols-[7rem_minmax(0,2fr)_11rem_minmax(0,2fr)_minmax(0,2fr)] lg:items-start">
      <p className="m-0 flex flex-col text-sm">
        <span className="font-semibold">{numeroPedido(n.pedido)}</span>
        <span className="text-xs text-muted-foreground">{fechaCorta(n.creadoEn)}</span>
        {n.pedidoPorNombre && <span className="text-xs text-muted-foreground">{n.pedidoPorNombre}</span>}
      </p>
      <div className="flex min-w-0 items-start gap-2">
        <MiniaturaFoto url={foto} nombre={n.producto} />
        <p className="m-0 flex min-w-0 flex-col text-sm">
          {abrirFicha ? (
            <button type="button" onClick={abrirFicha} className={`rounded text-left font-medium text-primario underline-offset-2 hover:underline ${anilloFoco}`}>
              {n.producto}
            </button>
          ) : (
            <span className="font-medium">{n.producto}</span>
          )}
          {n.codigo && <span className="text-xs text-muted-foreground">{n.codigo}</span>}
        </p>
      </div>
      <dl className="m-0 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm lg:flex-col lg:items-start">
        <div className="flex gap-1.5">
          <dt className="text-muted-foreground">Pedida</dt>
          <dd className="m-0 font-semibold tabular-nums">{num(n.pedida)}</dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="text-muted-foreground">Llegó</dt>
          <dd className="m-0 font-semibold tabular-nums">{n.llego === null ? "por confirmar" : num(n.llego)}</dd>
        </div>
        {!!diferencia && (
          <Badge tone="warning">
            {diferencia > 0 ? `${num(diferencia)} de más` : `Faltan ${num(-diferencia)}`}
          </Badge>
        )}
      </dl>
      <div className="flex flex-col gap-1 text-sm">
        <span className="text-xs font-semibold text-muted-foreground lg:sr-only">Despacho dice</span>
        {n.comentarios.length ? (
          n.comentarios.map((c, i) => <span key={i}>{c}</span>)
        ) : (
          <span className="text-muted-foreground">Sin comentario.</span>
        )}
      </div>
      <div className="flex flex-col items-start gap-2 text-sm">
        {pedido && <CorregirDespacho n={n} p={pedido} fotos={fotos} opciones={opciones} />}
        {n.gestion ? (
          <>
            <span>{n.gestion.texto}</span>
            {n.gestion.capturas && <CapturasGuardadas capturas={n.gestion.capturas} urls={capturas} />}
            <span className="text-xs text-muted-foreground">
              {n.gestion.por ? `${n.gestion.por} · ` : ""}
              <FechaHora iso={n.gestion.en} />
            </span>
            {puedeEscribir && (
              <button type="button" disabled={ocupado} onClick={() => correr(() => reabrirNovedadPedido(n.itemId))} className={`${BOTON_PEDIDO.deshacer} min-h-11 lg:min-h-9`}>
                Volver a pendiente
              </button>
            )}
          </>
        ) : !puedeEscribir ? (
          <span className="text-muted-foreground">Por gestionar{pedido ? " por inventario" : ""}.</span>
        ) : escribiendo ? (
          <form
            className="flex w-full flex-col gap-2"
            onPaste={subidas.alPegar}
            onSubmit={(e) => {
              e.preventDefault();
              correr(
                () => gestionarNovedadPedido(n.itemId, texto, subidas.capturas.map(({ ruta, nombre }) => ({ ruta, nombre }))),
                () => {
                  subidas.reiniciar();
                  setEscribiendo(false);
                },
              );
            }}
          >
            <label className="flex flex-col gap-1 text-xs font-semibold">
              Qué se hizo
              <textarea autoFocus required rows={2} maxLength={300} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Ej.: se corrigió el stock y se envía el faltante" className={`${fieldClass} resize-y font-normal`} />
            </label>
            <CapturasNovedad estado={subidas} />
            <div className="flex gap-2">
              <button type="submit" disabled={ocupado || !texto.trim() || subidas.subiendo > 0} className={`${BOTON_PEDIDO.principal} min-h-11 lg:min-h-9`}>
                {ocupado ? "Guardando…" : subidas.subiendo > 0 ? "Subiendo imágenes…" : "Guardar"}
              </button>
              <button
                type="button"
                disabled={ocupado}
                onClick={() => {
                  subidas.descartarTodas();
                  setEscribiendo(false);
                }}
                className={`${BOTON_PEDIDO.secundario} min-h-11 lg:min-h-9`}
              >
                Cancelar
              </button>
            </div>
          </form>
        ) : (
          <button type="button" onClick={() => setEscribiendo(true)} className={`${BOTON_PEDIDO.principal} min-h-11 lg:min-h-9`}>
            Gestionar
          </button>
        )}
      </div>
    </li>
  );
}

/**
 * Despacho corrige lo que confirmó (29 dic 2026, pedido de Dinora vía Jhokser: marcó un producto con novedad sin elegir cuál recibió y se descontaba el pedido, no el que llegó). Si todavía no se
 * recibió, se vuelve a abrir la confirmación de ese pedido (cambiar la cantidad, la nota o «Llegó otro producto»); si ya se recibió, se devuelve la recepción de ese producto (30 dic 2026: sigue «Entregado», lo recibido
 * regresa a su bodega con un traslado de reversa y su confirmación se conserva) y se confirma otra vez. Volver a «En proceso» lo que inventario entregó es de inventario.
 */
function CorregirDespacho({ n, p, fotos, opciones }: { n: Novedad; p: PedidoInventario; fotos: Record<string, string>; opciones: OpcionSkuMaestro[] }) {
  const { ocupado, correr } = useAccion();
  const [seguro, setSeguro] = useState(false);
  if (p.estado === "cancelado") return null;
  const suyos = (p.envios ?? []).filter((e) => e.itemId === n.itemId);
  if (suyos.some((e) => !e.traslado)) return <ConfirmarRecepcion p={p} fotos={fotos} opciones={opciones} etiqueta="Corregir lo que llegó" />;
  if (!suyos.length) return null;
  return seguro ? (
    <div className="flex flex-col gap-1.5 rounded-md bg-muted p-2">
      <span className="text-xs">¿Devolver la recepción de este producto? Lo recibido vuelve a su bodega con un traslado de reversa y queda «Entregado» para que lo confirmes y lo recibas otra vez.</span>
      <button
        type="button"
        disabled={ocupado}
        onClick={() => {
          setSeguro(false);
          correr(() => deshacerEntregaItemPedido(p.id, n.itemId, "despacho"));
        }}
        className={BOTON_PEDIDO.principal}
      >
        {ocupado ? "Devolviendo…" : "Sí, devolver"}
      </button>
      <button type="button" disabled={ocupado} onClick={() => setSeguro(false)} className={BOTON_PEDIDO.secundario}>
        No
      </button>
    </div>
  ) : (
    <button type="button" onClick={() => setSeguro(true)} className={`${BOTON_PEDIDO.deshacer} min-h-11 lg:min-h-9`}>
      Deshacer recepción
    </button>
  );
}
