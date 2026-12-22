"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { anilloFoco } from "@/components/ui/field";
import { Ventana } from "@/components/ui/ventana";
import type { FilaRevisada } from "@/lib/compras/desde-filtro";
import { pasarFiltroACompras, revisarPaseACompras } from "./pasar-a-compras-actions";

const claseBoton = `rounded-md border px-4 py-2 text-sm font-medium disabled:pointer-events-none disabled:opacity-50 ${anilloFoco}`;

interface Resultado {
  id: string;
  nombre: string;
  codigo?: string | null;
  aviso?: string;
  error?: string;
}

/**
 * «Pasar a Compras» de varios productos (22 dic 2026). Primero revisa y dice cuántas compras se crean y cuáles no pasan y por
 * qué; al aceptar las crea **una por una** (se ve por dónde va) y al final deja lo que salió de cada una.
 */
export function PasarAComprasLote({ ids, codigoPais, alCerrar }: { ids: string[]; codigoPais: string; alCerrar: (paso: boolean) => void }) {
  const [revision, setRevision] = useState<FilaRevisada[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resultados, setResultados] = useState<Resultado[]>([]);
  const [etapa, setEtapa] = useState<"revisar" | "creando" | "listo">("revisar");

  useEffect(() => {
    let vigente = true;
    revisarPaseACompras(ids)
      .then((r) => {
        if (!vigente) return;
        if ("error" in r) setError(r.error);
        else setRevision(r.filas);
      })
      .catch(() => vigente && setError("No se pudieron revisar los productos. Inténtalo de nuevo."));
    return () => {
      vigente = false;
    };
  }, [ids]);

  const pasan = (revision ?? []).filter((f) => !f.motivo);
  const noPasan = (revision ?? []).filter((f) => f.motivo);
  const activar = pasan.filter((f) => f.activar);
  const creadas = resultados.filter((r) => !r.error);
  const fallidas = resultados.filter((r) => r.error);
  const compras = (n: number) => `${n} ${n === 1 ? "compra" : "compras"}`;

  async function crear() {
    setEtapa("creando");
    for (const f of pasan) {
      const r = await pasarFiltroACompras(f.id, f.activar).catch(() => ({ error: "Se cortó la conexión: mira en Compras si se creó antes de repetirlo." }));
      setResultados((l) => [...l, { id: f.id, nombre: f.nombre, ...r }]);
    }
    setEtapa("listo");
  }

  const cerrar = () => {
    if (etapa !== "creando") alCerrar(creadas.length > 0);
  };

  return (
    <Ventana abierto alCerrar={cerrar} titulo="Pasar a Compras" ancho="md">
      <div className="flex flex-col gap-4 p-5 text-sm">
        {error && (
          <p role="alert" className="m-0 text-destructive">
            {error}
          </p>
        )}
        {!error && !revision && <p className="m-0 text-muted-foreground">Revisando los productos…</p>}

        {revision && etapa === "revisar" && (
          <>
            <p className="m-0">
              {pasan.length ? (
                <>
                  Se {pasan.length === 1 ? "crea" : "crean"} <strong className="font-semibold">{compras(pasan.length)}</strong> en «01 - Cotizar», con la cantidad, la vía de envío y el precio de cada producto.
                </>
              ) : (
                "Ninguno de los seleccionados puede pasar a Compras todavía."
              )}
            </p>
            {activar.length > 0 && <Lista titulo={`En Test: ${activar.length === 1 ? "pasa" : "pasan"} a Activo al comprarlos (${activar.length})`} filas={activar.map((f) => ({ id: f.id, nombre: f.nombre }))} />}
            {noPasan.length > 0 && <Lista titulo={`No pasan (${noPasan.length})`} filas={noPasan.map((f) => ({ id: f.id, nombre: f.nombre, detalle: f.motivo }))} />}
          </>
        )}

        {etapa === "creando" && (
          <p role="status" className="m-0 tabular-nums">
            Creando la compra {Math.min(resultados.length + 1, pasan.length)} de {pasan.length}… No cierres esta página.
          </p>
        )}

        {etapa === "listo" && (
          <>
            <p role="status" className="m-0">
              {creadas.length ? `Se ${creadas.length === 1 ? "creó" : "crearon"} ${compras(creadas.length)} en «01 - Cotizar».` : "No se creó ninguna compra."}
            </p>
            {creadas.length > 0 && <Lista titulo="Creadas" filas={creadas.map((r) => ({ id: r.id, nombre: r.nombre, detalle: [r.codigo, r.aviso].filter(Boolean).join(" · ") }))} />}
            {fallidas.length > 0 && <Lista titulo={`No se crearon (${fallidas.length})`} filas={fallidas.map((r) => ({ id: r.id, nombre: r.nombre, detalle: r.error }))} />}
          </>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          {etapa === "listo" && creadas.length > 0 && (
            <Link href={`/compras/lista?ver=${encodeURIComponent(codigoPais)}&etapa=cotizar`} className={`${claseBoton} border-border bg-card hover:bg-accent`}>
              Ver en Compras
            </Link>
          )}
          <button type="button" data-enfocar disabled={etapa === "creando"} onClick={cerrar} className={`${claseBoton} border-border bg-card hover:bg-accent`}>
            {etapa === "listo" || (revision && !pasan.length) ? "Cerrar" : "Cancelar"}
          </button>
          {etapa !== "listo" && pasan.length > 0 && (
            <button type="button" disabled={etapa === "creando"} onClick={() => void crear()} className={`${claseBoton} border-foreground bg-foreground text-background hover:bg-foreground/90`}>
              {etapa === "creando" ? "Creando…" : `Crear ${compras(pasan.length)}`}
            </button>
          )}
        </div>
      </div>
    </Ventana>
  );
}

function Lista({ titulo, filas }: { titulo: string; filas: { id: string; nombre: string; detalle?: string | null }[] }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="m-0 text-xs font-medium text-muted-foreground">{titulo}</h3>
      <ul className="m-0 flex max-h-52 list-none flex-col divide-y divide-border overflow-y-auto rounded-lg border border-border p-0">
        {filas.map((f) => (
          <li key={f.id} className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-1.5">
            <span className="min-w-0 break-words">{f.nombre}</span>
            {f.detalle && <span className="text-xs text-muted-foreground">{f.detalle}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
