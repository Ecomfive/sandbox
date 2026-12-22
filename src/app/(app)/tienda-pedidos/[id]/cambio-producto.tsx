"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useMomento } from "@/components/ui/fecha-hora";
import { cobroCambio, esDelCliente, MOTIVOS_CAMBIO, TIPOS_CAMBIO, textoCostoOriginal, type MotivoCambio, type TipoCambio } from "@/lib/tienda/cambios-producto";
import type { CambioVista, DatosGenerarCambio } from "@/lib/tienda/cambios-producto-datos";
import { cancelarCambio, crearCambio, datosParaCambio } from "../cambio-actions";
import { useReleerPedido } from "./recargar-ficha";

// «Generar cambio» en la ficha del pedido (2 dic 2026, pedido de Beatriz; prototipo aprobado: https://claude.ai/artifact/7Uv3GKhBtTdJ7BXhjUzPzt). Arriba
// los cambios del pedido (#1987-C1) con su estado y cómo quedan las cuentas; el formulario se abre con «Generar cambio» y trae del servidor las líneas,
// las opciones del mismo precio con su stock, la zona y el plazo.

const plata = (n: number) => `$${n.toFixed(2)}`;
const pastilla = (activo: boolean) =>
  `inline-flex min-h-8 items-center rounded-full border px-3 text-[13px] font-medium ${anilloFoco} ${activo ? "border-primario bg-primario text-white" : "border-border bg-card text-foreground hover:bg-primario-suave"}`;
const tarjetaOpcion = (activo: boolean, apagado: boolean) =>
  `flex min-h-11 w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-[13px] ${anilloFoco} ${
    apagado ? "cursor-not-allowed border-dashed border-border bg-muted/40 text-muted-foreground" : activo ? "border-primario bg-primario-suave font-semibold" : "border-border bg-card hover:bg-primario-suave"
  }`;

