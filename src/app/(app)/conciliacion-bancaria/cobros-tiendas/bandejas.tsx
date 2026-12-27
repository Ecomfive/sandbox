"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { TablaRep, type ColumnaRep } from "@/app/(app)/tienda-reporteria/tabla-rep";
import { Badge } from "@/components/ui/badge";
import { BarraAvance } from "@/components/ui/barra-avance";
import { Button } from "@/components/ui/button";
import { fieldClass, labelClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { Ventana } from "@/components/ui/ventana";
import { plata } from "@/lib/conciliacion/cobros-tiendas";
import type { ComprobanteVista, PedidoVista, TransaccionVista } from "@/lib/conciliacion/cobros-tiendas-datos";
import { asignarPedidoCobro, marcarPagadosCobros, releerComprobanteCobro } from "./actions";
import { claseBoton, EnlacesPedido, ORIGEN_COMPROBANTE, VerComprobante } from "./piezas";

const NOMBRE = { yappy: "Yappy", mipos: "MiPOS" } as const;
const PAGAR_POR_VEZ = 8;
const SE_CORTO = "Se cortó la conexión. Vuelve a intentarlo.";
const dia = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Cada cobro de Yappy y MiPOS con su pedido; el que no lo tiene se asigna a mano. */
export function Transacciones({ transacciones, puedeEscribir, alAcreditar }: { transacciones: TransaccionVista[]; puedeEscribir: boolean; alAcreditar: () => void }) {
  const [soloSin, setSoloSin] = useState(false);
  const [asignar, setAsignar] = useState<TransaccionVista | null>(null);
  const filas = soloSin ? transacciones.filter((t) => !t.pedido) : transacciones;
  const estado = (t: TransaccionVista) => (t.pedido ? "Con pedido" : t.lineaId ? "Sin pedido" : "Sin depósito en el banco");
  const columnas: ColumnaRep<TransaccionVista>[] = [
    { id: "fecha", titulo: "Fecha", valor: (t) => t.fecha, celda: (t) => <span className="whitespace-nowrap tabular-nums">{dia(t.fecha)} {t.hora ?? ""}</span> },
    { id: "fuente", titulo: "De", valor: (t) => NOMBRE[t.fuente] },
    { id: "referencia", titulo: "Confirmación", valor: (t) => t.referencia },
    { id: "tarjeta", titulo: "Tarjeta", valor: (t) => t.ultimos4, celda: (t) => (t.ultimos4 ? `•••• ${t.ultimos4}` : "—") },
    { id: "monto", titulo: "Monto", valor: (t) => t.monto, celda: (t) => plata(t.monto), derecha: true },
    { id: "pedido", titulo: "Pedido", valor: (t) => (t.pedido ? `#${t.pedido}` : null), celda: (t) => (t.pedido ? `#${t.pedido}` : puedeEscribir && t.lineaId ? <button type="button" onClick={() => setAsignar(t)} className={`${claseBoton} whitespace-nowrap`}>Elegir pedido<span className="sr-only"> de {t.referencia ?? plata(t.monto)}</span></button> : "—") },
    { id: "estado", titulo: "Estado", valor: estado, celda: (t) => <Badge tone={t.pedido ? "success" : t.lineaId ? "warning" : "neutral"}>{estado(t)}</Badge> },
    { id: "nota", titulo: "Nota", valor: (t) => (t.pedido ? t.comentario : (t.motivo ?? t.comentario)), celda: (t) => <span className="block min-w-56">{(t.pedido ? t.comentario : (t.motivo ?? t.comentario)) ?? "—"}</span> },
  ];
  return (
    <>
      <TablaRep
        clave="transacciones-yappy-mipos"
        etiqueta="Transacciones Yappy y MiPOS"
        filas={filas}
        columnas={columnas}
        llave={(t) => t.id}
        vacio={soloSin && transacciones.length ? "Todas tienen su pedido." : "Todavía no hay reportes de Yappy ni de MiPOS en este mes."}
        extra={
          <label className="flex min-h-9 items-center gap-2 text-sm">
            <input type="checkbox" checked={soloSin} onChange={(e) => setSoloSin(e.target.checked)} className="h-4 w-4" />
            Solo las que no tienen pedido
          </label>
        }
      />
      {asignar && <Asignar t={asignar} alCerrar={() => setAsignar(null)} alAcreditar={alAcreditar} />}
    </>
  );
}

function Asignar({ t, alCerrar, alAcreditar }: { t: TransaccionVista; alCerrar: () => void; alAcreditar: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [diferencia, setDiferencia] = useState<number | null>(null);
  const [enviando, setEnviando] = useState(false);
  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setEnviando(true);
    setError(null);
    try {
      const r = await asignarPedidoCobro(t.id, String(f.get("pedido")), String(f.get("motivo")), diferencia !== null);
      if ("error" in r) setError(r.error);
      else if ("diferencia" in r) setDiferencia(r.diferencia);
      else {
        alCerrar();
        alAcreditar();
      }
    } catch {
      setError(SE_CORTO);
    } finally {
      setEnviando(false);
    }
  }
  return (
    <Ventana abierto alCerrar={alCerrar} titulo="Elegir el pedido">
      <form onSubmit={enviar} onChange={() => diferencia !== null && setDiferencia(null)} className="flex flex-col gap-4 p-4">
        <p className="m-0 text-sm">
          {NOMBRE[t.fuente]} de <b className="font-semibold">{plata(t.monto)}</b> del {dia(t.fecha)}
          {t.referencia ? `, confirmación ${t.referencia}` : ""}.{t.motivo ? ` ${t.motivo}` : ""}
        </p>
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Pedido</span>
          <input name="pedido" required data-enfocar placeholder="148734" className={fieldClass} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Motivo</span>
          <textarea name="motivo" required maxLength={300} rows={2} className={fieldClass} />
        </label>
        {diferencia !== null && (
          <p role="alert" className="m-0 text-sm">
            El pedido no vale lo mismo: hay una diferencia de <b className="font-semibold">{diferencia > 0 ? "+" : "−"}{plata(Math.abs(diferencia))}</b>. Si está bien, vuelve a confirmar.
          </p>
        )}
        {error && <p role="alert" className="m-0 text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={alCerrar} disabled={enviando}>Cancelar</Button>
          <Button type="submit" disabled={enviando}>{enviando ? "Guardando…" : diferencia !== null ? "Aceptar la diferencia" : "Guardar"}</Button>
        </div>
      </form>
    </Ventana>
  );
}

type PorPagar = PedidoVista & { fechaBanco: string | null };

/** Los acreditados que faltan por pasar a «Pagado» en Shopify. Se eligen: allá no se puede deshacer. */
export function PorMarcarPagado({ pedidos, puedeEscribir }: { pedidos: PorPagar[]; puedeEscribir: boolean }) {
  const [elegidos, setElegidos] = useState<ReadonlySet<string>>(new Set());
  const [avance, setAvance] = useState<{ hecho: number; total: number } | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [fallas, setFallas] = useState<{ numero: string; error: string }[]>([]);
  const router = useRouter();
  const { mostrarToast } = useToast();
  const marcados = pedidos.filter((p) => elegidos.has(p.ordenId));
  const cambiar = (id: string, si: boolean) =>
    setElegidos((antes) => {
      const n = new Set(antes);
      if (si) n.add(id);
      else n.delete(id);
      return n;
    });

  async function marcar() {
    setConfirmar(false);
    const ids = marcados.map((p) => p.ordenId);
    let hechos = 0;
    const malas: { numero: string; error: string }[] = [];
    setAvance({ hecho: 0, total: ids.length });
    try {
      for (let i = 0; i < ids.length; i += PAGAR_POR_VEZ) {
        const r = await marcarPagadosCobros(ids.slice(i, i + PAGAR_POR_VEZ));
        if ("error" in r) throw new Error(r.error);
        hechos += r.hechos.length;
        malas.push(...r.fallas);
        setAvance({ hecho: Math.min(ids.length, i + PAGAR_POR_VEZ), total: ids.length });
      }
      mostrarToast(`${hechos} ${hechos === 1 ? "pedido quedó" : "pedidos quedaron"} «Pagado» en Shopify.`, malas.length ? "info" : "success");
    } catch (e) {
      mostrarToast(e instanceof Error && e.message ? e.message : SE_CORTO, "destructive");
    } finally {
      setFallas(malas);
      setElegidos(new Set());
      setAvance(null);
      router.refresh();
    }
  }

  const columnas: ColumnaRep<PorPagar>[] = [
    ...(puedeEscribir ? [{ id: "elegir", titulo: "Elegir", valor: () => null, celda: (p: PorPagar) => <input type="checkbox" aria-label={`Elegir el pedido ${p.numero}`} checked={elegidos.has(p.ordenId)} disabled={!!avance} onChange={(e) => cambiar(p.ordenId, e.target.checked)} className="h-4 w-4" /> }] : []),
    { id: "pedido", titulo: "Pedido", valor: (p) => `#${p.numero}`, celda: (p) => <span className="flex flex-col"><b className="font-medium">#{p.numero}</b><EnlacesPedido p={p} /></span> },
    { id: "tienda", titulo: "Tienda", valor: (p) => p.tienda },
    { id: "banco", titulo: "Entró al banco", valor: (p) => p.fechaBanco, celda: (p) => (p.fechaBanco ? dia(p.fechaBanco) : "Acreditado a mano") },
    { id: "esperado", titulo: "Vale", valor: (p) => p.esperado, celda: (p) => plata(p.esperado), derecha: true },
    { id: "cobrado", titulo: "Cobrado", valor: (p) => p.cobrado, celda: (p) => plata(p.cobrado), derecha: true },
  ];
  return (
    <>
      {avance && <BarraAvance hecho={avance.hecho} total={avance.total} texto="Marcando «Pagado» en Shopify" etiqueta="Avance de Pagado en Shopify" unidad="pedidos" />}
      {fallas.length > 0 && (
        <ul role="alert" className="m-0 flex list-none flex-col gap-1 rounded-xl border border-border bg-card p-4 text-sm">
          {fallas.map((f) => (
            <li key={f.numero}>
              <b className="font-medium">#{f.numero}</b>: {f.error}
            </li>
          ))}
        </ul>
      )}
      <TablaRep
        clave="por-marcar-pagado"
        etiqueta="Pedidos por marcar Pagado"
        filas={pedidos}
        columnas={columnas}
        llave={(p) => p.ordenId}
        vacio="No hay pedidos acreditados por marcar «Pagado»."
        extra={
          puedeEscribir && pedidos.length ? (
            <>
              <button type="button" disabled={!!avance} onClick={() => setElegidos(marcados.length === pedidos.length ? new Set() : new Set(pedidos.map((p) => p.ordenId)))} className={claseBoton}>
                {marcados.length === pedidos.length ? "Quitar todos" : `Elegir los ${pedidos.length}`}
              </button>
              <Button type="button" disabled={!marcados.length || !!avance} onClick={() => setConfirmar(true)} className="min-h-9">
                {marcados.length ? `Marcar ${marcados.length} como «Pagado»` : "Marcar como «Pagado»"}
              </Button>
            </>
          ) : null
        }
      />
      <Ventana abierto={confirmar} alCerrar={() => setConfirmar(false)} titulo="Marcar «Pagado» en Shopify">
        <div className="flex flex-col gap-4 p-4">
          <p className="m-0 text-sm">
            {marcados.length === 1 ? `El pedido #${marcados[0].numero} pasa` : `${marcados.length} pedidos pasan`} a «Pagado», por {plata(marcados.reduce((t, p) => t + p.cobrado, 0))}. En Shopify no se puede deshacer.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setConfirmar(false)}>Cancelar</Button>
            <Button type="button" onClick={marcar} data-enfocar>Marcar «Pagado»</Button>
          </div>
        </div>
      </Ventana>
    </>
  );
}

/** Los comprobantes que la IA no pudo leer y los que se leyeron pero su dinero no aparece. */
export function ComprobantesSueltos({ sinLeer, sinCobro, puedeEscribir }: { sinLeer: ComprobanteVista[]; sinCobro: ComprobanteVista[]; puedeEscribir: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  async function releer(id: string) {
    const r = await releerComprobanteCobro(id).catch(() => ({ error: SE_CORTO }));
    if ("error" in r) return mostrarToast(r.error, "destructive");
    mostrarToast("Se leerá otra vez en el próximo cruce.", "info");
    router.refresh();
  }
  const filas = [...sinLeer.map((c) => ({ ...c, que: c.error ?? "No se pudo leer" })), ...sinCobro.map((c) => ({ ...c, que: "Su dinero no aparece en el banco ni en los reportes" }))];
  if (!filas.length) return null;
  const monto = (c: ComprobanteVista) => c.lectura?.monto ?? c.esperado;
  const columnas: ColumnaRep<(typeof filas)[number]>[] = [
    { id: "origen", titulo: "Comprobante", valor: (c) => ORIGEN_COMPROBANTE[c.origen] },
    { id: "pedido", titulo: "Pedido", valor: (c) => (c.pedido ? `#${c.pedido}` : null) },
    { id: "tienda", titulo: "Tienda", valor: (c) => c.tienda },
    { id: "fecha", titulo: "Fecha", valor: (c) => c.lectura?.fecha ?? null, celda: (c) => (c.lectura?.fecha ? dia(c.lectura.fecha) : "—") },
    { id: "monto", titulo: "Monto", valor: monto, celda: (c) => (monto(c) === null ? "—" : plata(monto(c)!)), derecha: true },
    { id: "que", titulo: "Qué pasa", valor: (c) => c.que, celda: (c) => <span className="block min-w-56">{c.que}</span> },
    {
      id: "accion",
      titulo: "",
      valor: () => null,
      celda: (c) => (
        <span className="flex flex-wrap gap-2">
          <VerComprobante id={c.id} pdf={c.pdf} nombre={c.pedido ? `pedido ${c.pedido}` : ORIGEN_COMPROBANTE[c.origen]} />
          {puedeEscribir && c.estado === "error" && (
            <button type="button" onClick={() => releer(c.id)} className={claseBoton}>
              Leer otra vez
            </button>
          )}
        </span>
      ),
    },
  ];
  return (
    <section className="flex flex-col gap-2">
      <h2 className="m-0 text-base font-semibold">Comprobantes sin su cobro</h2>
      <TablaRep clave="comprobantes-sin-cobro" etiqueta="Comprobantes sin su cobro" filas={filas} columnas={columnas} llave={(c) => c.id} vacio="" />
    </section>
  );
}
