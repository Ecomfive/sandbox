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
import {
  enviarPlantillaChat,
  enviarTextoChat,
  marcarChatTienda,
  notaChat,
  pausarBotChat,
  pausarFlujosChat,
  plantillasChat,
  reaccionarMensajeChat,
  type DestinoChat,
  type EstadoChat,
} from "@/app/(app)/tienda-pedidos/chat-actions";
import { leerDelServidor } from "@/lib/lecturas/leer";
import {
  buscarPlantillaPersonalizada,
  esPlantillaPersonalizada,
  rellenarPlantilla,
  ventana24,
  type MensajeChat,
} from "@/lib/tienda/chat-tienda";
import type { PlantillaChat } from "@/lib/tienda/chat-tienda-datos";
import { GRUPOS_EMOJIS } from "@/lib/whatsapp/emojis";
import { ChatIcon } from "@/lib/nav-icons";
import { ControlBotChat } from "./control-bot-chat";
import {
  ACEPTAR_ADJUNTOS_CHAT,
  EnviarAdjuntoChat,
} from "./enviar-adjunto-chat";
import { GrabarVozChat } from "./grabar-voz-chat";
import { SelectorEmojisChat } from "./selector-emojis-chat";

// El chat de WhatsApp de un cliente en el número de su tienda, por iComfly (13 nov 2026; prototipo «Chat de tiendas con iComfly» aprobado). Se usa en la ficha
// del pedido (sin apartado propio). Se vuelve a leer cada 8 segundos mientras está a la vista (iComfly no avisa de los mensajes nuevos).

const CADA_MS = 8_000;
const REACCIONES_RAPIDAS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

/** La hora del mensaje es la de cuando el sistema lo vio y entre lo último que se sabía del chat y ese momento pasó más de una hora: pudo llegar antes. */
const dudosa = (m: MensajeChat) => !!m.aprox && !!m.vistoEn && !!m.desde && Date.parse(m.vistoEn) - Date.parse(m.desde) > 3_600_000;

