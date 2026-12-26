"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useRefrescarLista } from "./refresco-lista";
import { AvisoExtensionVieja } from "@/components/extension/avisos-version";
import { Badge } from "@/components/ui/badge";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { pedirExtension } from "@/lib/dropi-actualizar/extension";
import { versionAnterior } from "@/lib/dropi-actualizar/version";
import { useMomento } from "@/components/ui/fecha-hora";
import { textoDireccionCR } from "@/lib/tienda/direccion-cr";
import { cantonCR, cantonesCR, distritoCR, distritosCR, provinciaCR, provinciaDeCanton, provinciasCR } from "@/lib/tienda/geografia-cr";
import { cambiarDireccionCostaRica } from "@/app/(app)/tienda-pedidos/gestion-actions";
import { cambioDropDeOrden, cambiosDropAbiertos, dejarComoEstaEnDrop, resultadoCambioDrop, type CambioDrop } from "@/app/(app)/tienda-pedidos/direccion-drop-actions";

// Cambio de dirección de Costa Rica (19 dic 2026, pedido de Hernán). La asesora elige provincia, cantón y distrito (la lista de Drop) y escribe la dirección exacta: el sistema la cambia en
// Shopify e iComfly y la deja PENDIENTE en Drop. «Actualizar en Drop» la pasa con la extensión «Ecomfive · Dropi» (0.12.0) desde la pestaña de Drop, con la sesión de dropshipper de la
// tienda que la persona abrió ahí, como «Aplicar en Dropi» de Gestión de IDs: busca el pedido por su número, abre «Editar», cambia los campos, guarda y revisa lo que quedó.

export const VERSION_EXTENSION_DROP_DIRECCION = "0.12.1";

type RespuestaDrop = { ok?: boolean; error?: string; sesion?: "falta" | "otra"; conflicto?: boolean };

/**
 * Pasa un cambio a Drop con la extensión y anota lo que pasó. `sesion`: Drop no tiene la cuenta de dropshipper abierta (no tiene caso seguir con los demás). El freno: si en Drop hay
 * algo que no viene del sistema (ni lo de antes ni lo nuevo), la extensión no lo toca y vuelve `conflicto`; `forzar` («Pasar de todas formas») lo pasa igual.
 */
async function pasarADrop(c: CambioDrop, forzar = false): Promise<{ ok: true } | { error: string; sesion?: boolean; extension?: boolean }> {
  const hola = await pedirExtension<{ version: string }>({ tipo: "hola" }, 2500).catch(() => null);
  if (!hola) return { error: "Falta la extensión «Ecomfive · Dropi» en este Chrome (o hay que recargar la página).", extension: true };
  if (versionAnterior(hola.version, VERSION_EXTENSION_DROP_DIRECCION)) return { error: `La extensión de este Chrome es la ${hola.version}: «Actualizar en Drop» necesita la ${VERSION_EXTENSION_DROP_DIRECCION}. Ponla al día (abajo) y recarga la página.`, extension: true };
  const r = await pedirExtension<RespuestaDrop>(
    { tipo: "drop-direccion", numero: c.numero, provincia: c.provincia, canton: c.canton, distrito: c.distrito ?? "", direccion: c.direccion, tienda: c.tienda ?? "", antes: c.antes, forzar },
    150_000,
  ).catch((e: Error) => ({ error: e.message }) as RespuestaDrop);
  if (r?.sesion) return { error: r.error ?? "Abre la sesión de dropshipper en Drop.", sesion: true };
  const resultado = r?.ok ? ({ ok: true } as const) : { error: r?.error ?? "Drop no respondió.", conflicto: r?.conflicto === true };
  const g = await resultadoCambioDrop(c.id, resultado);
  if ("error" in g) return { error: `${"error" in resultado ? resultado.error : "Pasó a Drop"}, pero no se pudo anotar: ${g.error}` };
  return resultado;
}

