"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { FechaHora } from "@/components/ui/fecha-hora";
import { EsqueletoChat, EsqueletoEscribir } from "@/components/tienda/esqueletos-pedido";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { VisorImagen } from "@/components/ui/visor-imagen";
import {
  marcarChatTienda,
  notaChat,
  pausarBotChat,
  pausarFlujosChat,
  type DestinoChat,
  type EstadoChat,
} from "@/app/(app)/tienda-pedidos/chat-actions";
import { leerDelServidor } from "@/lib/lecturas/leer";
import {
  buscarPlantillaPersonalizada,
  esPlantilla,
  esPlantillaPersonalizada,
  limiteDeIcomfly,
  rellenarPlantilla,
  textoLimiteIcomfly,
  ventana24,
  type MensajeChat,
} from "@/lib/tienda/chat-tienda";
import type { PlantillaChat } from "@/lib/tienda/chat-tienda-datos";
import { soloCortesiaAlFinal } from "@/lib/tienda/por-atender";
import { ChatIcon } from "@/lib/nav-icons";
import { SalidasDelChat, useSalidasPendientes } from "./salidas-pendientes";
import { salidasDe } from "@/lib/tienda/salida-servidor";
import { alSalirAlgo, conocerChat, encolarSalida, limpiarEnviadas, quitarSalida, reintentarSalida, useSalidaChat, type Salida } from "./cola-salida-chat";
import { textoDeError } from "@/lib/tienda/salida-chat";
import { debePreguntarIA } from "@/lib/tienda/ia-chat";
import { archivoAdmitido, MENSAJE_ARCHIVO_NO_ADMITIDO, queHacerAlPegar } from "@/lib/tienda/adjunto-chat";
import { ControlBotChat } from "./control-bot-chat";
import { guardarDecisionIA, leerDecisionIA } from "./decision-ia-chat";
import {
  ACEPTAR_ADJUNTOS_CHAT,
  EnviarAdjuntoChat,
} from "./enviar-adjunto-chat";
import { GrabarVozChat } from "./grabar-voz-chat";
import { SelectorEmojisChat } from "./selector-emojis-chat";

// El chat de WhatsApp de un cliente en el número de su tienda, por iComfly (13 nov 2026; prototipo «Chat de tiendas con iComfly» aprobado). Se usa en la ficha
// del pedido (sin apartado propio). Se vuelve a leer cada 8 segundos mientras está a la vista (iComfly no avisa de los mensajes nuevos).

const CADA_MS = 8_000;

