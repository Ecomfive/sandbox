"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { anilloFoco, fieldClass, labelClass } from "@/components/ui/field";
import { useListasEspacio } from "@/components/espacio-contexto";
import { etiquetasDe } from "@/lib/despacho/etiquetas";
import { asignarPedido, cargaDelDia, quitarDeLaCarga, repartidoresAsignables, separarDelEnvio, unirEnvios, type EnvioDeCarga, type RepartidorAsignable } from "@/app/(app)/despacho-ciudad/asignacion-actions";

type Lectura = { id: number; tono: "ok" | "aviso" | "error"; texto: string };
const plata = (n: number) => `$${n.toFixed(2)}`;

/**
 * Asignación delivery (28 dic 2026, pedido de María José): se elige el repartidor y se pistolean sus pedidos uno tras otro. Cada lectura crea su fila del
 * día en Envíos Delivery (con la tienda, lo que cobra y su tarifa) y le sale en su app. Se usa en Operación › Despacho y en Envíos Delivery («Cargar
 * pedidos», con el repartidor ya puesto).
 */
export function AsignacionDelivery({ hoy, courierInicial = null, alCerrar }: { hoy: string; courierInicial?: string | null; alCerrar?: () => void }) {
  const router = useRouter();
  const etiquetas = etiquetasDe(useListasEspacio());
  const [repartidores, setRepartidores] = useState<RepartidorAsignable[] | null>(null);
  const [courier, setCourier] = useState<string | null>(courierInicial);
  const [dia, setDia] = useState(hoy);
  const [tienda, setTienda] = useState("");
  const [texto, setTexto] = useState("");
  const [lecturas, setLecturas] = useState<Lectura[]>([]);
  const [guardando, iniciar] = useTransition();
  const campo = useRef<HTMLInputElement>(null);
  const cuenta = useRef(0);
  // Lo que lleva el delivery ese día: uno por envío (los del mismo cliente van juntos), con «Separar», «Quitar» y «Unir».
  const [carga, setCarga] = useState<EnvioDeCarga[] | null>(null);
  const [uniendo, setUniendo] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const recargar = (c = courier, d = dia) => {
    if (!c) return setCarga(null);
    cargaDelDia(c, d)
      .then(setCarga)
      .catch(() => setCarga([]));
  };
  useEffect(() => {
    recargar(courier, dia);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courier, dia]);
  const accion = (f: () => Promise<{ ok: true } | { error: string }>) =>
    iniciar(async () => {
      const r = await f();
      setAviso("error" in r ? r.error : null);
      setUniendo(null);
      recargar();
      router.refresh();
    });

  useEffect(() => {
    let vivo = true;
    repartidoresAsignables()
      .then((r) => vivo && setRepartidores(r))
      .catch(() => vivo && setRepartidores([]));
    return () => {
      vivo = false;
    };
  }, []);
  useEffect(() => {
    if (courier) campo.current?.focus();
  }, [courier]);

  const nombre = useMemo(() => repartidores?.find((r) => r.courier === courier)?.nombre ?? courier, [repartidores, courier]);
  const cargados = lecturas.filter((l) => l.tono === "ok").length;

  function leer() {
    const valor = texto.trim();
    if (!courier || !valor) return;
    setTexto("");
    iniciar(async () => {
      const r = await asignarPedido({ courier, dia, texto: valor, tienda: tienda || null });
      const id = ++cuenta.current;
      const l: Lectura =
        "error" in r
          ? { id, tono: "error", texto: r.error }
          : r.repetido
            ? { id, tono: "aviso", texto: `${r.numero}: ya estaba cargado a ${nombre}.` }
            : {
                id,
                tono: "ok",
                texto: `${r.numero}${r.tienda ? ` · ${r.tienda}` : ""}${r.forma ? ` · ${r.forma}` : ""} · cobra ${plata(r.porCobrar)}${r.unidoCon ? ` · mismo cliente: va en un envío con ${r.unidoCon}` : ` · envío ${plata(r.coste)}`}${r.movida ? " (su reparto ya estaba creado: se le pasó)" : ""}`,
              };
      setLecturas((ls) => [l, ...ls].slice(0, 60));
      recargar();
      router.refresh();
      campo.current?.focus();
    });
  }

  const color = { ok: "border-success/40 bg-success-soft", aviso: "border-warning/40 bg-warning-soft", error: "border-destructive/40 bg-destructive-soft" } as const;

  return (
    <section aria-labelledby="asig-delivery" className="flex flex-col gap-4 rounded-lg border border-primario/30 bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="asig-delivery" className="m-0 text-sm font-semibold">
          Asignación delivery{courier ? ` · ${nombre}` : ""}
        </h2>
        {alCerrar && (
          <button type="button" onClick={alCerrar} className={`rounded-md border border-border px-3 py-1.5 text-sm ${anilloFoco}`}>
            Cerrar
          </button>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <span className={labelClass} id="asig-repartidor">
          Repartidor
        </span>
        {repartidores === null ? (
          <p className="m-0 text-sm text-muted-foreground">Cargando…</p>
        ) : repartidores.length === 0 ? (
          <p className="m-0 text-sm text-muted-foreground">No hay repartidores activos con cuenta en Envíos Delivery › Cuentas de repartidores.</p>
        ) : (
          <div role="radiogroup" aria-labelledby="asig-repartidor" className="flex flex-wrap gap-2">
            {repartidores.map((r) => {
              const activo = r.courier === courier;
              return (
                <button
                  key={r.courier}
                  type="button"
                  role="radio"
                  aria-checked={activo}
                  onClick={() => {
                    setCourier(r.courier);
                    setLecturas([]);
                  }}
                  className={`min-h-11 rounded-md border px-4 text-sm font-medium ${activo ? "border-primario bg-primario text-white" : "border-border-control bg-card hover:bg-muted"} ${anilloFoco}`}
                >
                  {r.nombre}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-3">
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
          Día
          <input type="date" value={dia} onChange={(e) => setDia(e.target.value)} className={`${fieldClass} font-normal`} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
          Tienda <span className="font-normal">(solo si un número se repite)</span>
          <select value={tienda} onChange={(e) => setTienda(e.target.value)} className={`${fieldClass} font-normal`}>
            <option value="">Cualquier tienda</option>
            {etiquetas.tienda.opciones.map((o) => (
              <option key={o.nombre} value={o.nombre}>
                {o.nombre}
              </option>
            ))}
          </select>
        </label>
      </div>

      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          leer();
        }}
      >
        <label htmlFor="asig-lectura" className={labelClass}>
          N.º de pedido o ticket
        </label>
        <div className="flex gap-2">
          <input
            id="asig-lectura"
            ref={campo}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            disabled={!courier}
            autoComplete="off"
            placeholder={courier ? "Ej: 3049 o 3049-CAM (la pistola escribe y pulsa Enter)" : "Elige primero el repartidor"}
            className={`${fieldClass} flex-1 font-mono text-base`}
          />
          <button type="submit" disabled={!courier || !texto.trim() || guardando} className={`boton-neon min-h-10 rounded-md px-4 text-sm font-medium text-white disabled:opacity-50 ${anilloFoco}`}>
            {guardando ? "Cargando…" : "Cargar"}
          </button>
        </div>
      </form>

      {lecturas.length > 0 && (
        <div className="flex flex-col gap-1.5" aria-live="polite">
          <p className="m-0 text-xs text-muted-foreground">
            {cargados} cargado{cargados === 1 ? "" : "s"} en esta tanda a {nombre}.
          </p>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {lecturas.map((l) => (
              <li key={l.id} role={l.tono === "error" ? "alert" : undefined} className={`rounded-md border px-3 py-1.5 text-[13px] ${color[l.tono]}`}>
                {l.texto}
              </li>
            ))}
          </ul>
        </div>
      )}

      {courier && carga && carga.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="m-0 text-[13px] font-semibold">
              Lleva {carga.length} envío{carga.length === 1 ? "" : "s"} · cobra {plata(carga.reduce((s, e) => s + e.porCobrar, 0))}
            </h3>
            <p className="m-0 text-[11px] text-muted-foreground">Los del mismo cliente (teléfono o dirección) se unen solos. «Unir» es para cuando usó otro nombre o teléfono.</p>
          </div>
          {uniendo && <p className="m-0 text-xs font-medium text-primario">Elige con cuál envío se une (o toca «Cancelar»).</p>}
          {aviso && (
            <p role="alert" className="m-0 text-xs text-destructive">
              {aviso}
            </p>
          )}
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {carga.map((e) => (
              <li key={e.itemId} className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-3 py-2 text-[13px] ${uniendo === e.itemId ? "border-primario bg-primario-suave" : "border-border"}`}>
                <span className="font-mono font-semibold">{e.numero}</span>
                {e.unidos.length > 0 && <span className="rounded bg-primario-suave px-1.5 text-[11px] font-medium text-primario">{e.unidos.length + 1} pedidos, 1 envío</span>}
                <span className="text-xs text-muted-foreground">
                  {[e.tienda, e.forma, e.estado ?? "sin estado", `cobra ${plata(e.porCobrar)}`].filter(Boolean).join(" · ")}
                  {!e.sistema ? " · de Monday" : ""}
                </span>
                <span className="ml-auto flex flex-wrap gap-1.5">
                  {e.unidos.map((u) => (
                    <button key={u.ordenId} type="button" disabled={guardando} onClick={() => accion(() => separarDelEnvio(e.itemId, u.ordenId))} className={botonChico}>
                      Separar {u.numero}
                    </button>
                  ))}
                  {uniendo && uniendo !== e.itemId ? (
                    <button type="button" disabled={guardando} onClick={() => accion(() => unirEnvios(uniendo, e.itemId))} className={botonChico}>
                      Unir aquí
                    </button>
                  ) : uniendo === e.itemId ? (
                    <button type="button" onClick={() => setUniendo(null)} className={botonChico}>
                      Cancelar
                    </button>
                  ) : (
                    <button type="button" disabled={guardando} onClick={() => setUniendo(e.itemId)} className={botonChico}>
                      Unir
                    </button>
                  )}
                  {e.sistema && (!e.estado || e.estado === "RECOLECTADO") && (
                    <button type="button" disabled={guardando} onClick={() => accion(() => quitarDeLaCarga(e.itemId))} className={botonChico}>
                      Quitar
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

const botonChico = `min-h-8 rounded-md border border-border bg-card px-2.5 text-xs font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`;
