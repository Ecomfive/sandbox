"use client";

import { mezclaDeTiendas } from "@/lib/conciliacion/cobros-vista";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { fieldClass, labelClass } from "@/components/ui/field";
import { centavos, plata, type RepartoEnEfectivo } from "@/lib/conciliacion/cobros-tiendas";
import { repartosDeLinea, type PedidoPorConfirmar } from "./actions";
import { claseBoton } from "./piezas";

/** Una tienda con los números de sus pedidos: el mismo número existe en varias tiendas, así que siempre va con la suya. */
export interface GrupoTienda {
  tienda: string;
  numeros: string;
}

/** Los pedidos que ya proponía el cruce, por tienda; sin propuesta, una fila vacía con la tienda de la línea si se sabe. */
export function gruposDe(pedidos: readonly { numero: string; tienda: string }[], tienda: string | null): GrupoTienda[] {
  const g = new Map<string, string[]>();
  for (const p of pedidos) g.set(p.tienda, [...(g.get(p.tienda) ?? []), p.numero]);
  return g.size ? [...g].map(([t, n]) => ({ tienda: t, numeros: n.join(", ") })) : [{ tienda: tienda ?? "", numeros: "" }];
}

/** «148734 <tienda>, 2174 <tienda>»: como lo lee el servidor (`pedidosEscritos`). */
export const textoDeGrupos = (grupos: readonly GrupoTienda[]): string =>
  grupos
    .flatMap((g) => g.numeros.split(/[\s,;]+/).filter(Boolean).map((n) => `${n} ${g.tienda}`))
    .join(", ");