function EstadoCambio({ c }: { c: CambioDrop }) {
  const momento = useMomento();
  if (c.estado === "aplicado") return <Badge tone="success">Pasada a Drop{c.aplicadoEn ? ` · ${momento(c.aplicadoEn)}` : ""}</Badge>;
  if (c.estado === "error") return <Badge tone="destructive">{c.conflicto ? "Alguien la cambió en Drop" : "Falló en Drop"}</Badge>;
  return <Badge tone="warning">Pendiente en Drop</Badge>;
}

/** «Dejar como está en Drop»: cierra un cambio con error que no se va a pasar (vale lo que tiene Drop, o Drop ya no deja editarlo), para que no quede como error para siempre. */
function BotonDejar({ c, alTerminar }: { c: CambioDrop; alTerminar: () => void }) {
  const { mostrarToast } = useToast();
  const [seguro, setSeguro] = useState(false);
  const [pendiente, empezar] = useTransition();
  if (!seguro)
    return (
      <button type="button" onClick={() => setSeguro(true)} className={`min-h-8 rounded-md border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted ${anilloFoco}`}>
        Dejar como está en Drop
      </button>
    );
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span>¿Cerrar este cambio sin pasarlo? Drop se queda con su dirección.</span>
      <button
        type="button"
        disabled={pendiente}
        onClick={() =>
          empezar(async () => {
            const r = await dejarComoEstaEnDrop(c.id).catch(() => ({ error: "No se pudo cerrar." }));
            if ("error" in r) mostrarToast(r.error, "destructive");
            else mostrarToast("Listo: se dejó la dirección que tiene Drop.");
            alTerminar();
          })
        }
        className={`min-h-8 rounded-md bg-primario px-3 text-xs font-semibold text-white disabled:opacity-50 ${anilloFoco}`}
      >
        {pendiente ? "Cerrando…" : "Sí, cerrarlo"}
      </button>
      <button type="button" onClick={() => setSeguro(false)} className={`min-h-8 rounded-md border border-border bg-card px-3 text-xs ${anilloFoco}`}>
        No
      </button>
    </span>
  );
}

/** El botón que pasa uno o varios cambios a Drop, con el error de cada uno a la vista. */
function BotonDrop({ cambios, alTerminar, texto, forzar = false }: { cambios: CambioDrop[]; alTerminar: () => void; texto: string; forzar?: boolean }) {
  const { mostrarToast } = useToast();
  const [corriendo, setCorriendo] = useState(false);
  const [avance, setAvance] = useState<string | null>(null);
  const [falla, setFalla] = useState<{ texto: string; sesion?: boolean; extension?: boolean } | null>(null);
  async function correr() {
    setCorriendo(true);
    setFalla(null);
    let bien = 0;
    let mal = 0;
    try {
      for (const [i, c] of cambios.entries()) {
        setAvance(`Pasando ${c.numero} a Drop (${i + 1} de ${cambios.length})…`);
        const r = await pasarADrop(c, forzar);
        if ("ok" in r) {
          bien++;
          continue;
        }
        if (r.sesion || r.extension) {
          setFalla({ texto: r.error, sesion: r.sesion, extension: r.extension });
          break;
        }
        mal++;
      }
    } finally {
      setCorriendo(false);
      setAvance(null);
    }
    if (bien) mostrarToast(`${bien === 1 ? "1 dirección pasada" : `${bien} direcciones pasadas`} a Drop.`);
    if (mal) mostrarToast(`${mal === 1 ? "1 cambio no se pudo" : `${mal} cambios no se pudieron`} pasar a Drop: mira el error y reintenta.`, "destructive");
    alTerminar();
  }
  return (
    <div className="flex flex-col items-start gap-1.5">
      <button
        type="button"
        onClick={correr}
        disabled={corriendo || !cambios.length}
        aria-busy={corriendo}
        className={`min-h-8 rounded-md px-3 text-xs font-semibold disabled:opacity-50 ${forzar ? "border border-destructive/40 bg-card text-destructive hover:bg-destructive-soft" : "bg-primario text-white"} ${anilloFoco}`}
      >
        {corriendo ? "Pasando a Drop…" : texto}
      </button>
      {avance && (
        <p role="status" className="m-0 text-xs text-muted-foreground">
          {avance} No cierres esta página: la pestaña de Drop se usa sola.
        </p>
      )}
      {falla && (
        <div role="alert" className="flex flex-col gap-1.5 rounded-md border border-destructive/30 bg-destructive-soft px-2.5 py-1.5 text-xs text-destructive">
          <span>{falla.texto}</span>
          {falla.sesion && (
            <button
              type="button"
              onClick={() => void pedirExtension({ tipo: "mostrar", pais: "drop" }).catch(() => null)}
              className={`self-start rounded-md border border-border bg-card px-2.5 py-1 font-medium text-foreground hover:bg-muted ${anilloFoco}`}
            >
              Abrir la pestaña de Drop
            </button>
          )}
        </div>
      )}
      {falla?.extension && <AvisoExtensionVieja minima={VERSION_EXTENSION_DROP_DIRECCION} />}
    </div>
  );
}

