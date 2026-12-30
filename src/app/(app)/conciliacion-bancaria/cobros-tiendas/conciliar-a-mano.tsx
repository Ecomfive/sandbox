"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { anilloFoco, fieldClass, labelClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { plata } from "@/lib/conciliacion/cobros-tiendas";
import { observacionEscrita, PREFIJO_MANUAL } from "@/lib/conciliacion/cobros-vista";
import { asignarPedidosCobro, conciliarCobroAMano, revisarPedidosCobro, type DestinoCobro, type PedidoPorConfirmar } from "./actions";
import { gruposDe, PedidosPorTienda, textoDeGrupos, type GrupoTienda } from "./pedidos-por-tienda";

const SE_CORTO = "Se cortó la conexión. Vuelve a intentarlo.";

/** El mismo formulario para el banco, Yappy y MiPOS (30 dic 2026, pedido de María José): pedidos, tienda y observación; se ven los pedidos y la suma antes de guardar. */
export function ConciliarAMano({ destino, entro, pedidos, tienda, tiendas, separaTiendas, alCerrar, alGuardar }: { destino: DestinoCobro; entro: number; pedidos: { numero: string; tienda: string }[]; tienda: string | null; tiendas: { id: string; nombre: string }[]; separaTiendas: boolean; alCerrar: () => void; alGuardar: () => void }) {
  const [grupos, setGrupos] = useState<GrupoTienda[]>(() => gruposDe(pedidos, tienda));
  const [observacion, setObservacion] = useState(PREFIJO_MANUAL);
  const [revision, setRevision] = useState<{ pedidos: PedidoPorConfirmar[]; suma: number; diferencia: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const { mostrarToast } = useToast();

  // Un Yappy o un cobro con tarjeta que paga varios pedidos los paga completos.
  const noSuma = !!revision && revision.diferencia !== 0 && "cobro" in destino && revision.pedidos.length > 1;

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (grupos.some((g) => g.numeros.trim() && !g.tienda)) return setError("Elige la tienda de los pedidos.");
    if (!observacionEscrita(observacion)) return setError("Escribe en la observación por qué son esos pedidos.");
    setEnviando(true);
    setError(null);
    try {
      const texto = textoDeGrupos(grupos);
      if (!revision) {
        const r = await revisarPedidosCobro(destino, texto);
        return "error" in r ? setError(r.error) : setRevision(r);
      }
      const acepta = revision.diferencia !== 0;
      const r = "linea" in destino ? await conciliarCobroAMano(destino.linea, texto, observacion, acepta) : await asignarPedidosCobro(destino.cobro, texto, observacion, acepta);
      if ("error" in r) return setError(r.error);
      if ("diferencia" in r) return setError("El monto cambió mientras lo revisabas. Vuelve a ver los pedidos.");
      mostrarToast("Conciliado a mano. Sus pedidos se acreditan ahora.", "success");
      alGuardar();
    } catch {
      setError(SE_CORTO);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={enviar} aria-label="Conciliar a mano" className="flex flex-col gap-3 rounded-lg border border-border p-3">
      <PedidosPorTienda
        lineaId={"linea" in destino ? destino.linea : null}
        grupos={grupos}
        tiendas={tiendas}
        separaTiendas={separaTiendas}
        revision={revision}
        entro={entro}
        alCambiar={(g) => {
          setGrupos(g);
          setRevision(null);
          setError(null);
        }}
      />
      <label className="flex flex-col gap-1">
        <span className={labelClass}>Observación</span>
        <textarea required maxLength={300} rows={2} value={observacion} onChange={(e) => setObservacion(e.target.value)} className={fieldClass} />
      </label>
      {revision && revision.diferencia !== 0 && (
        <p role="alert" className="m-0 text-sm">
          Los pedidos no suman lo que entró: la diferencia es de <b className="font-semibold">{plata(Math.abs(revision.diferencia))}</b>.{noSuma ? " Con varios pedidos, la suma tiene que dar lo que entró." : ""}
        </p>
      )}
      {error && <p role="alert" className="m-0 text-sm text-destructive">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={alCerrar} disabled={enviando} className={`min-h-10 rounded-md px-3 text-sm text-muted-foreground hover:text-foreground ${anilloFoco}`}>
          Cancelar
        </button>
        <Button type="submit" disabled={enviando || noSuma}>
          {enviando ? "Un momento…" : !revision ? "Ver los pedidos" : revision.diferencia && !noSuma ? "Conciliar con esa diferencia" : "Conciliar"}
        </Button>
      </div>
    </form>
  );
}
