"use client";

import { useEffect, useState, useTransition } from "react";
import { anilloFoco, fieldClass, labelClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { Ventana } from "@/components/ui/ventana";
import {
  iniciarConversacionChat,
  plantillasDeTiendaChat,
} from "@/app/(app)/tienda-pedidos/chat-actions";
import {
  buscarPlantillaPersonalizada,
  esPlantillaPersonalizada,
  rellenarPlantilla,
} from "@/lib/tienda/chat-tienda";
import type { PlantillaChat } from "@/lib/tienda/chat-tienda-datos";
import { CrearPlantillaChat } from "./crear-plantilla-chat";

const PREFIJO_PAIS: Record<string, string> = {
  PA: "+507",
  CR: "+506",
  MX: "+52",
  CO: "+57",
  HN: "+504",
  GT: "+502",
  SV: "+503",
  NI: "+505",
  EC: "+593",
  VE: "+58",
};

/**
 * Modal para iniciar una conversación nueva de WhatsApp desde cero en iComfly
 * enviando una plantilla aprobada a cualquier número del país.
 */
export function NuevaConversacionChat({
  tiendas,
  tiendaInicial,
  codigoPais,
  alIniciada,
}: {
  tiendas: { id: string; nombre: string }[];
  tiendaInicial?: string | null;
  codigoPais: string;
  alIniciada: () => void;
}) {
  const { mostrarToast } = useToast();
  const [abierto, setAbierto] = useState(false);
  const [tiendaId, setTiendaId] = useState(
    () => tiendaInicial || tiendas[0]?.id || "",
  );
  const [telefono, setTelefono] = useState("");
  const [nombre, setNombre] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [plantillas, setPlantillas] = useState<PlantillaChat[] | null>(null);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [elegida, setElegida] = useState<PlantillaChat | null>(null);
  const [valores, setValores] = useState<string[]>([]);
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null);
  const [crearPlantilla, setCrearPlantilla] = useState(false);
  const [recargarPlantillas, setRecargarPlantillas] = useState(0);
  const [enviando, empezar] = useTransition();

  useEffect(() => {
    if (!abierto || !tiendaId) return;
    let vivo = true;
    plantillasDeTiendaChat(tiendaId)
      .then((r) => {
        if (!vivo) return;
        if ("error" in r) {
          setErrorCarga(r.error);
          setPlantillas([]);
        } else {
          setErrorCarga(null);
          setPlantillas(r.plantillas);
        }
      })
      .catch(() => {
        if (!vivo) return;
        setErrorCarga("No se pudieron cargar las plantillas.");
        setPlantillas([]);
      });
    return () => {
      vivo = false;
    };
  }, [abierto, tiendaId, recargarPlantillas]);

  const prefijo = PREFIJO_PAIS[codigoPais.toUpperCase()] ?? "+";

  function abrir() {
    const inicial = tiendaInicial || tiendas[0]?.id || "";
    setTiendaId(inicial);
    setTelefono("");
    setNombre("");
    setBusqueda("");
    setElegida(null);
    setValores([]);
    setErrorCarga(null);
    setErrorEnvio(null);
    setPlantillas(null);
    setAbierto(true);
  }

  function seleccionarPlantilla(p: PlantillaChat) {
    setElegida(p);
    setErrorEnvio(null);
    const primerNombre = nombre.trim().split(/\s+/)[0] || "";
    setValores(
      p.etiquetas.map((e) =>
        /name|nombre/i.test(e) && primerNombre ? primerNombre : "",
      ),
    );
  }

  function enviar() {
    if (!elegida || enviando) return;
    setErrorEnvio(null);
    empezar(async () => {
      const r = await iniciarConversacionChat({
        tiendaId,
        telefono,
        nombre: nombre.trim() || undefined,
        plantilla: {
          nombre: elegida.nombre,
          idioma: elegida.idioma,
          valores,
        },
      }).catch(() => ({ error: "No se pudo iniciar la conversación." }));
      if ("error" in r) {
        setErrorEnvio(r.error);
        return;
      }
      mostrarToast("Conversación iniciada por WhatsApp en iComfly.");
      setAbierto(false);
      alIniciada();
    });
  }

  const personalizada = buscarPlantillaPersonalizada(plantillas ?? []);
  const filtradas = (plantillas ?? []).filter((p) => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return true;
    return (
      p.nombre.toLowerCase().includes(q) || p.cuerpo.toLowerCase().includes(q)
    );
  });

  if (!tiendas.length) return null;

  return (
    <>
      <button
        type="button"
        onClick={abrir}
        className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md bg-success px-3 text-sm font-medium text-white hover:opacity-90 ${anilloFoco}`}
      >
        <span aria-hidden="true">+</span>
        Nueva conversación
      </button>

      {abierto && (
        <Ventana
          abierto
          alCerrar={enviando ? () => undefined : () => setAbierto(false)}
          titulo="Nueva conversación por WhatsApp"
          ancho="md"
        >
          <form
            className="flex flex-col gap-4 p-5"
            onSubmit={(e) => {
              e.preventDefault();
              enviar();
            }}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1">
                <span className={labelClass}>Tienda</span>
                <select
                  value={tiendaId}
                  disabled={enviando}
                  onChange={(e) => {
                    setTiendaId(e.target.value);
                    setElegida(null);
                    setValores([]);
                    setPlantillas(null);
                    setErrorCarga(null);
                  }}
                  className={fieldClass}
                >
                  {tiendas.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.nombre}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className={labelClass}>Número de WhatsApp</span>
                <div className="flex items-center overflow-hidden rounded-lg border border-border-control bg-card">
                  <span className="border-r border-border bg-muted/40 px-2.5 py-2 text-sm font-medium text-muted-foreground tabular-nums">
                    {prefijo}
                  </span>
                  <input
                    type="tel"
                    required
                    disabled={enviando}
                    value={telefono}
                    onChange={(e) => setTelefono(e.target.value)}
                    placeholder={codigoPais === "CR" ? "8123 4567" : "6123 4567"}
                    data-enfocar
                    className={`min-w-0 flex-1 bg-transparent px-2.5 py-2 text-sm text-foreground focus:outline-none ${anilloFoco}`}
                  />
                </div>
              </label>
            </div>

            <label className="flex flex-col gap-1">
              <span className={labelClass}>Nombre del cliente (opcional)</span>
              <input
                type="text"
                disabled={enviando}
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Ej: María Gómez"
                className={fieldClass}
              />
            </label>

            {!elegida ? (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className={labelClass}>Plantilla aprobada (iComfly)</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="search"
                      value={busqueda}
                      onChange={(e) => setBusqueda(e.target.value)}
                      placeholder="Buscar plantilla…"
                      className="h-8 w-44 max-w-full rounded-lg border border-border-control bg-card px-2.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setCrearPlantilla(true)}
                      className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-xs font-medium text-primario hover:bg-muted ${anilloFoco}`}
                    >
                      + Crear plantilla
                    </button>
                  </div>
                </div>
                {errorCarga ? (
                  <p role="alert" className="m-0 rounded-lg bg-destructive-soft px-3 py-2 text-xs text-destructive">
                    {errorCarga}
                  </p>
                ) : plantillas === null ? (
                  <p className="m-0 py-4 text-center text-xs text-muted-foreground">
                    Cargando plantillas de iComfly…
                  </p>
                ) : filtradas.length === 0 ? (
                  <p className="m-0 py-4 text-center text-xs text-muted-foreground">
                    No hay plantillas aprobadas que coincidan.
                  </p>
                ) : (
                  <ul className="m-0 flex max-h-56 list-none flex-col gap-1.5 overflow-y-auto p-0">
                    {personalizada && !busqueda.trim() && (
                      <li>
                        <button
                          type="button"
                          onClick={() => seleccionarPlantilla(personalizada)}
                          className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-primario/30 bg-primario-suave px-3 py-2.5 text-left text-xs font-semibold text-primario hover:opacity-90 ${anilloFoco}`}
                        >
                          <span>Mensaje personalizado</span>
                          <span aria-hidden="true" className="text-sm">»</span>
                        </button>
                      </li>
                    )}
                    {filtradas.map((p) => (
                      <li key={`${p.nombre}:${p.idioma}`}>
                        <button
                          type="button"
                          onClick={() => seleccionarPlantilla(p)}
                          className={`flex w-full cursor-pointer flex-col gap-0.5 rounded-lg border border-border bg-card px-3 py-2 text-left hover:bg-muted ${anilloFoco}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-foreground">
                              {p.nombre}
                            </span>
                            <span className="text-[11px] text-muted-foreground">
                              {p.categoria || p.idioma}
                            </span>
                          </div>
                          <span className="line-clamp-2 text-xs text-muted-foreground">
                            {p.cuerpo}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-3 rounded-xl border border-border bg-muted/25 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    {elegida.nombre}
                  </span>
                  <button
                    type="button"
                    disabled={enviando}
                    onClick={() => setElegida(null)}
                    className={`cursor-pointer text-xs font-medium text-primario hover:underline ${anilloFoco}`}
                  >
                    Cambiar plantilla
                  </button>
                </div>

                {elegida.variables.length > 0 && (
                  <div className="flex flex-col gap-2">
                    {elegida.etiquetas.map((et, i) => (
                      <label key={i} className="flex flex-col gap-1">
                        <span className="text-xs font-medium text-muted-foreground">
                          {esPlantillaPersonalizada(elegida)
                            ? `Mensaje personalizado ({{${i + 1}}})`
                            : `Variable ${i + 1} (${et})`}
                        </span>
                        {esPlantillaPersonalizada(elegida) ? (
                          <textarea
                            rows={3}
                            maxLength={900}
                            required
                            disabled={enviando}
                            value={valores[i] ?? ""}
                            onChange={(e) =>
                              setValores((v) =>
                                v.map((x, j) => (j === i ? e.target.value : x)),
                              )
                            }
                            placeholder="Escribe aquí el mensaje completo para el cliente…"
                            className={`${fieldClass} resize-y`}
                          />
                        ) : (
                          <input
                            type="text"
                            required
                            disabled={enviando}
                            value={valores[i] ?? ""}
                            onChange={(e) =>
                              setValores((v) =>
                                v.map((x, j) => (j === i ? e.target.value : x)),
                              )
                            }
                            className={fieldClass}
                          />
                        )}
                      </label>
                    ))}
                  </div>
                )}

                <div className="rounded-lg border border-border bg-card p-3">
                  <span className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    Vista previa
                  </span>
                  <p className="m-0 whitespace-pre-wrap text-sm text-foreground">
                    {rellenarPlantilla(elegida.cuerpo, valores)}
                  </p>
                </div>
              </div>
            )}

            {errorEnvio && (
              <p
                role="alert"
                className="m-0 rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive"
              >
                {errorEnvio}
              </p>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={enviando}
                onClick={() => setAbierto(false)}
                className={`inline-flex min-h-10 cursor-pointer items-center rounded-lg border border-border bg-card px-4 text-sm font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={
                  !elegida ||
                  !telefono.trim() ||
                  valores.some((v) => !v.trim()) ||
                  enviando
                }
                className={`inline-flex min-h-10 cursor-pointer items-center rounded-lg bg-success px-4 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50 ${anilloFoco}`}
              >
                {enviando ? "Enviando…" : "Enviar e iniciar chat"}
              </button>
            </div>
          </form>
        </Ventana>
      )}
      <CrearPlantillaChat
        tiendas={tiendas}
        tiendaInicial={tiendaId}
        abierto={crearPlantilla}
        alCerrar={() => setCrearPlantilla(false)}
        alCreada={(idT) => {
          setTiendaId(idT);
          setRecargarPlantillas((n) => n + 1);
        }}
      />
    </>
  );
}
