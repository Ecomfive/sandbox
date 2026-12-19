"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { textoDisposicion, textoDuracion } from "@/lib/llamadas/historial";
import { llamadasDelPedido, llamarCliente, paisesConZadarma, type Llamada, type LlamadasDelPedido } from "@/app/(app)/tienda-pedidos/llamadas-actions";

// «Llamar» y el registro de llamadas del pedido (19 dic 2026, pedido de Hernán): en la ficha (Cliente y dirección) y junto al chat. La llamada sale de la central de Zadarma del país.

const hora = (iso: string) => new Date(iso).toLocaleString("es", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function TelefonoIcono({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
    </svg>
  );
}

/** El botón «Llamar»: pide la llamada a Zadarma y avisa qué hacer (contestar en el teléfono de Zadarma). */
export function BotonLlamar({ ordenId, compacto = false, alLlamar }: { ordenId: string; compacto?: boolean; alLlamar?: () => void }) {
  const { mostrarToast } = useToast();
  const [pendiente, empezar] = useTransition();
  const llamar = () =>
    empezar(async () => {
      const r = await llamarCliente(ordenId).catch(() => ({ error: "No se pudo pedir la llamada." }));
      if ("error" in r) mostrarToast(r.error, "destructive");
      else mostrarToast(r.texto, "success");
      alLlamar?.();
    });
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
      <span>{l.quien ?? "Alguien"}</span>
      {l.estado === "error" ? (
        <Badge tone="destructive">No salió</Badge>
      ) : l.disposicion ? (
        <Badge tone={l.disposicion === "answered" ? "success" : "warning"}>{disp}</Badge>
      ) : (
        <span className="text-muted-foreground">esperando el dato de Zadarma</span>
      )}
      {l.duracion ? <span className="tabular-nums">{textoDuracion(l.duracion)}</span> : null}
      {l.error && <span className="basis-full text-destructive">{l.error}</span>}
    </li>
  );
}

/** El registro de llamadas de un pedido, con «Llamar». Se vuelve a leer al minuto de llamar para traer lo que dice Zadarma. */
export function LlamadasDelPedido({ ordenId }: { ordenId: string }) {
  const [datos, setDatos] = useState<LlamadasDelPedido | null>(null);
  const relojes = useRef<ReturnType<typeof setTimeout>[]>([]);
  const cargar = useCallback(
    () =>
      llamadasDelPedido(ordenId)
        .then(setDatos)
        .catch(() => undefined),
    [ordenId],
  );
  useEffect(() => {
    void Promise.resolve().then(cargar);
    const r = relojes.current;
    return () => r.forEach(clearTimeout);
  }, [cargar]);
  if (!datos || (!datos.disponible && !datos.llamadas.length)) return null;
  const despuesDeLlamar = () => {
    void cargar();
    relojes.current.push(setTimeout(() => void cargar(), 75000), setTimeout(() => void cargar(), 180000));
  };
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-medium">Llamadas</span>
        <span className="text-xs text-muted-foreground">{datos.llamadas.length ? `${datos.llamadas.length} desde el sistema` : "ninguna todavía"}</span>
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
