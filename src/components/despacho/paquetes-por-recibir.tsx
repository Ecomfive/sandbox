"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { anilloFoco } from "@/components/ui/field";
import type { FilaTablero } from "@/lib/despacho/datos";
import { nombreEstado } from "@/lib/despacho/etiquetas";
import { MOTIVO_FUERA_RUTA, MOTIVO_REPROGRAMO } from "@/lib/despacho/panel-repartidor";
import { diaCorto, motivoDeFila } from "@/lib/despacho/reprogramados";
import { marcarEntregaRevisada, marcarRecibidoBodega } from "@/app/(app)/despacho-ciudad/reprogramados-actions";
import { costoPaqueteFaltante, marcarFaltaPaquete, recibirProductoReparto } from "@/app/(app)/despacho-ciudad/fichas-actions";
import { DANOS, FALTA_PAQUETE, NO_LO_TRAJO, textoNoLoTrajo } from "@/lib/despacho/fichas-despacho";
import { formaCobrada, instruccionesReparto, tipoReparto } from "@/lib/despacho/panel-repartidor";

const plata = (n: number) => `$${n.toFixed(2)}`;
const botonChico = `min-h-8 rounded-md border border-border bg-card px-2.5 text-xs font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`;

/** A dónde va un paquete que vuelve: con fecha nueva o fuera de ruta, a Reprogramados; si no, a Devoluciones. */
function destino(f: FilaTablero): "Reprogramados" | "Devoluciones" {
  const motivo = motivoDeFila(f.motivoDevolver, f.comentario);
  if (f.estado === "POSPUESTO" && (motivo === MOTIVO_FUERA_RUTA || (f.reprogramadoPara && (motivo === MOTIVO_REPROGRAMO || !motivo)))) return "Reprogramados";
  return "Devoluciones";
}

/**
 * «Te tiene que entregar N paquetes» (29 dic 2026, pedido de María José, punto 1): en la ficha del delivery, los Fallido y Por devolver a bodega del día.
 * Despacho marca los que recibió y toca «Recibido en bodega»: el estado no cambia, el inventario deja de contarlos como salidos y los reprogramados
 * ya pueden volver a salir desde Reprogramados.
 */
