"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { Pastilla } from "@/components/panel/piezas-panel";
import { CrearPlantillaChat } from "@/components/tienda/crear-plantilla-chat";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import {
  cargarPlantillasTienda,
  enviarPlantillaMetaTienda,
  type ResumenPlantillasTienda,
} from "../plantillas-actions";

type FiltroEstado = "aprobadas" | "pendientes" | "rechazadas";

export function PlantillasVista({
  tiendas,
  tiendaId,
  puedeEscribir,
}: {
  tiendas: { id: string; nombre: string }[];
  tiendaId: string;
  puedeEscribir: boolean;
}) {
  const { mostrarToast } = useToast();
  const [datos, setDatos] = useState<ResumenPlantillasTienda | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<FiltroEstado>("aprobadas");
  const [busqueda, setBusqueda] = useState("");
  const [crearAbierto, setCrearAbierto] = useState(false);
  const [enviando, empezar] = useTransition();

  const cargar = useCallback(async () => {
    if (!tiendaId) return;
    setError(null);
    const r = await cargarPlantillasTienda(tiendaId).catch(() => ({
      error: "No se pudieron cargar las plantillas.",
    }));
    if ("error" in r) {
      setError(r.error);
      setDatos(null);
    } else {
      setDatos(r);
    }
  }, [tiendaId]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const borradoresYPendientes = [
    ...(datos?.borradores ?? []),
    ...(datos?.estados ?? []).filter((e) => e.estado === "PENDING"),
  ];
  const rechazadas = (datos?.estados ?? []).filter(
    (e) => e.estado === "REJECTED",
  );

  const q = busqueda.trim().toLowerCase();
  const aprobadasFiltradas = (datos?.aprobadas ?? []).filter(
    (p) =>
      !q ||
      p.nombre.toLowerCase().includes(q) ||
      p.cuerpo.toLowerCase().includes(q),
  );
  const pendientesFiltradas = borradoresYPendientes.filter(
    (p) =>
      !q ||
      p.nombre.toLowerCase().includes(q) ||
      p.cuerpo.toLowerCase().includes(q),
  );
  const rechazadasFiltradas = rechazadas.filter(
    (p) =>
      !q ||
      p.nombre.toLowerCase().includes(q) ||
      p.cuerpo.toLowerCase().includes(q),
  );

  function enviarAMeta(p: { id: string | null; nombre: string; idioma: string }) {
    empezar(async () => {
      const r = await enviarPlantillaMetaTienda({
        tiendaId,
        id: p.id,
        nombre: p.nombre,
        idioma: p.idioma,
      }).catch(() => ({ error: "No se pudo enviar a aprobación." }));
      if ("error" in r) return mostrarToast(r.error, "destructive");
      mostrarToast(`Plantilla «${p.nombre}» enviada a aprobación de Meta.`);
      void cargar();
    });
  }

  return (
    <section aria-label="Plantillas de WhatsApp" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Estado" className="flex flex-wrap gap-2">
          {(
            [
              ["aprobadas", "Aprobadas", datos?.aprobadas.length ?? 0],
              ["pendientes", "Borradores / Pendientes", borradoresYPendientes.length],
              ["rechazadas", "Rechazadas", rechazadas.length],
            ] as const
          ).map(([id, texto, n]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filtro === id}
              onClick={() => setFiltro(id)}
              className={`inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm font-medium ${anilloFoco} ${
                filtro === id
                  ? "border-foreground bg-foreground text-background"
                  : "border-border-control bg-card hover:bg-muted"
              }`}
            >
              {texto}
              <span className="tabular-nums">{n}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar plantilla…"
            className="h-9 w-52 max-w-full rounded-md border border-border-control bg-card px-3 text-sm"
          />
          <button
            type="button"
            onClick={() => void cargar()}
            className={`min-h-9 cursor-pointer rounded-md border border-border-control bg-card px-3 text-sm font-medium hover:bg-muted ${anilloFoco}`}
          >
            Actualizar estados
          </button>
          {puedeEscribir && (
            <button
              type="button"
              onClick={() => setCrearAbierto(true)}
              className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md bg-primario px-3 text-sm font-semibold text-white hover:opacity-90 ${anilloFoco}`}
            >
              <span aria-hidden="true">+</span>
              Crear plantilla
            </button>
          )}
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="m-0 rounded-lg border border-border bg-destructive-soft px-4 py-3 text-sm text-destructive"
        >
          {error}
        </p>
      ) : !datos ? (
        <p className="m-0 py-8 text-center text-sm text-muted-foreground">
          Cargando plantillas desde iComfly…
        </p>
      ) : filtro === "aprobadas" ? (
        aprobadasFiltradas.length === 0 ? (
          <p className="m-0 py-8 text-center text-sm text-muted-foreground">
            No hay plantillas aprobadas que coincidan.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {aprobadasFiltradas.map((p) => (
              <article
                key={`${p.nombre}:${p.idioma}`}
                className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="break-all text-sm font-semibold text-foreground">
                    {p.nombre}
                  </span>
                  <Pastilla tono="exito">Aprobada</Pastilla>
                </div>
                <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                  <span>{p.categoria || "UTILITY"}</span>
                  <span>·</span>
                  <span>{p.idioma}</span>
                </div>
                <p className="m-0 whitespace-pre-wrap text-xs text-foreground">
                  {p.cuerpo}
                </p>
              </article>
            ))}
          </div>
        )
      ) : filtro === "pendientes" ? (
        pendientesFiltradas.length === 0 ? (
          <p className="m-0 py-8 text-center text-sm text-muted-foreground">
            No hay borradores ni plantillas pendientes en Meta.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {pendientesFiltradas.map((p, i) => (
              <article
                key={`${p.id ?? p.nombre}-${i}`}
                className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-card p-4"
              >
                <div className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="break-all text-sm font-semibold text-foreground">
                      {p.nombre}
                    </span>
                    <Pastilla tono="aviso">
                      {p.estado === "PENDING" ? "En revisión Meta" : "Borrador"}
                    </Pastilla>
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                    <span>{p.categoria}</span>
                    <span>·</span>
                    <span>{p.idioma}</span>
                  </div>
                  {p.cuerpo && (
                    <p className="m-0 whitespace-pre-wrap text-xs text-foreground">
                      {p.cuerpo}
                    </p>
                  )}
                </div>
                {puedeEscribir && p.estado !== "PENDING" && (
                  <button
                    type="button"
                    disabled={enviando}
                    onClick={() => enviarAMeta(p)}
                    className={`inline-flex min-h-8 cursor-pointer items-center justify-center rounded-md bg-primario px-3 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50 ${anilloFoco}`}
                  >
                    Enviar a aprobación de Meta
                  </button>
                )}
              </article>
            ))}
          </div>
        )
      ) : rechazadasFiltradas.length === 0 ? (
        <p className="m-0 py-8 text-center text-sm text-muted-foreground">
          No hay plantillas rechazadas por Meta.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {rechazadasFiltradas.map((p, i) => (
            <article
              key={`${p.id ?? p.nombre}-${i}`}
              className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="break-all text-sm font-semibold text-foreground">
                  {p.nombre}
                </span>
                <Pastilla tono="peligro">Rechazada</Pastilla>
              </div>
              {p.motivoRechazo && (
                <p className="m-0 rounded-md bg-destructive-soft px-2.5 py-1.5 text-xs text-destructive">
                  Motivo: {p.motivoRechazo}
                </p>
              )}
              {p.cuerpo && (
                <p className="m-0 whitespace-pre-wrap text-xs text-foreground">
                  {p.cuerpo}
                </p>
              )}
            </article>
          ))}
        </div>
      )}

      <CrearPlantillaChat
        tiendas={tiendas}
        tiendaInicial={tiendaId}
        abierto={crearAbierto}
        alCerrar={() => setCrearAbierto(false)}
        alCreada={() => void cargar()}
      />
    </section>
  );
}
