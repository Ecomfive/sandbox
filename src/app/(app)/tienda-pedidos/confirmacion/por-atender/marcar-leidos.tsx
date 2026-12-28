"use client";

import { useRef, useState } from "react";
import { BarraAvance } from "@/components/ui/barra-avance";
import { anilloFoco } from "@/components/ui/field";
import { marcarLeidosYaAtendidos, type ResultadoMarcarLeidos } from "../../chat-actions";

const LOTE = 10;

const base = `min-h-9 cursor-pointer rounded-md border px-3 text-sm font-medium disabled:cursor-default disabled:opacity-50 ${anilloFoco}`;
const boton = `${base} border-border-control bg-card text-foreground hover:bg-muted`;
// Dos clases de fondo y de texto en el mismo botón se pisan: el principal no reutiliza `boton` (28 dic 2026: salía negro sobre negro).
const botonPrincipal = `${base} border-foreground bg-foreground text-background hover:opacity-90`;

/**
 * «Marcar como leídos los ya atendidos» (28 dic 2026, pedido de Jhokser): de la lista de chats que se ve, marca de una vez los que ya no esperan a una persona (su último mensaje es nuestro o del bot, o lo
 * último del cliente es un «Ok» o un «Gracias»). El servidor vuelve a leer cada conversación y deja como están los que tienen una pregunta, un dato, una foto o un audio. Va por tandas, con su avance.
 */
export function MarcarLeidosAtendidos({ chats, alTerminar }: { chats: { tiendaId: string; conversacion: number }[]; alTerminar: () => void }) {
  const [paso, setPaso] = useState<"ocioso" | "confirmando" | "marcando" | "listo">("ocioso");
  const [hecho, setHecho] = useState(0);
  const [total, setTotal] = useState(0);
  const [resumen, setResumen] = useState<ResultadoMarcarLeidos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const detener = useRef(false);
  const [deteniendo, setDeteniendo] = useState(false);

  async function correr() {
    const cola = chats.map((c) => ({ tienda: c.tiendaId, conversacion: c.conversacion }));
    detener.current = false;
    setDeteniendo(false);
    setPaso("marcando");
    setHecho(0);
    setTotal(cola.length);
    setError(null);
    const suma: ResultadoMarcarLeidos = { marcados: 0, piden_persona: 0, errores: 0, primerError: null, detenido: false };
    for (let i = 0; i < cola.length && !detener.current; i += LOTE) {
      const lote = cola.slice(i, i + LOTE);
      const r = await marcarLeidosYaAtendidos(lote).catch(() => ({ error: "No se pudo comunicar con el servidor." }));
      if ("error" in r) {
        setError(r.error);
        break;
      }
      suma.marcados += r.marcados;
      suma.piden_persona += r.piden_persona;
      suma.errores += r.errores;
      suma.primerError ??= r.primerError;
      setHecho(Math.min(cola.length, i + lote.length));
      if (r.detenido) {
        suma.detenido = true;
        break;
      }
    }
    setResumen(suma);
    setPaso("listo");
    alTerminar();
  }

  if (paso === "marcando")
    return (
      <BarraAvance
        hecho={hecho}
        total={total}
        unidad="chats"
        etiqueta="Marcando chats como leídos"
        texto="Revisando cada chat y marcando los que ya se atendieron…"
        alDetener={() => {
          detener.current = true;
          setDeteniendo(true);
        }}
        deteniendo={deteniendo}
      />
    );

  if (paso === "listo" && resumen)
    return (
      <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-4 py-2 text-sm">
        <span className="h-2 w-2 shrink-0 rounded-full bg-success" aria-hidden="true" />
        <span>
          {resumen.marcados} marcados como leídos · {resumen.piden_persona} esperan a una persona
          {resumen.errores > 0 && ` · ${resumen.errores} no se pudieron marcar${resumen.primerError ? ` (${resumen.primerError})` : ""}`}
          {resumen.detenido && " · iComfly pidió esperar: vuelve a intentarlo en unos minutos"}
          {error && ` · ${error}`}
        </span>
        <button type="button" onClick={() => setPaso("ocioso")} className={boton}>
          Entendido
        </button>
      </div>
    );

  if (paso === "confirmando")
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm">
        <span>
          ¿Revisar {chats.length} chats y marcar como leídos los que ya se atendieron? Los que tienen una pregunta, un dato, una foto o un audio sin responder se dejan como están.
        </span>
        <button type="button" onClick={correr} className={botonPrincipal}>
          Sí, marcar
        </button>
        <button type="button" onClick={() => setPaso("ocioso")} className={boton}>
          Cancelar
        </button>
      </div>
    );

  return (
    <div>
      <button type="button" onClick={() => setPaso("confirmando")} disabled={!chats.length} className={boton}>
        Marcar como leídos los ya atendidos
      </button>
    </div>
  );
}