export function PaquetesPorRecibir({ filas, puedeEscribir, alMarcoMal }: { filas: FilaTablero[]; puedeEscribir: boolean; alMarcoMal: (f: FilaTablero) => void }) {
  const router = useRouter();
  const [marcados, setMarcados] = useState<string[]>([]);
  const [mensaje, setMensaje] = useState<{ tono: "ok" | "error"; texto: string } | null>(null);
  const [guardando, iniciar] = useTransition();
  const vuelven = filas.filter((f) => f.estado === "FALLIDO" || f.estado === "POSPUESTO");
  // Entregas en parte (punto 5): lo entregado «por revisar» y, debajo, lo que volvió de ese envío.
  const porRevisar = filas.filter((f) => f.estado === "ENTREGADO" && f.entregaParcial === "por_revisar");
  // Fichas D y E: el producto que trae de un cambio o retiro ya hecho (Entregado), hasta que Despacho dice cómo llegó.
  const productos = filas.filter((f) => f.estado === "ENTREGADO" && ["CAMBIO", "RETIRO"].includes(tipoReparto(f.formaPago) ?? "") && f.retiroRecibido === null);
  if (!vuelven.length && !porRevisar.length && !productos.length) return null;
  const sinMigracion = vuelven.some((f) => f.recibidoBodega === undefined);
  // Un paquete perdido (ficha C) ya no se espera.
  const porRecibir = vuelven.filter((f) => !f.recibidoBodega && f.faltaPaquete !== "perdido");
  const aReprogramados = vuelven.filter((f) => destino(f) === "Reprogramados").length;
  const efectivo = filas.filter((f) => f.estado === "ENTREGADO" && /EFECTIVO/i.test(formaCobrada(f.formaPago, f.comentario) ?? "")).reduce((t, f) => t + (f.cobrado ?? 0), 0);
  const ids = porRecibir.map((f) => f.itemId);
  const todos = ids.length > 0 && ids.every((id) => marcados.includes(id));
  const revisar = (itemId: string) =>
    iniciar(async () => {
      setMensaje(null);
      const r = await marcarEntregaRevisada(itemId);
      if ("error" in r) return setMensaje({ tono: "error", texto: r.error });
      setMensaje({ tono: "ok", texto: "Entrega revisada." });
      router.refresh();
    });
  const accion = (lista: string[], recibido: boolean) =>
    iniciar(async () => {
      setMensaje(null);
      const r = await marcarRecibidoBodega(lista, recibido);
      if ("error" in r) return setMensaje({ tono: "error", texto: r.error });
      setMensaje({ tono: "ok", texto: recibido ? `${r.cuantos} ${r.cuantos === 1 ? "paquete recibido" : "paquetes recibidos"} en bodega.` : "Se quitó «Recibido en bodega»." });
      setMarcados([]);
      router.refresh();
    });

  return (
    <section aria-label="Paquetes que devuelve" className="flex flex-col gap-2 rounded-xl border border-primario/30 bg-card p-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="m-0 text-sm font-bold text-primario">
          {!vuelven.length ? "No te tiene que devolver paquetes" : porRecibir.length ? `Te tiene que entregar ${porRecibir.length} paquete${porRecibir.length === 1 ? "" : "s"}` : "Todos los paquetes están recibidos"}
        </h2>
        <span className="text-xs text-muted-foreground">
          {aReprogramados} van a Reprogramados y {vuelven.length - aReprogramados} a Devoluciones. Efectivo cobrado: {plata(efectivo)}
        </span>
      </div>
      {!vuelven.length ? null : sinMigracion ? (
        <p className="m-0 text-xs text-destructive">Falta correr en Supabase la migración 1251 para marcar «Recibido en bodega».</p>
      ) : (
        <>
          {puedeEscribir && porRecibir.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => setMarcados(todos ? [] : ids)} className={botonChico}>
                {todos ? "Desmarcar todos" : "Marcar todos"}
              </button>
              <button type="button" disabled={!marcados.length || guardando} onClick={() => accion(marcados, true)} className={`boton-neon min-h-8 rounded-md px-3 text-xs font-medium text-white disabled:opacity-50 ${anilloFoco}`}>
                Recibido en bodega ({marcados.length})
              </button>
            </div>
          )}
          <ul className="m-0 flex list-none flex-col divide-y divide-border p-0 text-[13px]">
            {vuelven.map((f) => {
              const motivo = motivoDeFila(f.motivoDevolver, f.comentario);
              return (
                <li key={f.itemId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                  {puedeEscribir && !f.recibidoBodega ? (
                    <input type="checkbox" aria-label={`Recibido ${f.numero}`} checked={marcados.includes(f.itemId)} onChange={() => setMarcados((m) => (m.includes(f.itemId) ? m.filter((x) => x !== f.itemId) : [...m, f.itemId]))} />
                  ) : (
                    <span className="w-[13px]" />
                  )}
                  <b>{f.numero}</b>
                  <span className="text-muted-foreground">{f.tienda}</span>
                  <span>{nombreEstado(f.estado)}</span>
                  {motivo && <span className="text-muted-foreground">{motivo}</span>}
                  {f.reprogramadoPara && <span className="text-muted-foreground">para el {diaCorto(f.reprogramadoPara)}</span>}
                  <span className="text-xs text-muted-foreground">Va a {destino(f)}</span>
                  <span className="ml-auto flex items-center gap-2">
                    {f.recibidoBodega ? (
                      <>
                        <span className="text-primario">Recibido ✓</span>
                        {puedeEscribir && (
                          <button type="button" disabled={guardando} onClick={() => accion([f.itemId], false)} className={botonChico}>
                            Quitar
                          </button>
                        )}
                      </>
                    ) : f.faltaPaquete === "perdido" ? (
                      <span className="text-destructive">Perdido</span>
                    ) : (
                      <FaltaPaquete fila={f} puedeEscribir={puedeEscribir && f.faltaPaquete !== undefined} alMarcoMal={() => alMarcoMal(f)} />
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {porRevisar.length > 0 && (
        <div className="flex flex-col gap-1.5 border-t border-border pt-2">
          <h3 className="m-0 text-[13px] font-bold text-primario">
            {porRevisar.length} entrega{porRevisar.length === 1 ? "" : "s"} por revisar: el cliente se quedó solo con una parte
          </h3>
          <ul className="m-0 flex list-none flex-col divide-y divide-border p-0 text-[13px]">
            {porRevisar.map((f) => {
              const volvieron = filas.filter((x) => x.ibaCon === f.itemId);
              return (
                <li key={f.itemId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                  <b>{f.numero}</b>
                  <span className="text-muted-foreground">{f.tienda}</span>
                  <span>Entregado, por revisar</span>
                  <span className="text-muted-foreground">Cobró {plata(f.cobrado ?? 0)}{f.formaPago ? `, ${f.formaPago.toLowerCase()}` : ""}</span>
                  {volvieron.length > 0 && <span className="text-xs text-muted-foreground">Vuelve: {volvieron.map((v) => `${v.numero} (${motivoDeFila(v.motivoDevolver, v.comentario) ?? "sin motivo"})`).join(", ")}</span>}
                  {puedeEscribir && (
                    <button type="button" disabled={guardando} onClick={() => revisar(f.itemId)} className={`ml-auto ${botonChico}`}>
                      Revisado
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="m-0 text-xs text-muted-foreground">Revisa con el paquete en la mano: lo que volvió se recibe arriba con «Recibido en bodega». El envío lo paga solo lo entregado.</p>
        </div>
      )}
      {productos.length > 0 && (
        <div className="flex flex-col gap-1.5 border-t border-border pt-2">
          <h3 className="m-0 text-[13px] font-bold text-primario">
            Trae {productos.length} producto{productos.length === 1 ? "" : "s"} de cambios o retiros
          </h3>
          <ul className="m-0 flex list-none flex-col divide-y divide-border p-0 text-[13px]">
            {productos.map((f) => (
              <ProductoDeCambio key={f.itemId} fila={f} puedeEscribir={puedeEscribir} />
            ))}
          </ul>
          <p className="m-0 text-xs text-muted-foreground">Hasta que digas cómo llegó, la solicitud del cliente no se cierra.</p>
        </div>
      )}
      {mensaje && <p className={`m-0 text-xs ${mensaje.tono === "error" ? "text-destructive" : "text-primario"}`}>{mensaje.texto}</p>}
    </section>
  );
}

const opcion = (activa: boolean) =>
  `min-h-8 rounded-md px-2.5 text-xs font-semibold ${anilloFoco} ${activa ? "border-2 border-primario bg-primario/10 text-primario" : "border border-border bg-card text-foreground hover:bg-muted"}`;

/**
 * Ficha C: el delivery marcó que lo devuelve, pero no está entre lo que entregó. Lo trae después; sí lo entregó y marcó mal (abre la ficha B); o se
 * perdió: se ve cuánto se le descuenta (costo del producto) antes de guardar.
 */
function FaltaPaquete({ fila, puedeEscribir, alMarcoMal }: { fila: FilaTablero; puedeEscribir: boolean; alMarcoMal: () => void }) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [perdido, setPerdido] = useState<{ costo: number | null; delivery: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, iniciar] = useTransition();
  const rotulo = fila.faltaPaquete === "lo_trae" ? "Falta: lo trae después" : "Falta el paquete";
  if (!puedeEscribir) return <span className="text-destructive">{rotulo}</span>;
  if (!abierto)
    return (
      <button type="button" onClick={() => setAbierto(true)} className={`${botonChico} text-destructive`}>
        {rotulo} · ¿Qué pasó?
      </button>
    );
  const guardar = (que: "lo_trae" | "perdido") =>
    iniciar(async () => {
      setError(null);
      const r = await marcarFaltaPaquete(fila.itemId, que);
      if ("error" in r) return setError(r.error);
      setAbierto(false);
      router.refresh();
    });
  const elegir = (id: (typeof FALTA_PAQUETE)[number]["id"]) => {
    if (id === "marco_mal") return alMarcoMal();
    if (id === "lo_trae") return guardar("lo_trae");
    iniciar(async () => {
      setError(null);
      const r = await costoPaqueteFaltante(fila.itemId);
      if ("error" in r) return setError(r.error);
      setPerdido(r);
    });
  };
  return (
    <span className="flex basis-full flex-col items-end gap-1.5">
      <span className="text-xs text-muted-foreground">El #{fila.numero} no está entre lo que te entregó. ¿Qué pasó?</span>
      <span className="flex flex-wrap justify-end gap-1.5">
        {FALTA_PAQUETE.map((o) => (
          <button key={o.id} type="button" disabled={guardando} onClick={() => elegir(o.id)} className={opcion(o.id === "perdido" && !!perdido)}>
            {o.texto}
          </button>
        ))}
        <button type="button" onClick={() => { setAbierto(false); setPerdido(null); setError(null); }} className={botonChico}>
          Cancelar
        </button>
      </span>
      {perdido && (
        <span className="flex flex-wrap items-center justify-end gap-2 rounded-md border border-border bg-muted/40 px-2 py-1.5 text-xs">
          <span>
            {perdido.costo !== null ? (
              <>
                Lo paga <b>{perdido.delivery}</b>: {plata(perdido.costo)} (costo del producto, según Costos de producto), en su próximo pago semanal.
              </>
            ) : (
              <>
                Lo paga <b>{perdido.delivery}</b>: el descuento lo aplica en Control de envíos quien lleva el pago semanal.
              </>
            )}{" "}
            Sigue en Devoluciones para ofrecerle otro envío al cliente.
          </span>
          <button type="button" disabled={guardando} onClick={() => guardar("perdido")} className={`boton-neon min-h-8 rounded-md px-3 text-xs font-semibold text-white disabled:opacity-50 ${anilloFoco}`}>
            Marcar como perdido
          </button>
        </span>
      )}
      {error && <span className="text-xs text-destructive">{error}</span>}
    </span>
  );
}

/** Fichas D y E: cómo llegó el producto que trae de un cambio o retiro. */
function ProductoDeCambio({ fila, puedeEscribir }: { fila: FilaTablero; puedeEscribir: boolean }) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [estado, setEstado] = useState<"bueno" | "danado" | "no_vino" | null>(null);
  const [motivo, setMotivo] = useState("");
  const [nota, setNota] = useState("");
  const [foto, setFoto] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [guardando, iniciar] = useTransition();
  const que = instruccionesReparto(fila.comentario);
  const esperando = fila.retiroMotivo === "se_le_quedo";
  const guardar = () =>
    iniciar(async () => {
      setError(null);
      const d = new FormData();
      d.set("estado", estado ?? "");
      d.set("motivo", motivo);
      d.set("nota", nota);
      if (foto) d.set("foto", foto);
      const r = await recibirProductoReparto(fila.itemId, d);
      if ("error" in r) return setError(r.error);
      setOk(r.texto);
      setAbierto(false);
      router.refresh();
    });
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
      <b>{fila.numero}</b>
      <span className="text-muted-foreground">{fila.tienda}</span>
      <span>{tipoReparto(fila.formaPago) === "RETIRO" ? "Retiro" : "Cambio"}</span>
      {que && <span className="text-xs text-muted-foreground">{que}</span>}
      {esperando && <span className="text-xs text-destructive">{textoNoLoTrajo("se_le_quedo")}: se espera</span>}
      {fila.recogido === "si" && <span className="text-xs text-muted-foreground">Lo recogió con foto (en los comprobantes de la fila)</span>}
      {ok && <span className="text-xs text-primario">{ok}</span>}
      {puedeEscribir && fila.retiroRecibido !== undefined && !abierto && (
        <button type="button" onClick={() => setAbierto(true)} className={`ml-auto ${botonChico}`}>
          Recibir producto
        </button>
      )}
      {abierto && (
        <div className="flex basis-full flex-col gap-2 rounded-md border border-border bg-muted/30 p-2">
          <span className="text-xs font-semibold">¿Cómo llegó el producto que trae el #{fila.numero}?</span>
          <div className="flex flex-wrap gap-1.5">
            {([["bueno", "Llegó bueno"], ["danado", "Llegó dañado"], ["no_vino", "No lo trajo"]] as const).map(([id, texto]) => (
              <button key={id} type="button" aria-pressed={estado === id} onClick={() => { setEstado(id); setMotivo(""); }} className={opcion(estado === id)}>
                {texto}
              </button>
            ))}
          </div>
          {estado === "danado" && (
            <>
              <span className="text-xs font-semibold">¿Qué tiene?</span>
              <div className="flex flex-wrap gap-1.5">
                {DANOS.map((m) => (
                  <button key={m} type="button" aria-pressed={motivo === m} onClick={() => setMotivo(m)} className={opcion(motivo === m)}>
                    {m}
                  </button>
                ))}
              </div>
              <label className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold">Foto</span>
                <input type="file" accept="image/*" capture="environment" onChange={(e) => setFoto(e.target.files?.[0] ?? null)} />
                {foto && <span className="text-primario">✓ Foto agregada</span>}
              </label>
              <span className="text-xs text-muted-foreground">Pasa a Defectuosos con el pedido, la tienda y la foto. No vuelve al inventario disponible.</span>
              {fila.recogido === "si" && (
                <span role="alert" className="text-xs font-semibold text-destructive">
                  El delivery tomó foto al recogerlo: ábrela en los comprobantes de la fila. Si ahí estaba bueno, decide quién responde antes de guardar.
                </span>
              )}
            </>
          )}
          {estado === "bueno" && <span className="text-xs text-muted-foreground">Vuelve al inventario disponible y el retiro queda completo.</span>}
          {estado === "no_vino" && (
            <>
              <span className="text-xs font-semibold">¿Por qué no lo trajo?</span>
              <div className="flex flex-wrap gap-1.5">
                {NO_LO_TRAJO.map((m) => (
                  <button key={m.id} type="button" aria-pressed={motivo === m.id} onClick={() => setMotivo(m.id)} className={opcion(motivo === m.id)}>
                    {m.texto}
                  </button>
                ))}
              </div>
              {motivo && (
                <span className="text-xs text-muted-foreground">
                  {NO_LO_TRAJO.find((m) => m.id === motivo)?.responde === "cliente"
                    ? "Responde el cliente: va a atención al cliente y la solicitud sigue abierta."
                    : NO_LO_TRAJO.find((m) => m.id === motivo)?.responde === "espera"
                      ? "Solo se espera a que lo traiga. No se contacta al cliente."
                      : "Se le descuenta al delivery el costo del producto en su pago semanal. El cambio o reembolso del cliente sigue, porque él sí lo entregó."}
                </span>
              )}
            </>
          )}
          <input value={nota} onChange={(e) => setNota(e.target.value)} maxLength={300} placeholder="Nota (opcional)" aria-label="Nota" className="min-h-8 rounded-md border border-border bg-card px-2 text-xs" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAbierto(false)} className={botonChico}>
              Cancelar
            </button>
            <button type="button" disabled={guardando || !estado} onClick={guardar} className={`boton-neon min-h-8 rounded-md px-3 text-xs font-semibold text-white disabled:opacity-50 ${anilloFoco}`}>
              {guardando ? "Guardando…" : "Guardar"}
            </button>
          </div>
          {error && <span className="text-xs text-destructive">{error}</span>}
        </div>
      )}
    </li>
  );
}
