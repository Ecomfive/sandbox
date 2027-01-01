"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { anilloFoco, fieldClass, labelClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { plata } from "@/lib/conciliacion/cobros-tiendas";
import type { ComprobanteVista } from "@/lib/conciliacion/cobros-tiendas-datos";
import type { FilaCobro } from "@/lib/conciliacion/cobros-vista";
import { desconciliarTransaccionCobro } from "./actions";
import { ConciliarAMano } from "./conciliar-a-mano";
import { Bloque, claseBoton, dato, EstadoDeFila, TablaPedidos, VerComprobante } from "./piezas";

/** Una transacción de Yappy o MiPOS: sus datos, sus pedidos y lo que se puede hacer con ella. */
export function DetalleTransaccion({ f, comprobantes, tiendas, puedeEscribir, abrirMano, alVerDeposito, alAcreditar }: { f: FilaCobro; comprobantes: ComprobanteVista[]; tiendas: { id: string; nombre: string }[]; puedeEscribir: boolean; abrirMano: boolean; alVerDeposito: (() => void) | null; alAcreditar: () => void }) {
  const t = f.transaccion!;
  const hecha = f.pedidos.length > 0;
  const sePuede = puedeEscribir && !hecha && !!t.lineaId;
  const [forma, setForma] = useState<"mano" | "desconciliar" | null>(abrirMano && sePuede ? "mano" : null);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const router = useRouter();
  const { mostrarToast } = useToast();
  const suyos = comprobantes.filter((c) => f.pedidos.some((p) => p.comprobanteId === c.id));

  async function desconciliar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const motivo = String(new FormData(e.currentTarget).get("motivo") ?? "");
    setEnviando(true);
    setError(null);
    try {
      const r = await desconciliarTransaccionCobro(t.id, motivo);
      if ("error" in r) return setError(r.error);
      mostrarToast(`Desconciliada: ${r.pedidos === 1 ? "su pedido vuelve" : "sus pedidos vuelven"} a «no acreditado».${r.pagados.length ? ` ${r.pagados.join(", ")} ${r.pagados.length === 1 ? "sigue" : "siguen"} «Pagado» en Shopify.` : ""}`, "success");
      setForma(null);
      router.refresh();
    } catch {
      setError("Se cortó la conexión. Vuelve a intentarlo.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <article aria-label={`Transacción de ${plata(t.monto)}`} className="flex flex-col">
      <header className="flex flex-col gap-1 px-4 py-3">
        <div className="flex items-start justify-between gap-3">
          <h2 className="m-0 text-xl font-semibold tabular-nums">{plata(t.monto)}</h2>
          <EstadoDeFila estado={f.estado} />
        </div>
        {f.nota && <p className="m-0 text-sm break-words">{f.nota}</p>}
      </header>
      <Bloque titulo="Transacción">
        <dl className="m-0 flex flex-col gap-1 text-sm">
          {dato("De", f.de)}
          {dato("Fecha", `${t.fecha.slice(8, 10)}/${t.fecha.slice(5, 7)}/${t.fecha.slice(0, 4)} ${t.hora ?? ""}`)}
          {dato("Confirmación", t.referencia)}
          {dato("Tarjeta", t.ultimos4 && `•••• ${t.ultimos4}`)}
        </dl>
        {f.observacion && <p className="m-0 text-sm break-words">{f.observacion}</p>}
        {(alVerDeposito || suyos.length > 0) && (
          <div className="flex flex-wrap gap-2">
            {suyos.map((c) => (
              <VerComprobante key={c.id} id={c.id} pdf={c.pdf} nombre={c.pedido ? `pedido ${c.pedido}` : plata(t.monto)} />
            ))}
            {alVerDeposito && (
              <button type="button" onClick={alVerDeposito} className={claseBoton}>
                Ver su depósito
              </button>
            )}
          </div>
        )}
      </Bloque>
      {hecha && <TablaPedidos pedidos={f.pedidos} titulo="Pedidos" puedeEscribir={puedeEscribir} />}
      {(sePuede || (puedeEscribir && hecha)) && (
        <div className="flex flex-col gap-3 border-t border-border px-4 py-3">
          <div>
            <button type="button" aria-expanded={!!forma} onClick={() => setForma((x) => (x ? null : hecha ? "desconciliar" : "mano"))} className={claseBoton}>
              {hecha ? "Desconciliar" : "Conciliar a mano"}
            </button>
          </div>
          {forma === "mano" && <ConciliarAMano destino={{ cobro: t.id }} entro={t.monto} pedidos={[]} tienda={null} tiendas={tiendas} separaTiendas alCerrar={() => setForma(null)} alGuardar={alAcreditar} />}
          {forma === "desconciliar" && (
            <form onSubmit={desconciliar} className="flex flex-col gap-3 rounded-lg border border-border p-3">
              <label className="flex flex-col gap-1">
                <span className={labelClass}>Motivo</span>
                <textarea name="motivo" required maxLength={300} rows={2} className={fieldClass} />
              </label>
              {f.pedidos.some((p) => p.pagado) && <p className="m-0 text-sm">Los que ya están «Pagado» en Shopify siguen así: allá no se puede quitar.</p>}
              {error && <p role="alert" className="m-0 text-sm text-destructive">{error}</p>}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setForma(null)} disabled={enviando} className={`min-h-10 rounded-md px-3 text-sm text-muted-foreground hover:text-foreground ${anilloFoco}`}>
                  Cancelar
                </button>
                <Button type="submit" disabled={enviando}>{enviando ? "Guardando…" : "Desconciliar"}</Button>
              </div>
            </form>
          )}
        </div>
      )}
    </article>
  );
}