function Burbuja({ m, alVerImagen }: { m: MensajeChat; alVerImagen: (m: MensajeChat) => void }) {
  // Por qué no salió, plegado (22 dic 2026, pedido de Jhokser: ocupaba mucho): se abre al tocar «ver motivo».
  const [verMotivo, setVerMotivo] = useState(false);
  const lado =
    m.de === "cliente"
      ? "self-start bg-card"
      : m.de === "bot"
        ? "self-end bg-muted"
        : "self-end bg-primario-suave";
  // Quién lo mandó va abajo, en la línea de la hora (pedido de Jhokser, 18 dic 2026: ver qué asesor escribió cada mensaje para corregirlo si salió mal). Un nombre anotado manda aunque
  // iComfly marque el mensaje como del bot; sin nombre, el bot dice «Bot» y lo del equipo, «Equipo o flujo de iComfly» (puede ser una persona escribiendo en iComfly o un flujo automático: iComfly los marca igual).
  const quien =
    m.de === "cliente"
      ? null
      : m.autor
        ? { texto: m.autor, desdeIcomfly: m.autorDesde === "icomfly", persona: true }
        : m.de === "bot" && esPlantilla(m)
          ? { texto: "Plantilla de iComfly", desdeIcomfly: false, persona: false }
          : m.de === "bot"
            ? { texto: "🤖 Bot", desdeIcomfly: false, persona: false }
          : m.origenSinNombre === "flujo"
            ? { texto: "Flujo de iComfly", desdeIcomfly: false, persona: false }
            : m.origenSinNombre === "persona"
              ? { texto: "Escrito en iComfly", desdeIcomfly: false, persona: false }
              : { texto: "Equipo o flujo de iComfly", desdeIcomfly: false, persona: false };
  const media = m.mediaUrl && m.mediaTipo?.startsWith("image");
  return (
    <li
      className={`group relative max-w-[85%] rounded-xl px-3 py-1.5 text-sm shadow-sm ${lado} ${m.tipo === "template" ? "border-l-[3px] border-primario" : ""}`}
    >
      {m.tipo === "template" && m.de !== "cliente" && (
        <span className="block text-[10.5px] font-semibold text-primario">📋 Plantilla</span>
      )}
      {media && (
        // Un clic la amplía (28 dic 2026, pedido de Jhokser: antes no abría y obligaba a descargarla para verla); «Descargar» está en el visor.
        <button
          type="button"
          onClick={() => alVerImagen(m)}
          aria-label="Ampliar la imagen"
          className={`mb-1 block cursor-pointer rounded-lg ${anilloFoco}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={m.mediaUrl!}
            alt="Imagen del chat"
            className="max-h-56 rounded-lg object-contain"
            loading="lazy"
          />
        </button>
      )}
      {m.mediaUrl && !media && (
        <a
          href={m.mediaUrl}
          target="_blank"
          rel="noreferrer"
          className="block text-xs font-medium text-primario underline"
        >
          {m.mediaTipo === "audio"
            ? "🎤 Audio"
            : m.mediaTipo === "video"
              ? "🎬 Video"
              : "📎 Archivo"}
        </a>
      )}
      {m.texto && (
        <p className="m-0 break-words whitespace-pre-wrap">{m.texto}</p>
      )}
      {m.transcripcion && (
        <p className="m-0 mt-1 text-xs text-muted-foreground italic">
          «{m.transcripcion}»
        </p>
      )}
      {/* Quién lo mandó se ve siempre entero (21 dic 2026): si no cabe junto a la hora, la hora y el «leído» bajan de renglón; el nombre nunca se recorta. */}
      <div className="mt-0.5 flex flex-wrap items-center justify-end gap-x-2 text-[10px] text-muted-foreground tabular-nums">
        {quien && (
          <span
            className={`min-w-0 break-words ${quien.persona ? "font-semibold text-foreground/80" : ""}`}
            title={
              quien.desdeIcomfly
                ? `${quien.texto}: lo escribió directo en iComfly`
                : quien.persona
                  ? `Lo mandó ${quien.texto} desde el sistema`
                  : m.de === "bot" && esPlantilla(m)
                    ? "Una plantilla de WhatsApp mandada desde iComfly: puede ser de un flujo automático o de una persona que la envió desde su panel (iComfly la marca siempre como del bot y no le dice a este sistema quién fue). Para saberlo, ábrela en iComfly: bajo el mensaje dice «Enviada por…» si la mandó una persona."
                    : m.de === "bot"
                    ? "Lo mandó el bot de iComfly"
                    : m.origenSinNombre === "flujo"
                      ? "Lo mandó un flujo automático de iComfly: dice lo mismo que el texto de uno de los flujos de la tienda"
                      : m.origenSinNombre === "persona"
                        ? "No dice lo mismo que ningún flujo de la tienda: lo escribió una persona directo en iComfly (iComfly no dice quién)"
                        : "Lo mandó una persona del equipo desde iComfly o un flujo automático: iComfly no dice cuál ni quién"
            }
          >
            {quien.texto}
            {quien.desdeIcomfly ? " · iComfly" : ""}
          </span>
        )}
        {m.vistoEn && (
          <span className="whitespace-nowrap" title={m.aprox ? "Hora aproximada: iComfly no dio la hora de este mensaje; es cuando el sistema lo vio, y pudo llegar antes." : undefined}>
            {m.aprox ? "≈ " : ""}
            <FechaHora iso={m.vistoEn} />
          </span>
        )}
        {m.fallo ? (
          <button
            type="button"
            aria-expanded={verMotivo}
            aria-controls={`motivo-${m.id}`}
            onClick={(e) => {
              const burbuja = e.currentTarget.closest("li");
              setVerMotivo((v) => !v);
              // Al abrir el del último mensaje, que la razón no quede tapada abajo.
              if (!verMotivo) requestAnimationFrame(() => burbuja?.scrollIntoView({ block: "nearest" }));
            }}
            className={`-my-1 cursor-pointer rounded py-1 font-medium whitespace-nowrap text-destructive ${anilloFoco}`}
          >
            ⚠ no salió · <span className="underline">{verMotivo ? "ocultar" : "ver motivo"}</span> <span aria-hidden="true">{verMotivo ? "▴" : "▾"}</span>
          </button>
        ) : m.de !== "cliente" && m.estado && (
          <span className="whitespace-nowrap">
            {m.estado === "read"
              ? "✓✓ leído"
              : m.estado === "delivered"
                ? "✓✓"
                : m.estado === "failed"
                  ? "⚠ no salió"
                  : "✓"}
          </span>
        )}
      </div>
      {m.fallo && verMotivo && (
        <p id={`motivo-${m.id}`} className="m-0 mt-0.5 text-right text-[11px] leading-snug font-medium break-words text-destructive">
          {m.fallo}
        </p>
      )}
    </li>
  );
}

/** Los segundos que faltan para el próximo intento, contando hacia atrás. */
function CuentaRegresiva({ hasta }: { hasta: number }) {
  const [falta, setFalta] = useState(() => Math.max(0, Math.ceil((hasta - Date.now()) / 1000)));
  useEffect(() => {
    const tic = () => setFalta(Math.max(0, Math.ceil((hasta - Date.now()) / 1000)));
    tic();
    const id = setInterval(tic, 1000);
    return () => clearInterval(id);
  }, [hasta]);
  const m = Math.floor(falta / 60);
  return <>{falta > 0 ? `Se envía solo en ${m}:${String(falta % 60).padStart(2, "0")}` : "Enviando…"}</>;
}

/**
 * Lo que se está mandando (23 dic 2026): aparece al instante, con su estado, y se va a la conversación real cuando el mensaje ya se ve en ella. Si no sale, dice por qué y se puede reintentar,
 * quitar, recuperar el texto o (si hace falta) pasar a una plantilla.
 */
function BurbujaSalida({ s, alRecuperar, alPlantilla }: { s: Salida; alRecuperar: (texto: string) => void; alPlantilla: () => void }) {
  const [verMotivo, setVerMotivo] = useState(false);
  const fallo = s.estado === "fallido";
  return (
    <li
      data-salida={s.estado}
      className={`relative max-w-[85%] self-end rounded-xl bg-primario-suave px-3 py-1.5 text-sm shadow-sm ${fallo ? "ring-1 ring-destructive" : s.estado === "enviado" ? "" : "opacity-80"}`}
    >
      {s.tipo === "plantilla" && <span className="block text-[10.5px] font-semibold text-primario">📋 Plantilla</span>}
      {s.tipo === "archivo" && <span className="block text-xs font-medium break-all">📎 {s.nombreArchivo}</span>}
      {s.texto && <p className="m-0 break-words whitespace-pre-wrap">{s.texto}</p>}
      <div className="mt-0.5 flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5 text-[10px] text-muted-foreground">
        {s.estado === "enviando" && (
          <span className="inline-flex items-center gap-1 whitespace-nowrap" role="status">
            <span className="h-2.5 w-2.5 animate-spin rounded-full border border-primary/30 border-t-primary" aria-hidden="true" />
            Enviando…
          </span>
        )}
        {s.estado === "esperando" && (
          <span className="font-medium whitespace-nowrap text-warning" role="status">
            {s.esperaHasta ? <CuentaRegresiva hasta={s.esperaHasta} /> : "En cola: se reintenta solo"}
          </span>
        )}
        {s.estado === "enviado" && <span className="whitespace-nowrap">✓ Enviado</span>}
        {fallo && <span className="font-medium whitespace-nowrap text-destructive">⚠ No se envió</span>}
        {(fallo || s.estado === "esperando") && (
          <>
            {!fallo && s.error && (
              <button type="button" onClick={() => setVerMotivo((v) => !v)} aria-expanded={verMotivo} className={`cursor-pointer rounded py-1 whitespace-nowrap underline ${anilloFoco}`}>
                {verMotivo ? "ocultar motivo" : "ver motivo"}
              </button>
            )}
            <button type="button" onClick={() => reintentarSalida(s.clave, s.id)} className={`cursor-pointer rounded py-1 font-medium whitespace-nowrap text-foreground underline ${anilloFoco}`}>
              Reintentar ahora
            </button>
            {fallo && s.necesitaPlantilla && (
              <button type="button" onClick={alPlantilla} className={`cursor-pointer rounded py-1 font-medium whitespace-nowrap text-foreground underline ${anilloFoco}`}>
                Usar plantilla
              </button>
            )}
            {s.tipo === "texto" && (
              <button
                type="button"
                onClick={() => {
                  quitarSalida(s.clave, s.id);
                  alRecuperar(s.texto);
                }}
                className={`cursor-pointer rounded py-1 whitespace-nowrap underline ${anilloFoco}`}
              >
                Editar
              </button>
            )}
            <button type="button" onClick={() => quitarSalida(s.clave, s.id)} className={`cursor-pointer rounded py-1 whitespace-nowrap underline ${anilloFoco}`}>
              Quitar
            </button>
          </>
        )}
      </div>
      {/* Por qué tarda: se ve siempre, sin tener que abrir nada (23 dic 2026: «que indique la razón de por qué dura un poco más»). */}
      {s.estado === "esperando" && s.razon && <p className="m-0 mt-0.5 text-right text-[11px] leading-snug break-words text-muted-foreground">{s.razon}</p>}
      {/* Lo que no se pudo enviar dice su motivo real a la vista, no escondido. */}
      {fallo && s.error && (
        <p className="m-0 mt-0.5 text-right text-[11px] leading-snug font-medium break-words text-destructive">
          {textoDeError(s.error)}
          {s.detalle && s.detalle !== s.error ? ` · iComfly: ${s.detalle}` : ""}
        </p>
      )}
      {s.estado === "esperando" && s.error && verMotivo && (
        <p className="m-0 mt-0.5 text-right text-[11px] leading-snug break-words text-muted-foreground">
          {textoDeError(s.error)}
          {s.detalle && s.detalle !== s.error ? ` · iComfly: ${s.detalle}` : ""}
        </p>
      )}
    </li>
  );
}

function ElegirPlantilla({
  destino,
  nombreCliente,
  alEnviar,
  alCerrar,
}: {
  destino: DestinoChat;
  nombreCliente: string | null;
  /** La plantilla pasa a la cola de salida del chat (sale al instante en la conversación). */
  alEnviar: (e: { nombre: string; idioma: string; valores: string[]; vista: string }) => void;
  alCerrar: () => void;
}) {
  const claveDestino = JSON.stringify(destino);
  // Las que ya se vieron en esta pestaña salen al instante; enseguida se confirman con el servidor (21 dic 2026).
  const [lista, setLista] = useState<PlantillaChat[] | null>(() => plantillasVistas.get(claveDestino) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [elegida, setElegida] = useState<PlantillaChat | null>(null);
  const [valores, setValores] = useState<string[]>([]);
  const cargar = useCallback(
    (forzar = false) => {
      setError(null);
      // Por `/api/lecturas`: no hace fila detrás de otras acciones (marcar leído, el conteo de chats).
      return leerDelServidor("plantillas", JSON.parse(claveDestino) as DestinoChat, forzar)
        .then((r) => {
          if ("error" in r) {
            if (!plantillasVistas.has(claveDestino)) setError(r.error);
            return;
          }
          plantillasVistas.set(claveDestino, r.plantillas);
          setLista(r.plantillas);
        })
        .catch(() => {
          if (!plantillasVistas.has(claveDestino)) setError("No se pudieron leer las plantillas: vuelve a intentarlo.");
        });
    },
    [claveDestino],
  );
  useEffect(() => {
    const t = setTimeout(() => void cargar(), 0);
    return () => clearTimeout(t);
  }, [cargar]);
  const elegir = (p: PlantillaChat) => {
    setElegida(p);
    setValores(
      p.etiquetas.map((e) =>
        /name|nombre/i.test(e) && nombreCliente
          ? nombreCliente.split(/\s+/)[0]
          : "",
      ),
    );
  };
  if (error)
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
        <span>{/iComfly/i.test(error) ? "iComfly está tardando en dar las plantillas." : error}</span>
        <button type="button" onClick={() => void cargar(true)} className={`shrink-0 cursor-pointer rounded border bg-card px-2 py-0.5 font-medium text-foreground hover:bg-accent ${anilloFoco}`}>
          Reintentar
        </button>
      </div>
    );
  if (!lista)
    return (
      <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-card p-2" role="status" aria-live="polite" aria-label="Cargando plantillas">
        <span className="text-[11px] font-medium text-muted-foreground">Cargando plantillas…</span>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="h-6 animate-pulse rounded bg-muted" style={{ width: `${90 - i * 12}%` }} />
        ))}
      </div>
    );
  if (!elegida) {
    const personalizada = buscarPlantillaPersonalizada(lista);
    return (
      <div className="flex max-h-56 flex-col overflow-y-auto rounded-lg border border-border bg-card p-1 shadow-md">
        <div className="mb-1 flex items-center justify-between px-1.5 pt-0.5">
          <span className="text-[11px] font-medium text-muted-foreground">Plantillas aprobadas</span>
          <button
            type="button"
            onClick={() => {
              setLista(null);
              plantillasVistas.delete(claveDestino);
              void cargar(true);
            }}
            className={`cursor-pointer rounded px-1.5 py-0.5 text-[11px] font-medium text-primario hover:bg-muted ${anilloFoco}`}
          >
            Actualizar
          </button>
        </div>
        {personalizada && (
          <button
            type="button"
            onClick={() => elegir(personalizada)}
            className={`mb-1 flex items-center justify-between rounded-md border border-primario/30 bg-primario-suave px-2.5 py-2 text-left text-xs font-semibold text-primario hover:opacity-90 ${anilloFoco}`}
          >
            <span>Mensaje personalizado</span>
            <span aria-hidden="true">»</span>
          </button>
        )}
        {lista.length === 0 && (
          <p className="m-0 p-2 text-xs text-muted-foreground">
            La tienda no tiene plantillas aprobadas.
          </p>
        )}
        {lista.map((p) => (
          <button
            key={`${p.nombre}-${p.idioma}`}
            type="button"
            onClick={() => elegir(p)}
            className={`rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted ${anilloFoco}`}
          >
            <b className="block">📋 {p.nombre}</b>
            <span className="line-clamp-2 text-muted-foreground">
              {p.cuerpo}
            </span>
          </button>
        ))}
        <button
          type="button"
          onClick={alCerrar}
          className="mt-1 rounded px-2 py-1 text-left text-xs text-muted-foreground hover:underline"
        >
          Cerrar
        </button>
      </div>
    );
  }
  const esPersonalizada = esPlantillaPersonalizada(elegida);
  return (
    <form
      className="flex flex-col gap-2 rounded-lg border border-border bg-card p-2 shadow-md"
      onSubmit={(e) => {
        e.preventDefault();
        alEnviar({ nombre: elegida.nombre, idioma: elegida.idioma, valores, vista: rellenarPlantilla(elegida.cuerpo, valores) });
      }}
    >
      <b className="text-xs">
        {esPersonalizada ? "Mensaje personalizado" : `📋 ${elegida.nombre}`}
      </b>
      {elegida.variables.map((n, i) => (
        <label
          key={n}
          className="flex flex-col gap-0.5 text-[11px] text-muted-foreground"
        >
          <span className="flex items-center justify-between gap-2">
            <span>{`{{${n}}}`} · {elegida.etiquetas[i]}</span>
            <span className="tabular-nums">{(valores[i] ?? "").length}/1000</span>
          </span>
          <textarea
            rows={esPersonalizada ? 3 : 2}
            maxLength={1000}
            value={valores[i] ?? ""}
            onChange={(e) =>
              setValores((v) => v.map((x, j) => (j === i ? e.target.value : x)))
            }
            placeholder={esPersonalizada ? "Escribe el mensaje personalizado para el cliente…" : "Escribe el texto para esta variable…"}
            className={`resize-y rounded-md border border-border-control bg-card p-2 text-xs text-foreground ${anilloFoco}`}
            required
          />
        </label>
      ))}
      <p className="m-0 rounded-md bg-muted px-2 py-1.5 text-xs whitespace-pre-wrap">
        {rellenarPlantilla(elegida.cuerpo, valores)}
      </p>
      <span className="flex justify-end gap-1.5">
        <button
          type="button"
          onClick={() => setElegida(null)}
          className={`rounded-md border border-border-control px-2.5 py-1 text-xs ${anilloFoco}`}
        >
          Otra
        </button>
        <button
          type="submit"
          className={`rounded-md border border-foreground bg-foreground px-2.5 py-1 text-xs font-medium text-background ${anilloFoco}`}
        >
          Enviar plantilla
        </button>
      </span>
    </form>
  );
}

/** Las plantillas ya leídas en esta pestaña (por destino), para abrirlas al instante. */
const plantillasVistas = new Map<string, PlantillaChat[]>();

/**
 * Los últimos chats leídos en esta pestaña (por destino), para mostrarlos al instante al volver a abrirlos; enseguida se leen de nuevo de iComfly.
 * Solo en la memoria de la página: no se guarda nada en el equipo.
 */
const chatsVistos = new Map<string, EstadoChat>();
function guardarChatVisto(clave: string, c: EstadoChat) {
  chatsVistos.delete(clave);
  chatsVistos.set(clave, c);
  if (chatsVistos.size > 60) chatsVistos.delete(chatsVistos.keys().next().value as string);
}

/**
 * Las lecturas de los chats (7 dic 2026): van por `/api/lecturas`, que no hace fila, y la que se pidió al tocar el pedido la aprovecha el chat al
 * montarse. Cada una lleva su turno para que una respuesta vieja no pise a una más nueva.
 */
let turnos = 0;
const enCurso = new Map<string, { turno: number; promesa: Promise<EstadoChat | null> }>();
const guardados = new Map<string, { turno: number; en: number }>();
/** Lo leído hace menos de esto no se vuelve a pedir al abrir (lo trae el repaso de cada 8 s). */
const RECIEN_MS = 3_000;
const esReciente = (clave: string) => Date.now() - (guardados.get(clave)?.en ?? 0) < RECIEN_MS;

function pedirChat(clave: string, nueva = false) {
  const ya = enCurso.get(clave);
  if (ya && !nueva) return ya;
  const turno = ++turnos;
  const promesa = leerDelServidor("chat", JSON.parse(clave) as DestinoChat)
    .catch(() => null)
    .then((r) => {
      if (enCurso.get(clave)?.turno === turno) enCurso.delete(clave);
      // Una lectura que falló no borra lo último bueno que se vio (21 dic 2026): el chat sigue a la vista mientras iComfly se recupera.
      if (r && r.estado !== "error" && turno > (guardados.get(clave)?.turno ?? 0)) {
        guardados.set(clave, { turno, en: Date.now() });
        guardarChatVisto(clave, r);
      }
      return r;
    });
  const pedida = { turno, promesa };
  enCurso.set(clave, pedida);
  return pedida;
}

/** Empieza a leer un chat antes de que se monte (al tocar su pedido, y el del pedido de abajo). */
export function precargarChat(destino: DestinoChat) {
  const clave = JSON.stringify(destino);
  if (!esReciente(clave)) pedirChat(clave);
}

export function ChatTienda({
  destino,
  nombreCliente = null,
  respaldo,
  puedeEscribir,
  soloVista = false,
}: {
  destino: DestinoChat;
  nombreCliente?: string | null;
  respaldo?: ReactNode;
  puedeEscribir: boolean;
  /** Mientras la ficha del pedido carga todavía no se sabe si la persona puede escribir: se ven los mensajes y el cuadro de escribir va cargando. */
  soloVista?: boolean;
}) {
  const { mostrarToast } = useToast();
  const clave = JSON.stringify(destino);
  // Lo último que se vio de este chat se muestra al instante mientras llega lo nuevo (5 dic 2026, las asesoras: «el chat tarda en abrir»).
  const [chat, setChat] = useState<EstadoChat | null>(() => chatsVistos.get(clave) ?? null);
  // Lo que se está mandando (23 dic 2026): sale al instante en la conversación y se manda por detrás.
  const salidas = useSalidaChat(clave);
  // Lo que no salió y el servidor sigue reintentando, de esta u otra pestaña o persona (31 dic 2026): se ve para todos los que ven este chat.
  const delServidor = salidasDe(useSalidasPendientes(), destino).filter((x) => !salidas.some((l) => l.uid === x.clave));
  const [texto, setTexto] = useState("");
  // Después de escribirle al cliente con la IA activa se le pregunta a la asesora si la apaga (23 dic 2026).
  const [preguntaIA, setPreguntaIA] = useState(false);
  const [nota, setNota] = useState(false);
  const [plantillas, setPlantillas] = useState(false);
  // La imagen del chat que se ve ampliada (por el id de su mensaje); se pasa de una foto a otra de la misma conversación.
  const [visorId, setVisorId] = useState<number | null>(null);
  const [adjunto, setAdjunto] = useState<File | null>(null);
  const [arrastrando, setArrastrando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  // Lo que falló al enviar, escrito también dentro del chat.
  const [error, setError] = useState<string | null>(null);
  const [detalleError, setDetalleError] = useState<string | null>(null);
  // Espera por el límite de seguridad de iComfly: hasta cuándo y lo que dijo, y los segundos que faltan.
  const [espera, setEspera] = useState<{ hasta: number; detalle: string } | null>(null);
  const [restan, setRestan] = useState(0);
  useEffect(() => {
    if (!espera) return;
    const tic = () => {
      const s = Math.ceil((espera.hasta - Date.now()) / 1000);
      if (s <= 0) {
        setEspera(null);
        setRestan(0);
      } else setRestan(s);
    };
    tic();
    const id = setInterval(tic, 1000);
    return () => clearInterval(id);
  }, [espera]);
  // «Ahora» se toma al leer (no al dibujar), para la ventana de 24 horas.
  const [ahora, setAhora] = useState(() => Date.now());
  const lista = useRef<HTMLOListElement>(null);
  const inputArchivo = useRef<HTMLInputElement>(null);
  const cajaTexto = useRef<HTMLTextAreaElement>(null);
  const capasArrastre = useRef(0);
  const ultimo = useRef<number | null>(null);

  // El turno de lo que se está mostrando: lo que se pidió antes ya no entra.
  const aplicado = useRef(0);
  // iComfly no contestó la última vez (lento, 502/503/504): se sigue mostrando lo último bueno con un aviso discreto y se reintenta solo (21 dic 2026, Hernán:
  // «no quiero que vuelva a salir» el «iComfly no respondió (504)» que tapaba el chat).
  const [sinRespuesta, setSinRespuesta] = useState(false);
  const leer = useCallback(
    async (nueva = true) => {
      const { turno, promesa } = pedirChat(clave, nueva);
      const r = await promesa;
      setAhora(Date.now());
      if (!r || r.estado === "error") {
        setSinRespuesta(true);
        // Sin nada bueno que mostrar todavía: se muestra «reintentando» (no el error crudo) y se vuelve a pedir enseguida.
        if (r && turno >= aplicado.current) setChat((antes) => (antes && antes.estado === "ok" ? antes : r));
        return;
      }
      setSinRespuesta(false);
      if (turno >= aplicado.current) {
        aplicado.current = turno;
        setChat(r);
      }
    },
    [clave],
  );
  // Cuando algo de la cola sale, se vuelve a leer la conversación (enseguida y un poco después, cuando iComfly ya lo lista).
  useEffect(
    () =>
      alSalirAlgo(clave, () => {
        void leer();
        setTimeout(() => void leer(), 2_500);
      }),
    [clave, leer],
  );
  // Lo enviado deja la cola cuando su mensaje real ya se ve en la conversación.
  useEffect(() => {
    if (chat && chat.estado === "ok") {
      limpiarEnviadas(clave, chat.mensajes);
      // La cola mira esta conversación para saber si el próximo mensaje tiene que esperar por el límite de iComfly.
      conocerChat(clave, chat.mensajes);
    }
  }, [chat, clave]);
  // Baja al final cuando algo entra o cambia en la cola.
  useEffect(() => {
    lista.current?.scrollTo({ top: lista.current.scrollHeight });
  }, [salidas.length]);

  // Mientras iComfly no contesta, se reintenta más seguido que el repaso normal (cada 4 s en vez de 8).
  useEffect(() => {
    if (!sinRespuesta) return;
    const t = setTimeout(() => void leer(true), 4_000);
    return () => clearTimeout(t);
  }, [sinRespuesta, leer, chat]);

  // Otro destino monta otro chat (la bandeja le pone `key`), así que aquí solo se lee y se repite.
  useEffect(() => {
    const primera = setTimeout(() => {
      const visto = esReciente(clave) ? chatsVistos.get(clave) : null;
      if (visto) setChat(visto);
      else void leer(false);
    }, 0);
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void leer(false);
    }, CADA_MS);
    return () => {
      clearTimeout(primera);
      clearInterval(t);
    };
  }, [leer, clave]);

  // Si lo único que el cliente dejó sin responder es cortesía («ok gracias», «listo»), al abrir el chat se marca leído solo (16 dic 2026): nadie tiene que hacerlo a mano.
  // Si alguien lo dejó «no leído» a propósito, no se toca. Una pregunta o un archivo del cliente sí lo mantiene pendiente.
  const autoLeido = useRef<number | null>(null);
  useEffect(() => {
    if (!chat || !puedeEscribir || !chat.porResponder || chat.dejadoNoLeido || chat.estado !== "ok") return;
    const id = chat.mensajes.at(-1)?.id ?? null;
    if (id === null || autoLeido.current === id || !soloCortesiaAlFinal(chat.mensajes)) return;
    autoLeido.current = id;
    void marcarChatTienda(destino, true, nombreCliente, id, "automatico")
      .then((r) => {
        if (!r.error) void leer();
      })
      .catch(() => undefined);
  }, [chat, puedeEscribir, destino, nombreCliente, leer]);

  // Baja al último mensaje cuando llega uno nuevo.
  useEffect(() => {
    const id = chat?.mensajes.at(-1)?.id ?? null;
    if (id !== null && id !== ultimo.current) {
      ultimo.current = id;
      lista.current?.scrollTo({ top: lista.current.scrollHeight });
    }
  }, [chat]);

  if (!chat) return <EsqueletoChat />;
  if (chat.estado === "sin_conexion" && respaldo) return <>{respaldo}</>;
  if (chat.estado === "error")
    return (
      <div className="flex h-full min-h-0 flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground" role="status" aria-live="polite">
        <span className="h-5 w-5 animate-spin rounded-full border-2 border-primary/30 border-t-primary" aria-hidden="true" />
        <span>Conectando con WhatsApp (iComfly)…</span>
        <span className="text-xs">iComfly está tardando en responder; se vuelve a intentar solo.</span>
        <button type="button" onClick={() => void leer(true)} className="mt-1 rounded border px-2 py-1 text-xs text-foreground hover:bg-accent">
          Reintentar ahora
        </button>
      </div>
    );
  if (chat.estado !== "ok")
    return (
      <div className="flex h-full min-h-0 flex-col items-center justify-center gap-1 p-6 text-center text-sm text-muted-foreground">
        <ChatIcon className="h-5 w-5" aria-hidden="true" />
        {chat.estado === "sin_conexion"
          ? `${chat.tiendaNombre ?? "La tienda"} no está conectada a iComfly (Tiendas Shopify › WhatsApp).`
          : chat.estado === "sin_telefono"
            ? "El pedido no tiene un teléfono válido para buscar su chat."
            : (chat.error ?? "No se pudo leer el chat.")}
      </div>
    );

  const ventana = ventana24(chat.mensajes, ahora);
  const escribir = puedeEscribir && chat.puedeEnviar;
  /** Si la IA sigue activa y nadie ha decidido hace poco qué hacer con ella en este chat, se pregunta. */
  function preguntarPorLaIA() {
    if (chat?.estado === "ok" && debePreguntarIA({ botPausado: chat.botPausado, decididoEn: leerDecisionIA(clave), ahora: Date.now() })) setPreguntaIA(true);
  }
  async function enviar() {
    const t = texto.trim();
    if (!t || ocupado || espera) return;
    // Un mensaje al cliente sale al instante en el chat y se manda por detrás (la nota interna sigue como antes).
    if (!nota) {
      encolarSalida(clave, destino, { tipo: "texto", texto: t }, nombreCliente);
      preguntarPorLaIA();
      setTexto("");
      setError(null);
      setDetalleError(null);
      return;
    }
    setOcupado(true);
    setDetalleError(null);
    const r = await notaChat(destino, t);
    setOcupado(false);
    if (r.error) {
      // El límite de seguridad de iComfly (16 dic 2026): se espera con cuenta regresiva y lo escrito se queda; no se reintenta a ciegas (cada intento cuenta).
      const limite = limiteDeIcomfly(r.error);
      if (limite) {
        setError(null);
        setEspera({ hasta: Date.now() + limite.esperaSeg * 1000, detalle: r.error });
        return;
      }
      setError(r.error);
      setDetalleError("detalle" in r && typeof r.detalle === "string" ? r.detalle : null);
      mostrarToast(r.error, "destructive");
      if ("necesitaPlantilla" in r && r.necesitaPlantilla) setPlantillas(true);
      return;
    }
    setTexto("");
    mostrarToast(
      nota
        ? "Nota guardada en iComfly (el cliente no la ve)."
        : "Mensaje enviado.",
    );
    setNota(false);
    void leer();
  }
  async function marcar(leido: boolean) {
    setOcupado(true);
    // El último mensaje que se ve: así el servidor no tiene que volver a pedirle la conversación a iComfly.
    const r = await marcarChatTienda(destino, leido, nombreCliente, chat?.mensajes.at(-1)?.id ?? null, "chat").catch(() => ({ error: "No se pudo comunicar con el servidor." }));
    setOcupado(false);
    if (r.error) return mostrarToast(r.error, "destructive");
    mostrarToast(leido ? "Marcado como leído: sale de «sin responder» hasta que el cliente vuelva a escribir." : "Marcado como no leído: queda en «sin responder».");
    void leer();
  }
  async function cambiarBot(pausar: boolean) {
    setOcupado(true);
    const r = await pausarBotChat(destino, pausar);
    setOcupado(false);
    if (r.error) return mostrarToast(r.error, "destructive");
    mostrarToast(pausar ? "La IA quedó en pausa en este chat." : "La IA vuelve a responder en este chat.");
    void leer();
  }
  async function cambiarFlujos(pausar: boolean) {
    setOcupado(true);
    const r = await pausarFlujosChat(destino, pausar);
    setOcupado(false);
    if (r.error) return mostrarToast(r.error, "destructive");
    mostrarToast(pausar ? "Los flujos quedaron en pausa en este chat." : "Los flujos siguen en este chat.");
    void leer();
  }

  const traeArchivos = (e: React.DragEvent) =>
    e.dataTransfer.types.includes("Files");

  return (
    <div
      className="relative flex h-full min-h-0 flex-col"
      onDragEnter={(e) => {
        if (!escribir || !traeArchivos(e)) return;
        e.preventDefault();
        capasArrastre.current += 1;
        setArrastrando(true);
      }}
      onDragOver={(e) => {
        if (!escribir || !traeArchivos(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect =
          ventana !== "abierta" || nota || ocupado ? "none" : "copy";
      }}
      onDragLeave={(e) => {
        if (!escribir || !traeArchivos(e)) return;
        capasArrastre.current = Math.max(0, capasArrastre.current - 1);
        if (capasArrastre.current === 0) setArrastrando(false);
      }}
      onDrop={(e) => {
        if (!escribir || !traeArchivos(e)) return;
        e.preventDefault();
        capasArrastre.current = 0;
        setArrastrando(false);
        const archivo = e.dataTransfer.files[0];
        if (!archivo) return;
        if (ventana !== "abierta") {
          mostrarToast(
            "Solo puedes mandar una plantilla.",
            "destructive",
          );
          return;
        }
        if (nota) {
          mostrarToast(
            "Desactiva «Nota interna» para enviar un archivo al cliente.",
            "destructive",
          );
          return;
        }
        if (!archivoAdmitido(archivo)) {
          mostrarToast(MENSAJE_ARCHIVO_NO_ADMITIDO, "destructive");
          return;
        }
        if (!ocupado) setAdjunto(archivo);
      }}
    >
      {arrastrando && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-2 z-30 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-primario bg-card/95 p-4 text-center shadow-sm"
        >
          <svg
            width="36"
            height="36"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="text-primario"
          >
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="17 8 12 3 7 8" />
            <line x1="12" y1="3" x2="12" y2="15" />
          </svg>
          <span className="text-sm font-semibold text-foreground">
            Suelta aquí para enviar al cliente
          </span>
          <span className="text-xs text-muted-foreground">
            Imagen, captura, audio, video o documento
          </span>
        </div>
      )}
      <div className="flex flex-col gap-1.5 border-b border-border px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-sm font-semibold">
            <span
              aria-hidden="true"
              className="grid h-5 w-5 place-items-center rounded-full bg-success text-[10px] font-bold text-white"
            >
              ✆
            </span>
            WhatsApp · {chat.tiendaNombre}
          </span>
          <span className="text-[11px] text-muted-foreground">vía iComfly</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-xs">
          <ControlBotChat
            iaPausada={chat.botPausado}
            flujosPausados={chat.flujosPausados}
            flujosDisponibles={chat.flujosDisponibles}
            pausadoPor={chat.pausadoPor}
            deshabilitado={!puedeEscribir || ocupado || chat.conversacionId === null}
            alCambiarIA={(p) => void cambiarBot(p)}
            alCambiarFlujos={(p) => void cambiarFlujos(p)}
          />
          {puedeEscribir && chat.conversacionId !== null && (
            <button
              type="button"
              disabled={ocupado}
              onClick={() => void marcar(!!chat.porResponder)}
              title={chat.porResponder ? "No necesita respuesta: sale de «sin responder» hasta que el cliente vuelva a escribir" : "Déjalo en «sin responder» para volver a él"}
              className={`inline-flex min-h-8 shrink-0 cursor-pointer items-center rounded-md border border-border-control bg-card px-2.5 text-xs font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`}
            >
              {chat.porResponder ? "Marcar como leído" : "Marcar como no leído"}
            </button>
          )}
        </div>
      </div>

      {sinRespuesta && (
        <p className="m-0 flex items-center gap-2 border-b bg-muted/40 px-3 py-1 text-xs text-muted-foreground" role="status" aria-live="polite">
          <span className="h-3 w-3 animate-spin rounded-full border-2 border-primary/30 border-t-primary" aria-hidden="true" />
          Actualizando con iComfly… lo de abajo es lo último que llegó.
        </p>
      )}
      {chat.mensajes.length === 0 && !salidas.length ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-muted/30 px-6 py-10 text-center text-sm text-muted-foreground">
          <p className="m-0">El cliente todavía no tiene chat con el número de la tienda.</p>
          {escribir && (
            <button
              type="button"
              onClick={() => setPlantillas(true)}
              className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-success px-3.5 text-xs font-semibold text-white hover:opacity-90 ${anilloFoco}`}
            >
              Iniciar chat con plantilla
            </button>
          )}
        </div>
      ) : (
        <ol
          ref={lista}
          className="m-0 flex min-h-0 flex-1 list-none flex-col gap-1.5 overflow-y-auto bg-muted/30 p-3"
          aria-live="polite"
        >
          {chat.mensajes.map((m) => (
            <Burbuja key={m.id} m={m} alVerImagen={(x) => setVisorId(x.id)} />
          ))}
          {salidas.map((s) => (
            <BurbujaSalida
              key={s.id}
              s={s}
              alRecuperar={(t) => {
                setTexto(t);
                cajaTexto.current?.focus();
              }}
              alPlantilla={() => setPlantillas(true)}
            />
          ))}
          <SalidasDelChat salidas={delServidor} />
        </ol>
      )}

      {(() => {
        const fotos = chat.mensajes.filter((x) => x.mediaUrl && x.mediaTipo?.startsWith("image"));
        const pos = fotos.findIndex((x) => x.id === visorId);
        if (pos < 0) return null;
        const f = fotos[pos];
        return (
          <VisorImagen
            src={f.mediaUrl}
            alt="Imagen del chat"
            pie={f.texto || null}
            onClose={() => setVisorId(null)}
            descargar={{ href: f.mediaUrl!, nombre: `chat-${f.id}.jpg` }}
            navegacion={{
              posicion: pos + 1,
              total: fotos.length,
              onAnterior: () => setVisorId(fotos[(pos - 1 + fotos.length) % fotos.length].id),
              onSiguiente: () => setVisorId(fotos[(pos + 1) % fotos.length].id),
            }}
          />
        );
      })()}

      <div className="flex flex-col gap-1.5 border-t border-border p-2">
        <p className="m-0 flex justify-between gap-2 text-[11px] text-muted-foreground">
          {ventana === "abierta" ? (
            <span>
              <b className="text-success">● Ventana abierta</b> · el cliente
              escribió hace menos de 24 h
            </span>
          ) : ventana === "cerrada" ? (
            <span>
              <b className="text-warning">● Fuera de las 24 h</b> · solo se
              puede mandar una plantilla
            </span>
          ) : (
            <span>
              <b className="text-warning">● Sin la hora exacta</b> del último
              mensaje del cliente · por seguridad solo se puede mandar una
              plantilla
            </span>
          )}
          {nota && <b className="text-warning">Nota interna</b>}
        </p>
        {error && (
          <div role="alert" className="flex flex-col gap-1 text-xs text-destructive">
            <p className="m-0">{error}</p>
            {detalleError && (
              <details className="text-muted-foreground">
                <summary className="cursor-pointer">Ver lo que respondió iComfly</summary>
                <span className="mt-1 block break-words">{detalleError}</span>
              </details>
            )}
          </div>
        )}
        {preguntaIA && !chat.botPausado && (
          <div role="group" aria-label="La IA de este chat" className="flex flex-col gap-1.5 rounded-lg border border-border bg-card px-2.5 py-2 text-xs">
            <span className="flex items-start gap-1.5 font-medium text-foreground">
              <span aria-hidden="true" className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />
              Le escribiste al cliente y la IA sigue activa en este chat. ¿La apagas mientras hablas con él?
            </span>
            <span className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  guardarDecisionIA(clave);
                  setPreguntaIA(false);
                  void cambiarBot(true);
                }}
                className={`min-h-9 rounded-md border border-foreground bg-foreground px-3 text-xs font-medium text-background ${anilloFoco}`}
              >
                Apagar la IA
              </button>
              <button
                type="button"
                onClick={() => {
                  guardarDecisionIA(clave);
                  setPreguntaIA(false);
                }}
                className={`min-h-9 rounded-md border border-border-control bg-card px-3 text-xs font-medium ${anilloFoco}`}
              >
                Dejarla activa
              </button>
            </span>
          </div>
        )}
        {espera && (
          <div role="status" className="flex flex-col gap-1 rounded-lg border border-border bg-card px-2.5 py-2 text-xs">
            <span className="flex items-start gap-1.5 font-medium text-foreground">
              <span aria-hidden="true" className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />
              {textoLimiteIcomfly(restan)}
            </span>
            <details className="text-muted-foreground">
              <summary className="cursor-pointer">Ver el mensaje completo de iComfly</summary>
              <span className="mt-1 block break-words">{espera.detalle}</span>
            </details>
          </div>
        )}
        {plantillas && escribir && (
          <ElegirPlantilla
            destino={destino}
            nombreCliente={nombreCliente}
            alCerrar={() => setPlantillas(false)}
            alEnviar={(e) => {
              setPlantillas(false);
              encolarSalida(clave, destino, { tipo: "plantilla", ...e }, nombreCliente);
              preguntarPorLaIA();
            }}
          />
        )}
        {adjunto && escribir && (
          <EnviarAdjuntoChat
            destino={destino}
            nombreCliente={nombreCliente}
            archivo={adjunto}
            alCerrar={() => setAdjunto(null)}
            alConfirmar={(pie) => {
              encolarSalida(clave, destino, { tipo: "archivo", archivo: adjunto, pie }, nombreCliente);
              preguntarPorLaIA();
              setAdjunto(null);
            }}
          />
        )}
        {soloVista ? (
          <EsqueletoEscribir />
        ) : escribir ? (
          <div className="flex flex-col gap-1.5">
            <input
              ref={inputArchivo}
              type="file"
              accept={ACEPTAR_ADJUNTOS_CHAT}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) setAdjunto(f);
              }}
            />
            <div className="flex items-end gap-1.5">
              <textarea
                ref={cajaTexto}
                rows={2}
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                onPaste={(e) => {
                  // Una captura o cualquier archivo que se pegue con Ctrl+V se adjunta; antes solo las imágenes y lo demás se ignoraba sin decir nada (28 dic 2026).
                  const pegado = e.clipboardData.files[0];
                  const que = queHacerAlPegar(pegado, e.clipboardData.getData("text/plain"));
                  if (!que) return;
                  e.preventDefault();
                  if (nota) return void mostrarToast("Desactiva «Nota interna» para enviar un archivo al cliente.", "destructive");
                  if (ventana !== "abierta") return void mostrarToast("Solo puedes mandar una plantilla.", "destructive");
                  if (ocupado) return;
                  if (que === "no_admitido") return void mostrarToast(MENSAJE_ARCHIVO_NO_ADMITIDO, "destructive");
                  setAdjunto(pegado);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void enviar();
                  }
                }}
                disabled={ventana !== "abierta" && !nota}
                placeholder={
                  nota
                    ? "Nota para el equipo…"
                    : ventana === "cerrada"
                      ? "Fuera de las 24 h: elige una plantilla 📋"
                      : ventana === "sin_hora"
                        ? "Sin la hora exacta del cliente: elige una plantilla 📋"
                        : "Escribe un mensaje…"
                }
                aria-label={nota ? "Nota interna" : "Mensaje"}
                className={`max-h-36 min-h-11 min-w-0 flex-1 resize-y rounded-2xl border border-border-control bg-card px-3 py-2 text-sm disabled:opacity-60 ${anilloFoco}`}
              />
              <button
                type="button"
                aria-label={nota ? "Guardar nota" : "Enviar"}
                disabled={ocupado || !!espera || !texto.trim()}
                onClick={() => void enviar()}
                className={`grid h-10 w-10 shrink-0 place-items-center rounded-full bg-success text-white disabled:opacity-50 ${anilloFoco}`}
              >
                ➤
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                title="Plantillas"
                aria-label="Plantillas"
                onClick={() => setPlantillas((v) => !v)}
                className={`grid h-9 w-9 shrink-0 place-items-center rounded-full hover:bg-muted ${anilloFoco}`}
              >
                📋
              </button>
              <button
                type="button"
                title="Nota interna (el cliente no la ve)"
                aria-label="Nota interna"
                aria-pressed={nota}
                onClick={() => setNota((v) => !v)}
                className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${nota ? "bg-warning-soft" : "hover:bg-muted"} ${anilloFoco}`}
              >
                📝
              </button>
              <button
                type="button"
                disabled={ocupado || nota || ventana !== "abierta"}
                title={
                  ventana !== "abierta"
                    ? "Solo puedes mandar una plantilla"
                    : nota
                      ? "Las notas internas son solo de texto"
                      : "Adjuntar imagen, video o documento"
                }
                aria-label="Adjuntar imagen, video o documento"
                onClick={() => inputArchivo.current?.click()}
                className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40 ${anilloFoco}`}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                </svg>
              </button>
              <GrabarVozChat
                deshabilitado={ocupado || nota || ventana !== "abierta"}
                motivoDeshabilitado={
                  ventana !== "abierta"
                    ? "Solo puedes mandar una plantilla"
                    : nota
                      ? "Las notas internas son solo de texto"
                      : "Grabar nota de voz"
                }
                alGrabado={(f) => setAdjunto(f)}
              />
              <SelectorEmojisChat
                deshabilitado={ocupado || (ventana !== "abierta" && !nota)}
                alEmoji={(emoji) => {
                  const el = cajaTexto.current;
                  const inicio = el?.selectionStart ?? texto.length;
                  const fin = el?.selectionEnd ?? texto.length;
                  const nuevo = `${texto.slice(0, inicio)}${emoji}${texto.slice(fin)}`;
                  setTexto(nuevo);
                  requestAnimationFrame(() => {
                    if (!el) return;
                    const pos = inicio + emoji.length;
                    el.focus();
                    el.setSelectionRange(pos, pos);
                  });
                }}
              />
            </div>
          </div>
        ) : (
          <p className="m-0 text-[11px] text-muted-foreground">
            {!puedeEscribir
              ? "Solo lectura: tu rol no puede escribir en los chats."
              : "conversacion" in destino
                ? "iComfly no entrega el número de este chat: respóndelo en iComfly."
                : "El pedido no tiene un teléfono válido para escribirle."}
          </p>
        )}
      </div>
    </div>
  );
}
