"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cambiarEstadoDespacho } from "@/app/(app)/despacho-ciudad/actions";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { Ventana } from "@/components/ui/ventana";
import type { FilaTablero } from "@/lib/despacho/datos";
import { nombreEstado } from "@/lib/despacho/etiquetas";
import { POR_QUE_DESPACHO } from "@/lib/despacho/fichas-despacho";
import { FORMAS_PAGO, MOTIVOS, MOTIVOS_DEVOLVER, MOTIVO_REPROGRAMO, PREVIO_PAGO, tipoReparto } from "@/lib/despacho/panel-repartidor";

type Estado = "RECOLECTADO" | "ENTREGADO" | "FALLIDO" | "POSPUESTO";
const ESTADOS: Estado[] = ["RECOLECTADO", "ENTREGADO", "FALLIDO", "POSPUESTO"];

const opcion = (activa: boolean) =>
  `min-h-8 rounded-md px-2.5 text-xs font-semibold ${anilloFoco} ${activa ? "border-2 border-primario bg-primario/10 text-primario" : "border border-border bg-card text-foreground hover:bg-muted"}`;

/**
 * Ficha B (29 dic 2026, pedido de María José): Despacho cambia el estado a mano. Se abre al tocar el estado en la tabla (o con «Sí lo entregó, marcó
 * mal» en un paquete que falta). Cada estado pide lo suyo y siempre el porqué; el cambio queda en la actividad y el delivery lo ve en su app.
 */
export function CambiarEstado({ fila, estadoInicial, porQueInicial, alCerrar }: { fila: FilaTablero; estadoInicial: Estado; porQueInicial?: string; alCerrar: () => void }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [guardando, iniciar] = useTransition();
  const reparto = !!tipoReparto(fila.formaPago);
  const [estado, setEstado] = useState<Estado>(estadoInicial);
  const formas = [
    ...FORMAS_PAGO.filter((f) => !(f.id === "yappy" && /NUVO/i.test(fila.tienda ?? "")) && !(f.id === "mipos" && /CLICK\s*SI/i.test(fila.tienda ?? ""))).map((f) => ({ valor: f.etiqueta, texto: f.nombre.replace(" (tarjeta)", "") })),
    { valor: PREVIO_PAGO, texto: "Ya estaba pagado" },
  ];
  const [forma, setForma] = useState<string>(formas.some((f) => f.valor === fila.formaPago) ? fila.formaPago! : "EFECTIVO");
  const [cobrado, setCobrado] = useState(fila.cobrado !== null ? fila.cobrado.toFixed(2) : fila.porCobrar !== null ? fila.porCobrar.toFixed(2) : "");
  const [motivo, setMotivo] = useState("");
  const [fecha, setFecha] = useState("");
  const [porQue, setPorQue] = useState(porQueInicial ?? "");
  const [otro, setOtro] = useState("");

  const guardar = () =>
    iniciar(async () => {
      const r = await cambiarEstadoDespacho(fila.itemId, { estado, forma: reparto ? undefined : forma, cobrado, motivo, fecha, porQue, otro });
      if (r.error) {
        mostrarToast(r.error, "destructive");
        if (!r.error.startsWith("Se cambió")) return;
      } else mostrarToast(`#${fila.numero}: ${nombreEstado(estado, reparto ? fila.formaPago : forma)}.`);
      router.refresh();
      alCerrar();
    });

  const motivos: readonly string[] = estado === "FALLIDO" ? MOTIVOS : estado === "POSPUESTO" ? MOTIVOS_DEVOLVER : [];
  return (
    <Ventana abierto alCerrar={alCerrar} titulo={`Cambiar el estado del #${fila.numero}`} ancho="sm">
      <div className="flex flex-col gap-3 text-[13px]">
        <p className="m-0 text-xs text-muted-foreground">
          Ahora: <b>{nombreEstado(fila.estado, fila.formaPago) || "sin estado"}</b>. Lo normal es que lo marque el delivery en su app: aquí se cambia solo si se equivocó o no pudo usarla.
        </p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Estado nuevo">
          {ESTADOS.map((e) => (
            <button key={e} type="button" aria-pressed={estado === e} onClick={() => { setEstado(e); setMotivo(""); }} className={opcion(estado === e)}>
              {nombreEstado(e, fila.formaPago)}
            </button>
          ))}
        </div>

        {estado === "ENTREGADO" && !reparto && (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">Forma de pago</span>
            <div className="flex flex-wrap gap-1.5">
              {formas.map((f) => (
                <button key={f.valor} type="button" aria-pressed={forma === f.valor} onClick={() => setForma(f.valor)} className={opcion(forma === f.valor)}>
                  {f.texto}
                </button>
              ))}
            </div>
          </div>
        )}
        {estado === "ENTREGADO" && forma !== PREVIO_PAGO && (
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold">{reparto ? "Monto cobrado (si cobró algo)" : "Monto cobrado"}</span>
            <input inputMode="decimal" value={cobrado} onChange={(e) => setCobrado(e.target.value)} className={`${fieldClassSm} w-32`} />
          </label>
        )}
        {motivos.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">{estado === "FALLIDO" ? "Motivo del fallido" : "¿Por qué vuelve a bodega?"}</span>
            <div className="flex flex-wrap gap-1.5">
              {motivos.map((m) => (
                <button key={m} type="button" aria-pressed={motivo === m} onClick={() => setMotivo(m)} className={opcion(motivo === m)}>
                  {m}
                </button>
              ))}
            </div>
          </div>
        )}
        {estado === "POSPUESTO" && motivo === MOTIVO_REPROGRAMO && (
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold">¿Para cuándo?</span>
            <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={`${fieldClassSm} w-44`} />
          </label>
        )}

        <div className="flex flex-col gap-1.5 border-t border-border pt-2">
          <span className="text-xs font-semibold">¿Por qué lo cambias tú?</span>
          <div className="flex flex-wrap gap-1.5">
            {POR_QUE_DESPACHO.map((p) => (
              <button key={p} type="button" aria-pressed={porQue === p} onClick={() => setPorQue(p)} className={opcion(porQue === p)}>
                {p}
              </button>
            ))}
          </div>
          {porQue === "Otro" && <input value={otro} onChange={(e) => setOtro(e.target.value)} maxLength={200} placeholder="Ej.: lo llevó otro delivery" className={fieldClassSm} aria-label="Por qué lo cambias" />}
        </div>
        <p className="m-0 text-xs text-muted-foreground">Queda el antes, el después, quién y a qué hora. Con las cuentas del día ya cerradas, solo lo cambia Administración.</p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={alCerrar} className={`min-h-9 rounded-md border border-border bg-card px-3 text-xs font-medium hover:bg-muted ${anilloFoco}`}>
            Cancelar
          </button>
          <button type="button" disabled={guardando || !porQue} onClick={guardar} className={`boton-neon min-h-9 rounded-md px-3 text-xs font-semibold text-white disabled:opacity-50 ${anilloFoco}`}>
            {guardando ? "Guardando…" : "Guardar el cambio"}
          </button>
        </div>
      </div>
    </Ventana>
  );
}
