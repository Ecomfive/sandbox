"use client";

/* eslint-disable @next/next/no-img-element -- fotos que llegan por WhatsApp, servidas por /api/whatsapp/media */
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition, type MouseEvent as EventoRaton } from "react";
import { ContadorPestana } from "@/components/migas/contador-pestana";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { VisorImagen } from "@/components/ui/visor-imagen";
import { supabase } from "@/lib/supabase/client";
import { nombrePais } from "@/lib/whatsapp/origen-chat";
import { CANAL_BANDEJA, EVENTO_NOVEDAD, canalDelEspacio } from "@/lib/whatsapp/canal-bandeja";
import { BarraPresencia, PersonasEnChat, useEquipoEnSistema, usePresenciaChats, type PersonaEquipo } from "./personas-en-chat";
import { HORAS_VENTANA, textoVentana } from "@/lib/whatsapp/ventana";
import type { AreaCrm } from "@/lib/crm/areas";
import { quienesRespondieron } from "@/lib/crm/respondieron";
import { abrirConversacion, archivarConversacion, cambiarEstadoConversacion, fichaCrmDelChat, conectarWebhook360, marcarChatLeido, enviarWhatsapp, intervenirConversacion, mensajesAnteriores, notaWhatsapp, marcarChatBorradoEnApp, pasarConversacionDeArea, tomarConversacion, vistaPreviaChat } from "./actions";
import type { FichaCrmChat } from "./actions";
import type { ConversacionVista, DatosBandeja, MensajeVista, ResumenDropshipper, VistaPreviaMensaje } from "./datos-bandeja";
import { guardarColorEtiquetaChat, guardarEtiquetasChat } from "./etiquetas-actions";
import { PastillaTipo } from "../tipo-cliente";
import { VendeEnChat } from "./vende-en";
import { abrirChatInterno } from "./interno-actions";
import { BotonWhatsappInterno } from "./interno";
import { BotonNumerosPais } from "./numeros-pais";
import { DocumentoRevisado, TextoConEnlaces } from "./texto-enlaces";
import { avisoTelefonosAjenos } from "@/lib/whatsapp/telefonos-ajenos";
import { colorFoto, iniciales } from "./globo-persona";
import { EtiquetasChat, PastillasEtiquetas, SelectorEtiquetasChat, type ManejoEtiquetas } from "./etiquetas-chat";
import { transcribirAudio } from "./transcripcion-actions";
import { BotonBarra, DatosEnLaCabecera, FichaDelChat, type AccionExtra } from "./ficha-chat";
import { reaccionarAMensaje } from "./reaccion-actions";
import { VistaPreviaChat } from "./vista-previa-chat";
import { VentanaVincular } from "./vincular-chat";
import { ACEPTAR_ENVIO, EnviarArchivo } from "./enviar-archivo";
import { Expresiones } from "./expresiones";
import { GrabarVoz } from "./grabar-voz";
import { EditorNombreContacto } from "./nombre-contacto";
import { listarRespuestasRapidas, guardarRespuestaRapida, usarRespuestaRapida } from "./rapidas-actions";
import { VentanaRapidas } from "./respuestas-rapidas";
import { sugerirRapidas, validarRapida, yaEsRapida, type RespuestaRapida } from "@/lib/whatsapp/rapidas";
import { EnviarPlantilla, PlantillasEnLinea } from "./enviar-plantilla";
import { ImportarChat } from "./importar-chat";
import { NuevoContacto } from "./nuevo-contacto";
import { ConfirmarBorrado, type QueBorrar } from "./confirmar-borrado";
import { MostrarTelefono } from "../mostrar-telefono";
import { ActualizarIcon, ArchivarIcon, ChatIcon, CheckIcon, ConectadoIcon, DescargarIcon, NoLeidoIcon, PapeleraIcon, PersonaIcon, ReactivarIcon, TareasIcon } from "@/lib/nav-icons";
import type { TareasDeUnChat } from "@/lib/crm/tareas";
import { PendientesDelChat } from "./tareas-chat";
import { Ventana } from "@/components/ui/ventana";
import { etiquetaDeChatBorrado, textoDeMensajeBorrado, vistaPreviaTexto } from "@/lib/whatsapp/borrado";
import { agruparReacciones, miReaccion, REACCIONES_RAPIDAS, type ReaccionVista } from "@/lib/whatsapp/reacciones";
import { COLUMNAS_TABLERO, GRUPOS, grupoPorId, ordenarPorUrgencia, plazoDelChat, repartirTablero, textoPlazo, type ColumnaTablero, type GrupoMotivo } from "@/lib/whatsapp/prioridad";
import { cambiarMotivoChat, clasificarChatsPendientes } from "./motivo-actions";
import { Bandera } from "@/components/paises/bandera";
import { PERMISOS_BANDEJA_COMPLETOS, type PermisosBandeja } from "@/lib/crm/permisos-bandeja";

/** Qué conversaciones del panel se ven. */
const TODAS_MIS_AREAS = "todas-mis-areas";
type Filtro = "sinResponder" | "mias" | "resueltas" | "todas" | "archivadas";
const REFRESCO_MS = 8000;
/** Con el aviso en tiempo real conectado (canal-bandeja.ts), el refresco solo queda de respaldo. */
const REFRESCO_RESPALDO_MS = 30000;

/** Lo que devuelve el refresco (`/api/whatsapp/bandeja`): la lista de chats y los últimos mensajes del chat abierto. */
type Refresco = { bandeja: DatosBandeja; chat: { id: string; mensajes: MensajeVista[]; dropshipper: ResumenDropshipper | null } | null };

/** Un mensaje que se muestra apenas se toca enviar, antes de que el servidor responda (id «local-…»). */
const esLocal = (m: MensajeVista) => m.id.startsWith("local-");
const idLocal = () => `local-${crypto.randomUUID()}`;
const ahoraIso = () => new Date().toISOString();

/** El turno de cada refresco: si dos se cruzan, vale el último que se pidió (hay una sola bandeja por página). */
const vueltas = { pedidas: 0, aplicada: 0 };

/** Las áreas de un chat, con el color de su etiqueta y para qué es cada una (boceto https://claude.ai/artifact/Sn3pB4cdUixXk6WdRh4kr8). */
const AREAS_CHAT: { valor: AreaCrm; etiqueta: string; clase: string; para: string }[] = [
  { valor: "atencion", etiqueta: "Atención", clase: "bg-azul-soft text-azul", para: "Soporte: guías, garantías, stock" },
  { valor: "comercial", etiqueta: "Comercial", clase: "bg-success-soft text-success", para: "Precios, volumen, reactivación" },
  { valor: "direccion", etiqueta: "Dirección", clase: "bg-primario-suave text-primario", para: "Solo la ve el CEO" },
];
const areaChat = (a: AreaCrm) => AREAS_CHAT.find((x) => x.valor === a) ?? AREAS_CHAT[0];
/** El color del punto de cada panel: el del texto de su etiqueta. */
const colorDeArea = (a: AreaCrm) => areaChat(a).clase.split(" ").find((x) => x.startsWith("text-")) ?? "";
/** Cuántas columnas en pantalla ancha, según los paneles que ve la persona (clases escritas enteras para que Tailwind las genere). */
const COLUMNAS_PANELES: Record<number, string> = { 2: "lg:grid-cols-2", 3: "lg:grid-cols-3" };

/**
 * Cuánto lleva un chat sin respuesta, desde el último mensaje del dropshipper: «8 min», «1 h 15 min», «2 días». Verde hasta 15 minutos,
 * ámbar hasta la hora y rojo después. Se calcula al dibujar (la bandeja se refresca sola).
 */
function esperaDe(desde: string | null): { texto: string; clase: string } | null {
  if (!desde) return null;
  const min = Math.max(0, Math.floor((Date.now() - new Date(desde).getTime()) / 60_000));
  const texto = min < 60 ? `${min} min` : min < 1440 ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}` : `${Math.floor(min / 1440)} día${min >= 2880 ? "s" : ""}`;
  return { texto, clase: min < 15 ? "text-[var(--wa-acento)]" : min < 60 ? "text-warning" : "text-destructive" };
}

/** Desde cuándo espera un chat sin responder: su primer mensaje sin contestar (migración 0189) o, sin ella, el último del dropshipper. */
const esperandoDesde = (c: ConversacionVista) => (sinResponder(c) ? (c.esperandoDesde ?? c.ultimoEntranteEn) : null);

/**
 * La espera con el plazo de su motivo (src/lib/whatsapp/prioridad.ts): verde a tiempo, ámbar cerca de vencer y rojo vencido, con «Vence en…» o «Venció hace…».
 * Sin motivo, los colores de siempre.
 */
function esperaConPlazo(c: ConversacionVista): { texto: string; clase: string; plazo: string | null } | null {
  const desde = esperandoDesde(c);
  const base = esperaDe(desde);
  if (!desde || !base) return null;
  if (!c.motivo) return { ...base, plazo: null };
  const p = plazoDelChat(desde, c.motivo.grupo, c.vip);
  if (p.restan == null) return { texto: base.texto, clase: "text-[var(--wa-sec)]", plazo: "Sin plazo" };
  return {
    texto: base.texto,
    clase: p.estado === "vencido" ? "text-destructive" : p.estado === "cerca" ? "text-warning" : "text-[var(--wa-acento)]",
    plazo: p.restan > 0 ? `Vence en ${textoPlazo(p.restan)}` : `Venció hace ${textoPlazo(-p.restan)}`,
  };
}

/** Los chats por urgencia: los que esperan, por lo gastado del plazo de su motivo; luego los demás, por su último mensaje. */
const porUrgencia = (cs: ConversacionVista[]) =>
  ordenarPorUrgencia(cs.map((c) => ({ c, esperandoDesde: esperandoDesde(c), grupo: c.motivo?.grupo ?? null, vip: c.vip, ultimoMensajeEn: c.ultimoMensajeEn }))).map((x) => x.c);

/** Respuestas de un toque para lo que más se repite en Atención. */
/** Los mensajes rápidos de siempre: se usan mientras no exista la tabla de la migración 0179. */
const RAPIDAS_BASE: RespuestaRapida[] = ["Hola, ¿cómo estás? 👋", "Ya reviso tu guía y te confirmo 👌", "¿Me compartes el número de pedido?", "Te paso el estado en un momento"].map((texto, i) => ({ id: `base-${i}`, texto, usos: 0 }));

/** La nota que deja «Pasar a otra área» (actions.ts): se dibuja como aviso del sistema, no como nota de una persona. */
const ES_CAMBIO_DE_AREA = /^.+ pasó este chat de (Atención|Comercial|Dirección) a (Atención|Comercial|Dirección)\.$/;
/** Las notas que deja «Marcar borrado en la app» (actions.ts): también son avisos del sistema. */
const ES_MARCA_BORRADO = /^.+ (marcó este chat como borrado en la app de WhatsApp Business|quitó la marca de «borrado en la app de WhatsApp Business»)\.$/;
/** La nota que deja «Intervenir» (supervisión): aviso del sistema. */
const ES_INTERVINO = /^.+ intervino en este chat\.$/;
const esAvisoDelSistema = (texto: string | null) => ES_CAMBIO_DE_AREA.test(texto ?? "") || ES_MARCA_BORRADO.test(texto ?? "") || ES_INTERVINO.test(texto ?? "");

type ChatAbierto = { id: string; mensajes: MensajeVista[]; hayAnteriores: boolean; dropshipper: ResumenDropshipper | null };

/**
 * Junta lo que ya se veía con lo que trae el refresco: el refresco trae los 300 más recientes y, con «Ver mensajes anteriores» (o un chat
 * importado largo), lo de antes se queda; lo repetido se toma del refresco (su estado, palomitas, puede haber cambiado).
 */
function unirMensajes(antes: MensajeVista[], nuevos: MensajeVista[]): MensajeVista[] {
  const porId = new Map(antes.map((m) => [m.id, m]));
  for (const m of nuevos) porId.set(m.id, m);
  return [...porId.values()].sort((a, b) => (a.momento < b.momento ? -1 : a.momento > b.momento ? 1 : 0));
}

/** La hora de ahora en milisegundos (fuera del render, para los temporizadores de la ventana de 24 h). */
const milisegundosAhora = () => Date.now();

const sinResponder = (c: ConversacionVista) => c.estado === "abierta" && (c.noLeidos > 0 || c.ultimoDe === "entrante");

/** «14:05» si es de hoy, «Ayer», «26 oct». */
function horaCorta(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const hoy = new Date();
  if (d.toDateString() === hoy.toDateString()) return d.toLocaleTimeString("es-PA", { hour: "2-digit", minute: "2-digit" });
  const ayer = new Date(hoy.getTime() - 86_400_000);
  if (d.toDateString() === ayer.toDateString()) return "Ayer";
  return d.toLocaleDateString("es-PA", { day: "numeric", month: "short" });
}

const horaMensaje = (iso: string) => new Date(iso).toLocaleTimeString("es-PA", { hour: "2-digit", minute: "2-digit" });

/** El separador de día del chat: «Hoy», «Ayer» o «lunes 26 oct». */
function etiquetaDia(iso: string): string {
  const d = new Date(iso);
  const hoy = new Date();
  if (d.toDateString() === hoy.toDateString()) return "Hoy";
  if (d.toDateString() === new Date(hoy.getTime() - 86_400_000).toDateString()) return "Ayer";
  return d.toLocaleDateString("es-PA", { weekday: "long", day: "numeric", month: "short" });
}

const ESTADO_SALIENTE: Record<string, string> = { enviando: "Enviando", enviado: "Enviado", entregado: "Entregado", leido: "Leído", fallido: "No se entregó" };

/** Las palomitas de WhatsApp: un reloj mientras sale, una (enviado), dos grises (entregado), dos azules (leído) o un aviso si falló. */
function Palomitas({ estado }: { estado: string }) {
  const nombre = ESTADO_SALIENTE[estado] ?? estado;
  if (estado === "enviando")
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" role="img" aria-label={nombre} className="flex-none">
        <circle cx="12" cy="12" r="8" />
        <path d="M12 8v4l2.5 2" />
      </svg>
    );
  if (estado === "fallido")
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" role="img" aria-label={nombre} className="flex-none text-destructive">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7.5v5.5M12 16.5h.01" />
      </svg>
    );
  const doble = estado === "entregado" || estado === "leido";
  return (
    <svg width="17" height="11" viewBox="0 0 18 12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={nombre} className={`flex-none ${estado === "leido" ? "text-[var(--wa-leido)]" : ""}`}>
      <path d={doble ? "m1 6.5 3.2 3.2L11 2.5" : "m3 6.5 3.2 3.2L13 2.5"} />
      {doble && <path d="m7.5 9.2.5.5L14.8 2.5" />}
    </svg>
  );
}

/** La foto redonda de un chat: sus iniciales sobre su color. */
function Foto({ nombre, tam }: { nombre: string; tam: "lista" | "cabecera" | "ficha" | "tarjeta" }) {
  const medida =
    tam === "ficha" ? "h-[120px] w-[120px] text-[40px]" : tam === "cabecera" ? "h-10 w-10 text-[15px]" : tam === "tarjeta" ? "h-[38px] w-[38px] text-[13px]" : "h-[49px] w-[49px] text-[17px]";
  return (
    <span aria-hidden="true" style={{ backgroundColor: colorFoto(nombre) }} className={`flex flex-none items-center justify-center rounded-full font-semibold text-white ${medida}`}>
      {iniciales(nombre)}
    </span>
  );
}

/**
 * Quién lleva el chat, como un globo redondo con sus iniciales (30 oct 2026): al pasar el cursor dice «La lleva …». Sin `nombre` dibuja un círculo vacío de línea punteada («Sin asignar»)
 * si `vacio`, o nada. No es enfocable ni un botón (va dentro de la fila, que ya es un botón): el nombre completo lo da `title` y, a los lectores de pantalla, `aria-label`.
 */
function BurbujaPersona({ nombre, tam = "lista", vacio = false, className = "" }: { nombre: string | null; tam?: "lista" | "cabecera"; vacio?: boolean; className?: string }) {
  const medida = tam === "cabecera" ? "h-7 w-7 text-[11px]" : "h-6 w-6 text-[10px]";
  if (!nombre) {
    if (!vacio) return null;
    return <span role="img" aria-label="Sin asignar" title="Sin asignar" className={`inline-flex flex-none rounded-full border border-dashed border-[var(--wa-borde)] ${medida} ${className}`} />;
  }
  return (
    <span
      role="img"
      aria-label={`La lleva ${nombre}`}
      title={`La lleva ${nombre}`}
      style={{ backgroundColor: colorFoto(nombre) }}
      className={`inline-flex flex-none cursor-default items-center justify-center rounded-full font-semibold text-white ${medida} ${className}`}
    >
      <span aria-hidden="true">{iniciales(nombre)}</span>
    </span>
  );
}

/** El color de la franja de arriba de cada columna del tablero. */
const COLOR_COLUMNA: Record<ColumnaTablero, string> = { por_atender: "#D92D20", en_conversacion: "var(--wa-acento)", cerrados: "#667085" };
/** Dónde se recuerda si esta persona usa la lista o el tablero (solo en su navegador). */
const CLAVE_VISTA = "bandeja-whatsapp-vista";

/** El color del punto de cada motivo en la tarjeta del tablero, como en el prototipo. */
const COLOR_MOTIVO: Record<string, string> = { queja: "#D92D20", pedido: "#F79009", pagos: "#EAAA08", consulta: "#2E90FA", comercial: "#12B76A", otro: "#98A2B3" };

/**
 * La bandera del país del número por el que entró el chat (31 oct 2026, pedido de Hernán; migración 0209): Atención contesta desde varios números
 * (Panamá, Costa Rica, México) y todos sus chats salen juntos; así sabe de qué país es cada cliente. Sin país en el número, nada.
 */
function BanderaNumero({ pais }: { pais: string | null | undefined }) {
  if (!pais) return null;
  const texto = `Entró por el número de ${nombrePais(pais)}`;
  return (
    <span role="img" aria-label={texto} title={texto} className="inline-flex flex-none">
      <Bandera codigo={pais} />
    </span>
  );
}

/** «VIP»: un dropshipper de los que más pedidos mueven (29 oct 2026), para saber con quién se trata. */
function EtiquetaVip({ tipo }: { tipo: string | null }) {
  return <PastillaTipo nivel={tipo} soloDestacados />;
}

/** La etiqueta de color de un área, con su punto. */
function EtiquetaArea({ area }: { area: AreaCrm }) {
  const a = areaChat(area);
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-px text-[11px] font-semibold ${a.clase}`}>
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
      {a.etiqueta}
    </span>
  );
}