/** «Conciliar a mano» (30 dic 2026, pedido de María José): la tienda y sus pedidos; al revisarlos, cada uno con su cliente, su monto y su estado, y la suma contra lo que entró. */
export function PedidosPorTienda({ lineaId, grupos, tiendas, separaTiendas, revision, entro, alCambiar }: { lineaId: string | null; grupos: GrupoTienda[]; tiendas: { id: string; nombre: string }[]; separaTiendas: boolean; revision: { pedidos: PedidoPorConfirmar[]; suma: number; diferencia: number } | null; entro: number; alCambiar: (g: GrupoTienda[]) => void }) {
  const poner = (i: number, cambio: Partial<GrupoTienda>) => alCambiar(grupos.map((g, k) => (k === i ? { ...g, ...cambio } : g)));
  const libres = tiendas.filter((t) => !grupos.some((g) => g.tienda === t.nombre));
  // La que cobra en otro banco va sola.
  const otra = libres.filter((t) => !separaTiendas || !mezclaDeTiendas([t.nombre, ...grupos.map((g) => g.tienda)]));
  return (
    <>
      {lineaId && <PorRepartidor lineaId={lineaId} entro={entro} alElegir={(r) => alCambiar(gruposDe(r.pedidos, null))} />}
      {grupos.map((g, i) => (
        <div key={i} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
          <label className="flex flex-col gap-1">
            <span className={labelClass}>Pedidos</span>
            <input required value={g.numeros} onChange={(e) => poner(i, { numeros: e.target.value })} placeholder="148734, 148735" className={fieldClass} />
          </label>
          <label className="flex flex-col gap-1">
            <span className={labelClass}>Tienda</span>
            <select required value={tiendas.some((t) => t.nombre === g.tienda) ? g.tienda : ""} onChange={(e) => poner(i, { tienda: e.target.value })} className={fieldClass}>
              <option value="" disabled>Elige</option>
              {tiendas.filter((t) => t.nombre === g.tienda || (grupos.length > 1 ? otra : libres).includes(t)).map((t) => (
                <option key={t.id}>{t.nombre}</option>
              ))}
            </select>
          </label>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        {otra.length > 0 && (
          <button type="button" onClick={() => alCambiar([...grupos, { tienda: "", numeros: "" }])} className={claseBoton}>
            Agregar otra tienda
          </button>
        )}
        {grupos.length > 1 && (
          <button type="button" onClick={() => alCambiar(grupos.slice(0, -1))} className={claseBoton}>
            Quitar la última
          </button>
        )}
      </div>
      {revision && (
        <div className="flex flex-col gap-2" role="status">
          <ul className="m-0 flex list-none flex-col p-0 text-sm">
            {revision.pedidos.map((p) => (
              <li key={p.id} className="flex items-start justify-between gap-3 border-b border-border/60 py-2">
                <span className="flex min-w-0 flex-col">
                  <span>
                    <b className="font-medium">#{p.numero}</b> <span className="text-muted-foreground">{p.tienda}</span>
                  </span>
                  <span className="break-words">{p.cliente ?? "Sin nombre"}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <span className="tabular-nums">{plata(p.falta)}</span>
                  {p.falta !== p.total && <span className="text-xs text-muted-foreground">Le falta, de {plata(p.total)}</span>}
                  <Badge tone={p.estado === "Entregado" ? "success" : "warning"}>{p.estado}</Badge>
                </span>
              </li>
            ))}
          </ul>
          <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Suman los pedidos</dt>
            <dd className="m-0 text-right tabular-nums">{plata(revision.suma)}</dd>
            <dt className="text-muted-foreground">Entró</dt>
            <dd className="m-0 text-right tabular-nums">{plata(entro)}</dd>
            <dt className="font-semibold">Diferencia</dt>
            <dd className={`m-0 text-right font-semibold tabular-nums ${revision.diferencia ? "text-destructive" : ""}`}>{revision.diferencia ? `${revision.diferencia > 0 ? "+" : "−"}${plata(Math.abs(revision.diferencia))}` : "Ninguna"}</dd>
          </dl>
        </div>
      )}
    </>
  );
}

const dia = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const texto = (r: RepartoEnEfectivo) => `${r.repartidor} · ${dia(r.dia)} · ${r.tiendas.join(" y ")} · ${r.pedidos.length} ${r.pedidos.length === 1 ? "pedido" : "pedidos"} · ${plata(r.suma)}`;

/** Un depósito de un delivery sin comprobante (se sigue trabajando con Monday): sus entregas en efectivo de esos días, con la suma, para llenar los pedidos de una vez. */
function PorRepartidor({ lineaId, entro, alElegir }: { lineaId: string; entro: number; alElegir: (r: RepartoEnEfectivo) => void }) {
  const [repartos, setRepartos] = useState<RepartoEnEfectivo[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elegido, setElegido] = useState("");
  async function buscar() {
    setBuscando(true);
    setError(null);
    const r = await repartosDeLinea(lineaId).catch(() => ({ error: "Se cortó la conexión. Vuelve a intentarlo." }));
    setBuscando(false);
    if ("error" in r) return setError(r.error);
    setRepartos(r.repartos);
  }
  const igual = (r: RepartoEnEfectivo) => centavos(r.suma) === centavos(entro);
  const actual = repartos?.[Number(elegido)];
  if (!repartos)
    return (
      <div className="flex flex-col gap-1">
        <button type="button" onClick={buscar} disabled={buscando} className={`${claseBoton} self-start`}>
          {buscando ? "Buscando…" : "Buscar por repartidor"}
        </button>
        {error && <p role="alert" className="m-0 text-sm text-destructive">{error}</p>}
      </div>
    );
  if (!repartos.length) return <p className="m-0 text-sm text-muted-foreground">Ningún repartidor tiene entregas en efectivo sin conciliar en esos días.</p>;
  const iguales = repartos.filter(igual).length;
  return (
    <label className="flex flex-col gap-1">
      <span className={labelClass}>Entregas en efectivo de un repartidor</span>
      <select
        value={elegido}
        onChange={(e) => {
          setElegido(e.target.value);
          alElegir(repartos[Number(e.target.value)]);
        }}
        className={fieldClass}
      >
        <option value="" disabled>{iguales ? `Elige (${iguales} ${iguales === 1 ? "suma" : "suman"} lo que entró)` : "Elige (ninguno suma lo que entró)"}</option>
        {[true, false].map((si) => {
          const lista = repartos.map((r, i) => ({ r, i })).filter((x) => igual(x.r) === si);
          return lista.length ? (
            <optgroup key={String(si)} label={si ? "Suman lo que entró" : "No suman lo mismo"}>
              {lista.map(({ r, i }) => (
                <option key={i} value={i}>{texto(r)}</option>
              ))}
            </optgroup>
          ) : null;
        })}
      </select>
      <span className="text-xs text-muted-foreground">
        {actual?.aparte ? `Faltan ${actual.aparte} ${actual.aparte === 1 ? "entrega" : "entregas"} de ese día sin pedido enlazado o con varios pedidos: revísalas aparte.` : "Que la suma coincida no prueba de quién es el depósito: confírmalo con el comprobante."}
      </span>
    </label>
  );
}