export function CambiosProducto({ ordenId, numero, cambios, puedeGenerar, entregado }: { ordenId: string; numero: string; cambios: CambioVista[]; puedeGenerar: boolean; entregado: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const activos = cambios.filter((c) => c.estadoBase !== "cancelado");
  return (
    <div className="flex flex-col gap-3">
      {cambios.map((c) => (
        <TarjetaCambio key={c.id} c={c} numeroOriginal={numero} puedeCancelar={puedeGenerar} />
      ))}
      {!cambios.length && !abierto && (
        <p className="m-0 text-sm text-muted-foreground">
          {entregado ? "Este pedido no tiene cambios de producto." : "Los cambios de producto se generan cuando el pedido ya se entregó."}
        </p>
      )}
      {activos.length === 1 && !abierto && <p className="m-0 text-xs text-muted-foreground">Ya tiene un cambio (C1). Un segundo (C2) solo por «Envío equivocado» (error de despacho); máximo 2.</p>}
      {puedeGenerar && entregado && activos.length < 2 && !abierto && (
        <div>
          <button type="button" onClick={() => setAbierto(true)} className={`inline-flex min-h-9 items-center rounded-md bg-primario px-4 text-sm font-semibold text-white ${anilloFoco}`}>
            Generar cambio
          </button>
        </div>
      )}
      {abierto && <FormularioCambio ordenId={ordenId} soloEquivocado={activos.length === 1} onCerrar={() => setAbierto(false)} />}
    </div>
  );
}

function TarjetaCambio({ c, numeroOriginal, puedeCancelar }: { c: CambioVista; numeroOriginal: string; puedeCancelar: boolean }) {
  const momento = useMomento();
  const releer = useReleerPedido();
  const { mostrarToast } = useToast();
  const [cancelando, setCancelando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [pendiente, iniciar] = useTransition();
  const cancelado = c.estadoBase === "cancelado";
  function cancelar(e: React.FormEvent) {
    e.preventDefault();
    iniciar(async () => {
      const r = await cancelarCambio(c.id, motivo);
      if ("error" in r) return mostrarToast(r.error, "destructive");
      mostrarToast(r.texto);
      setCancelando(false);
      await releer();
    });
  }
  return (
    <div className={`flex flex-col gap-2.5 rounded-lg border p-3 ${cancelado ? "border-border bg-muted/40 text-muted-foreground" : "border-primario/30 bg-card"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-bold">
          {c.numero} · {c.tipo === "mismo" ? "mismo producto" : c.tipo === "variante" ? "otra variante" : "otro producto"} · {c.motivoTexto}
        </span>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${cancelado ? "border border-border" : c.estado.clave === "por_despachar" ? "bg-primario text-white" : "border border-primario/40 text-primario"}`}>{c.estado.texto}</span>
      </div>
      {!cancelado && (
        <ol className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Pasos del cambio">
          {c.estado.pasos.map((p) => (
            <li key={p.texto} aria-current={p.actual ? "step" : undefined} className={`rounded-full px-2 py-0.5 text-xs ${p.actual ? "bg-primario font-semibold text-white" : p.hecho ? "bg-primario-suave text-primario" : "border border-border text-muted-foreground"}`}>
              {p.hecho ? "✓ " : ""}
              {p.texto}
            </li>
          ))}
        </ol>
      )}
      <p className="m-0 text-[13px]">
        Entrega: <b>{c.nuevoCantidad} × {c.nuevo}</b> · Retira: <b>{c.retira ? `${c.originalCantidad} × ${c.original}` : "Nada"}</b>
        {c.guia ? <span className="text-muted-foreground"> · guía {c.guia}</span> : null}
      </p>
      {!cancelado && (
        <div className="grid gap-2 @lg:grid-cols-2">
          <div className="flex flex-col gap-1 rounded-md border border-border bg-primario-suave/40 px-3 py-2 text-xs text-foreground-soft">
            <b className="text-[13px] text-foreground">Pedido original {numeroOriginal}</b>
            <span>Conserva su venta y su flete.</span>
            <span>{textoCostoOriginal(c.retira, c.retiroEstado)}</span>
          </div>
          <div className="flex flex-col gap-1 rounded-md border border-border bg-primario-suave/40 px-3 py-2 text-xs text-foreground-soft">
            <b className="text-[13px] text-foreground">Pedido de cambio {c.numero}</b>
            <span>Flete del cambio{c.retira ? " y del retiro" : ""} (al cerrar el reparto) y costo del producto nuevo.</span>
            <span>{c.cobroTotal ? `Cobrar al cliente al entregar: ${plata(c.cobroTotal)}` : "Sin cobro al cliente (lo cubre la tienda)."}</span>
          </div>
        </div>
      )}
      {(c.nota || c.fueraDePlazo || c.abierto) && (
        <p className="m-0 text-xs text-muted-foreground">
          {[c.abierto ? "Producto abierto o usado" : null, c.fueraDePlazo ? "Fuera de los 10 días" : null, c.nota ? `Nota: ${c.nota}` : null].filter(Boolean).join(" · ")}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>
          {c.creadoPor ?? "—"} · {momento(c.creadoEn)}
        </span>
        {!cancelado && (
          <Link href={`/imprimir/cambio/${c.id}`} target="_blank" className={`ml-auto inline-flex min-h-8 items-center rounded-md border border-border bg-card px-3 font-semibold text-foreground hover:bg-primario-suave ${anilloFoco}`}>
            Imprimir ticket
          </Link>
        )}
        {puedeCancelar && c.estadoBase === "por_despachar" && !cancelando && (
          <button type="button" onClick={() => setCancelando(true)} className={`inline-flex min-h-8 items-center rounded-md px-2 font-semibold text-destructive hover:bg-destructive-soft ${anilloFoco}`}>
            Cancelar cambio
          </button>
        )}
      </div>
      {cancelando && (
        <form onSubmit={cancelar} className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor={`cancelar-${c.id}`}>
            Por qué se cancela
          </label>
          <input id={`cancelar-${c.id}`} required minLength={5} maxLength={300} autoFocus value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Por qué se cancela (ej.: el cliente ya no lo quiere)" className={`${fieldClassSm} min-w-0 flex-1 basis-60`} />
          <button type="submit" disabled={pendiente} className={`inline-flex min-h-8 items-center rounded-md bg-destructive px-3 text-xs font-semibold text-white disabled:opacity-40 ${anilloFoco}`}>
            {pendiente ? "Cancelando…" : "Cancelar cambio"}
          </button>
          <button type="button" onClick={() => setCancelando(false)} className={`inline-flex min-h-8 items-center rounded-md px-2 text-xs text-muted-foreground hover:text-foreground ${anilloFoco}`}>
            Volver
          </button>
        </form>
      )}
    </div>
  );
}

function FormularioCambio({ ordenId, soloEquivocado, onCerrar }: { ordenId: string; soloEquivocado: boolean; onCerrar: () => void }) {
  const releer = useReleerPedido();
  const { mostrarToast } = useToast();
  const [datos, setDatos] = useState<DatosGenerarCambio | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, iniciarCarga] = useTransition();
  const [creando, iniciar] = useTransition();
  const [tipo, setTipo] = useState<TipoCambio>("otro");
  const [motivo, setMotivo] = useState<MotivoCambio | null>(soloEquivocado ? "equivocado" : null);
  const [linea, setLinea] = useState<number | null>(null);
  const [cantidad, setCantidad] = useState(1);
  const [variante, setVariante] = useState<string | null>(null);
  const [abiertoProd, setAbiertoProd] = useState(false);
  const [retira, setRetira] = useState(true);
  const [nota, setNota] = useState("");

  useEffect(() => {
    iniciarCarga(async () => {
      const r = await datosParaCambio(ordenId);
      if (!("lineas" in r)) return setError(r.error);
      setDatos(r);
      if (r.error) setError(r.error);
      const primera = r.lineas.find((x) => !x.motivo);
      if (primera) setLinea(primera.linea);
    });
  }, [ordenId]);

  const l = datos?.lineas.find((x) => x.linea === linea) ?? null;
  const opciones = l ? l.opciones[tipo] : [];
  const elegida = tipo === "mismo" ? (opciones[0] ?? null) : (opciones.find((o) => o.varianteId === variante) ?? null);
  const cobro = motivo && datos ? cobroCambio({ motivo, zona: datos.zona, abierto: abiertoProd }) : null;
  const sinStockElegida = !!elegida && elegida.disponible !== null && elegida.disponible < cantidad;
  const falta = !l ? "Elige el producto del pedido que se cambia." : !motivo ? "Elige el motivo." : !elegida ? (tipo === "otro" ? "Elige por cuál producto lo cambia." : tipo === "variante" ? "Elige la variante." : "Este producto no se puede reenviar.") : sinStockElegida ? "No hay stock de ese producto." : cobro && "error" in cobro ? cobro.error : null;

  function crear() {
    if (falta || !l || !motivo || !elegida) return;
    iniciar(async () => {
      const r = await crearCambio({ ordenId, linea: l.linea, tipo, varianteId: elegida.varianteId, cantidad, motivo, abierto: abiertoProd, retira, nota });
      if ("error" in r) return mostrarToast(r.error, "destructive");
      mostrarToast(r.texto);
      onCerrar();
      await releer();
    });
  }

  return (
    <section aria-label="Generar cambio" className="flex flex-col gap-4 rounded-lg border border-primario/30 bg-primario-suave/30 p-4">
      <div className="flex items-center justify-between gap-2">
        <h4 className="m-0 text-[15px] font-semibold">Generar cambio {datos?.numeroSiguiente ? <span className="text-primario">{datos.numeroSiguiente}</span> : null}</h4>
        <button type="button" onClick={onCerrar} className={`inline-flex min-h-8 items-center rounded-md px-2 text-sm text-muted-foreground hover:text-foreground ${anilloFoco}`}>
          Cerrar
        </button>
      </div>
      {cargando && !datos && <p className="m-0 text-sm text-muted-foreground">Buscando los productos del mismo precio y su stock…</p>}
      {error && (
        <p role="alert" className="m-0 rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      {datos && !datos.error && (
        <>
          <p role={datos.plazo.fuera ? "alert" : undefined} className={`m-0 rounded-md px-3 py-2 text-[13px] ${datos.plazo.fuera ? "bg-destructive-soft font-semibold text-destructive" : "bg-card text-foreground-soft"}`}>
            {datos.plazo.texto}
          </p>

          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-1.5 text-[13px] font-semibold">1. ¿Qué tipo de cambio?</legend>
            <div className="grid gap-2 @lg:grid-cols-3">
              {TIPOS_CAMBIO.map((t) => (
                <button key={t.id} type="button" aria-pressed={tipo === t.id} onClick={() => { setTipo(t.id); setVariante(null); }} className={tarjetaOpcion(tipo === t.id, false)}>
                  <span className="flex flex-col">
                    <span className="font-semibold">{t.titulo}</span>
                    <span className="text-xs font-normal text-muted-foreground">{t.detalle}</span>
                  </span>
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-1.5 text-[13px] font-semibold">2. Motivo</legend>
            <div className="flex flex-wrap gap-1.5">
              {MOTIVOS_CAMBIO.map((m) => (
                <button key={m.id} type="button" aria-pressed={motivo === m.id} disabled={soloEquivocado && m.id !== "equivocado"} onClick={() => setMotivo(m.id)} className={`${pastilla(motivo === m.id)} disabled:cursor-not-allowed disabled:opacity-40`}>
                  {m.texto}
                </button>
              ))}
            </div>
            {motivo && (
              <p className="m-0 text-xs text-foreground-soft">
                {esDelCliente(motivo)
                  ? "Decisión del cliente: paga un solo envío por el cambio (ida y vuelta): $3.50 en ciudad o $6.50 en el interior, más $6.50 si lo abrió o usó."
                  : `Error de la empresa: lo cubre la tienda${motivo === "equivocado" ? "; si el cliente abrió o usó el producto que no pidió, paga $6.50 por el sello" : ""}. Solo si llegó así; si se dañó después de entregado, es decisión del cliente.`}
              </p>
            )}
          </fieldset>

          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-1.5 text-[13px] font-semibold">3. ¿Qué producto del pedido se cambia?</legend>
            {datos.lineas.map((x) => (
              <button key={x.linea} type="button" aria-pressed={linea === x.linea} disabled={!!x.motivo} onClick={() => { setLinea(x.linea); setVariante(null); setCantidad(1); }} className={tarjetaOpcion(linea === x.linea, !!x.motivo)}>
                <span className="min-w-0 flex-1">
                  {x.producto}
                  <span className="block text-xs font-normal text-muted-foreground">{x.motivo ?? `${x.cantidad} u.${x.unidades !== x.cantidad ? ` (${x.unidades} unidades, oferta)` : ""}${x.precio !== null ? ` · ${plata(x.precio)}` : ""}`}</span>
                </span>
              </button>
            ))}
            {l && l.cantidad > 1 && (
              <label className="flex items-center gap-2 text-[13px]">
                Cantidad a cambiar
                <select value={cantidad} onChange={(e) => setCantidad(Number(e.target.value))} className={`${fieldClassSm} w-20`}>
                  {Array.from({ length: l.cantidad }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </fieldset>

          {l && tipo !== "mismo" && (
            <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
              <legend className="mb-1.5 text-[13px] font-semibold">4. {tipo === "variante" ? "Otras variantes del mismo producto" : `Productos de la tienda a ${l.precio !== null ? plata(l.precio) : "el mismo precio"}`}</legend>
              {!opciones.length && <p className="m-0 text-xs text-muted-foreground">{tipo === "variante" ? "Este producto no tiene otras variantes activas en Shopify." : "No hay otros productos activos con el mismo precio."}</p>}
              <div className="grid max-h-72 gap-1.5 overflow-y-auto @lg:grid-cols-2">
                {opciones.map((o) => {
                  const sin = o.disponible !== null && o.disponible < cantidad;
                  return (
                    <button key={o.varianteId} type="button" aria-pressed={variante === o.varianteId} disabled={sin} onClick={() => setVariante(o.varianteId)} className={tarjetaOpcion(variante === o.varianteId, sin)}>
                      <span className="min-w-0 flex-1">
                        {o.nombre}
                        <span className={`block text-xs font-normal ${sin ? "text-destructive" : "text-muted-foreground"}`}>
                          {o.disponible === null ? "stock sin dato" : sin ? "Sin stock" : `${o.disponible} en bodega`}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {opciones.some((o) => o.disponible !== null && o.disponible < cantidad) && <p className="m-0 text-xs text-muted-foreground">Los que no tienen stock se ven, pero no se eligen: arriba están los del mismo precio que sí tienen.</p>}
            </fieldset>
          )}
          {l && tipo === "mismo" && elegida && (
            <p className="m-0 text-xs text-muted-foreground">
              Se reenvía {elegida.nombre} · {elegida.disponible === null ? "stock sin dato" : sinStockElegida ? <span className="text-destructive">sin stock en bodega</span> : `${elegida.disponible} en bodega`}
            </p>
          )}

          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-1.5 text-[13px] font-semibold">5. Estado del producto y retiro</legend>
            <label className="flex items-start gap-2 text-[13px]">
              <input type="checkbox" checked={abiertoProd} onChange={(e) => setAbiertoProd(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--primario)]" />
              <span>
                <b>El producto está abierto o usado</b>
                <span className="block text-xs text-muted-foreground">Solo como última opción: cargo de $6.50 (si es decisión del cliente o un envío equivocado que el cliente abrió).</span>
              </span>
            </label>
            <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
              <span className="mr-1">¿Se retira el original?</span>
              <button type="button" aria-pressed={retira} onClick={() => setRetira(true)} className={pastilla(retira)}>
                Sí, se retira
              </button>
              <button type="button" aria-pressed={!retira} onClick={() => setRetira(false)} className={pastilla(!retira)}>
                No se retira
              </button>
            </div>
            <p className="m-0 text-xs text-muted-foreground">{retira ? "El repartidor entrega el cambio y se lleva el original; al llegar a bodega se marca «Retiro recibido»." : "Solo se entrega el cambio: el original se queda con el cliente (su costo queda como pérdida)."}</p>
          </fieldset>

          <label className="flex flex-col gap-1 text-[13px] font-semibold">
            6. Nota para despacho (opcional)
            <textarea rows={2} maxLength={500} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ej.: cliente en casa después de las 2 p. m.; el original viene con la caja." className={`${fieldClassSm} resize-y font-normal`} />
          </label>

          <div className="flex flex-col gap-2 border-t border-border pt-3">
            <span className="text-[13px] font-semibold">Se crea el pedido de cambio {datos.numeroSiguiente}</span>
            <div className="grid gap-2 @lg:grid-cols-3">
              <Resumen titulo="Despacho entrega" valor={elegida ? `${cantidad} × ${elegida.nombre}` : "—"} />
              <Resumen titulo="Despacho retira" valor={retira && l ? `${cantidad} × ${l.producto}` : "Nada"} />
              <Resumen titulo="Cobrar al cliente" valor={!cobro ? "—" : "error" in cobro ? "—" : cobro.texto} />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={crear} disabled={!!falta || creando} className={`inline-flex min-h-10 items-center rounded-md bg-primario px-5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40 ${anilloFoco}`}>
                {creando ? "Creando…" : "Crear cambio"}
              </button>
              {falta && <span className="text-xs text-muted-foreground">{falta}</span>}
              {datos.bodega && <span className="text-xs text-muted-foreground">Stock de {datos.bodega}</span>}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

function Resumen({ titulo, valor }: { titulo: string; valor: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-md border border-border bg-card px-3 py-2">
      <span className="text-xs text-muted-foreground">{titulo}</span>
      <span className="text-[13px] font-semibold">{valor}</span>
    </div>
  );
}