/**
 * La transcripción de un audio (30 oct 2026, pedido de Jhokser): si ya la tiene, el texto bajo el audio; si no y se puede, el botón «Transcribir», que pide la
 * transcripción a la IA (cuesta un poco de crédito: queda guardada para todos y no se vuelve a pagar).
 */
function TranscripcionAudio({ m, puede }: { m: MensajeVista; puede: boolean }) {
  const [texto, setTexto] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [transcribiendo, empezar] = useTransition();
  const actual = m.transcripcion ?? texto;
  if (actual)
    return (
      <span className="mt-1 mb-0.5 block max-w-[34ch] border-l-2 border-[var(--wa-acento)] pl-2 text-[13.5px] leading-[18px]">
        <span className="block text-[11.5px] font-semibold text-[var(--wa-sec)]">Transcripción</span>
        <span className="whitespace-pre-wrap break-words">{actual}</span>
      </span>
    );
  if (!puede) return null;
  return (
    <span className="mt-0.5 mb-0.5 flex flex-col items-start gap-0.5">
      <button
        type="button"
        disabled={transcribiendo}
        onClick={() =>
          empezar(async () => {
            setError(null);
            const r = await transcribirAudio(m.id).catch(() => ({ error: "No se pudo transcribir." }));
            if ("error" in r) setError(r.error);
            else setTexto(r.texto);
          })
        }
        className={`rounded text-[12.5px] font-medium text-[var(--wa-acento)] hover:underline disabled:opacity-60 ${anilloFoco}`}
      >
        {transcribiendo ? "Transcribiendo…" : "Transcribir"}
      </button>
      {error && (
        <span role="alert" className="text-[12px] text-destructive">
          {error}
        </span>
      )}
    </span>
  );
}

/** El contenido de un mensaje: su texto y, si trae un archivo, la foto, el audio, el video o el enlace para bajarlo. */
function Contenido({ m, puedeTranscribir = false }: { m: MensajeVista; puedeTranscribir?: boolean }) {
  const src = `/api/whatsapp/media/${m.id}`;
  // Una foto se abre en un visor sobre la misma página (centrada, con su texto y «Descargar»), no en una pestaña con la imagen suelta.
  const [ampliada, setAmpliada] = useState(false);
  const cerrarVisor = useCallback(() => setAmpliada(false), []);
  return (
    <>
      {m.conArchivo && m.tipo === "imagen" && (
        <>
          <button type="button" onClick={() => setAmpliada(true)} aria-label="Ver la foto en grande" className={`mb-1 block cursor-pointer ${anilloFoco}`}>
            <img src={src} alt={m.texto ? `Foto: ${m.texto}` : "Foto de la conversación"} loading="lazy" className="max-h-72 max-w-full rounded-md object-contain" />
          </button>
          <VisorImagen src={ampliada ? src : null} alt={m.texto ? `Foto: ${m.texto}` : "Foto de la conversación"} onClose={cerrarVisor} pie={m.texto} descargar={{ href: src, nombre: m.mediaNombre || "foto" }} />
        </>
      )}
      {m.conArchivo && m.tipo === "sticker" && <img src={src} alt="Sticker" loading="lazy" className="h-28 w-28 object-contain" />}
      {m.conArchivo && m.tipo === "audio" && <audio controls preload="none" src={src} className="max-w-full" />}
      {m.conArchivo && m.tipo === "audio" && <TranscripcionAudio m={m} puede={puedeTranscribir} />}
      {m.conArchivo && m.tipo === "video" && m.mediaNombre?.startsWith("gif-") && <video autoPlay loop muted playsInline preload="auto" src={src} aria-label="GIF" className="max-h-60 max-w-full rounded-md" />}
      {m.conArchivo && m.tipo === "video" && !m.mediaNombre?.startsWith("gif-") && <video controls preload="none" src={src} className="max-h-72 max-w-full rounded-md" />}
      {m.conArchivo && m.tipo === "documento" && (
        // Un .apk, .exe… no se abre; un .zip o con macros avisa (`@/lib/whatsapp/enlaces`).
        <DocumentoRevisado href={src} nombre={m.mediaNombre} />
      )}
      {m.importado && !m.conArchivo && m.mediaNombre && (
        <span className="mb-1 block text-[13px] text-[var(--wa-sec)]">📎 {m.mediaNombre} (el archivo no se subió: vuelve a importar el chat con sus archivos)</span>
      )}
      {m.tipo === "reaccion" && <span className="text-[var(--wa-sec)]">Reaccionó </span>}
      {m.tipo === "ubicacion" && <span className="block text-xs font-medium text-[var(--wa-sec)]">Ubicación</span>}
      {m.texto ? (
        // Los enlaces se abren como en WhatsApp, salvo los sospechosos (piden confirmar) y los peligrosos (bloqueados).
        <TextoConEnlaces texto={m.texto} />
      ) : (
        !m.conArchivo && !m.mediaNombre && m.tipo !== "reaccion" && <span className="text-[var(--wa-sec)]">{m.tipo === "otro" ? "Mensaje que WhatsApp no entregó a la plataforma. Pídele que lo mande de nuevo como mensaje normal." : `Mensaje que el sistema todavía no muestra (${m.tipo}).`}</span>
      )}
    </>
  );
}

/** Un botón redondo de ícono, como los de la barra de WhatsApp. */
const botonIcono = `flex h-10 w-10 flex-none items-center justify-center rounded-full text-[var(--wa-sec)] hover:bg-[var(--wa-hover)] disabled:opacity-50 ${anilloFoco}`;

/**
 * La bandeja de WhatsApp (26 oct 2026). **Paneles** (29 oct 2026, pedido de Hernán): uno por área; cada quien ve el suyo (`miArea`) y los
 * de las áreas de abajo (`areas`), que supervisa en silencio: abrir un chat de otro panel no lo marca leído (actions.ts) y para responder
 * hay que «Intervenir»; las notas privadas sí se dejan. Desde el 28 oct 2026 se ve y se usa como WhatsApp (pedido de Hernán; prototipo
 * https://claude.ai/artifact/RGtk9mxmht8nzneUX75ucx). Desde el 29 oct 2026 los paneles se ven **lado a lado** (bosquejo
 * https://claude.ai/artifact/2ijPiMamnVQpDmp7iTzqgE), con el buscador y los filtros arriba para todos; Atención, que ve uno solo, lo tiene a
 * todo lo ancho con «Esperando» y «La lleva». Antes: a la izquierda «Chats» con el buscador, los filtros (Sin responder, Mías, Todas y,
 * con más de un área, cada área) y la lista; al centro la conversación con burbujas, palomitas y la barra para escribir (Enter envía,
 * Mayús + Enter baja de línea), donde también se deja una nota privada; a la derecha, la ficha del dropshipper, que se abre y se cierra
 * tocando su nombre. Se refresca sola cada pocos segundos mientras está a la vista. Los colores propios viven en `.bandeja-wa` (globals.css).
 */
