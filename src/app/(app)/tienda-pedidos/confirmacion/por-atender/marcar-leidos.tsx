"use client";

import { useRef, useState } from "react";
import { BarraAvance } from "@/components/ui/barra-avance";
import { anilloFoco } from "@/components/ui/field";
import { marcarLeidosYaAtendidos, type ResultadoMarcarLeidos } from "../../chat-actions";

const LOTE = 10;
/** Cuántas páginas de chats más antiguos se piden como mucho, y cuántas seguidas sin nada sin leer hacen parar la búsqueda. */
const MAX_PAGINAS_ANTIGUAS = 10;
const VACIAS_PARA_PARAR = 2;

/** Lo que da pedir la siguiente página de chats antiguos: sus chats y si todavía quedan más. */
export type PaginaAntigua = { chats: { tiendaId: string; conversacion: number; cuenta: number; leidoPor?: string | null }[]; quedan: boolean } | { error: string };

const base = `min-h-9 cursor-pointer rounded-md border px-3 text-sm font-medium disabled:cursor-default disabled:opacity-50 ${anilloFoco}`;
const boton = `${base} border-border-control bg-card text-foreground hover:bg-muted`;
// Dos clases de fondo y de texto en el mismo botón se pisan: el principal no reutiliza `boton` (28 dic 2026: salía negro sobre negro).
const botonPrincipal = `${base} border-foreground bg-foreground text-background hover:opacity-90`;

/**
 * «Marcar como leídos los ya atendidos» (28 dic 2026, pedido de Jhokser): de la lista de chats que se ve, marca de una vez los que ya no esperan a una persona (su último mensaje es nuestro o del bot, o lo
 * último del cliente es un «Ok» o un «Gracias»). El servidor vuelve a leer cada conversación y deja como están los que tienen una pregunta, un dato, una foto o un audio. Va por tandas, con su avance.
 */
export function MarcarLeidosAtendidos({ chats, alTerminar, masAntiguos }: { chats: { tiendaId: string; conversacion: number }[]; alTerminar: () => void; masAntiguos?: () => Promise<PaginaAntigua> }) {
  const [paso, setPaso] = useState<"ocioso" | "confirmando" | "marcando" | "listo">("ocioso");
  const [hecho, setHecho] = useState(0);
  const [total, setTotal] = useState(0);
  const [resumen, setResumen] = useState<ResultadoMarcarLeidos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const detener = useRef(false);
  const [deteniendo, setDeteniendo] = useState(false);
  const [buscando, setBuscando] = useState(false);

  async function correr() {
    detener.current = false;
    setDeteniendo(false);
    setPaso("marcando");
    setHecho(0);
    setTotal(chats.length);
    setError(null);
    setBuscando(false);
    const suma: ResultadoMarcarLeidos = { marcados: 0, piden_persona: 0, solo_bot: 0, errores: 0, primerError: null, detenido: false };
    let revisados = 0;
    let aRevisar = chats.length;
    /** Revisa y marca una lista por tandas; devuelve false si hay que parar (error del servidor o límite de iComfly). */
    const procesar = async (lista: { tiendaId: string; conversacion: number }[]): Promise<boolean> => {
      const cola = lista.map((c) => ({ tienda: c.tiendaId, conversacion: c.conversacion }));
      for (let i = 0; i < cola.length && !detener.current; i += LOTE) {
        const lote = cola.slice(i, i + LOTE);
        const r = await marcarLeidosYaAtendidos(lote).catch(() => ({ error: "No se pudo comunicar con el servidor." }));
        if ("error" in r) {
          setError(r.error);
          return false;
        }
        suma.marcados += r.marcados;
        suma.piden_persona += r.piden_persona;
      suma.solo_bot += r.solo_bot;
        suma.errores += r.errores;
        suma.primerError ??= r.primerError;
        revisados += lote.length;
        setHecho(revisados);
        if (r.detenido) {
          suma.detenido = true;
          return false;
        }
      }
      return true;
    };
    let seguir = await procesar(chats);
    // «Todos los chats»: iComfly entrega los últimos ~100 y el resto, de a 100 más antiguos. Se piden solas hasta cubrir lo sin leer (se paran con dos páginas seguidas sin nada sin leer).
    if (seguir && masAntiguos) {
      let vacias = 0;
      for (let pagina = 0; pagina < MAX_PAGINAS_ANTIGUAS && seguir && !detener.current; pagina++) {
        setBuscando(true);
        const r = await masAntiguos();
        setBuscando(false);
        if ("error" in r) {
          setError(r.error);
          break;
        }
        const nuevos = r.chats.filter((c) => c.cuenta > 0 && !c.leidoPor);
        vacias = nuevos.length ? 0 : vacias + 1;
        aRevisar += nuevos.length;
        setTotal(aRevisar);
        if (nuevos.length) seguir = await procesar(nuevos);
        if (!r.quedan || vacias >= VACIAS_PARA_PARAR) break;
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
        texto={buscando ? "Buscando chats más antiguos sin leer…" : "Revisando cada chat y marcando los que ya se atendieron…"}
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
          {resumen.marcados} marcados como leídos · {resumen.piden_persona} esperan a una persona · {resumen.solo_bot} los atendió solo el bot (sin leer)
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
          ¿Revisar {chats.length} chats{masAntiguos ? " (y los más antiguos que tengan algo sin leer)" : ""} y marcar como leídos los que ya se atendieron? Los que tienen una pregunta, un dato, una foto o un audio sin responder, o que solo atendió el bot, se dejan como están.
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