/**
 * La dirección en la ficha de un pedido de Costa Rica: el estado del cambio en Drop (pendiente, con error o pasado) con «Actualizar en Drop», y «Editar dirección» con provincia, cantón y
 * distrito de la lista de Drop. `distrito`: el que iComfly tiene del pedido (Shopify no lo trae).
 */
export function DireccionCostaRica({
  ordenId,
  provincia,
  canton,
  distrito,
  direccion,
  puedeEditar,
}: {
  ordenId: string;
  provincia: string | null;
  canton: string | null;
  distrito: string | null;
  direccion: string | null;
  puedeEditar: boolean;
}) {
  const refrescarLista = useRefrescarLista();
  const { mostrarToast } = useToast();
  const [cambio, setCambio] = useState<CambioDrop | null>(null);
  const [puedePasar, setPuedePasar] = useState(false);
  const [abierto, setAbierto] = useState(false);
  const inicial = useMemo(() => {
    const p = provinciaCR(provincia) ?? provinciaDeCanton(canton);
    const c = cantonCR(p, canton);
    return { provincia: p ?? "", canton: c ?? "", distrito: distritoCR(p, c, distrito) ?? "", direccion: direccion ?? "" };
  }, [provincia, canton, distrito, direccion]);
  const [f, setF] = useState(inicial);
  const [error, setError] = useState<string | null>(null);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [pendiente, start] = useTransition();

  const cargar = useCallback(async () => {
    const r = await cambioDropDeOrden(ordenId);
    if ("error" in r) return;
    setCambio(r.cambio);
    setPuedePasar(r.puedeEscribir);
  }, [ordenId]);
  const montado = useRef(false);
  useEffect(() => {
    if (montado.current) return;
    montado.current = true;
    void Promise.resolve().then(cargar);
  }, [cargar]);

  function guardar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setAvisos([]);
    start(async () => {
      const r = await cambiarDireccionCostaRica(ordenId, f);
      if ("error" in r) {
        setError(r.error);
        mostrarToast(r.error, "destructive");
        return;
      }
      mostrarToast(r.texto);
      setAvisos(r.avisos);
      setAbierto(false);
      await cargar();
      refrescarLista();
    });
  }

  const abiertoEnDrop = cambio && (cambio.estado === "pendiente" || cambio.estado === "error");
  return (
    <div className="flex w-full flex-col gap-2">
      {cambio && (
        <div className={`flex flex-col gap-1.5 rounded-lg border p-2.5 text-xs ${abiertoEnDrop ? "border-warning/40 bg-warning-soft" : "border-border bg-card"}`}>
          <div className="flex flex-wrap items-center gap-2">
            <EstadoCambio c={cambio} />
            <span className="text-muted-foreground">
              {textoDireccionCR(cambio)}
              {cambio.creadoPor ? ` · cambiada por ${cambio.creadoPor}` : ""}
            </span>
          </div>
          {cambio.estado === "error" && cambio.ultimoError && (
            <p role="alert" className="m-0 text-destructive">
              {cambio.ultimoError}
            </p>
          )}
          {abiertoEnDrop && puedePasar && (
            <div className="flex flex-wrap items-start gap-2">
              <BotonDrop cambios={[cambio]} texto={cambio.estado === "error" ? "Reintentar en Drop" : "Actualizar en Drop"} alTerminar={() => void cargar().then(() => refrescarLista())} />
              {cambio.conflicto && <BotonDrop cambios={[cambio]} forzar texto="Pasar de todas formas" alTerminar={() => void cargar().then(() => refrescarLista())} />}
              {cambio.estado === "error" && <BotonDejar c={cambio} alTerminar={() => void cargar().then(() => refrescarLista())} />}
            </div>
          )}
          {cambio.conflicto && cambio.estado === "error" && (
            <p className="m-0 text-muted-foreground">Revisa cuál vale. Si vale la de Drop, «Dejar como está en Drop» cierra el aviso; si vale la del sistema, «Pasar de todas formas» la pone en Drop.</p>
          )}
        </div>
      )}
      {avisos.map((a) => (
        <p key={a} role="alert" className="m-0 rounded-md border border-destructive/30 bg-destructive-soft px-2.5 py-1.5 text-xs text-destructive">
          {a}
        </p>
      ))}
      {puedeEditar && !abierto && (
        <div className="flex">
          <button
            type="button"
            onClick={() => {
              setF(inicial);
              setError(null);
              setAbierto(true);
            }}
            className={`flex min-h-8 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-xs font-medium hover:bg-muted ${anilloFoco}`}
          >
            Editar dirección
          </button>
        </div>
      )}
      {puedeEditar && abierto && (
        <form onSubmit={guardar} className="flex w-full flex-col gap-2 rounded-lg border border-primario/30 bg-primario-suave p-3">
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-xs font-medium">
              Provincia
              <select value={f.provincia} onChange={(e) => setF({ ...f, provincia: e.target.value, canton: "", distrito: "" })} required className={fieldClassSm}>
                <option value="">Elige…</option>
                {provinciasCR().map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              Cantón
              <select value={f.canton} onChange={(e) => setF({ ...f, canton: e.target.value, distrito: "" })} required disabled={!f.provincia} className={fieldClassSm}>
                <option value="">Elige…</option>
                {cantonesCR(f.provincia).map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              Distrito
              <select value={f.distrito} onChange={(e) => setF({ ...f, distrito: e.target.value })} required disabled={!f.canton} className={fieldClassSm}>
                <option value="">Elige…</option>
                {distritosCR(f.provincia, f.canton).map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="flex flex-col gap-1 text-xs font-medium">
            Dirección exacta
            <textarea value={f.direccion} onChange={(e) => setF({ ...f, direccion: e.target.value })} required minLength={5} maxLength={255} rows={2} className={`${fieldClassSm} h-auto py-1.5`} placeholder="Señas: de tal lugar, tantos metros a…, casa de color…" />
          </label>
          <p className="m-0 text-xs text-muted-foreground">Se cambia en Shopify e iComfly al guardar. En Drop queda pendiente hasta pulsar «Actualizar en Drop» (con la cuenta de dropshipper abierta en Drop).</p>
          {error && (
            <p role="alert" className="m-0 rounded-md border border-destructive/30 bg-destructive-soft px-2.5 py-1.5 text-xs text-destructive">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button type="submit" disabled={pendiente} aria-busy={pendiente} className={`rounded-md bg-primario px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50 ${anilloFoco}`}>
              {pendiente ? "Guardando…" : "Guardar en Shopify e iComfly"}
            </button>
            <button type="button" disabled={pendiente} onClick={() => setAbierto(false)} className={`rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium hover:bg-muted ${anilloFoco}`}>
              Cancelar
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

/** Logística de Costa Rica: los cambios de dirección que faltan pasar a Drop, con «Actualizar en Drop» (todos) y el error de cada uno para reintentarlo. */
export function CambiosPendientesDrop({ tiendaId }: { tiendaId: string | null }) {
  const momento = useMomento();
  const router = useRouter();
  const [datos, setDatos] = useState<{ abiertos: CambioDrop[]; recientes: CambioDrop[]; puedeEscribir: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cargar = useCallback(async () => {
    const r = await cambiosDropAbiertos(tiendaId);
    if ("error" in r) setError(r.error);
    else {
      setError(null);
      setDatos(r);
    }
  }, [tiendaId]);
  useEffect(() => {
    void Promise.resolve().then(cargar);
  }, [cargar]);
  if (error) return <p className="m-0 rounded-md border border-destructive/30 bg-destructive-soft px-2.5 py-1.5 text-xs text-destructive">{error}</p>;
  if (!datos || (!datos.abiertos.length && !datos.recientes.length)) return null;
  const terminar = () => void cargar().then(() => router.refresh());
  // El botón de arriba pasa solo los pendientes: los que fallaron se revisan y se reintentan uno por uno (uno frenado o fallido no se vuelve a mandar de golpe).
  const pendientes = datos.abiertos.filter((c) => c.estado === "pendiente");
  const fallidos = datos.abiertos.length - pendientes.length;
  return (
    <section aria-labelledby="t-cambios-drop" className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="t-cambios-drop" className="m-0 text-sm font-semibold">
          Direcciones por pasar a Drop
        </h2>
        {pendientes.length > 0 && <Badge tone="warning">{pendientes.length === 1 ? "1 pendiente" : `${pendientes.length} pendientes`}</Badge>}
        {fallidos > 0 && <Badge tone="destructive">{fallidos === 1 ? "1 por revisar" : `${fallidos} por revisar`}</Badge>}
        <div className="ms-auto">{datos.puedeEscribir && pendientes.length > 0 && <BotonDrop cambios={pendientes} texto={pendientes.length === 1 ? "Actualizar en Drop" : `Actualizar ${pendientes.length} en Drop`} alTerminar={terminar} />}</div>
      </div>
      <p className="m-0 text-xs text-muted-foreground">
        Ya están cambiadas en Shopify e iComfly. Drop solo se cambia desde su pestaña: abre Drop con la cuenta de dropshipper de la tienda y pulsa «Actualizar en Drop». Drop solo deja cambiar la dirección
        mientras el pedido no lo registra la paquetera.
      </p>
      <ul className="m-0 flex list-none flex-col divide-y divide-border p-0 text-xs">
        {[...datos.abiertos, ...datos.recientes].map((c) => (
          <li key={c.id} className="flex flex-col gap-1 py-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <a href={`/tienda-pedidos/${c.ordenId}`} className="font-semibold text-primario hover:underline">
                {c.numero}
              </a>
              <EstadoCambio c={c} />
              <span className="text-muted-foreground">{textoDireccionCR(c)}</span>
              <span className="text-muted-foreground">
                · {c.creadoPor ?? "—"} · {momento(c.creadoEn)}
              </span>
              {c.estado === "error" && datos.puedeEscribir && (
                <span className="ms-auto flex flex-wrap gap-2">
                  <BotonDrop cambios={[c]} texto="Reintentar" alTerminar={terminar} />
                  {c.conflicto && <BotonDrop cambios={[c]} forzar texto="Pasar de todas formas" alTerminar={terminar} />}
                  <BotonDejar c={c} alTerminar={terminar} />
                </span>
              )}
            </div>
            {c.estado === "error" && c.ultimoError && (
              <p role="alert" className="m-0 text-destructive">
                {c.ultimoError}
                {c.intentos > 1 ? ` (${c.intentos} intentos)` : ""}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
