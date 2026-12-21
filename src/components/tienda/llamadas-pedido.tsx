"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { leerDelServidor } from "@/lib/lecturas/leer";
import { textoDisposicion, textoDuracion } from "@/lib/llamadas/historial";
import {
  llamadaDePrueba,
  llamarCliente,
  llamarNumero,
  noSalioLlamadaWeb,
  paisesConZadarma,
  prepararLlamadaWeb,
  type Llamada,
  type LlamadasDelPedido,
} from "@/app/(app)/tienda-pedidos/llamadas-actions";
import { useCodigoPais } from "@/components/pais-contexto";
import { fieldClassSm } from "@/components/ui/field";
import { pedirExtension } from "@/lib/dropi-actualizar/extension";
import { versionAnterior } from "@/lib/dropi-actualizar/version";

// «Llamar» y el registro de llamadas del pedido (19 dic 2026, pedido de Hernán): en la ficha (sección «Llamadas») y junto al chat.
// Por la web (lo de siempre): se marca en el teléfono web de Zadarma de este navegador (my.zadarma.com/connect). Con la extensión «Ecomfive · Dropi» 0.14.1, si el teléfono web ya
// está abierto, escribe el número y pulsa el botón verde; si no, lo abre con el número escrito. Sin la extensión, lo abre con el número escrito y la asesora pulsa el botón verde.
// Por teléfono (opción de cada navegador, para quien usa Zadarma en el teléfono): Zadarma hace sonar primero la SIP y, al contestar, marca al cliente.

export const VERSION_EXTENSION_ZADARMA = "0.14.1";
const CLAVE_MODO = "ecomfive-llamar-con";
export type ModoLlamar = "web" | "telefono";
export function modoLlamar(): ModoLlamar {
  try {
    return localStorage.getItem(CLAVE_MODO) === "telefono" ? "telefono" : "web";
  } catch {
    return "web";
  }
}

let extension: Promise<boolean> | null = null;
/** Si este Chrome tiene la extensión con «zadarma-llamar» (se pregunta una vez por página). */
function extensionZadarma(): Promise<boolean> {
  extension ??= pedirExtension<{ version: string }>({ tipo: "hola" }, 2500)
    .then((h) => !!h?.version && !versionAnterior(h.version, VERSION_EXTENSION_ZADARMA))
    .catch(() => false);
  return extension;
}
/** Para saber al pulsar, sin esperar, si hay que abrir la pestaña de Zadarma desde la página (el navegador solo deja abrirla en el mismo clic). */
function useExtensionZadarma() {
  const lista = useRef(false);
  useEffect(() => {
    void extensionZadarma().then((x) => {
      lista.current = x;
    });
  }, []);
  return lista;
}

const URL_TELEFONO_WEB = "https://my.zadarma.com/connect/";
const VENTANA = "zadarma-telefono";

/** Al pulsar, sin extensión: se reserva la pestaña del teléfono web (si ya la abrió esta página, la misma). */
function reservarVentana(conExtension: boolean): Window | null {
  if (conExtension || modoLlamar() !== "web") return null;
  return window.open("", VENTANA);
}
function soltarVentana(v: Window | null) {
  try {
    if (v && !v.closed && v.location.href === "about:blank") v.close();
  } catch {
    // Es la del teléfono web (otra página): se deja.
  }
}

/** `enlace`: el navegador no dejó abrir la pestaña (ventanas emergentes bloqueadas): se muestra un enlace al teléfono web con el número, que siempre abre. */
type Resultado = { ok: true; texto: string; enlace?: string } | { error: string };

