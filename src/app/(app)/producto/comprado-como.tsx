"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { buscarCompradoComo, marcarCompradoComo, type CompradoComo } from "./comprado-como-actions";
import { numeroProducto } from "./def-producto";

const enlace = `rounded font-medium text-primario underline-offset-2 hover:underline disabled:opacity-50 ${anilloFoco}`;

/** En la ficha de un winner sin comprar: anotar que ya se compra con otro nombre (sin unir las fichas), verlo y quitarlo. */
export function CompradoComoProducto({
  skuId,
  actual,
  puedeEscribir,
  alCambiar,
}: {
  skuId: string;
  actual: CompradoComo | null;
  puedeEscribir: boolean;
  alCambiar: (como: CompradoComo | null) => void;
}) {
  const { mostrarToast } = useToast();
  const [buscando, setBuscando] = useState(false);
  const [texto, setTexto] = useState("");
  const [resultado, setResultado] = useState<{ de: string; candidatos: CompradoComo[] } | null>(null);
  const [pending, startTransition] = useTransition();
  const consulta = texto.trim();

  useEffect(() => {
    if (!buscando || consulta.length < 2) return;
    let vigente = true;
    const espera = setTimeout(async () => {
      const r = await buscarCompradoComo(skuId, consulta).catch(() => ({ candidatos: [] as CompradoComo[], error: "No se pudo buscar." }));
      if (vigente) setResultado({ de: consulta, candidatos: r.candidatos ?? [] });
    }, 350);
    return () => {
      vigente = false;
      clearTimeout(espera);
    };
  }, [buscando, consulta, skuId]);

  function guardar(como: CompradoComo | null) {
    startTransition(async () => {
      const r = await marcarCompradoComo(skuId, como?.id ?? null).catch(() => ({ error: "No se pudo guardar. Inténtalo de nuevo." }));
      if (r.error) mostrarToast(r.error, "destructive");
      else {
        alCambiar(como);
        setBuscando(false);
        setTexto("");
        mostrarToast(como ? "Anotado: ya no sale como winner sin comprar" : "Se quitó la marca");
      }
    });
  }

  return (
    <div className="flex flex-col gap-2 border-b border-border bg-muted/30 px-5 py-2.5 text-sm">
      {actual ? (
        <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            Ya se compra como{" "}
            <Link href={`/producto?abrir=${actual.id}`} className={enlace}>
              {actual.numero !== null ? `${numeroProducto(actual.numero)} · ` : ""}
              {actual.nombre}
            </Link>
          </span>
          {puedeEscribir && (
            <button type="button" disabled={pending} onClick={() => guardar(null)} className={`rounded text-muted-foreground underline-offset-2 hover:underline disabled:opacity-50 ${anilloFoco}`}>
              Quitar
            </button>
          )}
        </p>
      ) : (
        <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>¿Ya lo compramos con otro nombre?</span>
          <button type="button" onClick={() => setBuscando((v) => !v)} aria-expanded={buscando} className={enlace}>
            {buscando ? "Cancelar" : "Decir con cuál"}
          </button>
        </p>
      )}
      {!actual && buscando && (
        <div className="flex max-w-md flex-col gap-1">
          <input
            type="search"
            autoFocus
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            aria-label="Buscar el producto con que se compra"
            placeholder="Nombre, SKU o N.º de un producto de Compras"
            className={`w-full rounded-md border border-border-control bg-card px-2 py-1 ${anilloFoco}`}
          />
          {consulta.length >= 2 && (
            <ul className="m-0 flex list-none flex-col p-0">
              {resultado?.de !== consulta ? (
                <li className="text-muted-foreground">Buscando…</li>
              ) : resultado.candidatos.length === 0 ? (
                <li className="text-muted-foreground">Ningún producto de Compras coincide.</li>
              ) : (
                resultado.candidatos.map((c) => (
                  <li key={c.id}>
                    <button type="button" disabled={pending} onClick={() => guardar(c)} className={`w-full rounded px-1 py-1 text-left hover:bg-muted disabled:opacity-50 ${anilloFoco}`}>
                      {c.numero !== null ? `${numeroProducto(c.numero)} · ` : ""}
                      {c.nombre}
                    </button>
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