function Burbuja({
  m,
  puedeReaccionar,
  alReaccionar,
}: {
  m: MensajeChat;
  puedeReaccionar: boolean;
  alReaccionar: (m: MensajeChat, emoji: string) => void;
}) {
  const [menuReaccion, setMenuReaccion] = useState(false);
  const [masEmojis, setMasEmojis] = useState(false);
  const [grupoEmoji, setGrupoEmoji] = useState(GRUPOS_EMOJIS[0].id);
  const burbujaRef = useRef<HTMLLIElement>(null);

  useEffect(() => {
    if (!menuReaccion) return;
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuReaccion(false);
        setMasEmojis(false);
      }
    };
    const alPulsar = (e: PointerEvent) => {
      if (burbujaRef.current && !burbujaRef.current.contains(e.target as Node)) {
        setMenuReaccion(false);
        setMasEmojis(false);
      }
    };
    document.addEventListener("keydown", alTeclear);
    document.addEventListener("pointerdown", alPulsar);
    return () => {
      document.removeEventListener("keydown", alTeclear);
      document.removeEventListener("pointerdown", alPulsar);
    };
  }, [menuReaccion]);

  const lado =
    m.de === "cliente"
      ? "self-start bg-card"
      : m.de === "bot"
        ? "self-end bg-muted"
        : "self-end bg-primario-suave";
  const quien =
    m.de === "bot"
      ? "🤖 Bot de iComfly"
      : m.de === "equipo"
        ? (m.autor ?? "Equipo")
        : null;
  const media = m.mediaUrl && m.mediaTipo?.startsWith("image");
  return (
    <li
      ref={burbujaRef}
      className={`group relative max-w-[85%] rounded-xl px-3 py-1.5 text-sm shadow-sm ${lado} ${m.tipo === "template" ? "border-l-[3px] border-primario" : ""} ${m.reaccion ? "mb-3.5" : ""}`}
    >
      {quien && (
        <span
          className={`block text-[10.5px] font-semibold ${m.de === "bot" ? "text-muted-foreground" : "text-primario"}`}
        >
          {m.tipo === "template" ? `📋 Plantilla · ${quien}` : quien}
        </span>
      )}
      {media && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={m.mediaUrl!}
          alt="Imagen del chat"
          className="mb-1 max-h-56 rounded-lg object-contain"
          loading="lazy"
        />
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
      <div className="mt-0.5 flex items-center justify-end gap-1.5 text-[10px] text-muted-foreground tabular-nums">
        {m.vistoEn && (
          <span title={dudosa(m) ? "Hora aproximada: iComfly no da la hora de este mensaje; es cuando el sistema lo vio, y pudo llegar antes." : undefined}>
            {dudosa(m) ? "≈ " : ""}
            <FechaHora iso={m.vistoEn} />
          </span>
        )}
        {m.de !== "cliente" && m.estado && (
          <span>
            {m.vistoEn ? "· " : ""}
            {m.estado === "read"
              ? "✓✓ leído"
              : m.estado === "delivered"
                ? "✓✓"
                : m.estado === "failed"
                  ? "⚠ no salió"
                  : "✓"}
          </span>
        )}
        {puedeReaccionar && (
          <button
            type="button"
            onClick={() => setMenuReaccion((v) => !v)}
            aria-label="Reaccionar al mensaje"
            aria-expanded={menuReaccion}
            title="Reaccionar con emoji"
            className={`inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-border/60 bg-card/90 text-foreground/80 transition hover:bg-muted hover:text-foreground ${anilloFoco}`}
          >
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M8.5 14.5a4.5 4.5 0 0 0 7 0" strokeLinecap="round" />
              <circle cx="9.5" cy="10" r="0.9" fill="currentColor" />
              <circle cx="14.5" cy="10" r="0.9" fill="currentColor" />
            </svg>
          </button>
        )}
      </div>

      {menuReaccion && puedeReaccionar && (
        <div
          className={`absolute top-full z-20 mt-1 flex flex-col gap-1 ${m.de === "cliente" ? "left-0 items-start" : "right-0 items-end"}`}
        >
          <div
            role="toolbar"
            aria-label="Elegir reacción"
            className="flex items-center gap-0.5 rounded-full border border-border bg-card px-1.5 py-1 shadow-md"
          >
            {REACCIONES_RAPIDAS.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => {
                  setMenuReaccion(false);
                  setMasEmojis(false);
                  alReaccionar(m, m.reaccion === e ? "" : e);
                }}
                aria-label={`Reaccionar con ${e}`}
                className={`inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-base transition hover:scale-110 hover:bg-muted ${m.reaccion === e ? "bg-primario-suave" : ""} ${anilloFoco}`}
              >
                {e}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setMasEmojis((v) => !v)}
              aria-label="Más emojis"
              aria-expanded={masEmojis}
              title="Más emojis"
              className={`inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-base font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground ${masEmojis ? "bg-muted text-foreground" : ""} ${anilloFoco}`}
            >
              +
            </button>
            {m.reaccion && (
              <button
                type="button"
                onClick={() => {
                  setMenuReaccion(false);
                  setMasEmojis(false);
                  alReaccionar(m, "");
                }}
                aria-label="Quitar reacción"
                className={`ml-0.5 cursor-pointer rounded-full px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:bg-muted ${anilloFoco}`}
              >
                Quitar
              </button>
            )}
          </div>
          {masEmojis && (
            <div className="w-64 rounded-xl border border-border bg-card p-2 shadow-lg">
              <div className="mb-1.5 flex gap-1 overflow-x-auto pb-1">
                {GRUPOS_EMOJIS.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setGrupoEmoji(g.id)}
                    aria-label={g.etiqueta}
                    title={g.etiqueta}
                    className={`cursor-pointer rounded-md px-1.5 py-0.5 text-sm ${grupoEmoji === g.id ? "bg-primario-suave" : "hover:bg-muted"} ${anilloFoco}`}
                  >
                    {g.icono}
                  </button>
                ))}
              </div>
              <div className="grid max-h-36 grid-cols-7 gap-0.5 overflow-y-auto">
                {(GRUPOS_EMOJIS.find((g) => g.id === grupoEmoji) ?? GRUPOS_EMOJIS[0]).emojis.map((e) => (
                  <button
                    key={e}
                    type="button"
                    onClick={() => {
                      setMenuReaccion(false);
                      setMasEmojis(false);
                      alReaccionar(m, m.reaccion === e ? "" : e);
                    }}
                    aria-label={`Reaccionar con ${e}`}
                    className={`inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-base hover:bg-muted ${m.reaccion === e ? "bg-primario-suave" : ""} ${anilloFoco}`}
                  >
                    {e}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {m.reaccion && (
        <button
          type="button"
          onClick={() => puedeReaccionar && setMenuReaccion((v) => !v)}
          aria-label={`Reacción ${m.reaccion}`}
          className={`absolute -bottom-3 z-10 inline-flex items-center rounded-full border border-border bg-card px-2 py-0.5 text-sm leading-none shadow ${m.de === "cliente" ? "left-2" : "right-2"} ${puedeReaccionar ? "cursor-pointer hover:bg-muted" : ""}`}
        >
          {m.reaccion}
        </button>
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
  alEnviar: () => void;
  alCerrar: () => void;
}) {
  const { mostrarToast } = useToast();
  const [lista, setLista] = useState<PlantillaChat[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [elegida, setElegida] = useState<PlantillaChat | null>(null);
  const [valores, setValores] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    plantillasChat(destino).then((r) =>
      "error" in r ? setError(r.error) : setLista(r.plantillas),
    );
  }, [destino]);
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
      <p className="m-0 rounded-lg bg-destructive-soft px-3 py-2 text-xs text-destructive">
        {error}
      </p>
    );
  if (!lista)
    return (
      <p className="m-0 px-1 text-xs text-muted-foreground">
        Cargando plantillas…
      </p>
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
              plantillasChat(destino, true).then((r) =>
                "error" in r ? setError(r.error) : setLista(r.plantillas),
              );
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
      onSubmit={async (e) => {
        e.preventDefault();
        setEnviando(true);
        const r = await enviarPlantillaChat(destino, {
          nombre: elegida.nombre,
          idioma: elegida.idioma,
          valores,
        });
        setEnviando(false);
        if (r.error) return mostrarToast(r.error, "destructive");
        mostrarToast("Plantilla enviada.");
        alEnviar();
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
          disabled={enviando}
          className={`rounded-md border border-foreground bg-foreground px-2.5 py-1 text-xs font-medium text-background disabled:opacity-60 ${anilloFoco}`}
        >
          {enviando ? "Enviando…" : "Enviar plantilla"}
        </button>
      </span>
    </form>
  );
}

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
      if (r && turno > (guardados.get(clave)?.turno ?? 0)) {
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
  const [texto, setTexto] = useState("");
  const [nota, setNota] = useState(false);
  const [plantillas, setPlantillas] = useState(false);
  const [adjunto, setAdjunto] = useState<File | null>(null);
  const [arrastrando, setArrastrando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  // Lo que falló al enviar o al reaccionar, escrito también dentro del chat.
  const [error, setError] = useState<string | null>(null);
  // «Ahora» se toma al leer (no al dibujar), para la ventana de 24 horas.
  const [ahora, setAhora] = useState(() => Date.now());
  const lista = useRef<HTMLOListElement>(null);
  const inputArchivo = useRef<HTMLInputElement>(null);
  const cajaTexto = useRef<HTMLTextAreaElement>(null);
  const capasArrastre = useRef(0);
  const ultimo = useRef<number | null>(null);

  // El turno de lo que se está mostrando: lo que se pidió antes ya no entra.
  const aplicado = useRef(0);
  const leer = useCallback(
    async (nueva = true) => {
      const { turno, promesa } = pedirChat(clave, nueva);
      const r = await promesa;
      setAhora(Date.now());
      if (r && turno >= aplicado.current) {
        aplicado.current = turno;
        setChat((prev) => {
          if (!prev) return r;
          const prevReacciones = new Map(
            prev.mensajes.filter((x) => x.reaccion).map((x) => [x.id, x.reaccion!]),
          );
          return {
            ...r,
            mensajes: r.mensajes.map((m) => ({
              ...m,
              reaccion: m.reaccion ?? prevReacciones.get(m.id) ?? null,
            })),
          };
        });
      }
    },
    [clave],
  );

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
  async function reaccionar(m: MensajeChat, emoji: string) {
    setError(null);
    const anterior = m.reaccion ?? null;
    // Lo que venía en camino todavía no trae la reacción.
    aplicado.current = ++turnos;
    setChat((prev) =>
      prev
        ? {
            ...prev,
            mensajes: prev.mensajes.map((x) =>
              x.id === m.id ? { ...x, reaccion: emoji || null } : x,
            ),
          }
        : prev,
    );
    const r = await reaccionarMensajeChat(destino, m.id, emoji).catch(() => ({
      error: "No se pudo enviar la reacción.",
    }));
    if ("error" in r && r.error) {
      setChat((prev) =>
        prev
          ? {
              ...prev,
              mensajes: prev.mensajes.map((x) =>
                x.id === m.id ? { ...x, reaccion: anterior } : x,
              ),
            }
          : prev,
      );
      setError(r.error);
      mostrarToast(r.error, "destructive");
    }
  }
  async function enviar() {
    const t = texto.trim();
    if (!t || ocupado) return;
    setOcupado(true);
    const r = nota
      ? await notaChat(destino, t)
      : await enviarTextoChat(destino, t);
    setOcupado(false);
    if (r.error) {
      setError(r.error);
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
    const r = await marcarChatTienda(destino, leido, nombreCliente, chat?.mensajes.at(-1)?.id ?? null).catch(() => ({ error: "No se pudo comunicar con el servidor." }));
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
          ventana === "cerrada" || nota || ocupado ? "none" : "copy";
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
        if (ventana === "cerrada") {
          mostrarToast(
            "Fuera de las 24 h: solo puedes mandar una plantilla.",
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

      {chat.mensajes.length === 0 ? (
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
            <Burbuja
              key={m.id}
              m={m}
              puedeReaccionar={puedeEscribir}
              alReaccionar={reaccionar}
            />
          ))}
        </ol>
      )}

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
              No se sabe con certeza cuándo escribió el cliente por última vez:
              si pasaron más de 24 h, WhatsApp solo deja mandar una plantilla
              (si no sale, el chat pasa solo a plantillas).
            </span>
          )}
          {nota && <b className="text-warning">Nota interna</b>}
        </p>
        {error && (
          <p role="alert" className="m-0 text-xs text-destructive">
            {error}
          </p>
        )}
        {plantillas && escribir && (
          <ElegirPlantilla
            destino={destino}
            nombreCliente={nombreCliente}
            alCerrar={() => setPlantillas(false)}
            alEnviar={() => {
              setPlantillas(false);
              void leer();
            }}
          />
        )}
        {adjunto && escribir && (
          <EnviarAdjuntoChat
            destino={destino}
            nombreCliente={nombreCliente}
            archivo={adjunto}
            alCerrar={() => setAdjunto(null)}
            alNecesitarPlantilla={() => {
              setAdjunto(null);
              setPlantillas(true);
            }}
            alEnviado={() => {
              setAdjunto(null);
              mostrarToast("Archivo enviado por WhatsApp.");
              void leer();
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
                  const pegado = e.clipboardData.files[0];
                  if (
                    pegado &&
                    !nota &&
                    ventana !== "cerrada" &&
                    !ocupado &&
                    pegado.type.startsWith("image/")
                  ) {
                    e.preventDefault();
                    setAdjunto(pegado);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void enviar();
                  }
                }}
                disabled={ventana === "cerrada" && !nota}
                placeholder={
                  nota
                    ? "Nota para el equipo…"
                    : ventana === "cerrada"
                      ? "Fuera de las 24 h: elige una plantilla 📋"
                      : "Escribe un mensaje…"
                }
                aria-label={nota ? "Nota interna" : "Mensaje"}
                className={`max-h-36 min-h-11 min-w-0 flex-1 resize-y rounded-2xl border border-border-control bg-card px-3 py-2 text-sm disabled:opacity-60 ${anilloFoco}`}
              />
              <button
                type="button"
                aria-label={nota ? "Guardar nota" : "Enviar"}
                disabled={ocupado || !texto.trim()}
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
                disabled={ocupado || nota || ventana === "cerrada"}
                title={
                  ventana === "cerrada"
                    ? "Fuera de las 24 h: solo puedes mandar una plantilla"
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
                deshabilitado={ocupado || nota || ventana === "cerrada"}
                motivoDeshabilitado={
                  ventana === "cerrada"
                    ? "Fuera de las 24 h: solo puedes mandar una plantilla"
                    : nota
                      ? "Las notas internas son solo de texto"
                      : "Grabar nota de voz"
                }
                alGrabado={(f) => setAdjunto(f)}
              />
              <SelectorEmojisChat
                deshabilitado={ocupado || (ventana === "cerrada" && !nota)}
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
        {escribir && (
          <p className="m-0 text-[10.5px] text-muted-foreground">
            Al escribir tú, el bot se pausa en este chat.
          </p>
        )}
      </div>
    </div>
  );
}