/** Anota la llamada y la marca en el teléfono web de Zadarma. */
async function llamarPorLaWeb(destino: { ordenId: string } | { texto: string }, ventana: Window | null, conExtension: boolean): Promise<Resultado> {
  const p = await prepararLlamadaWeb(destino).catch(() => ({ error: "No se pudo preparar la llamada." }));
  if ("error" in p) {
    soltarVentana(ventana);
    return p;
  }
  const extra = p.pedido && "texto" in destino ? ` Es del pedido ${p.pedido}: queda en su ficha.` : "";
  const fallo = (motivo: string): Resultado => {
    if (p.id) void noSalioLlamadaWeb(p.id, motivo).catch(() => undefined);
    return { error: motivo };
  };
  if (conExtension) {
    const r = await pedirExtension<{ ok?: boolean; abierta?: boolean; error?: string }>({ tipo: "zadarma-llamar", numero: p.numero }, 60000).catch((e: Error) => ({ error: e.message }) as { error: string; ok?: boolean; abierta?: boolean });
    if (r?.ok) return { ok: true, texto: `Marcando +${p.numero} en el teléfono web de Zadarma.${extra}` };
    if (r?.abierta) return { ok: true, texto: `Se abrió el teléfono web de Zadarma con +${p.numero}: pulsa su botón verde. Desde la próxima llamada marca solo.${extra}` };
    return fallo(r?.error ?? "El teléfono web de Zadarma no respondió.");
  }
  // Con «+»: sin él, Zadarma le pone el código del país de la cuenta (Panamá) y marca otro número (prueba del 19 dic 2026: 507 584…).
  const url = `${URL_TELEFONO_WEB}?number=${encodeURIComponent(`+${p.numero}`)}`;
  let v = ventana;
  if (v && !v.closed) v.location.href = url;
  else v = window.open(url, VENTANA);
  if (!v) return { ok: true, enlace: url, texto: `Tu navegador no dejó abrir sola la pestaña: pulsa «Abrir el teléfono web de Zadarma» y ahí el botón verde para llamar a +${p.numero}.${extra}` };
  return { ok: true, texto: `Se abrió el teléfono web de Zadarma con +${p.numero}: pulsa su botón verde para llamar.${extra}` };
}