export function Bandeja({
  inicial,
  abrirInicial,
  escribe,
  miId,
  espacioId,
  equipo,
  direccion,
  verPresencia,
  verTelefono = false,
  areas: misAreas,
  miArea,
  estado360 = null,
  permisos: p = PERMISOS_BANDEJA_COMPLETOS,
}: {
  inicial: DatosBandeja;
  abrirInicial: string | null;
  escribe: boolean;
  miId: string;
  /** El espacio de trabajo, para oír solo su canal en tiempo real. */
  espacioId?: string | null;
  /** Las personas del equipo, para ponerle foto a quien está en cada chat. */
  equipo: PersonaEquipo[];
  /** Quien tiene Dirección ve además a los de Atención y Comercial que están en otra parte del sistema. */
  direccion: boolean;
  /** Ve quién del equipo está conectado y en qué chat (Comercial, Dirección y administradores; Atención no: `vePresenciaEquipo`). */
  verPresencia: boolean;
  /** Puede usar «Mostrar número» (por ahora, administradores). */
  verTelefono?: boolean;
  /** Los paneles que ve la persona (las áreas, de la suya hacia abajo). */
  areas: AreaCrm[];
  /** Su panel: ahí lee y responde; en los demás supervisa. */
  miArea: AreaCrm;
  /** Solo para quien administra: qué datos de 360dialog tiene el servidor (si están, no su valor). Con la clave, puede registrar el webhook. */
  estado360?: { clave: boolean; sandbox: boolean; palabraSecreta: boolean } | null;
  /** Lo afinado por persona (CATALOGO_CRM): qué puede hacer en un chat. El servidor lo vuelve a revisar en cada acción. */
  permisos?: PermisosBandeja;
}) {
  const { mostrarToast } = useToast();
  // Las horas («14:05», «Ayer») y lo que queda de las 24 h dependen de la zona y del reloj de quien mira: el servidor no las sabe, así
  // que se dibujan recién en el navegador (si no, React avisa que el HTML no coincide, error #418).
  const enNavegador = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const [datos, setDatos] = useState(inicial);
  const [filtro, setFiltro] = useState<Filtro>(abrirInicial ? "todas" : "sinResponder");
  // «Con tareas» (3 dic 2026, pedido de Jhokser): solo los chats con algo por hacer, en la lista y en el tablero, también los resueltos y archivados.
  const [conTareas, setConTareas] = useState(false);
  const [numero, setNumero] = useState<string>("todos");
  // El país del número por el que entró cada chat (migración 0209): «todos» o un código ISO.
  const [paisSel, setPaisSel] = useState<string>("todos");
  const [buscar, setBuscar] = useState("");
  // «Ver como» (30 oct 2026, pedido de Hernán): quien supervisa otras áreas ve la bandeja tal como la ve esa área (Nicole, en Atención): solo su
  // panel, a todo lo ancho, con sus filtros, sus conteos y su tablero. Es para auditar desde el propio usuario: sigue siendo supervisión (lo que
  // abre no se marca leído y para contestar hay que «Intervenir»). Desde aquí, `areas` son los paneles que se muestran.
  const [verComo, setVerComo] = useState<AreaCrm | null>(null);
  // «Mi vista» (17 nov 2026, pedido de Hernán para Comercial): solo el panel propio, sin los demás al lado. «Todas mis áreas» los pone lado a lado
  // como antes. Dirección arranca con todas: su panel propio casi no tiene chats y su trabajo es mirar los de abajo.
  const [todasMisAreas, setTodasMisAreas] = useState(miArea === "direccion");
  const areas = useMemo(() => (verComo ? [verComo] : todasMisAreas ? misAreas : [miArea]), [verComo, todasMisAreas, misAreas, miArea]);
  // El tablero (29 oct 2026, pedido de Hernán; bosquejo https://claude.ai/artifact/1KpnHWrczXW3DtQ8Yv65na): un área a la vez; desde el 30 oct, en
  // columnas Por atender, En conversación y Cerrados. Viendo como otra área, el tablero es el de esa área.
  const [vistaBandeja, setVistaBandeja] = useState<"lista" | "tablero">("lista");
  const [areaElegida, setAreaTablero] = useState<AreaCrm>(miArea);
  const areaTablero = verComo ?? areaElegida;
  const [soloMios, setSoloMios] = useState(false);
  // La vista elegida se recuerda en el navegador. Sin elección guardada, Atención abre en el tablero: es su bandeja de entrada (30 oct 2026,
  // pedido de Hernán); las demás áreas, en la lista. Si no se puede leer, lo mismo.
  const vistaInicial = useCallback((): "lista" | "tablero" => {
    let guardada: string | null = null;
    try {
      guardada = window.localStorage.getItem(CLAVE_VISTA);
    } catch {
      // Sin almacenamiento: lo de cada área.
    }
    return guardada === "tablero" || (guardada !== "lista" && miArea === "atencion") ? "tablero" : "lista";
  }, [miArea]);
  useEffect(() => {
    if (vistaInicial() === "tablero") setVistaBandeja("tablero");
  }, [vistaInicial]);
  function cambiarVista(v: "lista" | "tablero") {
    setVistaBandeja(v);
    try {
      window.localStorage.setItem(CLAVE_VISTA, v);
    } catch {
      // Sin almacenamiento: vale solo hasta recargar.
    }
  }
  // «Ver como»: Atención se ve en su tablero, como la ve Atención. Al volver a «Mi vista» la bandeja queda como al entrar (la vista guardada o la
  // del área propia; para Dirección, la lista con un panel por área), no en el tablero de un área sin chats (30 oct 2026, pedido de Hernán).
  function cambiarVerComo(area: AreaCrm | null) {
    setVerComo(area);
    if (area === "atencion") setVistaBandeja("tablero");
    if (!area) setVistaBandeja(vistaInicial());
  }
  const [elegido, setElegido] = useState<string | null>(abrirInicial);
  // Quién está trabajando en cada chat ahora mismo: su foto parpadea en verde en ese chat y se mueve con la persona (5 nov 2026, pedido de Hernán).
  const { enChats, conectadas } = usePresenciaChats(elegido, miId, espacioId);
  const enSistema = useEquipoEnSistema(direccion);
  const equipoPorId = useMemo(() => new Map(equipo.map((p) => [p.id, p])), [equipo]);
  const [chat, setChat] = useState<ChatAbierto | null>(null);
  /** La ventana «Importar chat»: con el chat abierto o, con `null`, para uno que todavía no existe en la bandeja. */
  const [importar, setImportar] = useState<{ conversacion: ConversacionVista | null } | null>(null);
  /** La ventana «Nuevo contacto»: escribirle por primera vez a alguien con una plantilla de primer contacto. */
  const [nuevoContacto, setNuevoContacto] = useState(false);
  const [cargandoAnteriores, setCargandoAnteriores] = useState(false);
  const chatRef = useRef<HTMLDivElement>(null);
  /** La altura del chat antes de sumar mensajes viejos arriba, para dejar la vista donde estaba. */
  const alturaAntes = useRef<number | null>(null);
  const [modo, setModo] = useState<"responder" | "nota">("responder");
  const [borrador, setBorrador] = useState("");
  const [verPlantillas, setVerPlantillas] = useState(false);
  /** La plantilla que se pulsó en el aviso de «fuera de las 24 h»: la ventana de plantillas se abre con ella ya elegida. */
  const [plantillaInicial, setPlantillaInicial] = useState<string | null>(null);
  // Un latido que vuelve a dibujar el chat para que la ventana de 24 h se cierre sola apenas se cumple (sin esperar a que llegue algo): cada 30 s y justo al vencer. La hora se lee al dibujar.
  const [, setLatido] = useState(0);
  const [borrar, setBorrar] = useState<QueBorrar | null>(null);
  const [vincular, setVincular] = useState(false);
  // Mensajes rápidos del equipo (se ofrecen arriba del cuadro de texto) y el cambio de nombre de un contacto.
  const [rapidas, setRapidas] = useState<RespuestaRapida[]>(RAPIDAS_BASE);
  // El hueco arriba del cuadro de escribir donde la ficha del chat dibuja sus botones.
  const [ranuraAcciones, setRanuraAcciones] = useState<HTMLDivElement | null>(null);
  const [verRapidas, setVerRapidas] = useState(false);
  /** Si se está cambiando el nombre del contacto del chat abierto (en la cabecera de su ventana). */
  const [editandoNombre, setEditandoNombre] = useState<"cabecera" | null>(null);
  useEffect(() => {
    let vigente = true;
    listarRespuestasRapidas()
      .then((r) => {
        if (vigente && !("error" in r) && !r.falta) setRapidas(r.respuestas);
      })
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, []);
  // El archivo (foto, audio, video o documento) que se va a mandar por WhatsApp.
  const [archivo, setArchivo] = useState<File | null>(null);
  const inputArchivo = useRef<HTMLInputElement | null>(null);
  // Arrastrar una foto o una captura sobre el chat para mandarla (29 oct 2026). `capas` cuenta las entradas y salidas del arrastre por los
  // elementos de adentro, para no apagar el aviso «Suelta aquí» al pasar por encima de un mensaje.
  const [arrastrando, setArrastrando] = useState(false);
  const capas = useRef(0);
  // Menú del clic derecho sobre un chat de la lista: marcarlo como no leído (vuelve a pendiente de respuesta) o como leído.
  const [menuChat, setMenuChat] = useState<{ id: string; x: number; y: number } | null>(null);
  const menuChatRef = useRef<HTMLDivElement | null>(null);
  const origenMenu = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!menuChat) return;
    const cerrar = () => setMenuChat(null);
    const fuera = (e: Event) => {
      if (!menuChatRef.current?.contains(e.target as Node)) cerrar();
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        cerrar();
        origenMenu.current?.focus();
      }
    };
    menuChatRef.current?.querySelector<HTMLElement>("button")?.focus();
    document.addEventListener("pointerdown", fuera);
    document.addEventListener("contextmenu", fuera);
    document.addEventListener("keydown", tecla);
    window.addEventListener("scroll", cerrar, true);
    window.addEventListener("resize", cerrar);
    window.addEventListener("blur", cerrar);
    return () => {
      document.removeEventListener("pointerdown", fuera);
      document.removeEventListener("contextmenu", fuera);
      document.removeEventListener("keydown", tecla);
      window.removeEventListener("scroll", cerrar, true);
      window.removeEventListener("resize", cerrar);
      window.removeEventListener("blur", cerrar);
    };
  }, [menuChat]);
  // La vista previa de los últimos mensajes al pasar el cursor por un chat de la lista (solo con ratón y pantalla ancha).
  const [vista, setVista] = useState<{ id: string; top: number; left: number; mensajes: VistaPreviaMensaje[] | "cargando" | "error" } | null>(null);
  const temporizadorVista = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cacheVista = useRef(new Map<string, VistaPreviaMensaje[]>());
  const ocultarVistaPrevia = useCallback(() => {
    if (temporizadorVista.current) clearTimeout(temporizadorVista.current);
    temporizadorVista.current = null;
    setVista(null);
  }, []);
  const verVistaPrevia = useCallback((c: ConversacionVista, el: HTMLElement) => {
    if (typeof window === "undefined" || !window.matchMedia("(hover: hover) and (min-width: 1024px)").matches) return;
    if (temporizadorVista.current) clearTimeout(temporizadorVista.current);
    temporizadorVista.current = setTimeout(async () => {
      const r = el.getBoundingClientRect();
      const top = Math.max(8, Math.min(r.top, window.innerHeight - 336));
      // A la derecha del chat o, en la última columna (no cabe), a su izquierda.
      const left = r.right + 368 <= window.innerWidth ? r.right + 8 : Math.max(8, r.left - 368);
      const clave = `${c.id}|${c.ultimoMensajeEn}|${c.noLeidos}`;
      const guardado = cacheVista.current.get(clave);
      if (guardado) return setVista({ id: c.id, top, left, mensajes: guardado });
      setVista({ id: c.id, top, left, mensajes: "cargando" });
      const res = await vistaPreviaChat(c.id, Math.min(8, Math.max(3, c.noLeidos))).catch(() => ({ error: "x" }));
      if (!("error" in res)) cacheVista.current.set(clave, res.mensajes);
      setVista((v) => (v?.id === c.id ? { ...v, mensajes: "error" in res ? "error" : res.mensajes } : v));
    }, 350);
  }, []);
  useEffect(() => () => {
    if (temporizadorVista.current) clearTimeout(temporizadorVista.current);
  }, []);
  // La ventana del chat (29 oct 2026): si no caben la ficha y el chat lado a lado, se ve uno a la vez y se cambia con «Chat» / «Ficha».
  const [enviando, empezar] = useTransition();
  const finRef = useRef<HTMLDivElement>(null);
  const textoRef = useRef<HTMLTextAreaElement>(null);

  // El refresco va por su propia ruta y no por una acción del servidor: las acciones van en fila y un refresco en curso hacía esperar al envío.
  // Trae solo los últimos mensajes del chat abierto y los une a los que ya hay. Si dos refrescos se cruzan, vale el último que se pidió.
  const refrescar = useCallback(async (id: string | null) => {
    const n = ++vueltas.pedidas;
    const r = await fetch("/api/whatsapp/bandeja", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat: id }), cache: "no-store" }).catch(() => null);
    const json = r?.ok ? ((await r.json().catch(() => null)) as Refresco | null) : null;
    if (!json || n < vueltas.aplicada) return;
    vueltas.aplicada = n;
    setDatos(json.bandeja);
    const c = json.chat;
    if (c)
      setChat((antes) =>
        antes && antes.id !== c.id
          ? antes
          : antes
            ? { ...antes, dropshipper: c.dropshipper, mensajes: unirMensajes(antes.mensajes, c.mensajes) }
            : { id: c.id, mensajes: c.mensajes, dropshipper: c.dropshipper, hayAnteriores: true },
      );
  }, []);
  const elegidoRef = useRef(elegido);
  useEffect(() => {
    elegidoRef.current = elegido;
  }, [elegido]);

  // Al elegir una conversación se traen sus mensajes (y queda leída).
  useEffect(() => {
    if (!elegido) return;
    let vigente = true;
    abrirConversacion(elegido).then((c) => {
      if (!vigente) return;
      if ("error" in c) mostrarToast(c.error, "destructive");
      else setChat({ id: elegido, ...c });
    });
    return () => {
      vigente = false;
    };
  }, [elegido, mostrarToast]);

  // La ficha del CRM del dropshipper del chat abierto (29 oct 2026): se pide al abrirlo y otra vez cuando algo de ella se guarda.
  const [fichaCrm, setFichaCrm] = useState<{ id: string; datos: FichaCrmChat | "error" } | null>(null);
  const [versionCrm, setVersionCrm] = useState(0);
  // Tareas pendientes del cliente (2 dic 2026, pedido de Atención): sube al marcar una arriba del chat para que la ficha las vuelva a leer; y la pregunta antes de cerrar un chat con pendientes.
  const [versionTareasChat, setVersionTareasChat] = useState(0);
  const [cambiosTareas, setCambiosTareas] = useState(0);
  const [cierrePendiente, setCierrePendiente] = useState<{ nombre: string; tareas: TareasDeUnChat; verbo: "Resolver" | "Archivar"; hacer: () => void } | null>(null);
  /** Cerrar un chat con tareas abiertas pregunta antes: así no se olvida lo que quedó pendiente. */
  function alCerrarChat(c: ConversacionVista, verbo: "Resolver" | "Archivar", hacer: () => void) {
    if (c.tareas?.cuantas) setCierrePendiente({ nombre: c.nombre, tareas: c.tareas, verbo, hacer });
    else hacer();
  }
  const idDropshipper = (chat && chat.id === elegido ? chat.dropshipper?.id : null) ?? null;
  useEffect(() => {
    if (!idDropshipper) return;
    let vigente = true;
    fichaCrmDelChat(idDropshipper)
      .then((r) => vigente && setFichaCrm({ id: idDropshipper, datos: "error" in r ? "error" : r }))
      .catch(() => vigente && setFichaCrm({ id: idDropshipper, datos: "error" }));
    return () => {
      vigente = false;
    };
  }, [idDropshipper, versionCrm]);
  const fichaDelChat = idDropshipper ? (fichaCrm?.id === idDropshipper ? fichaCrm.datos : "cargando") : null;

  // Aviso en tiempo real (29 oct 2026): cuando llega o sale un mensaje, el servidor avisa y la bandeja se actualiza al momento. El aviso no
  // trae datos; se piden con los permisos de siempre. Varios avisos seguidos se juntan en un solo refresco.
  const [enVivo, setEnVivo] = useState(false);
  useEffect(() => {
    let espera: ReturnType<typeof setTimeout> | null = null;
    const canal = supabase
      .channel(canalDelEspacio(CANAL_BANDEJA, espacioId))
      .on("broadcast", { event: EVENTO_NOVEDAD }, () => {
        if (espera || document.visibilityState !== "visible") return;
        espera = setTimeout(() => {
          espera = null;
          void refrescar(elegidoRef.current);
        }, 250);
      })
      .subscribe((estado) => setEnVivo(estado === "SUBSCRIBED"));
    return () => {
      if (espera) clearTimeout(espera);
      void supabase.removeChannel(canal);
    };
  }, [refrescar, espacioId]);

  // Se refresca sola mientras la pestaña está a la vista (con el aviso conectado, solo de respaldo), y al volver a ella, en el momento.
  useEffect(() => {
    const t = setInterval(
      () => {
        if (document.visibilityState === "visible") void refrescar(elegido);
      },
      enVivo ? REFRESCO_RESPALDO_MS : REFRESCO_MS,
    );
    const alVolver = () => {
      if (document.visibilityState === "visible") void refrescar(elegido);
    };
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [elegido, refrescar, enVivo]);

  // Al abrir el chat o con un mensaje nuevo, se baja al final; al sumar mensajes viejos arriba, la vista se queda donde estaba.
  const ultimoId = chat?.mensajes.at(-1)?.id;
  useEffect(() => {
    finRef.current?.scrollIntoView({ block: "end" });
  }, [ultimoId, chat?.id]);
  const cantidadMensajes = chat?.mensajes.length ?? 0;
  useLayoutEffect(() => {
    const caja = chatRef.current;
    if (caja && alturaAntes.current !== null) caja.scrollTop += caja.scrollHeight - alturaAntes.current;
    alturaAntes.current = null;
  }, [cantidadMensajes]);

  async function verAnteriores() {
    if (!chat?.mensajes.length || cargandoAnteriores) return;
    const id = chat.id;
    setCargandoAnteriores(true);
    const r = await mensajesAnteriores(id, chat.mensajes[0].momento).catch(() => ({ error: "No se pudieron traer. Inténtalo de nuevo." }));
    setCargandoAnteriores(false);
    if ("error" in r) {
      mostrarToast(r.error, "destructive");
      return;
    }
    alturaAntes.current = chatRef.current?.scrollHeight ?? null;
    setChat((antes) => (antes && antes.id === id ? { ...antes, mensajes: unirMensajes(r.mensajes, antes.mensajes), hayAnteriores: r.hayAnteriores } : antes));
  }

  // El campo crece con lo escrito, hasta unas seis líneas (como en WhatsApp).
  useEffect(() => {
    const t = textoRef.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = `${Math.min(t.scrollHeight, 144)}px`;
  }, [borrador]);

  const numeroDe = useMemo(() => new Map(datos.numeros.map((n) => [n.id, n])), [datos.numeros]);
  // Un teléfono que no es de la empresa en lo que se está escribiendo: se avisa antes de enviar (el servidor no lo deja salir).
  const avisoNumeros = useMemo(() => avisoTelefonosAjenos(borrador, datos.numeros.map((n) => n.numero)), [borrador, datos.numeros]);
  // Los países de los números, para filtrar por país cuando hay números de más de uno.
  const paisesNumeros = useMemo(() => [...new Set(datos.numeros.map((n) => n.pais).filter((p): p is string => !!p))].sort(), [datos.numeros]);
  const chatsInternos = useMemo(() => datos.conversaciones.filter((c) => c.interno).map((c) => ({ numeroId: c.numeroId, nombre: c.nombre, noLeidos: c.noLeidos })), [datos.conversaciones]);
  // Los chats internos (WhatsApp entre los números de la empresa) no son clientes: no van en las listas ni en los conteos; se abren con «WhatsApp interno». Solo los de los
  // paneles a la vista: con «Ver como», los conteos de los filtros son los de esa área, como los ve ella.
  const delNumero = useMemo(
    () =>
      datos.conversaciones.filter(
        (c) => !c.interno && areas.includes(c.area) && (numero === "todos" || c.numeroId === numero) && (paisSel === "todos" || numeroDe.get(c.numeroId)?.pais === paisSel),
      ),
    [datos.conversaciones, numero, areas, paisSel, numeroDe],
  );
  // Los filtros cuentan los chats de todos los paneles que se ven.
  // Los archivados (migración 0314) no cuentan en los demás filtros: solo en «Archivadas», que aparece cuando hay alguno.
  const vivos = delNumero.filter((c) => !c.archivada);
  const nArchivadas = delNumero.length - vivos.length;
  const opciones: { id: Filtro; texto: string; cuenta: number }[] = [
    { id: "sinResponder", texto: "Sin responder", cuenta: vivos.filter(sinResponder).length },
    { id: "mias", texto: "Mías", cuenta: vivos.filter((c) => c.asignadaAId === miId).length },
    { id: "resueltas", texto: "Resueltas", cuenta: vivos.filter((c) => c.estado === "resuelta").length },
    { id: "todas", texto: "Todas", cuenta: vivos.length },
    ...(nArchivadas || filtro === "archivadas" ? [{ id: "archivadas" as const, texto: "Archivadas", cuenta: nArchivadas }] : []),
  ];
  // Una lista por panel (29 oct 2026): los paneles se ven lado a lado, cada uno con sus chats según el filtro y la búsqueda.
  const listas = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return new Map(
      areas.map((a) => [
        a,
        // Por urgencia (migración 0189): arriba el que tiene el plazo de su motivo más gastado o vencido.
        porUrgencia(
          delNumero
            .filter((c) => c.area === a)
            .filter(
              (c) =>
                // El chat abierto se queda en la lista aunque ya no cumpla el filtro (al leerlo deja de estar «Sin responder»), como en WhatsApp.
                c.id === elegido ||
                (conTareas
                  ? !!c.tareas
                  : filtro === "archivadas"
                  ? c.archivada
                  : !c.archivada && (filtro === "sinResponder" ? sinResponder(c) : filtro === "mias" ? c.asignadaAId === miId : filtro === "resueltas" ? c.estado === "resuelta" : true)),
            )
            .filter((c) => !q || [c.nombre, c.nombrePerfil, c.codigo, ...c.tiendas].some((x) => x?.toLowerCase().includes(q))),
        ),
      ]),
    );
  }, [areas, delNumero, filtro, buscar, miId, elegido, conTareas]);

  // El tablero: los chats del área elegida (y, con «Mis chats», solo los tuyos) repartidos en sus columnas, cada una por urgencia.
  const tablero = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    const chats = delNumero
      .filter((c) => c.area === areaTablero && (conTareas ? !!c.tareas : !c.archivada) && (!soloMios || c.asignadaAId === miId))
      .filter((c) => !q || [c.nombre, c.nombrePerfil, c.codigo, ...c.tiendas].some((x) => x?.toLowerCase().includes(q)))
      .map((c) => ({ c, esperandoDesde: esperandoDesde(c), grupo: c.motivo?.grupo ?? null, vip: c.vip, ultimoMensajeEn: c.ultimoMensajeEn, resuelta: c.estado === "resuelta", conTareas: !!c.tareas }));
    const r = repartirTablero(chats);
    return COLUMNAS_TABLERO.map((col) => ({ ...col, chats: r[col.id].map((x) => x.c) }));
  }, [delNumero, areaTablero, soloMios, miId, buscar, conTareas]);
  const enTablero = vistaBandeja === "tablero";

  const sel = datos.conversaciones.find((c) => c.id === elegido) ?? null;
  const ventana = sel && enNavegador ? textoVentana(sel.ultimoEntranteEn, new Date(milisegundosAhora())) : null;
  const ultimoEntranteSel = sel?.ultimoEntranteEn ?? null;
  useEffect(() => {
    const cada = setInterval(() => setLatido((n) => n + 1), 30_000);
    const vence = ultimoEntranteSel ? Date.parse(ultimoEntranteSel) + HORAS_VENTANA * 3_600_000 - milisegundosAhora() : 0;
    const alVencer = vence > 0 ? setTimeout(() => setLatido((n) => n + 1), vence + 250) : null;
    return () => {
      clearInterval(cada);
      if (alVencer) clearTimeout(alVencer);
    };
  }, [ultimoEntranteSel]);
  // Supervisión: un chat de otro panel se mira sin dejar rastro; para responderle al dropshipper hay que «Intervenir» (queda a su cargo).
  const supervisando = !!sel && sel.area !== miArea;
  const mirando = supervisando && sel?.asignadaAId !== miId;
  // Sin «responder» (lo afinado), lo que escribe va siempre como nota privada.
  const esNota = modo === "nota" || mirando || !p.responder;
  const bloqueado = !escribe || (!esNota && !ventana);
  const mensajes = chat && sel && chat.id === sel.id ? chat.mensajes : null;
  // Las reacciones no son mensajes sueltos: van sobre el mensaje al que se reaccionó, como en WhatsApp (29 oct 2026).
  const conReacciones = mensajes ? agruparReacciones(mensajes) : null;

  /** Escribe un emoji donde está el cursor (o al final) y deja el cursor justo después. */
  function insertarEmoji(emoji: string) {
    const campo = textoRef.current;
    const desde = campo?.selectionStart ?? borrador.length;
    const hasta = campo?.selectionEnd ?? borrador.length;
    setBorrador(borrador.slice(0, desde) + emoji + borrador.slice(hasta));
    requestAnimationFrame(() => {
      campo?.focus();
      campo?.setSelectionRange(desde + emoji.length, desde + emoji.length);
    });
  }

  /**
   * Un archivo soltado sobre el chat: abre la misma ventana que el clip (vista previa y texto al pie). Si no se le puede escribir, dice por qué;
   * con varios, va el primero (WhatsApp manda uno por mensaje).
   */
  function soltarArchivos(lista: FileList) {
    const f = lista[0];
    if (!f || !sel) return;
    if (mirando) return mostrarToast("Estás supervisando este chat: para mandarle un archivo, toca «Intervenir».", "destructive");
    if (!escribe) return mostrarToast("No tienes permiso para escribir en este chat.", "destructive");
    if (!p.archivos) return mostrarToast("Tu acceso no incluye mandar fotos, videos y documentos. Lo da quien administra, en Usuarios y roles.", "destructive");
    if (!ventana) return mostrarToast("Pasaron más de 24 h desde su último mensaje: por WhatsApp solo se le puede escribir con una plantilla aprobada.", "destructive");
    if (lista.length > 1) mostrarToast("Se manda un archivo a la vez: va el primero.");
    setModo("responder");
    setArchivo(f);
  }
  const traeArchivos = (e: React.DragEvent) => e.dataTransfer.types.includes("Files");

  /** Reacciona con un emoji a un mensaje del chat (o quita la reacción con un emoji vacío) y vuelve a pedir el chat para verla puesta. */
  async function reaccionar(m: MensajeVista, emoji: string) {
    if (!sel) return;
    const r = await reaccionarAMensaje(sel.id, m.id, emoji).catch(() => ({ error: "No se pudo reaccionar. Inténtalo de nuevo." }));
    if ("error" in r) mostrarToast(r.error, "destructive");
    await refrescar(sel.id);
  }

  function mandar() {
    if (!sel || !borrador.trim() || bloqueado) return;
    enviarTexto(sel.id, borrador, esNota);
    setBorrador("");
  }

  /**
   * Manda un texto (o guarda una nota) mostrándolo **al momento** en el chat con su reloj, como WhatsApp (29 oct 2026): antes no se veía hasta
   * que el servidor respondía y la bandeja se recargaba. Cuando responde, se cambia por el guardado; si falla, queda en rojo con «Reintentar».
   * `reemplaza`: el que falló y se reintenta.
   */
  function enviarTexto(chatId: string, texto: string, nota: boolean, reemplaza?: string) {
    const local: MensajeVista = {
      id: idLocal(),
      direccion: nota ? "nota" : "saliente",
      tipo: "texto",
      texto: texto.trim(),
      mediaNombre: null,
      conArchivo: false,
      estado: "enviando",
      error: null,
      autor: null,
      autorCargo: null,
      autorFoto: null,
      momento: ahoraIso(),
      importado: false,
      eliminadoEnWhatsapp: false,
      eliminadoPor: null,
    };
    setChat((c) => (c && c.id === chatId ? { ...c, mensajes: [...c.mensajes.filter((m) => m.id !== reemplaza), local] } : c));
    void (nota ? notaWhatsapp(chatId, texto) : enviarWhatsapp(chatId, texto))
      .catch(() => ({ error: "No se pudo. Inténtalo de nuevo." }))
      .then((r) => {
        if ("error" in r) mostrarToast(r.error, "destructive");
        setChat((c) => {
          if (!c || c.id !== chatId) return c;
          if ("error" in r) return { ...c, mensajes: c.mensajes.map((m) => (m.id === local.id ? { ...m, estado: "fallido", error: r.error } : m)) };
          // El refresco puede haber traído ya el guardado: se une por su id, sin repetirlo.
          return { ...c, mensajes: unirMensajes(c.mensajes.filter((m) => m.id !== local.id), [{ ...local, id: r.mensajeId, momento: r.momento, estado: "enviado" }]) };
        });
        if (!("error" in r)) void refrescar(chatId);
      });
  }

  // Las etiquetas de los chats, como en ClickUp (migración 0185): se ven al momento y vuelven a como estaban si el servidor no las guarda.
  const [etiquetando, setEtiquetando] = useState<string | null>(null);
  const anclaEtiquetas = useRef<HTMLElement | null>(null);
  const manejoEtiquetas: ManejoEtiquetas = useMemo(() => {
    const ponerEtiquetas = (id: string, etiquetas: string[]) => setDatos((d) => ({ ...d, conversaciones: d.conversaciones.map((x) => (x.id === id ? { ...x, etiquetas } : x)) }));
    return {
      todas: [...new Set([...Object.keys(datos.colores ?? {}), ...datos.conversaciones.flatMap((c) => c.etiquetas ?? [])])],
      colores: datos.colores ?? {},
      cambiar: (id, etiquetas) => {
        const antes = datos.conversaciones.find((c) => c.id === id)?.etiquetas ?? [];
        ponerEtiquetas(id, etiquetas);
        void guardarEtiquetasChat(id, etiquetas)
          .then((r) => ("error" in r ? (ponerEtiquetas(id, antes), mostrarToast(r.error, "destructive")) : ponerEtiquetas(id, r.etiquetas)))
          .catch(() => {
            ponerEtiquetas(id, antes);
            mostrarToast("No se pudieron guardar las etiquetas.", "destructive");
          });
      },
      cambiarColor: (nombre, color) => {
        const antes = datos.colores?.[nombre];
        const poner = (c: string | undefined) => setDatos((d) => ({ ...d, colores: Object.fromEntries(Object.entries({ ...d.colores, [nombre]: c }).filter(([, v]) => v)) as Record<string, string> }));
        poner(color);
        void guardarColorEtiquetaChat(nombre, color)
          .then((r) => {
            if ("error" in r) {
              poner(antes);
              mostrarToast(r.error, "destructive");
            }
          })
          .catch(() => {
            poner(antes);
            mostrarToast("No se pudo guardar el color.", "destructive");
          });
      },
    };
  }, [datos.colores, datos.conversaciones, mostrarToast]);

  /** «Etiquetas» del clic derecho: el selector se abre junto al chat de la lista. */
  function etiquetarDesdeLista(id: string) {
    anclaEtiquetas.current = origenMenu.current;
    setMenuChat(null);
    setEtiquetando(id);
  }

  /** Marca un chat como leído o no leído (sin cambiar si está resuelto). Un chat abierto se cierra al marcarlo no leído (si no, seguiría contando como leído al refrescar). */
  function marcarLeido(c: ConversacionVista, leido: boolean) {
    setMenuChat(null);
    if (!leido && c.id === elegido) setElegido(null);
    setDatos((d) => ({ ...d, conversaciones: d.conversaciones.map((x) => (x.id === c.id ? (leido ? { ...x, noLeidos: 0 } : { ...x, noLeidos: Math.max(1, x.noLeidos) }) : x)) }));
    void marcarChatLeido(c.id, leido)
      .then((r) => {
        if ("error" in r) mostrarToast(r.error, "destructive");
        else mostrarToast(leido ? "Marcado como leído." : "Marcado como no leído.");
        return refrescar(null);
      })
      .catch(() => mostrarToast("No se pudo marcar.", "destructive"));
  }

  /** Corrige el motivo de un chat (clic derecho › Motivo): queda puesto por la persona y le sirve de ejemplo a la IA. */
  function cambiarMotivo(c: ConversacionVista, grupo: GrupoMotivo) {
    setMenuChat(null);
    setDatos((d) => ({ ...d, conversaciones: d.conversaciones.map((x) => (x.id === c.id ? { ...x, motivo: { grupo, resumen: null, por: "persona" as const, porNombre: null } } : x)) }));
    void cambiarMotivoChat(c.id, grupo)
      .then((r) => {
        mostrarToast("error" in r ? r.error : `Motivo: ${grupoPorId(grupo)?.etiqueta ?? grupo}.`, "error" in r ? "destructive" : undefined);
        return refrescar(null);
      })
      .catch(() => mostrarToast("No se pudo cambiar el motivo.", "destructive"));
  }

  /** «Leer motivos»: la IA lee por qué escribe cada chat que espera respuesta sin motivo (de a 15 por toque). */
  const [clasificando, setClasificando] = useState(false);
  function clasificarPendientes() {
    setClasificando(true);
    void clasificarChatsPendientes()
      .then((r) => {
        if ("error" in r) return mostrarToast(r.error, "destructive");
        mostrarToast(`${r.clasificados} ${r.clasificados === 1 ? "chat quedó" : "chats quedaron"} con motivo.${r.quedan ? ` Quedan ${r.quedan}: vuelve a pulsar.` : ""}`);
        return refrescar(null);
      })
      .catch(() => mostrarToast("No se pudieron leer los motivos.", "destructive"))
      .finally(() => setClasificando(false));
  }

  /** Pone un mensaje rápido en el cuadro de texto (no lo envía: se puede cambiar antes) y anota que se usó. */
  function elegirRapida(r: RespuestaRapida) {
    setBorrador(r.texto);
    textoRef.current?.focus();
    if (!r.id.startsWith("base-")) {
      setRapidas((l) => l.map((x) => (x.id === r.id ? { ...x, usos: x.usos + 1 } : x)));
      void usarRespuestaRapida(r.id);
    }
  }

  /** Guarda un texto (lo escrito o un mensaje ya mandado) como mensaje rápido. */
  function guardarComoRapida(texto: string) {
    const v = validarRapida(texto);
    if ("error" in v) return mostrarToast(v.error, "destructive");
    if (yaEsRapida(rapidas, v.texto)) return mostrarToast("Ese mensaje rápido ya existe.");
    void guardarRespuestaRapida(v.texto)
      .then((r) => {
        if ("error" in r) return mostrarToast(r.error, "destructive");
        setRapidas((l) => [...l.filter((x) => !x.id.startsWith("base-")), r.respuesta]);
        mostrarToast("Guardado como mensaje rápido.");
      })
      .catch(() => mostrarToast("No se pudo guardar.", "destructive"));
  }

  function accion(fn: () => Promise<{ ok: true } | { error: string }>, ok: string) {
    if (!sel) return;
    const id = sel.id;
    empezar(async () => {
      const r = await fn().catch(() => ({ error: "No se pudo. Inténtalo de nuevo." }));
      mostrarToast("error" in r ? r.error : ok, "error" in r ? "destructive" : undefined);
      await refrescar(id);
    });
  }

  function pasarA(destino: AreaCrm) {
    if (!sel) return;
    const queda = misAreas.includes(destino);
    accion(() => pasarConversacionDeArea(sel.id, destino), queda ? `Chat pasado a ${areaChat(destino).etiqueta}.` : `Chat pasado a ${areaChat(destino).etiqueta}. Ya no lo verás en tu bandeja.`);
    // Si sigue a la vista, aparece en la columna de su nuevo panel; si no, se cierra.
    if (!queda) setElegido(null);
  }

  /** Abre un chat en su ventana: queda leído (en el panel propio; supervisando, no) y se ve el chat primero. */
  // «WhatsApp interno»: el chat del cliente al que se vuelve después de escribirle a la otra área.
  const [volverA, setVolverA] = useState<string | null>(null);
  const [abriendoInterno, setAbriendoInterno] = useState(false);
  async function abrirInterno(desdeId: string, haciaId: string) {
    setAbriendoInterno(true);
    const r = await abrirChatInterno(desdeId, haciaId).catch(() => ({ error: "No se pudo abrir el chat interno." }));
    setAbriendoInterno(false);
    if ("error" in r) return mostrarToast(r.error, "destructive");
    const actual = datos.conversaciones.find((c) => c.id === elegido);
    if (actual && !actual.interno) setVolverA(actual.id);
    ocultarVistaPrevia();
    setElegido(r.id);
    setChat(null);
    setEditandoNombre(null);
    await refrescar(r.id);
  }

  function abrirChat(c: ConversacionVista) {
    ocultarVistaPrevia();
    setElegido(c.id);
    setChat((x) => (x?.id === c.id ? x : null));
    setEditandoNombre(null);
    // Al abrirla queda leída (el servidor la marca en `abrirConversacion`), solo en el panel propio: supervisando, no.
    if (c.area === miArea) setDatos((d) => ({ ...d, conversaciones: d.conversaciones.map((x) => (x.id === c.id ? { ...x, noLeidos: 0 } : x)) }));
  }

  if (!datos.numeros.length) {
    return (
      <section className="flex flex-col items-start gap-2 rounded-xl border border-border bg-card px-5 py-6">
        <h2 className="m-0 text-base font-semibold">WhatsApp todavía no está conectado</h2>
        <p className="m-0 max-w-2xl text-sm text-muted-foreground">
          Falta conectar el número de la empresa (con 360dialog o directo con Meta) y poner sus datos en el servidor. Cuando llegue el primer mensaje, el número aparece aquí solo. Los
          pasos están en el Centro de ayuda, en «CRM Dropshippers › Bandeja de WhatsApp».
        </p>
        {estado360 && (
          <ul className="m-0 mt-1 flex list-none flex-col gap-1 p-0 text-[13px]" aria-label="Datos de 360dialog en el servidor">
            <li className={estado360.clave ? "text-success" : "text-destructive"}>
              {estado360.clave ? `✓ Clave de 360dialog cargada${estado360.sandbox ? " (sandbox)" : ""}` : "✗ Falta D360_API_KEY en el servidor (Vercel, Production) y volver a desplegar"}
            </li>
            <li className={estado360.palabraSecreta ? "text-success" : "text-destructive"}>
              {estado360.palabraSecreta ? "✓ Palabra secreta del webhook cargada" : "✗ Falta D360_WEBHOOK_CLAVE (16 caracteres o más) en el servidor"}
            </li>
          </ul>
        )}
        {estado360?.clave && (
          <button
            type="button"
            disabled={enviando}
            className={`mt-2 inline-flex min-h-9 items-center rounded-lg border border-border bg-card px-3 text-[13px] font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`}
            onClick={() =>
              empezar(async () => {
                const r = await conectarWebhook360().catch(() => ({ error: "No se pudo. Inténtalo de nuevo." }));
                mostrarToast("error" in r ? r.error : "Listo: 360dialog ya manda los mensajes al sistema. Escríbele al número para probar.", "error" in r ? "destructive" : undefined);
              })
            }
          >
            Conectar el webhook de 360dialog
          </button>
        )}
      </section>
    );
  }

  /** El clic derecho en un chat de la lista o del tablero: abre su menú (leído, nombre, etiquetas, motivo). */
  function abrirMenuChat(e: EventoRaton<HTMLElement>, c: ConversacionVista) {
    // Todo lo del menú pide poder escribir en el CRM (también marcar leído o no leído: la marca es del chat, la ve todo el equipo).
    if (!escribe) return;
    e.preventDefault();
    ocultarVistaPrevia();
    origenMenu.current = e.currentTarget.querySelector("button");
    // Con el teclado (tecla de menú o Mayús + F10) no hay posición del cursor: el menú sale junto al chat.
    const r = e.currentTarget.getBoundingClientRect();
    const conRaton = e.clientX !== 0 || e.clientY !== 0;
    // Con el cambio de motivo el menú es más alto: se sube para que quepa.
    const alto = escribe ? 400 : 70;
    setMenuChat({ id: c.id, x: Math.min(conRaton ? e.clientX : r.left + 40, window.innerWidth - 300), y: Math.max(8, Math.min(conRaton ? e.clientY : r.bottom - 8, window.innerHeight - alto)) });
  }

  /**
   * Un chat en su tarjeta del tablero, como en el prototipo (https://claude.ai/artifact/WhfJpQZQf6AdvSxsmzfZFa, 30 oct 2026): su foto, nombre, VIP
   * y hora; el último mensaje; el motivo con su color, cuánto espera (o cuándo se contestó o resolvió) y quién lo lleva; y, dentro de la tarjeta,
   * los botones de su columna: Por atender → «Responder»; En conversación → «Ver chat» y «Resolver» (pasa a Cerrados); Cerrados → «Ver chat» y
   * «Reabrir». Resolver y reabrir los ve quien puede escribir en el CRM (el servidor comprueba el área; Dirección, en todas), también en «Ver como».
   * Pulsar la tarjeta abre el chat como en la lista y el clic derecho da el mismo menú.
   */
  function tarjetaChat(c: ConversacionVista, columna: ColumnaTablero) {
    const puedeCambiar = escribe;
    const claseBoton = `inline-flex min-h-9 items-center rounded-lg px-3 text-[12.5px] font-semibold ${anilloFoco}`;
    const principal = `${claseBoton} bg-[var(--wa-acento)] text-[var(--wa-acento-texto)] hover:opacity-90 disabled:opacity-60`;
    const secundario = `${claseBoton} border border-[var(--wa-borde)] bg-[var(--wa-fondo)] text-[var(--wa-texto)] hover:bg-[var(--wa-hover)] disabled:opacity-60`;
    const espera = enNavegador ? esperaConPlazo(c) : null;
    const grupo = grupoPorId(c.motivo?.grupo);
    const hora = enNavegador ? horaCorta(c.ultimoMensajeEn) : "";
    const vencido = !!espera?.plazo?.startsWith("Venció");
    // Lo de abajo, como en el prototipo: «Venció hace…» en rojo; «Espera 22 min · vence en 8 min»; o cuándo se contestó o resolvió.
    const meta = espera
      ? vencido
        ? (espera.plazo ?? "")
        : `Espera ${espera.texto}${espera.plazo && espera.plazo !== "Sin plazo" ? ` · ${espera.plazo.toLowerCase()}` : " · sin plazo"}`
      : `${c.estado === "resuelta" ? "Resuelto" : "Respondido"}${hora ? ` ${hora}` : ""}`;
    const elegida = c.id === elegido;
    return (
      <li key={c.id} onContextMenu={(e) => abrirMenuChat(e, c)}>
        <article
          className={`flex flex-col gap-2.5 rounded-xl border bg-[var(--wa-fondo)] p-3 ${elegida ? "border-[var(--wa-acento)] shadow-[0_0_0_1px_var(--wa-acento),0_6px_16px_rgba(16,24,40,0.12)]" : "border-[var(--wa-borde)] hover:border-[var(--wa-sec)]"}`}
        >
          <button type="button" onClick={() => abrirChat(c)} aria-current={elegida ? "true" : undefined} className={`flex w-full flex-col gap-2.5 rounded-lg text-left ${anilloFoco}`}>
            <span className="flex items-start gap-2.5">
              <Foto nombre={c.nombre} tam="tarjeta" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-center gap-2">
                  <BanderaNumero pais={numeroDe.get(c.numeroId)?.pais} />
                  <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{c.nombre}</span>
                  {verPresencia && <PersonasEnChat ids={enChats[c.id]} equipo={equipoPorId} />}
                  {c.vip && <EtiquetaVip tipo={c.tipoCliente} />}
                  {c.noLeidos > 0 && (
                    <span className="flex h-[18px] min-w-[18px] flex-none items-center justify-center rounded-full bg-[var(--wa-acento)] px-1 text-[11px] font-semibold text-[var(--wa-acento-texto)] tabular-nums">
                      {c.noLeidos}
                      <span className="sr-only"> sin leer</span>
                    </span>
                  )}
                  <span className="flex-none text-[11.5px] text-[var(--wa-sec)] tabular-nums">{hora}</span>
                </span>
                <span className="truncate text-[13px] text-[var(--wa-sec)]" title={c.motivo?.resumen ?? undefined}>
                  {c.ultimoTexto ?? ""}
                </span>
              </span>
            </span>
            <span className="flex items-center gap-2">
              <span
                title={grupo ? `${grupo.etiqueta}${c.motivo?.resumen ? `: ${c.motivo.resumen}` : ""}` : "Todavía sin motivo"}
                className="inline-flex flex-none items-center gap-1.5 rounded-full border border-[var(--wa-borde)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--wa-texto)]"
              >
                <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: grupo ? COLOR_MOTIVO[grupo.id] : "#98A2B3" }} />
                {grupo?.corto ?? "Sin motivo"}
              </span>
              <span className={`min-w-0 flex-1 truncate text-[12px] tabular-nums ${espera ? `${espera.clase} ${vencido ? "font-bold" : "font-medium"}` : "font-medium text-[var(--wa-sec)]"}`}>{meta}</span>
              <BurbujaPersona nombre={c.asignadaA} />
            </span>
            {c.tareas && (
              <span className={`flex items-center gap-1.5 rounded-lg px-2 py-1 text-[12px] font-medium ${c.tareas.urgente ? "bg-warning-soft text-warning" : "bg-[var(--wa-panel)] text-[var(--wa-texto)]"}`} title={c.tareas.titulos.join(" · ")}>
                <TareasIcon className="h-3.5 w-3.5 flex-none" />
                <span className="sr-only">{c.tareas.cuantas === 1 ? "Tarea pendiente:" : `${c.tareas.cuantas} tareas pendientes:`}</span>
                <span className="min-w-0 truncate">{c.tareas.titulos[0]}</span>
                {c.tareas.cuantas > 1 && <span className="flex-none">+{c.tareas.cuantas - 1}</span>}
              </span>
            )}
          </button>
          <span className="flex flex-wrap gap-1.5">
            {columna === "por_atender" ? (
              <button type="button" onClick={() => abrirChat(c)} className={principal}>
                Responder
              </button>
            ) : (
              <>
                <button type="button" onClick={() => abrirChat(c)} className={secundario}>
                  Ver chat
                </button>
                {puedeCambiar && columna === "en_conversacion" && (
                  <button type="button" disabled={enviando} onClick={() => alCerrarChat(c, "Resolver", () => cambiarDesdeTablero(c, "resuelta"))} className={principal}>
                    Resolver
                  </button>
                )}
                {puedeCambiar && columna === "cerrados" && (
                  <button type="button" disabled={enviando} onClick={() => cambiarDesdeTablero(c, "abierta")} className={secundario}>
                    Reabrir
                  </button>
                )}
              </>
            )}
          </span>
        </article>
      </li>
    );
  }

  /** «Resolver» o «Reabrir» desde la tarjeta del tablero, sin abrir el chat: el tablero se refresca y la tarjeta cambia de columna. */
  function cambiarDesdeTablero(c: ConversacionVista, estado: "abierta" | "resuelta") {
    empezar(async () => {
      const r = await cambiarEstadoConversacion(c.id, estado).catch(() => ({ error: "No se pudo. Inténtalo de nuevo." }));
      if ("error" in r) return mostrarToast(r.error, "destructive");
      mostrarToast(estado === "resuelta" ? `${c.nombre}: resuelto, pasa a Cerrados. Si vuelve a escribir, regresa a Por atender.` : `${c.nombre}: reabierto.`);
      await refrescar(elegidoRef.current);
    });
  }

  /**
   * Un chat en la lista de su panel. `ancha`: el panel ocupa todo el ancho (Atención, que ve uno solo): suma «Esperando» (cuánto lleva sin
   * respuesta) y «La lleva».
   */
  function filaChat(c: ConversacionVista, ancha: boolean) {
    const actual = c.id === elegido;
    // El número solo se dice si el chat llegó por el de otra área: el de su panel ya está en la cabecera de la columna.
    const otroNumero = datos.numeros.length > 1 && numeroDe.get(c.numeroId)?.area !== c.area ? (numeroDe.get(c.numeroId)?.nombre ?? null) : null;
    const espera = enNavegador ? esperaConPlazo(c) : null;
    const grupo = grupoPorId(c.motivo?.grupo);
    const datosFila = (
      <>
        <span className="flex items-baseline gap-2">
          <BanderaNumero pais={numeroDe.get(c.numeroId)?.pais} />
          <span className="min-w-0 flex-1 truncate text-[16px]">{c.nombre}</span>
          {verPresencia && <PersonasEnChat ids={enChats[c.id]} equipo={equipoPorId} />}
          {c.vip && <EtiquetaVip tipo={c.tipoCliente} />}
          <span className={`flex-none text-xs tabular-nums ${c.noLeidos ? "font-semibold text-[var(--wa-acento)]" : "text-[var(--wa-sec)]"}`}>{enNavegador ? horaCorta(c.ultimoMensajeEn) : ""}</span>
        </span>
        <span className="flex items-center gap-1.5 text-sm text-[var(--wa-sec)]">
          {c.ultimoDe === "saliente" && <Palomitas estado="entregado" />}
          {c.ultimoDe === "nota" && <span className="flex-none font-medium text-[var(--wa-nota-acento)]">Nota:</span>}
          <span className={`min-w-0 flex-1 truncate ${c.noLeidos ? "font-medium text-[var(--wa-texto)]" : ""}`}>{c.ultimoTexto ?? ""}</span>
          {c.noLeidos > 0 && (
            <span className="flex h-5 min-w-5 flex-none items-center justify-center rounded-full bg-[var(--wa-acento)] px-1.5 text-xs font-semibold text-[var(--wa-acento-texto)] tabular-nums">
              {c.noLeidos}
              <span className="sr-only"> sin leer</span>
            </span>
          )}
        </span>
        {(!c.dropshipperId || c.estado === "resuelta" || c.asignadaA || c.borradaEnApp || otroNumero || c.etiquetas.length > 0 || grupo || espera || c.paises.length > 0 || c.tareas) && (
          <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[11.5px] text-[var(--wa-sec)]">
            {grupo && c.motivo && (
              <span
                title={`${grupo.etiqueta}${c.motivo.resumen ? `: ${c.motivo.resumen}` : ""} (${c.motivo.por === "persona" ? `lo puso ${c.motivo.porNombre ?? "el equipo"}` : "lo leyó la IA"})`}
                className="rounded-full border border-[var(--wa-borde)] px-2 py-px font-medium text-[var(--wa-texto)]"
              >
                <span aria-hidden="true">{grupo.emoji}</span> {grupo.corto}
              </span>
            )}
            {espera && (
              <span className={`font-semibold tabular-nums ${espera.clase} ${ancha ? "lg:hidden" : ""}`}>
                {espera.texto}
                {espera.plazo && <span className="font-normal"> · {espera.plazo}</span>}
              </span>
            )}
            {c.paises.length > 0 && (
              <span title={`Vende en ${c.paises.map(nombrePais).join(", ")}`} className="rounded-full border border-[var(--wa-borde)] px-1.5 py-px font-semibold text-[var(--wa-texto)]">
                <span className="sr-only">Vende en {c.paises.map(nombrePais).join(", ")}</span>
                <span aria-hidden="true" className="inline-flex items-center gap-1 align-middle">
                  {c.paises.map((p) => (
                    <Bandera key={p} codigo={p} />
                  ))}
                </span>
              </span>
            )}
            {!c.dropshipperId && <span className="rounded-full bg-warning-soft px-2 py-px font-medium text-warning">No está en el CRM</span>}
            {c.borradaEnApp && <span className="rounded-full bg-warning-soft px-2 py-px font-medium text-warning">{etiquetaDeChatBorrado(c.borradaEnApp.sistema, c.borradaEnApp.por)}</span>}
            {c.estado === "resuelta" && <span className="rounded-full bg-success-soft px-2 py-px font-medium text-success">Resuelta</span>}
            {c.tareas && (
              <span title={c.tareas.titulos.join(" · ")} className={`inline-flex items-center gap-1 rounded-full px-2 py-px font-medium ${c.tareas.urgente ? "bg-warning-soft text-warning" : "border border-[var(--wa-borde)] text-[var(--wa-texto)]"}`}>
                <TareasIcon className="h-3 w-3" />
                {c.tareas.cuantas === 1 ? "1 tarea" : `${c.tareas.cuantas} tareas`}
              </span>
            )}
            <PastillasEtiquetas etiquetas={c.etiquetas} colores={manejoEtiquetas.colores} />
            {otroNumero && <span>Por {otroNumero}</span>}
            <BurbujaPersona nombre={c.asignadaA} className={ancha ? "lg:hidden" : undefined} />
          </span>
        )}
      </>
    );
    return (
      <li
        key={c.id}
        onMouseEnter={(e) => c.id !== elegido && verVistaPrevia(c, e.currentTarget)}
        onMouseLeave={ocultarVistaPrevia}
        onContextMenu={(e) => abrirMenuChat(e, c)}
      >
        <button
          type="button"
          onClick={() => abrirChat(c)}
          aria-current={actual ? "true" : undefined}
          onFocus={(e) => !actual && verVistaPrevia(c, e.currentTarget)}
          onBlur={ocultarVistaPrevia}
          className={`flex w-full items-center gap-3 pl-3.5 text-left ${actual ? "bg-[var(--wa-sel)]" : "hover:bg-[var(--wa-hover)]"} ${anilloFoco}`}
        >
          <Foto nombre={c.nombre} tam="lista" />
          {ancha ? (
            <span className="flex min-w-0 flex-1 items-center gap-4 border-b border-[var(--wa-borde)] py-3 pr-3.5">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">{datosFila}</span>
              <span className={`hidden w-[140px] flex-none flex-col text-[13px] font-semibold tabular-nums lg:flex ${espera ? espera.clase : "font-normal text-[var(--wa-sec)]"}`}>
                <span className="flex items-center gap-1.5">
                  {espera && <span aria-hidden="true" className="h-2 w-2 flex-none rounded-full bg-current" />}
                  {espera ? espera.texto : c.estado === "resuelta" ? "Resuelta" : "Respondido"}
                </span>
                {espera?.plazo && <span className="pl-3.5 text-[11.5px] font-normal">{espera.plazo}</span>}
              </span>
              <span className="hidden w-[160px] flex-none items-center lg:flex">
                <BurbujaPersona nombre={c.asignadaA} vacio />
              </span>
            </span>
          ) : (
            <span className="flex min-w-0 flex-1 flex-col gap-0.5 border-b border-[var(--wa-borde)] py-3 pr-3.5">{datosFila}</span>
          )}
        </button>
        {vista?.id === c.id && <VistaPreviaChat nombre={c.nombre} etiquetas={<PastillasEtiquetas etiquetas={c.etiquetas} colores={manejoEtiquetas.colores} />} mensajes={vista.mensajes} noLeidos={c.noLeidos} top={vista.top} left={vista.left} />}
      </li>
    );
  }

  const verDropshipper = chat?.id === sel?.id ? chat?.dropshipper : null;

  // Los botones del chat que abren la fila de la ficha: Intervenir (supervisando) o Tomar / Soltar y Marcar resuelta / Reabrir.
  const accionesChat =
    sel && escribe ? (
      mirando ? (
        p.tomar && <BotonBarra
          id="tomar"
          principal
          disabled={enviando}
          texto="Intervenir: tomar el chat para responderle al dropshipper (queda una nota en el chat)"
          corto="Intervenir"
          icono={ChatIcon}
          alPulsar={() => accion(() => intervenirConversacion(sel.id), "Intervienes en este chat: ya puedes responderle.")}
        />
      ) : (
        <>
          {!p.tomar ? null : sel.asignadaAId === miId ? (
            <BotonBarra
              id="tomar"
              disabled={enviando}
              texto="Soltar la conversación"
              corto="Soltar"
              icono={PersonaIcon}
              alPulsar={() => accion(() => tomarConversacion(sel.id, true), "Soltaste la conversación.")}
            />
          ) : (
            <BotonBarra
              id="tomar"
              principal
              disabled={enviando}
              texto={sel.asignadaA ? `Tomar (la lleva ${sel.asignadaA})` : "Tomar: que quede a tu cargo"}
              corto="Tomar"
              icono={PersonaIcon}
              alPulsar={() => accion(() => tomarConversacion(sel.id), "La conversación quedó a tu cargo.")}
            />
          )}
          {!p.resolver ? null : sel.estado === "abierta" ? (
            <BotonBarra
              id="resuelta"
              disabled={enviando}
              texto="Marcar resuelta"
              corto="Resuelta"
              icono={CheckIcon}
              alPulsar={() => alCerrarChat(sel, "Resolver", () => accion(() => cambiarEstadoConversacion(sel.id, "resuelta"), "Marcada resuelta. Si vuelve a escribir, se reabre sola."))}
            />
          ) : (
            <BotonBarra
              id="resuelta"
              disabled={enviando}
              texto="Reabrir la conversación"
              corto="Reabrir"
              icono={ReactivarIcon}
              alPulsar={() => accion(() => cambiarEstadoConversacion(sel.id, "abierta"), "Conversación reabierta.")}
            />
          )}
          {p.resolver && (
            <BotonBarra
              id="archivar"
              disabled={enviando}
              texto={sel.archivada ? "Sacar del archivo: vuelve a las listas" : "Archivar: sale de las listas hasta que el cliente vuelva a escribir"}
              corto={sel.archivada ? "Desarchivar" : "Archivar"}
              icono={ArchivarIcon}
              alPulsar={() => {
                const hacer = () =>
                  accion(
                    () => archivarConversacion(sel.id, !sel.archivada),
                    sel.archivada ? "Salió del archivo." : "Archivado: si el cliente vuelve a escribir, regresa solo a la bandeja.",
                  );
                if (sel.archivada) hacer();
                else alCerrarChat(sel, "Archivar", hacer);
              }}
            />
          )}
        </>
      )
    ) : null;

  // Los demás botones del chat, en la misma fila (antes iban en un menú «Más»).
  const accionesExtra: AccionExtra[] = !sel
    ? []
    : [
        ...(escribe ? [{ id: "no_leido" as const, texto: "Marcar como no leído", corto: "No leído", icono: NoLeidoIcon, alPulsar: () => marcarLeido(sel, false) }] : []),
        ...(escribe && !mirando
          ? [
              ...AREAS_CHAT.filter((a) => p.pasarArea && a.valor !== sel.area).map((a) => ({ id: `pasar_${a.valor}` as AccionExtra["id"], texto: `Pasar el chat a ${a.etiqueta}`, corto: `A ${a.etiqueta}`, icono: ActualizarIcon, alPulsar: () => pasarA(a.valor) })),
              { id: "importar" as const, texto: "Importar chat del celular", corto: "Importar", icono: DescargarIcon, alPulsar: () => setImportar({ conversacion: sel }) },
              ...(sel.borradaEnApp?.sistema
                ? []
                : [
                    {
                      id: "borrado_app" as const,
                      texto: sel.borradaEnApp ? "Quitar marca de borrado" : "Marcar borrado en la app",
                      corto: sel.borradaEnApp ? "Quitar marca" : "Borrado en app",
                      icono: ArchivarIcon,
                      alPulsar: () => accion(() => marcarChatBorradoEnApp(sel.id, !sel.borradaEnApp), sel.borradaEnApp ? "Quitaste la marca." : "Marcado: se borró en la app de WhatsApp Business. Aquí se conserva todo."),
                    },
                  ]),
              ...(sel.borradaEnApp?.sistema ? [] : [{ id: "pedir_borrar" as const, texto: "Borrar el chat", corto: "Borrar", icono: PapeleraIcon, alPulsar: () => setBorrar({ tipo: "chat" }) }]),
            ]
          : []),
        // Sin «Abrir su ficha en el CRM» ni «No es este» (29 oct 2026, pedido de Alcides): la ficha completa ya se ve aquí y las cuentas de Dropi se
        // quitan en su bloque «Cuentas».
        ...(!verDropshipper && escribe && !sel.dropshipperId
            ? [{ id: "vincular" as const, texto: "Vincular a un dropshipper", corto: "Vincular", icono: ConectadoIcon, alPulsar: () => setVincular(true) }]
            : []),
      ];

  return (
    // En el tablero la bandeja crece con sus columnas (30 oct 2026, pedido de Hernán: que no se corten); en la lista, alto fijo con un panel por área.
    <div className={`bandeja-wa flex min-h-[640px] flex-col gap-3 text-[var(--wa-texto)] ${enTablero ? "" : "lg:h-[calc(100vh-200px)]"}`}>
      {/* El globo de la pestaña sigue lo que la bandeja va leyendo (los chats sin responder de todas las áreas que ve la persona). */}
      <ContadorPestana href="/crm-dropshippers/bandeja" cantidad={datos.conversaciones.filter((c) => !c.interno && sinResponder(c)).length} />
      {/* «Ver como»: qué se está mirando y cómo volver. Neutro, sin el verde de WhatsApp (30 oct 2026, pedido de Hernán: «ese verde no me gusta»). */}
      {verComo && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-[var(--wa-borde)] bg-[var(--wa-panel)] px-4 py-2.5 text-[13px] text-[var(--wa-sec)]">
          <span className="inline-flex flex-none items-center gap-1.5 rounded-full bg-[var(--wa-texto)] px-2.5 py-1 text-xs font-semibold text-[var(--wa-fondo)]">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
            Viendo como {areaChat(verComo).etiqueta}
          </span>
          <span className="min-w-[14rem] flex-1">
            Sus chats, su orden, sus filtros y su tablero. Lo que abras no se marca leído y para contestar hay que «Intervenir»; desde el tablero puedes resolver o reabrir.
          </span>
          <button
            type="button"
            onClick={() => cambiarVerComo(null)}
            className={`h-9 flex-none rounded-lg bg-[var(--wa-texto)] px-3.5 text-[13px] font-semibold text-[var(--wa-fondo)] hover:opacity-90 ${anilloFoco}`}
          >
            Volver a mi vista
          </button>
        </div>
      )}
      {/* ===== Arriba, para todos los paneles: buscar, número, filtros e «Importar chat» ===== */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div role="group" aria-label="Cómo ver la bandeja" className="flex h-10 flex-none overflow-hidden rounded-lg border border-[var(--wa-borde)]">
          {(
            [
              { v: "lista", texto: "Lista", trazo: "M4 6h16M4 12h16M4 18h16" },
              { v: "tablero", texto: "Tablero", trazo: "M5 4v12M12 4v16M19 4v8" },
            ] as const
          ).map((o) => (
            <button
              key={o.v}
              type="button"
              aria-pressed={vistaBandeja === o.v}
              onClick={() => cambiarVista(o.v)}
              title={o.v === "tablero" ? "Tablero: Por atender, En conversación y Cerrados" : "Lista: los paneles de siempre"}
              className={`flex items-center gap-1.5 px-3 text-[13px] font-medium ${vistaBandeja === o.v ? "bg-[var(--wa-acento-suave)] text-[var(--wa-acento-suave-texto)]" : "bg-[var(--wa-fondo)] text-[var(--wa-sec)] hover:bg-[var(--wa-hover)]"} ${anilloFoco}`}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d={o.trazo} />
              </svg>
              {o.texto}
            </button>
          ))}
        </div>
        {misAreas.length > 1 && (
          <label className="flex h-10 items-center gap-2 text-[13px] text-[var(--wa-sec)]">
            Ver como
            <select
              value={verComo ?? (todasMisAreas ? TODAS_MIS_AREAS : "")}
              onChange={(e) => {
                const v = e.target.value;
                setTodasMisAreas(v === TODAS_MIS_AREAS);
                cambiarVerComo(v && v !== TODAS_MIS_AREAS ? (v as AreaCrm) : null);
              }}
              title="Ver la bandeja tal como la ve un área, para revisarla sin entrar con su usuario"
              className={`h-10 rounded-lg px-2 text-[13px] font-semibold text-[var(--wa-texto)] ${verComo ? "border border-[var(--wa-texto)] bg-[var(--wa-fondo)]" : "border-0 bg-[var(--wa-panel)]"} ${anilloFoco}`}
            >
              <option value="">Mi vista ({areaChat(miArea).etiqueta})</option>
              <option value={TODAS_MIS_AREAS}>Todas mis áreas</option>
              {misAreas
                .filter((a) => a !== miArea)
                .map((a) => (
                  <option key={a} value={a}>
                    {areaChat(a).etiqueta}
                  </option>
                ))}
            </select>
          </label>
        )}
        <label className="flex h-10 min-w-0 flex-[1_1_260px] items-center gap-3 rounded-lg bg-[var(--wa-panel)] px-3.5 text-[var(--wa-sec)] focus-within:ring-2 focus-within:ring-[var(--wa-acento)] sm:max-w-md">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <span className="sr-only">Buscar conversación</span>
          <input
            type="search"
            value={buscar}
            onChange={(e) => setBuscar(e.target.value)}
            placeholder={areas.length > 1 ? "Buscar en los paneles: nombre, código o tienda" : "Buscar nombre, código o tienda"}
            className="min-w-0 flex-1 border-0 bg-transparent text-sm text-[var(--wa-texto)] outline-none placeholder:text-[var(--wa-sec)]"
          />
        </label>
        {datos.numeros.length > 1 && (
          <label className="flex">
            <span className="sr-only">Número de la empresa</span>
            <select value={numero} onChange={(e) => setNumero(e.target.value)} className={`h-10 max-w-[200px] rounded-lg border-0 bg-[var(--wa-panel)] px-2 text-[13px] ${anilloFoco}`}>
              <option value="todos">Todos los números</option>
              {datos.numeros.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.nombre}
                  {n.pais ? ` · ${nombrePais(n.pais)}` : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        {paisesNumeros.length > 1 && (
          <label className="flex">
            <span className="sr-only">País del número</span>
            <select value={paisSel} onChange={(e) => setPaisSel(e.target.value)} className={`h-10 max-w-[200px] rounded-lg border-0 bg-[var(--wa-panel)] px-2 text-[13px] ${anilloFoco}`}>
              <option value="todos">Todos los países</option>
              {paisesNumeros.map((p) => (
                <option key={p} value={p}>
                  {nombrePais(p)}
                </option>
              ))}
            </select>
          </label>
        )}
        {enTablero && areas.length > 1 && (
          <label className="flex h-10 items-center gap-2 text-[13px] text-[var(--wa-sec)]">
            Área
            <select value={areaTablero} onChange={(e) => setAreaTablero(e.target.value as AreaCrm)} className={`h-10 rounded-lg border-0 bg-[var(--wa-panel)] px-2 text-[13px] font-semibold text-[var(--wa-texto)] ${anilloFoco}`}>
              {areas.map((a) => (
                <option key={a} value={a}>
                  {areaChat(a).etiqueta}
                  {a === miArea ? " (tuyo)" : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        {enTablero && (
          <div role="group" aria-label="De quién son los chats" className="flex flex-none gap-1.5">
            {(
              [
                ["mios", "Míos"],
                ["todos", "Todos"],
              ] as const
            ).map(([v, texto]) => {
              const activo = (v === "mios") === soloMios;
              return (
                <button
                  key={v}
                  type="button"
                  aria-pressed={activo}
                  onClick={() => setSoloMios(v === "mios")}
                  className={`h-10 rounded-full px-3.5 text-sm ${activo ? "bg-[var(--wa-acento-suave)] font-semibold text-[var(--wa-acento-suave-texto)]" : "bg-[var(--wa-panel)] text-[var(--wa-texto)] hover:bg-[var(--wa-hover)]"} ${anilloFoco}`}
                >
                  {texto}
                </button>
              );
            })}
          </div>
        )}
        <div role="group" aria-label="Qué conversaciones ver" className={`flex flex-wrap gap-1.5 ${enTablero ? "hidden" : ""}`}>
          {opciones.map((o) => (
            <button
              key={o.id}
              type="button"
              aria-pressed={!conTareas && filtro === o.id}
              onClick={() => {
                setConTareas(false);
                setFiltro(!conTareas && filtro === o.id && o.id !== "todas" ? "todas" : o.id);
              }}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-[13.5px] ${
                !conTareas && filtro === o.id ? "bg-[var(--wa-acento-suave)] font-semibold text-[var(--wa-acento-suave-texto)]" : "bg-[var(--wa-panel)] text-[var(--wa-sec)] hover:bg-[var(--wa-borde)]"
              } ${anilloFoco}`}
            >
              {o.texto}
              {o.cuenta > 0 && <span className="tabular-nums">{o.cuenta}</span>}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-pressed={conTareas}
          onClick={() => setConTareas((x) => !x)}
          title="Solo los chats con tareas pendientes, también los resueltos y archivados"
          className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-[13.5px] ${
            conTareas ? "bg-[var(--wa-acento-suave)] font-semibold text-[var(--wa-acento-suave-texto)]" : "bg-[var(--wa-panel)] text-[var(--wa-sec)] hover:bg-[var(--wa-borde)]"
          } ${anilloFoco}`}
        >
          <TareasIcon className="h-3.5 w-3.5" />
          Con tareas
          <span className="tabular-nums">{delNumero.filter((c) => !!c.tareas).length}</span>
        </button>
        {escribe && datos.numerosEmpresa.length > 1 && (
          <span className="ml-auto">
            <BotonWhatsappInterno numeros={datos.numerosEmpresa} areas={areas} alElegir={(d, h) => void abrirInterno(d, h)} ocupado={abriendoInterno} internos={chatsInternos} conTexto />
          </span>
        )}
        {escribe && (
          <button
            type="button"
            onClick={() => setNuevoContacto(true)}
            className={`${datos.numerosEmpresa.length > 1 ? "" : "ml-auto"} inline-flex min-h-9 items-center gap-2 rounded-lg bg-[var(--wa-acento)] px-3.5 text-[13px] font-semibold text-[var(--wa-acento-texto)] hover:opacity-90 ${anilloFoco}`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            Nuevo contacto
          </button>
        )}
        {escribe && (
          <button
            type="button"
            onClick={() => setImportar({ conversacion: null })}
            title="Importar un chat exportado desde el celular"
            className={`inline-flex min-h-9 items-center gap-2 rounded-lg border border-[var(--wa-borde)] bg-[var(--wa-fondo)] px-3.5 text-[13px] font-medium text-[var(--wa-sec)] hover:bg-[var(--wa-hover)] ${anilloFoco}`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
            </svg>
            Importar chat
          </button>
        )}
        {/* De qué país es cada número (solo quien administra). */}
        {estado360 && <BotonNumerosPais alCambiar={() => void refrescar(elegido)} />}
      </div>

      {verPresencia && (
      <BarraPresencia
        miId={miId}
        miChat={elegido}
        conectadas={conectadas}
        equipo={equipoPorId}
        enSistema={enSistema}
        nombreDeChat={(id) => datos.conversaciones.find((c) => c.id === id)?.nombre ?? null}
        alAbrir={(id) => {
          const c = datos.conversaciones.find((x) => x.id === id);
          if (c) abrirChat(c);
        }}
      />
      )}

      {/* ===== El tablero (29 oct 2026; por estado desde el 30 oct): un área a la vez, en columnas Por atender, En conversación y Cerrados ===== */}
      {enTablero &&
        (() => {
          const pendientes = tablero.find((col) => col.id === "por_atender")?.chats ?? [];
          const conEspera = enNavegador ? pendientes.map((c) => esperaConPlazo(c)) : [];
          const vencidos = conEspera.filter((e) => e?.plazo?.startsWith("Venció")).length;
          const porVencer = conEspera.filter((e) => e && !e.plazo?.startsWith("Venció") && e.clase.includes("warning")).length;
          const sinMotivo = delNumero.filter((c) => c.area === areaTablero && sinResponder(c) && !c.motivo).length;
          // Como en el prototipo: junto al área, su número de WhatsApp.
          const numerosArea = datos.numeros
            .filter((n) => n.area === areaTablero)
            .map((n) => n.nombre)
            .join(" · ");
          return (
            <section aria-label={`Tablero de ${areaChat(areaTablero).etiqueta}`} className="flex flex-col gap-3.5">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                <span aria-hidden="true" className={`h-2.5 w-2.5 flex-none rounded-full bg-current ${colorDeArea(areaTablero)}`} />
                <h2 className="m-0 text-[17px] font-bold">{areaChat(areaTablero).etiqueta}</h2>
                {numerosArea && <span className="text-[13px] text-[var(--wa-sec)]">{numerosArea}</span>}
                {(vencidos > 0 || porVencer > 0) && (
                  <span className="text-[13px]">
                    {vencidos > 0 && (
                      <strong className="text-destructive">
                        {vencidos} {vencidos === 1 ? "vencido" : "vencidos"}
                      </strong>
                    )}
                    {vencidos > 0 && porVencer > 0 && " · "}
                    {porVencer > 0 && <strong className="text-warning">{porVencer} por vencer</strong>}
                  </span>
                )}
                <span className="ml-auto flex flex-wrap items-center gap-2">
                  {escribe && sinMotivo > 0 && (
                    <button
                      type="button"
                      disabled={clasificando}
                      onClick={clasificarPendientes}
                      title="La IA lee por qué escribe cada chat que espera respuesta sin motivo: así se ordena por urgencia en Por atender."
                      className={`rounded-full border border-[var(--wa-borde)] px-2.5 py-1 text-xs font-semibold text-[var(--wa-texto)] hover:bg-[var(--wa-hover)] disabled:opacity-60 ${anilloFoco}`}
                    >
                      {clasificando ? "Leyendo motivos…" : `Leer motivos con IA (${sinMotivo})`}
                    </button>
                  )}
                  <span className="rounded-full bg-[var(--wa-acento)] px-2.5 py-1 text-xs font-bold text-[var(--wa-acento-texto)]">{pendientes.length} sin responder</span>
                </span>
              </div>
              <div className="overflow-x-auto pb-1">
                <div className="grid min-w-[840px] grid-cols-3 gap-4">
                  {tablero.map((col) => {
                    const venc = enNavegador && col.id === "por_atender" ? col.chats.filter((c) => esperaConPlazo(c)?.plazo?.startsWith("Venció")).length : 0;
                    return (
                      <section key={col.id} aria-label={col.etiqueta} className="flex flex-col rounded-[14px] bg-[var(--wa-panel)]" style={{ borderTop: `4px solid ${COLOR_COLUMNA[col.id]}` }}>
                        <div className="flex flex-col gap-0.5 px-3.5 pt-3.5 pb-2.5">
                          <div className="flex items-center gap-2">
                            <h3 className="m-0 text-[15px] font-bold">{col.etiqueta}</h3>
                            <span className="inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full border border-[var(--wa-borde)] bg-[var(--wa-fondo)] px-1.5 text-xs font-bold text-[var(--wa-texto)] tabular-nums">
                              {col.chats.length}
                            </span>
                            {venc > 0 && (
                              <span className="text-xs font-bold text-destructive">
                                {venc} {venc === 1 ? "vencido" : "vencidos"}
                              </span>
                            )}
                          </div>
                          <span className="text-[12px] text-[var(--wa-sec)]">{col.detalle}</span>
                        </div>
                        <ul className="m-0 flex flex-1 list-none flex-col gap-2.5 px-2.5 pb-3">
                          {col.chats.map((c) => tarjetaChat(c, col.id))}
                          {!col.chats.length && <li className="px-1 py-2 text-[13px] text-[var(--wa-sec)]">Nada por aquí.</li>}
                        </ul>
                      </section>
                    );
                  })}
                </div>
              </div>
              {areaTablero !== miArea && <p className="m-0 text-xs text-[var(--wa-sec)]">Supervisión: lo que abras aquí no se marca leído.</p>}
            </section>
          );
        })()}

      {/* ===== Los paneles, lado a lado (29 oct 2026): Atención, que solo ve el suyo, lo tiene a todo lo ancho ===== */}
      <div className={`grid min-h-0 flex-1 grid-cols-1 gap-3 ${COLUMNAS_PANELES[areas.length] ?? ""} ${enTablero ? "hidden" : ""}`}>
        {areas.map((a) => {
          const chats = listas.get(a) ?? [];
          const pendientes = delNumero.filter((c) => c.area === a && sinResponder(c)).length;
          const sinMotivo = delNumero.filter((c) => c.area === a && sinResponder(c) && !c.motivo).length;
          const numerosDelArea = datos.numeros.filter((n) => n.area === a).map((n) => n.nombre);
          const ancha = areas.length === 1;
          return (
            <section
              key={a}
              aria-label={`Panel de ${areaChat(a).etiqueta}`}
              className="flex max-h-[75vh] min-h-[360px] flex-col overflow-hidden rounded-[14px] border border-[var(--wa-borde)] bg-[var(--wa-fondo)] lg:max-h-none lg:min-h-0"
            >
              <div className="flex items-start gap-2.5 border-b border-[var(--wa-borde)] px-4 pt-3.5 pb-3">
                <span aria-hidden="true" className={`mt-[7px] h-2.5 w-2.5 flex-none rounded-full bg-current ${colorDeArea(a)}`} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <h2 className="m-0 text-[17px] font-bold">
                    {areaChat(a).etiqueta}
                    {a === miArea && areas.length > 1 && <span className="ml-1.5 text-xs font-normal text-[var(--wa-sec)]">(tuyo)</span>}
                  </h2>
                  <span className="truncate text-[12.5px] text-[var(--wa-sec)]">
                    {numerosDelArea.length ? numerosDelArea.join(" · ") : a === "direccion" ? "Sus chats propios, que nadie más ve" : "Sin número propio"}
                  </span>
                  {escribe && sinMotivo > 0 && (
                    <button
                      type="button"
                      disabled={clasificando}
                      onClick={clasificarPendientes}
                      title="La IA lee por qué escribe cada chat que espera respuesta sin motivo: así se ordena por su plazo."
                      className={`mt-1.5 self-start rounded-full border border-[var(--wa-borde)] px-2.5 py-0.5 text-xs font-semibold text-[var(--wa-texto)] hover:bg-[var(--wa-hover)] disabled:opacity-60 ${anilloFoco}`}
                    >
                      {clasificando ? "Leyendo motivos…" : `Leer motivos con IA (${sinMotivo})`}
                    </button>
                  )}
                </div>
                {pendientes > 0 && (
                  <span className="flex h-6 flex-none items-center rounded-full bg-[var(--wa-acento)] px-2.5 text-xs font-semibold text-[var(--wa-acento-texto)] tabular-nums">{pendientes} sin responder</span>
                )}
              </div>
              {ancha && chats.length > 0 && (
                <div aria-hidden="true" className="hidden items-center gap-4 border-b border-[var(--wa-borde)] bg-[var(--wa-panel)] py-2 pr-3.5 pl-[76px] text-[11.5px] font-semibold tracking-wide text-[var(--wa-sec)] uppercase lg:flex">
                  <span className="flex-1">Chat</span>
                  <span className="w-[140px] flex-none">Esperando</span>
                  <span className="w-[160px] flex-none">La lleva</span>
                </div>
              )}
              <ul className="m-0 flex-1 list-none overflow-y-auto p-0">
                {chats.map((c) => filaChat(c, ancha))}
                {!chats.length && <li className="px-4 py-10 text-center text-sm text-[var(--wa-sec)]">{conTareas ? "Ningún chat con tareas pendientes." : filtro === "sinResponder" ? "Nada sin responder." : filtro === "resueltas" ? "No hay conversaciones resueltas." : filtro === "archivadas" ? "No hay chats archivados." : "No hay conversaciones con este filtro."}</li>}
              </ul>
              {a !== miArea && <p className="m-0 border-t border-[var(--wa-borde)] bg-[var(--wa-panel)] px-4 py-2 text-xs text-[var(--wa-sec)]">Supervisión: lo que abras aquí no se marca leído</p>}
            </section>
          );
        })}
      </div>

      {/* ===== El chat abierto, en su ventana: la ficha del dropshipper a la izquierda y el chat a la derecha (29 oct 2026) ===== */}
      {/* Solo en el navegador: abierto desde un enlace (`?abrir=`, el aviso de una tarea o «WhatsApp» del CRM) el servidor no tiene dónde dibujarla. */}
      {sel && enNavegador && (
        <Ventana
          abierto
          alCerrar={() => setElegido(null)}
          lado="centro"
          ancho="xl"
          masAncha
          titulo={
            <span className="bandeja-wa contents">
              <span className="flex min-w-0 items-center gap-3">
                <Foto nombre={sel.nombre} tam="cabecera" />
                <span className="flex min-w-0 flex-col">
                  {editandoNombre ? (
                    <EditorNombreContacto
                      key={sel.id}
                      conversacionId={sel.id}
                      nombreActual={sel.nombre}
                      personalizado={sel.nombrePersonalizado}
                      alCerrar={() => setEditandoNombre(null)}
                      alListo={(mensaje) => {
                        setEditandoNombre(null);
                        mostrarToast(mensaje);
                        void refrescar(sel.id);
                      }}
                    />
                  ) : (
                    <span className="flex min-w-0 items-center gap-1">
                      <span className="min-w-0 text-lg leading-tight font-semibold [overflow-wrap:anywhere]">{sel.nombre}</span>
                      {verPresencia && <PersonasEnChat ids={enChats[sel.id]} equipo={equipoPorId} tamano="sm" />}
                      {escribe && (
                        <button type="button" onClick={() => setEditandoNombre("cabecera")} aria-label="Cambiar el nombre del contacto" title="Cambiar el nombre" className={`${botonIcono} !h-8 !w-8`}>
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5Z" />
                          </svg>
                        </button>
                      )}
                    </span>
                  )}
                  <span className="flex min-w-0 items-center gap-1 truncate text-xs font-normal text-muted-foreground tabular-nums">
                    {[
                      sel.codigo,
                      // El país del número por el que entró (migración 0209).
                      numeroDe.get(sel.numeroId)?.pais ? nombrePais(numeroDe.get(sel.numeroId)?.pais as string) : null,
                      sel.nombrePerfil && sel.nombrePerfil !== sel.nombre ? `«${sel.nombrePerfil}» en WhatsApp` : null,
                      // El área ya va en su etiqueta de color al lado: no se repite en el nombre del número («Ecomfive · Atención» → «Ecomfive»).
                      (numeroDe.get(sel.numeroId)?.nombre ?? "")
                        .split(/\s*·\s*/)
                        .filter((parte) => parte && parte.toLowerCase() !== areaChat(sel.area).etiqueta.toLowerCase())
                        .join(" · ") || null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    <MostrarTelefono tipo="conversacion" id={sel.id} puede={verTelefono} />
                  </span>
                </span>
              </span>
              <DatosEnLaCabecera sel={sel} ficha={fichaDelChat} respondieron={quienesRespondieron(mensajes ?? [])} alGuardarCrm={() => setVersionCrm((v) => v + 1)} />
              <EtiquetaArea area={sel.area} />
              {sel.interno && <span className="rounded-full bg-azul-soft px-2 py-px text-[11.5px] font-semibold text-azul">WhatsApp interno</span>}
              {/* Dónde vende (29 oct 2026, pedido de Alcides): sus plataformas por país, puestas a mano o de sus cuentas; y los países de su ficha que aún no tienen plataforma. */}
              <VendeEnChat
                key={`vende-${sel.id}`}
                conversacionId={sel.id}
                vendeEn={sel.vendeEn}
                puede={escribe && !!sel.dropshipperId}
                alCambiar={(nuevo) =>
                  setDatos((d) => ({
                    ...d,
                    conversaciones: d.conversaciones.map((x) =>
                      x.dropshipperId && x.dropshipperId === sel.dropshipperId ? { ...x, vendeEn: nuevo, paises: [...new Set([...x.paises, ...nuevo.map((v) => v.pais)])] } : x,
                    ),
                  }))
                }
                alCambioLista={() => void refrescar(sel.id)}
              />
              {sel.paises
                .filter((p) => !sel.vendeEn.some((v) => v.pais === p))
                .map((p) => (
                  <span key={p} className="inline-flex items-center gap-1 rounded-full border border-border-control px-2 py-px text-[11px] font-semibold">
                    <Bandera codigo={p} /> {nombrePais(p)}
                  </span>
                ))}
              {sel.estado === "resuelta" && <span className="rounded-full bg-success-soft px-2 py-px text-[11.5px] font-medium text-success">Resuelta</span>}
              {sel.borradaEnApp && <span className="rounded-full bg-warning-soft px-2 py-px text-[11.5px] font-medium text-warning">{etiquetaDeChatBorrado(sel.borradaEnApp.sistema, sel.borradaEnApp.por)}</span>}
            </span>
          }
          navegacion={
            <>
              {sel.interno && volverA && datos.conversaciones.some((c) => c.id === volverA) && (
                <button
                  type="button"
                  onClick={() => {
                    const c = datos.conversaciones.find((x) => x.id === volverA);
                    setVolverA(null);
                    if (c) abrirChat(c);
                  }}
                  className={`inline-flex h-9 items-center gap-1 rounded-md px-2.5 text-[13px] font-medium text-primario hover:bg-muted ${anilloFoco}`}
                >
                  ← Volver a {datos.conversaciones.find((c) => c.id === volverA)?.nombre}
                </button>
              )}
            </>
          }
        >
          <div className="bandeja-wa @container flex min-h-0 flex-1 flex-col bg-[var(--wa-fondo)] text-[var(--wa-texto)]">
            {/* La ficha del dropshipper siempre se ve con el chat (29 oct 2026, pedido de Alcides): al lado si caben, y si la ventana es angosta, arriba del chat. */}
            <div className="flex min-h-0 flex-1 flex-col @4xl:flex-row">
              <div className={`${sel.interno ? "hidden" : "flex"} max-h-[45%] min-h-0 min-w-0 flex-none flex-col @4xl:max-h-none @4xl:flex-1`}>
                <FichaDelChat
                  sel={sel}
                  dropshipper={verDropshipper ?? null}
                  ficha={fichaDelChat}
                  alGuardarCrm={() => setVersionCrm((v) => v + 1)}
                  versionTareasChat={versionTareasChat}
                  alCambiarTareas={() => {
                    setCambiosTareas((v) => v + 1);
                    void refrescar(sel.id);
                  }}
                  escribe={escribe}
                  mirando={mirando}
                  accionesChat={accionesChat}
                  etiquetas={<EtiquetasChat key={sel.id} conversacionId={sel.id} etiquetas={sel.etiquetas} manejo={manejoEtiquetas} escribe={escribe} />}
                  accionesExtra={accionesExtra}
                  ranuraAcciones={ranuraAcciones}
                  botonInterno={escribe && datos.numerosEmpresa.length > 1 ? <BotonWhatsappInterno numeros={datos.numerosEmpresa} areas={areas} alElegir={(d, h) => void abrirInterno(d, h)} ocupado={abriendoInterno} internos={chatsInternos} enBarra /> : null}
                  versionEquipo={`${(mensajes ?? []).filter((m) => m.direccion !== "entrante").length}|${sel.nombrePersonalizado ?? ""}|${sel.dropshipperId ?? ""}|${sel.area}|${sel.estado}|${sel.asignadaA ?? ""}`}
                  alAbrirVincular={() => setVincular(true)}
                  alVinculado={(mensaje) => {
                    mostrarToast(mensaje);
                    void refrescar(sel.id);
                  }}
                  alAviso={(texto, error) => mostrarToast(texto, error ? "destructive" : undefined)}
                />
              </div>
              <section
                aria-label={`Conversación con ${sel.nombre}`}
                className={`relative flex min-h-0 w-full min-w-0 flex-1 flex-col border-t border-[var(--wa-borde)] ${sel.interno ? "@4xl:border-t-0" : "@4xl:w-[46%] @4xl:border-t-0 @4xl:max-w-[720px] @4xl:flex-none @4xl:border-l @4xl:border-[var(--wa-borde)]"}`}
                onDragEnter={(e) => {
                  if (!traeArchivos(e)) return;
                  e.preventDefault();
                  capas.current++;
                  setArrastrando(true);
                }}
                onDragOver={(e) => {
                  if (!traeArchivos(e)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "copy";
                }}
                onDragLeave={(e) => {
                  if (!traeArchivos(e)) return;
                  capas.current = Math.max(0, capas.current - 1);
                  if (capas.current === 0) setArrastrando(false);
                }}
                onDrop={(e) => {
                  if (!traeArchivos(e)) return;
                  e.preventDefault();
                  capas.current = 0;
                  setArrastrando(false);
                  soltarArchivos(e.dataTransfer.files);
                }}
              >
                {arrastrando && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-2 z-30 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[var(--wa-acento)] bg-[color-mix(in_srgb,var(--wa-fondo)_90%,transparent)] text-center"
                  >
                    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-[var(--wa-acento)]">
                      <rect x="3" y="3" width="18" height="18" rx="3" />
                      <circle cx="9" cy="9" r="2" />
                      <path d="m21 15-4.5-4.5L5 21" />
                    </svg>
                    <span className="text-[17px] font-semibold">Suelta aquí para mandárselo a {sel.nombre}</span>
                    <span className="text-[13px] text-[var(--wa-sec)]">Una foto, captura, audio, video o documento. Antes de enviarlo lo ves y le puedes poner un texto.</span>
                  </div>
                )}
                {!sel.interno && (
                  <PendientesDelChat
                    key={`pendientes-${sel.id}`}
                    conversacionId={sel.id}
                    version={`${sel.tareas?.cuantas ?? 0}-${cambiosTareas}`}
                    alAviso={(texto, error) => mostrarToast(texto, error ? "destructive" : undefined)}
                    alCambio={() => {
                      setVersionTareasChat((v) => v + 1);
                      void refrescar(sel.id);
                    }}
                  />
                )}
                <div ref={chatRef} className="bandeja-wa-chat flex flex-1 flex-col overflow-y-auto px-[5%] pt-3 pb-2">
                  {enNavegador && (
                    <>
                      <p
                        className={`m-0 mb-2 max-w-[560px] self-center rounded-lg px-3 py-1.5 text-center text-[12.5px] shadow-[0_1px_0.5px_var(--wa-sombra)] ${
                          ventana ? "bg-[var(--wa-aviso)] text-[var(--wa-sec)]" : "bg-warning-soft text-warning"
                        }`}
                      >
                        {ventana
                          ? `Puedes responder con texto libre: ${ventana} de las 24 h desde su último mensaje.`
                          : "Pasaron más de 24 h desde su último mensaje: por WhatsApp solo se le puede escribir con una plantilla aprobada. Las notas privadas sí se pueden dejar."}
                      </p>
                    </>
                  )}
                  {enNavegador && sel.borradaEnApp && (
                    <p className="m-0 mb-2 max-w-[560px] self-center rounded-lg bg-warning-soft px-3 py-1.5 text-center text-[12.5px] text-warning">
                      {sel.borradaEnApp.sistema ? `Este chat lo borró ${sel.borradaEnApp.por ?? "alguien del equipo"} desde el sistema (${etiquetaDia(sel.borradaEnApp.en)}).` : `Este chat se borró en la app de WhatsApp Business (${sel.borradaEnApp.por ? `lo marcó ${sel.borradaEnApp.por}` : "marcado"}, ${etiquetaDia(sel.borradaEnApp.en)}).`} Aquí se conserva todo el historial.
                    </p>
                  )}
                  {mensajes && chat?.hayAnteriores && (
                    <button
                      type="button"
                      onClick={() => void verAnteriores()}
                      disabled={cargandoAnteriores}
                      className={`mb-2 self-center rounded-lg bg-[var(--wa-chip)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--wa-acento)] shadow-[0_1px_0.5px_var(--wa-sombra)] hover:underline disabled:opacity-60 ${anilloFoco}`}
                    >
                      {cargandoAnteriores ? "Trayendo mensajes anteriores…" : "Ver mensajes anteriores"}
                    </button>
                  )}
                  {!mensajes ? (
                    <p className="m-0 self-center rounded-lg bg-[var(--wa-chip)] px-3 py-1.5 text-[12.5px] text-[var(--wa-sec)]">Cargando…</p>
                  ) : (
                    (conReacciones?.visibles ?? mensajes).map((m, i, visibles) => {
                      const dia = etiquetaDia(m.momento);
                      const previo = visibles[i - 1];
                      const separador = i === 0 || etiquetaDia(previo.momento) !== dia;
                      // Seguidos del mismo lado se juntan y solo el primero lleva la colita (como en WhatsApp). Si responde otra persona del
                      // equipo no se juntan, para que se vea quién mandó cada cosa (con su área).
                      const seguido = !separador && !!previo && previo.direccion === m.direccion && previo.autor === m.autor && !esAvisoDelSistema(previo.texto);
                      return (
                        <Fragment key={m.id}>
                          {separador && (
                            <span className="my-2 self-center rounded-lg bg-[var(--wa-chip)] px-3 py-1 text-[12.5px] text-[var(--wa-sec)] shadow-[0_1px_0.5px_var(--wa-sombra)] first-letter:uppercase">
                              {dia}
                            </span>
                          )}
                          {m.importado && (i === 0 || !previo.importado) && (
                            <span className="my-1.5 self-center rounded-lg bg-[var(--wa-aviso)] px-3 py-1 text-center text-[12.5px] text-[var(--wa-sec)] shadow-[0_1px_0.5px_var(--wa-sombra)]">
                              Historial importado del celular
                            </span>
                          )}
                          {!m.importado && i > 0 && previo.importado && (
                            <span className="my-1.5 self-center rounded-lg bg-[var(--wa-aviso)] px-3 py-1 text-center text-[12.5px] text-[var(--wa-sec)] shadow-[0_1px_0.5px_var(--wa-sombra)]">
                              Desde aquí, mensajes que llegaron al sistema
                            </span>
                          )}
                          <Burbuja
                            m={m}
                            seguido={seguido}
                            puedeTranscribir={escribe && !esLocal(m)}
                            reacciones={conReacciones?.reacciones.get(m.id)}
                            alPedirBorrar={escribe && !mirando && !esLocal(m) ? (x) => setBorrar({ tipo: "mensaje", mensajeId: x.id, resumen: vistaPreviaTexto(x.texto) || `(${x.tipo})` }) : undefined}
                            alGuardarRapida={escribe && !mirando ? guardarComoRapida : undefined}
                            // Se reacciona a lo que ya tiene su id en WhatsApp, con la ventana de 24 h abierta y no solo supervisando.
                            alReaccionar={escribe && p.responder && !mirando && ventana && !esLocal(m) && !m.importado && m.waId && m.estado !== "fallido" ? (emoji) => void reaccionar(m, emoji) : undefined}
                            // Solo se reintenta lo que no salió: «Se envió, pero no se pudo guardar» ya le llegó al dropshipper.
                            alReintentar={esLocal(m) && m.estado === "fallido" && !/^Se envió/.test(m.error ?? "") && m.texto ? () => enviarTexto(sel.id, m.texto ?? "", m.direccion === "nota", m.id) : undefined}
                          />
                        </Fragment>
                      );
                    })
                  )}
                  <div ref={finRef} />
                </div>

                {/* Aquí la ficha dibuja la barra de acciones (Tomar, Resuelta, Tarea…) y el formulario que se abra, justo arriba del cuadro de escribir: donde
                    ya está el mouse al responder (30 oct 2026, pedido de Alcides). */}
                <div ref={setRanuraAcciones} className="contents" />
                {escribe && (p.responder || p.notas) ? (
                  <div className="relative flex flex-col bg-[var(--wa-panel)]">
                    {mirando && (
                      <p className="m-0 border-b border-[var(--wa-borde)] px-4 py-2 text-[12.5px] text-[var(--wa-sec)]">
                        Estás supervisando el panel de {areaChat(sel.area).etiqueta}: quien lo atiende no ve que abriste este chat y le sigue apareciendo sin leer. Puedes dejar una nota privada
                        (esa sí la ve); para responderle al dropshipper, toca «Intervenir».
                      </p>
                    )}
                    {/* Fuera de las 24 h el cuadro de texto está apagado: se avisa aquí mismo y se ofrecen las plantillas que Meta ya aprobó (30 oct 2026). */}
                    {enNavegador && !ventana && escribe && !mirando && !esNota && (
                      <PlantillasEnLinea
                        key={sel.id}
                        conversacionId={sel.id}
                        interno={sel.interno}
                        alElegir={(id) => {
                          setPlantillaInicial(id);
                          setVerPlantillas(true);
                        }}
                        alVerTodas={() => {
                          setPlantillaInicial(null);
                          setVerPlantillas(true);
                        }}
                      />
                    )}
                    {/* Arriba, si va como mensaje o como nota privada y, escribiendo un mensaje, los mensajes rápidos: así el cuadro de texto queda ancho. */}
                    {(!mirando || (!esNota && !bloqueado)) && (
                      <div className="flex items-center gap-2 px-3 pt-2">
                        {!mirando && p.responder && p.notas && (
                          <div role="group" aria-label="Tipo de mensaje" className="flex flex-none rounded-full bg-[var(--wa-fondo)] p-[3px]">
                            <button
                              type="button"
                              aria-pressed={!esNota}
                              onClick={() => setModo("responder")}
                              className={`rounded-full px-3 py-1.5 text-[13px] font-semibold ${!esNota ? "bg-[var(--wa-acento)] text-[var(--wa-acento-texto)]" : "text-[var(--wa-sec)] hover:bg-[var(--wa-hover)]"} ${anilloFoco}`}
                            >
                              Mensaje
                            </button>
                            <button
                              type="button"
                              aria-pressed={esNota}
                              onClick={() => setModo("nota")}
                              className={`rounded-full px-3 py-1.5 text-[13px] font-semibold ${esNota ? "bg-[var(--wa-nota-acento)] text-[var(--wa-fondo)]" : "text-[var(--wa-sec)] hover:bg-[var(--wa-hover)]"} ${anilloFoco}`}
                            >
                              Nota privada
                            </button>
                          </div>
                        )}
                        {!esNota && !bloqueado && (
                          <>
                            {/* Con el cuadro vacío, los más usados; escribiendo, los que se parecen a lo escrito («hol» → «Hola, ¿cómo estás?»). */}
                            <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                              {sugerirRapidas(rapidas, borrador).map((r) => (
                                <button
                                  key={r.id}
                                  type="button"
                                  title={r.texto}
                                  onClick={() => elegirRapida(r)}
                                  className={`flex-none rounded-full border border-[var(--wa-borde)] bg-[var(--wa-fondo)] px-3 py-1 text-[13px] whitespace-nowrap hover:bg-[var(--wa-hover)] ${anilloFoco}`}
                                >
                                  <span className="block max-w-[22rem] truncate">{r.texto}</span>
                                </button>
                              ))}
                            </div>
                            <button type="button" onClick={() => setVerRapidas(true)} aria-label="Mensajes rápidos: ver, agregar o quitar" title="Mensajes rápidos" className={`flex h-8 w-8 flex-none items-center justify-center rounded-full text-[var(--wa-sec)] hover:bg-[var(--wa-hover)] ${anilloFoco}`}>
                              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" />
                              </svg>
                            </button>
                          </>
                        )}
                      </div>
                    )}
                    {!esNota && avisoNumeros && (
                      <p role="status" className="m-0 border-t border-[var(--wa-borde)] bg-warning-soft px-4 py-1.5 text-[12.5px] leading-snug text-warning">
                        ⚠️ {avisoNumeros}
                      </p>
                    )}
                    <div className="flex items-end gap-2 px-3 py-2">
                      {!esNota && (
                        <>
                          <input
                            ref={inputArchivo}
                            type="file"
                            accept={ACEPTAR_ENVIO}
                            className="sr-only"
                            tabIndex={-1}
                            aria-label="Elegir el archivo que se va a mandar"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = "";
                              if (f) setArchivo(f);
                            }}
                          />
                          {p.archivos && (
                          <button type="button" disabled={bloqueado || enviando} onClick={() => inputArchivo.current?.click()} aria-label="Adjuntar una foto, audio, video o documento" title="Adjuntar un archivo" className={`${botonIcono} mb-px`}>
                            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="m21 11.5-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l8.9-8.9a3.7 3.7 0 0 1 5.2 5.2l-8.9 8.9a1.8 1.8 0 0 1-2.6-2.6l8.2-8.2" />
                            </svg>
                          </button>
                          )}
                          {p.archivos && <GrabarVoz deshabilitado={bloqueado || enviando} alGrabado={setArchivo} />}
                          <Expresiones
                            conversacionId={sel.id}
                            deshabilitado={bloqueado || enviando}
                            alEmoji={insertarEmoji}
                            alEnviado={() => void refrescar(sel.id)}
                            alError={(mensaje) => mostrarToast(mensaje, "destructive")}
                          />
                        </>
                      )}
                      <label className="flex min-w-0 flex-1">
                        <span className="sr-only">{esNota ? "Nota privada para el equipo" : `Mensaje para ${sel.nombre}`}</span>
                        <textarea
                          ref={textoRef}
                          data-enfocar
                          rows={1}
                          value={borrador}
                          disabled={bloqueado}
                          onChange={(e) => setBorrador(e.target.value)}
                          onPaste={(e) => {
                            const pegado = e.clipboardData.files[0];
                            if (pegado && !esNota && !bloqueado && p.archivos && /^image\/(jpeg|png)$/.test(pegado.type)) {
                              e.preventDefault();
                              setArchivo(pegado);
                            }
                          }}
                          onKeyDown={(e) => {
                            // Como en WhatsApp: Enter envía y Mayús + Enter baja de línea.
                            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                              e.preventDefault();
                              mandar();
                            }
                          }}
                          placeholder={esNota ? "Nota para el equipo. El dropshipper no la ve." : ventana ? "Escribe un mensaje" : "Fuera de las 24 h: hace falta una plantilla aprobada"}
                          className={`min-h-[42px] w-full resize-none rounded-lg border-0 px-3.5 py-[10px] text-[15px] leading-[22px] outline-none placeholder:text-[var(--wa-sec)] focus-visible:ring-2 focus-visible:ring-[var(--wa-acento)] disabled:opacity-60 ${
                            esNota ? "bg-[var(--wa-nota)] text-[var(--wa-nota-texto)]" : "bg-[var(--wa-fondo)] text-[var(--wa-texto)]"
                          }`}
                        />
                      </label>
                      {!esNota && !bloqueado && borrador.trim().length >= 3 && !yaEsRapida(rapidas, borrador) && (
                        <button type="button" onClick={() => guardarComoRapida(borrador)} aria-label="Guardar lo escrito como mensaje rápido" title="Guardar como mensaje rápido" className={`${botonIcono} mb-px`}>
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M6 3h12v18l-6-4-6 4V3Z" />
                            <path d="M12 7v6M9 10h6" />
                          </svg>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={enviando || bloqueado || !borrador.trim()}
                        onClick={mandar}
                        aria-label={enviando ? "Enviando" : esNota ? "Guardar nota privada" : "Enviar mensaje"}
                        className={`flex h-[42px] w-[42px] flex-none items-center justify-center rounded-full text-[var(--wa-acento-texto)] disabled:opacity-40 ${esNota ? "bg-[var(--wa-nota-acento)]" : "bg-[var(--wa-acento)]"} ${anilloFoco}`}
                      >
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M4 12 20 4l-6 16-3-7-7-1Z" />
                        </svg>
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="m-0 bg-[var(--wa-panel)] px-4 py-3 text-[13px] text-[var(--wa-sec)]">Tienes acceso de solo lectura al CRM.</p>
                )}
              </section>
            </div>
          </div>
        </Ventana>
      )}

      {menuChat &&
        (() => {
          const c = datos.conversaciones.find((x) => x.id === menuChat.id);
          if (!c) return null;
          return (
            <div
              ref={menuChatRef}
              role="menu"
              aria-label={`Opciones del chat con ${c.nombre}`}
              style={{ top: menuChat.y, left: menuChat.x }}
              className="fixed z-50 flex min-w-52 flex-col rounded-lg border border-[var(--wa-borde)] bg-[var(--wa-fondo)] p-1 text-[14px] text-[var(--wa-texto)] shadow-[0_8px_24px_var(--wa-sombra)]"
            >
              <button type="button" role="menuitem" onClick={() => marcarLeido(c, c.noLeidos > 0)} className={`rounded-md px-3 py-2 text-left hover:bg-[var(--wa-hover)] ${anilloFoco}`}>
                {c.noLeidos > 0 ? "Marcar como leído" : "Marcar como no leído"}
              </button>
              {escribe && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuChat(null);
                    setElegido(c.id);
                    setEditandoNombre("cabecera");
                  }}
                  className={`rounded-md px-3 py-2 text-left hover:bg-[var(--wa-hover)] ${anilloFoco}`}
                >
                  Cambiar el nombre
                </button>
              )}
              {escribe && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => etiquetarDesdeLista(c.id)}
                  className={`rounded-md px-3 py-2 text-left hover:bg-[var(--wa-hover)] ${anilloFoco}`}
                >
                  Etiquetas
                </button>
              )}
              {escribe && (
                <div role="group" aria-label="Motivo del chat" className="mt-1 flex flex-col border-t border-[var(--wa-borde)] pt-1">
                  <span className="px-3 pt-1 pb-0.5 text-[11.5px] font-semibold tracking-wide text-[var(--wa-sec)] uppercase">Motivo · plazo</span>
                  {GRUPOS.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={c.motivo?.grupo === g.id}
                      onClick={() => cambiarMotivo(c, g.id)}
                      className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-left hover:bg-[var(--wa-hover)] ${anilloFoco}`}
                    >
                      <span aria-hidden="true">{g.emoji}</span>
                      <span className="flex-1">{g.etiqueta}</span>
                      <span className="text-xs text-[var(--wa-sec)] tabular-nums">{g.plazoMin ? textoPlazo(g.plazoMin) : "—"}</span>
                      {c.motivo?.grupo === g.id && <CheckIcon className="h-4 w-4 flex-none text-[var(--wa-acento)]" />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })()}
      {etiquetando &&
        (() => {
          const c = datos.conversaciones.find((x) => x.id === etiquetando);
          if (!c) return null;
          return (
            <SelectorEtiquetasChat
              ancla={anclaEtiquetas}
              conversacionId={c.id}
              etiquetas={c.etiquetas}
              manejo={manejoEtiquetas}
              alCerrar={(m) => {
                setEtiquetando(null);
                if (m === "escape") anclaEtiquetas.current?.focus();
              }}
            />
          );
        })()}
      <Ventana abierto={!!cierrePendiente} alCerrar={() => setCierrePendiente(null)} titulo={cierrePendiente ? `${cierrePendiente.nombre}: quedan tareas pendientes` : "Tareas pendientes"}>
        {cierrePendiente && (
          <div className="flex flex-col gap-3 p-4 text-sm">
            <ul className="m-0 list-disc pl-5">
              {cierrePendiente.tareas.titulos.slice(0, 8).map((t, i) => (
                <li key={i}>{t}</li>
              ))}
              {cierrePendiente.tareas.titulos.length > 8 && <li>y {cierrePendiente.tareas.titulos.length - 8} más</li>}
            </ul>
            <p className="m-0 text-muted-foreground">Si cierras el chat, las tareas siguen en Tareas y se ven en el chat; márcalas como hechas cuando las resuelvas.</p>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setCierrePendiente(null)} className={`rounded-md border border-border px-3 py-1.5 text-[13px] hover:bg-muted ${anilloFoco}`}>
                Dejar abierto
              </button>
              <button
                type="button"
                onClick={() => {
                  const hacer = cierrePendiente.hacer;
                  setCierrePendiente(null);
                  hacer();
                }}
                className={`rounded-md bg-primario px-3 py-1.5 text-[13px] font-medium text-white hover:opacity-90 ${anilloFoco}`}
              >
                {cierrePendiente.verbo} de todas formas
              </button>
            </div>
          </div>
        )}
      </Ventana>

      {verRapidas && <VentanaRapidas rapidas={rapidas} setRapidas={setRapidas} puedeEditar={escribe && !rapidas.some((r) => r.id.startsWith("base-"))} alCerrar={() => setVerRapidas(false)} />}
      {archivo && sel && (
        <EnviarArchivo
          conversacionId={sel.id}
          nombre={sel.nombre}
          archivo={archivo}
          alCerrar={() => setArchivo(null)}
          alEnviado={() => {
            setArchivo(null);
            mostrarToast("Enviado.");
            void refrescar(sel.id);
          }}
        />
      )}
      {vincular && sel && (
        <VentanaVincular
          conversacionId={sel.id}
          actual={verDropshipper ? { id: verDropshipper.id, nombre: verDropshipper.nombre } : null}
          alCerrar={() => setVincular(false)}
          alListo={(mensaje) => {
            setVincular(false);
            mostrarToast(mensaje);
            void refrescar(sel.id);
          }}
        />
      )}
      {borrar && sel && (
        <ConfirmarBorrado
          conversacionId={sel.id}
          nombre={sel.nombre}
          que={borrar}
          alCerrar={() => setBorrar(null)}
          alBorrar={() => {
            const eraChat = borrar.tipo === "chat";
            setBorrar(null);
            mostrarToast(eraChat ? "Chat borrado." : "Mensaje borrado.");
            if (eraChat) setElegido(null);
            void refrescar(sel.id);
          }}
        />
      )}
      {verPlantillas && sel && (
        <EnviarPlantilla
          conversacionId={sel.id}
          nombre={sel.nombre}
          plantillaInicial={plantillaInicial}
          alCerrar={() => setVerPlantillas(false)}
          alEnviado={() => {
            setVerPlantillas(false);
            mostrarToast("Plantilla enviada.");
            void refrescar(sel.id);
          }}
        />
      )}

      {nuevoContacto && (
        <NuevoContacto
          numeros={datos.numeros}
          areas={misAreas}
          alCerrar={() => setNuevoContacto(false)}
          alTerminar={(id, escribirDirecto) => {
            setNuevoContacto(false);
            setFiltro("todas");
            setElegido(id);
            setChat((x) => (x?.id === id ? null : x));
            void refrescar(id);
            mostrarToast(escribirDirecto ? "Ya hay un chat abierto con esa persona: escríbele directo." : "Primer contacto enviado. Cuando responda, el chat queda abierto.");
          }}
        />
      )}

      {importar && (
        <ImportarChat
          abierto
          alCerrar={() => setImportar(null)}
          conversacion={importar.conversacion}
          numeros={datos.numeros}
          areas={misAreas}
          alTerminar={(id) => {
            if (!importar.conversacion) setFiltro("todas");
            setElegido(id);
            setChat((x) => (x?.id === id ? null : x));
            void refrescar(id);
          }}
        />
      )}
    </div>
  );
}

/**
 * Un mensaje del chat, como en WhatsApp: del dropshipper a la izquierda en blanco, del equipo a la derecha en verde con sus palomitas,
 * nota privada a la derecha en amarillo con candado (el dropshipper no la ve) y los cambios de área como aviso al centro. `seguido`: va
 * pegado al anterior del mismo lado, sin colita.
 */
/** El botón de la esquina de cada mensaje (se ve al pasar el cursor o al enfocarlo con el teclado): abre la confirmación para borrarlo. */
function BotonBorrarMensaje({ alPulsar }: { alPulsar: () => void }) {
  return (
    <button
      type="button"
      onClick={alPulsar}
      aria-label="Borrar este mensaje"
      className={`absolute top-1 right-1 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--wa-fondo)] text-[var(--wa-sec)] opacity-0 shadow-[0_1px_2px_var(--wa-sombra)] group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100 ${anilloFoco}`}
    >
      <PapeleraIcon aria-hidden="true" className="h-3 w-3" />
    </button>
  );
}

/** El botón de guardar un mensaje ya mandado como mensaje rápido (junto al de pedir borrarlo; se ve al pasar el cursor o al enfocarlo). */
function BotonRapidaMensaje({ alPulsar }: { alPulsar: () => void }) {
  return (
    <button
      type="button"
      onClick={alPulsar}
      aria-label="Guardar este mensaje como mensaje rápido"
      title="Guardar como mensaje rápido"
      className={`absolute top-1 right-8 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--wa-fondo)] text-[var(--wa-sec)] opacity-0 shadow-[0_1px_2px_var(--wa-sombra)] group-hover:opacity-100 hover:text-[var(--wa-acento)] focus-visible:opacity-100 ${anilloFoco}`}
    >
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" />
      </svg>
    </button>
  );
}

/**
 * «Reaccionar» a un mensaje, como en WhatsApp (29 oct 2026): un botón con una carita al lado de la burbuja (al pasar el cursor, o siempre en pantallas táctiles) abre una barra con
 * seis reacciones. Elegir la que ya se había puesto la quita. La reacción de la empresa sale sobre el mensaje, junto a la del dropshipper.
 */
function ReaccionarMensaje({ nuestro, actual, alElegir }: { nuestro: boolean; actual: string | null; alElegir: (emoji: string) => void }) {
  const [abierto, setAbierto] = useState(false);
  const raiz = useRef<HTMLSpanElement>(null);
  const boton = useRef<HTMLButtonElement>(null);

  // Escape o un clic fuera cierran la barra y el foco vuelve al botón.
  useEffect(() => {
    if (!abierto) return;
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setAbierto(false);
      boton.current?.focus();
    };
    const alPulsar = (e: PointerEvent) => {
      if (raiz.current && !raiz.current.contains(e.target as Node)) setAbierto(false);
    };
    document.addEventListener("keydown", alTeclear);
    document.addEventListener("pointerdown", alPulsar);
    return () => {
      document.removeEventListener("keydown", alTeclear);
      document.removeEventListener("pointerdown", alPulsar);
    };
  }, [abierto]);

  return (
    <span ref={raiz} className={`absolute top-1/2 -translate-y-1/2 ${nuestro ? "-left-9" : "-right-9"}`}>
      <button
        ref={boton}
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        aria-haspopup="true"
        aria-label="Reaccionar a este mensaje"
        title="Reaccionar"
        className={`flex h-7 w-7 items-center justify-center rounded-full bg-[var(--wa-fondo)] text-[var(--wa-sec)] shadow-[0_1px_2px_var(--wa-sombra)] group-hover:opacity-100 hover:text-[var(--wa-acento)] focus-visible:opacity-100 [@media(hover:none)]:opacity-100 ${abierto ? "opacity-100" : "opacity-0"} ${anilloFoco}`}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M8.5 14a4.5 4.5 0 0 0 7 0" />
          <path d="M9 9.5h.01M15 9.5h.01" />
        </svg>
      </button>
      {abierto && (
        <span role="group" aria-label="Elige una reacción" className={`absolute bottom-full z-20 mb-1 flex gap-0.5 rounded-full border border-[var(--wa-borde)] bg-[var(--wa-fondo)] p-1 shadow-[0_4px_16px_var(--wa-sombra)] ${nuestro ? "right-0" : "left-0"}`}>
          {REACCIONES_RAPIDAS.map((e) => (
            <button
              key={e}
              type="button"
              aria-pressed={actual === e}
              aria-label={actual === e ? `Quitar la reacción ${e}` : `Reaccionar con ${e}`}
              onClick={() => {
                setAbierto(false);
                alElegir(actual === e ? "" : e);
              }}
              className={`flex h-9 w-9 items-center justify-center rounded-full text-[22px] leading-none hover:bg-[var(--wa-hover)] ${actual === e ? "bg-[var(--wa-hover)]" : ""} ${anilloFoco}`}
            >
              {e}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

function Burbuja({
  m,
  seguido,
  reacciones,
  alPedirBorrar,
  alGuardarRapida,
  alReaccionar,
  alReintentar,
  puedeTranscribir,
}: {
  m: MensajeVista;
  seguido: boolean;
  /** Muestra «Transcribir» en un audio (se puede escribir en el CRM y el mensaje ya está guardado). */
  puedeTranscribir?: boolean;
  /** Reaccionar a este mensaje con un emoji (vacío = quitar la reacción del equipo); solo si se puede. */
  alReaccionar?: (emoji: string) => void;
  /** Las reacciones a este mensaje (una por lado), que se dibujan sobre su borde de abajo, como en WhatsApp. */
  reacciones?: ReaccionVista[];
  alPedirBorrar?: (m: MensajeVista) => void;
  alGuardarRapida?: (texto: string) => void;
  /** Un mensaje que no salió (mostrado al momento de enviar): vuelve a mandarlo. */
  alReintentar?: () => void;
}) {
  if (m.direccion === "nota" && esAvisoDelSistema(m.texto)) {
    return (
      <span className="my-1.5 self-center rounded-lg bg-[var(--wa-chip)] px-3 py-1 text-center text-[12.5px] text-[var(--wa-sec)] shadow-[0_1px_0.5px_var(--wa-sombra)]">
        {m.texto} · {horaMensaje(m.momento)}
      </span>
    );
  }
  const margen = seguido ? "mt-0.5" : "mt-2";
  if (m.direccion === "nota") {
    return (
      <div className={`${margen} group relative max-w-[min(65%,560px)] self-end rounded-lg border border-dashed border-[var(--wa-nota-borde)] bg-[var(--wa-nota)] px-2.5 pt-1.5 pb-2 text-[14px] leading-[19px] text-[var(--wa-nota-texto)]`}>
        {alPedirBorrar && !m.eliminadoEnWhatsapp && <BotonBorrarMensaje alPulsar={() => alPedirBorrar(m)} />}
        <span className="mb-0.5 flex items-center gap-1 text-[11.5px] font-bold tracking-[0.04em] text-[var(--wa-nota-acento)] uppercase">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
            <rect x="5" y="11" width="14" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
          Nota privada{m.autor ? ` · ${m.autor}` : ""}
          {m.autor && m.autorCargo ? ` (${m.autorCargo})` : ""}
        </span>
        <Contenido m={m} puedeTranscribir={puedeTranscribir} />
        <span className="float-right mt-1.5 -mb-1 ml-2.5 text-[11px] text-[var(--wa-nota-acento)]">
          {horaMensaje(m.momento)}
          {m.estado === "enviando" && " · Guardando…"}
        </span>
        <Fallo m={m} alReintentar={alReintentar} />
      </div>
    );
  }
  const nuestro = m.direccion === "saliente";
  const colita = seguido ? "" : nuestro ? "rounded-tr-none" : "rounded-tl-none";
  const conReaccion = !!reacciones?.length;
  return (
    <div
      className={`${margen} ${conReaccion ? "mb-4" : ""} group relative max-w-[min(65%,560px)] rounded-lg px-2.5 pt-1.5 pb-2 text-[14.2px] leading-[19px] shadow-[0_1px_0.5px_var(--wa-sombra)] ${colita} ${
        nuestro ? "self-end bg-[var(--wa-saliente)]" : "self-start bg-[var(--wa-entrante)]"
      }`}
    >
      {conReaccion && (
        // Como en WhatsApp: el emoji sobre el borde de abajo del mensaje al que se reaccionó.
        <span
          role="img"
          aria-label={`Reacciones: ${reacciones!.map((r) => `${r.emoji} ${r.direccion === "entrante" ? "del dropshipper" : "de la empresa"}`).join(", ")}`}
          className={`absolute -bottom-3.5 ${nuestro ? "right-2" : "left-2"} z-[1] flex items-center gap-0.5 rounded-full border border-[var(--wa-borde)] bg-[var(--wa-entrante)] px-1.5 py-0.5 text-[14px] leading-none shadow-[0_1px_0.5px_var(--wa-sombra)]`}
        >
          {reacciones!.map((r) => (
            <span key={r.direccion} aria-hidden="true">
              {r.emoji}
            </span>
          ))}
        </span>
      )}
      {alReaccionar && <ReaccionarMensaje nuestro={nuestro} actual={miReaccion(reacciones)} alElegir={alReaccionar} />}
      {alPedirBorrar && !m.eliminadoEnWhatsapp && <BotonBorrarMensaje alPulsar={() => alPedirBorrar(m)} />}
      {nuestro && alGuardarRapida && m.tipo === "texto" && (m.texto?.trim().length ?? 0) >= 3 && <BotonRapidaMensaje alPulsar={() => alGuardarRapida(m.texto ?? "")} />}
      {nuestro && m.autor && !seguido && (
        <span className="mb-0.5 block text-[12.5px] font-semibold text-[var(--wa-autor)]">
          {m.autor}
          {m.autorCargo && <span className="font-normal"> · {m.autorCargo}</span>}
        </span>
      )}
      <Contenido m={m} puedeTranscribir={puedeTranscribir} />
      {m.eliminadoEnWhatsapp && (
        <span className="mt-1 block text-[11.5px] font-medium text-[var(--wa-sec)] italic">
          {textoDeMensajeBorrado(m.eliminadoPor, nuestro)}
        </span>
      )}
      <span
        className={`float-right mt-1.5 -mb-1 ml-2.5 inline-flex items-center gap-1 text-[11px] tabular-nums ${nuestro ? "text-[var(--wa-meta-saliente)]" : "text-[var(--wa-sec)]"} ${m.estado === "fallido" ? "font-medium text-destructive" : ""}`}
      >
        {m.importado && <span className="sr-only">Importado del celular, </span>}
        {m.editado && <span>editado</span>}
        {horaMensaje(m.momento)}
        {nuestro && !m.importado && <Palomitas estado={m.estado} />}
      </span>
      <Fallo m={m} alReintentar={alReintentar} />
    </div>
  );
}

/** Por qué no salió un mensaje (o no se guardó una nota) y, si se puede, «Reintentar». */
function Fallo({ m, alReintentar }: { m: MensajeVista; alReintentar?: () => void }) {
  return (
    <>
      {m.estado === "fallido" && m.error && <span className="clear-both block pt-1 text-[11.5px] text-destructive">{m.error}</span>}
      {alReintentar && (
        <button type="button" onClick={alReintentar} className={`clear-both mt-1 block text-[12.5px] font-semibold text-[var(--wa-acento)] hover:underline ${anilloFoco}`}>
          Reintentar
        </button>
      )}
    </>
  );
}
