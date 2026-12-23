"use client";

import { useState } from "react";
import { gestionarNovedadPedido, reabrirNovedadPedido } from "@/app/(app)/despacho-ciudad/pedir-inventario/actions";
import { FichaStock, type SkuFicha } from "@/app/(app)/inventario/ficha-stock";
import { Badge } from "@/components/ui/badge";
import { anilloFoco, fieldClass } from "@/components/ui/field";
import { FechaHora } from "@/components/ui/fecha-hora";
import { MiniaturaFoto } from "@/components/ui/miniatura-foto";
import type { Novedad } from "@/lib/pedidos-inventario/novedades";
import { fechaCorta, numeroPedido } from "@/lib/pedidos-inventario/reglas";
import { CapturasGuardadas, CapturasNovedad, useCapturasNovedad } from "./capturas-novedad";
import { BOTON_PEDIDO, useAccion } from "./comun";

const num = (n: number) => n.toLocaleString("es-PA");

/** Lo que llegó distinto a lo pedido o con un comentario de despacho, con lo que inventario hizo con cada cosa. */
export function NovedadesPedidos({
  novedades,
  puedeEscribir,
  fotos,
  fichas,
  capturas = {},
}: {
  novedades: Novedad[];
  puedeEscribir: boolean;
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
            <FilaNovedad key={n.itemId} n={n} foto={fotos[n.skuId] ?? null} capturas={capturas} puedeEscribir={puedeEscribir} abrirFicha={fichas?.[n.skuId] ? () => setFicha(n.skuId) : null} />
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

function FilaNovedad({ n, foto, capturas, puedeEscribir, abrirFicha }: { n: Novedad; foto: string | null; capturas: Record<string, string>; puedeEscribir: boolean; abrirFicha: (() => void) | null }) {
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
          <span className="text-muted-foreground">Por gestionar.</span>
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