const hora = (iso: string) => new Date(iso).toLocaleString("es", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function TelefonoIcono({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
    </svg>
  );
}

/** El enlace al teléfono web con el número (cuando el navegador no dejó abrir la pestaña sola): un enlace normal, que el navegador no bloquea. */
function EnlaceZadarma({ url, alAbrir }: { url: string; alAbrir: () => void }) {
  return (
    <a
      href={url}
      target={VENTANA}
      rel="noopener"
      onClick={alAbrir}
      className={`inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-md border border-primario bg-card px-3 text-xs font-semibold text-primario hover:bg-primario-suave ${anilloFoco}`}
    >
      Abrir el teléfono web de Zadarma
    </a>
  );
}

/** El botón «Llamar»: por la web (el teléfono web de Zadarma) o, si este navegador eligió «por teléfono», pide la llamada a Zadarma. */
export function BotonLlamar({ ordenId, compacto = false, alLlamar }: { ordenId: string; compacto?: boolean; alLlamar?: () => void }) {
  const { mostrarToast } = useToast();
  const [pendiente, empezar] = useTransition();
  const conExtension = useExtensionZadarma();
  const [enlace, setEnlace] = useState<string | null>(null);
  const llamar = () => {
    setEnlace(null);
    const ventana = reservarVentana(conExtension.current);
    empezar(async () => {
      const r: Resultado = await (modoLlamar() === "web" ? llamarPorLaWeb({ ordenId }, ventana, conExtension.current) : llamarCliente(ordenId)).catch(() => ({ error: "No se pudo pedir la llamada." }));
      if ("error" in r) mostrarToast(r.error, "destructive");
      else {
        mostrarToast(r.texto, "success");
        setEnlace(r.enlace ?? null);
      }
      alLlamar?.();
    });
  };
  if (enlace) return <EnlaceZadarma url={enlace} alAbrir={() => setEnlace(null)} />;
  return (
    <button
      type="button"
      onClick={llamar}
      disabled={pendiente}
      aria-busy={pendiente}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-md bg-primario font-semibold text-white disabled:opacity-50 ${compacto ? "min-h-7 px-2 text-[11px]" : "min-h-8 px-3 text-xs"} ${anilloFoco}`}
    >
      <TelefonoIcono className={compacto ? "h-3 w-3" : "h-3.5 w-3.5"} />
      {pendiente ? "Llamando…" : "Llamar"}
    </button>
  );
}

let paises: Promise<string[]> | null = null;

/** «Llamar» solo si el país tiene Zadarma conectado (se pregunta una vez por página). */
export function BotonLlamarSiHay({ ordenId, codigoPais, compacto = true }: { ordenId: string; codigoPais: string; compacto?: boolean }) {
  const [hay, setHay] = useState(false);
  useEffect(() => {
    paises ??= paisesConZadarma().catch(() => []);
    let vivo = true;
    void paises.then((p) => vivo && setHay(p.includes(codigoPais)));
    return () => {
      vivo = false;
    };
  }, [codigoPais]);
  return hay ? <BotonLlamar ordenId={ordenId} compacto={compacto} /> : null;
}

function FilaLlamada({ l, conPedido = false }: { l: Llamada; conPedido?: boolean }) {
  const disp = textoDisposicion(l.disposicion);
  const [ahora] = useState(() => Date.now());
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-border py-1.5 text-xs last:border-b-0">
      <span className="tabular-nums text-muted-foreground">{hora(l.solicitadaEn)}</span>
      {conPedido &&
        l.numeroPedido &&
        (l.ordenId ? (
          <a href={`/tienda-pedidos/${l.ordenId}`} className={`font-semibold text-primario hover:underline ${anilloFoco}`}>
            {l.numeroPedido}
          </a>
        ) : (
          <span className="font-semibold">{l.numeroPedido}</span>
        ))}
      <span>{l.quien ?? (l.sip ? `Teléfono web de Zadarma (SIP ${l.sip})` : "Alguien")}</span>
      {conPedido && !l.numeroPedido && <span className="tabular-nums text-muted-foreground">+{l.telefono}</span>}
      {l.estado === "error" ? (
        <Badge tone="destructive">No salió</Badge>
      ) : l.disposicion ? (
        <Badge tone={l.disposicion === "answered" ? "success" : "warning"}>{disp}</Badge>
      ) : ahora - Date.parse(l.solicitadaEn) > 30 * 60000 ? (
        <Badge tone="warning">No se marcó en Zadarma</Badge>
      ) : (
        <span className="text-muted-foreground">esperando el dato de Zadarma</span>
      )}
      {l.duracion ? <span className="tabular-nums">{textoDuracion(l.duracion)}</span> : null}
      {l.error && <span className="basis-full text-destructive">{l.error}</span>}
    </li>
  );
}

/** El registro de llamadas de un pedido, con «Llamar». Se vuelve a leer al minuto de llamar para traer lo que dice Zadarma. */
export function LlamadasDelPedido({ ordenId, enSeccion = false }: { ordenId: string; enSeccion?: boolean }) {
  const [datos, setDatos] = useState<LlamadasDelPedido | null>(null);
  const relojes = useRef<ReturnType<typeof setTimeout>[]>([]);
  const cargar = useCallback(
    () =>
      // Por `/api/lecturas` (21 dic 2026): no hace fila delante del chat ni de los botones de la ficha.
      leerDelServidor("llamadasDelPedido", ordenId)
        .then(setDatos)
        .catch(() => undefined),
    [ordenId],
  );
  useEffect(() => {
    void Promise.resolve().then(cargar);
    const r = relojes.current;
    return () => r.forEach(clearTimeout);
  }, [cargar]);
  if (!datos) return enSeccion ? <p className="m-0 text-xs text-muted-foreground">Leyendo las llamadas…</p> : null;
  if (!datos.disponible && !datos.llamadas.length) return enSeccion ? <p className="m-0 text-xs text-muted-foreground">{datos.motivo ?? "Este país todavía no llama con Zadarma."}</p> : null;
  const despuesDeLlamar = () => {
    void cargar();
    relojes.current.push(setTimeout(() => void cargar(), 75000), setTimeout(() => void cargar(), 180000));
  };
  return (
    <div className={`flex flex-col gap-1.5 ${enSeccion ? "" : "rounded-lg border border-border px-3 py-2"}`}>
      <div className="flex flex-wrap items-center gap-2">
        {!enSeccion && <span className="text-[13px] font-medium">Llamadas</span>}
        <span className="text-xs text-muted-foreground">{datos.llamadas.length === 1 ? "1 llamada" : datos.llamadas.length ? `${datos.llamadas.length} llamadas` : "ninguna todavía"}</span>
        {datos.puedeLlamar && (
          <span className="ms-auto">
            <BotonLlamar ordenId={ordenId} alLlamar={despuesDeLlamar} />
          </span>
        )}
      </div>
      {datos.motivo && <p className="m-0 text-xs text-muted-foreground">{datos.motivo}</p>}
      {datos.llamadas.length > 0 && (
        <ul className="m-0 list-none p-0">
          {datos.llamadas.map((l) => (
            <FilaLlamada key={l.id} l={l} />
          ))}
        </ul>
      )}
    </div>
  );
}

export { FilaLlamada };

const FORMATO: Record<string, { ejemplo: string; ayuda: string }> = {
  CR: { ejemplo: "8888 7777", ayuda: "Costa Rica: los 8 dígitos (8888 7777). De otro país: su código y el número (58 414 123 4567; el + es opcional)." },
  PA: { ejemplo: "6123 4567", ayuda: "Panamá: 7 u 8 dígitos (6123 4567). De otro país: su código y el número (58 414 123 4567; el + es opcional)." },
};

/** Escribir un número y llamar. `prueba`: la llamada de prueba de administradores (suena primero el número). */
export function LlamarANumero({ prueba = false, alTerminar }: { prueba?: boolean; alTerminar?: () => void }) {
  const codigoPais = useCodigoPais();
  const { mostrarToast } = useToast();
  const [texto, setTexto] = useState("");
  const [pendiente, empezar] = useTransition();
  const conExtension = useExtensionZadarma();
  const [enlace, setEnlace] = useState<string | null>(null);
  const [modo, setModo] = useState<ModoLlamar>("web");
  useEffect(() => {
    void Promise.resolve().then(() => setModo(modoLlamar()));
  }, []);
  const f = FORMATO[codigoPais] ?? { ejemplo: "+58 414 123 4567", ayuda: "Escribe el código del país y después el número (el + es opcional)." };
  const llamar = () => {
    setEnlace(null);
    const ventana = reservarVentana(conExtension.current);
    empezar(async () => {
      // Por la web, la de prueba es una llamada más desde el teléfono web; por teléfono, suena primero el número escrito.
      const r: Resultado = await (modoLlamar() === "web" ? llamarPorLaWeb({ texto }, ventana, conExtension.current) : prueba ? llamadaDePrueba(texto) : llamarNumero(texto)).catch(() => ({
        error: "No se pudo pedir la llamada.",
      }));
      if ("error" in r) mostrarToast(r.error, "destructive");
      else {
        mostrarToast(r.texto, "success");
        setTexto("");
        if (r.enlace) setEnlace(r.enlace);
        else alTerminar?.();
      }
    });
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        llamar();
      }}
      className="flex flex-col gap-1.5"
    >
      <label className="flex flex-col gap-1 text-xs">
        <span className="font-medium">{prueba ? "Número para la llamada de prueba" : "Número a llamar"}</span>
        <input type="tel" inputMode="tel" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={f.ejemplo} autoFocus={!prueba} className={`${fieldClassSm} min-h-8`} />
        <span className="text-[11px] text-muted-foreground">{f.ayuda}</span>
      </label>
      <button type="submit" disabled={pendiente || !texto.trim()} aria-busy={pendiente} className={`inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md bg-primario px-3 text-xs font-semibold text-white disabled:opacity-50 ${anilloFoco}`}>
        <TelefonoIcono className="h-3.5 w-3.5" />
        {pendiente ? "Llamando…" : prueba ? "Hacer la llamada de prueba" : "Llamar"}
      </button>
      {enlace && (
        <EnlaceZadarma
          url={enlace}
          alAbrir={() => {
            setEnlace(null);
            alTerminar?.();
          }}
        />
      )}
      <span className="text-[11px] text-muted-foreground">
        {modo === "web"
          ? "Se marca en el teléfono web de Zadarma de este navegador."
          : prueba
            ? "Suena primero ese número; al contestar, pasa a la SIP de las asesoras."
            : "Primero suena tu teléfono de Zadarma; al contestar, Zadarma marca el número."}
      </span>
    </form>
  );
}

/** «Llamar» en la barra de Gestión de tienda (19 dic 2026, pedido de Hernán): se escribe el número y se llama ahí mismo. Solo en países con Zadarma conectado. */
export function BotonLlamarBarra() {
  const codigoPais = useCodigoPais();
  const [hay, setHay] = useState(false);
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    paises ??= paisesConZadarma().catch(() => []);
    let vivo = true;
    void paises.then((p) => vivo && setHay(p.includes(codigoPais)));
    return () => {
      vivo = false;
    };
  }, [codigoPais]);
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => caja.current && !caja.current.contains(e.target as Node) && setAbierto(false);
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && setAbierto(false);
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("mousedown", fuera);
      document.removeEventListener("keydown", tecla);
    };
  }, [abierto]);
  if (!hay) return null;
  return (
    <div ref={caja} className="relative">
      <button
        type="button"
        onClick={() => setAbierto((a) => !a)}
        aria-expanded={abierto}
        aria-haspopup="dialog"
        className={`inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-xs font-semibold text-primario hover:bg-muted ${anilloFoco}`}
      >
        <TelefonoIcono className="h-3.5 w-3.5" />
        Llamar
      </button>
      {abierto && (
        <div role="dialog" aria-label="Llamar a un número" className="absolute right-0 z-50 mt-1 w-72 rounded-lg border border-border bg-card p-3 shadow-lg">
          <LlamarANumero alTerminar={() => setAbierto(false)} />
        </div>
      )}
    </div>
  );
}

/** Cómo llama este navegador (19 dic 2026): por la web (lo de siempre en Costa Rica y Panamá) o por teléfono (quien usa Zadarma en su teléfono). Se guarda en este navegador. */
export function ModoDeLlamar() {
  const [modo, setModo] = useState<ModoLlamar>("web");
  useEffect(() => {
    void Promise.resolve().then(() => setModo(modoLlamar()));
  }, []);
  const elegir = (m: ModoLlamar) => {
    setModo(m);
    try {
      localStorage.setItem(CLAVE_MODO, m);
    } catch {
      // Sin almacenamiento: queda por la web.
    }
  };
  const opcion = (m: ModoLlamar, titulo: string, detalle: string) => (
    <label className="flex cursor-pointer items-start gap-2 text-xs">
      <input type="radio" name="modo-llamar" checked={modo === m} onChange={() => elegir(m)} className="mt-0.5" />
      <span>
        <span className="font-medium">{titulo}</span>
        <span className="block text-muted-foreground">{detalle}</span>
      </span>
    </label>
  );
  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="mb-1 text-[13px] font-medium">Cómo llamas desde este navegador</legend>
      {opcion("web", "Por la web (teléfono web de Zadarma)", "«Llamar» marca el número en el teléfono web de Zadarma. Con la extensión al día, si ya está abierto, marca solo; si no, lo abre con el número escrito y pulsas el botón verde.")}
      {opcion("telefono", "Por mi teléfono (app de Zadarma)", "Zadarma hace sonar primero tu SIP y, al contestar, marca al cliente.")}
    </fieldset>
  );
}
