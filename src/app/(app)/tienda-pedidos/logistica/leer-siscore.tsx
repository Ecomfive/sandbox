"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { InstalarExtension } from "@/components/extension/instalar-extension";
import { BarraAvance } from "@/components/ui/barra-avance";
import { Button } from "@/components/ui/button";
import { ProgresoEstimado } from "@/components/ui/progreso-estimado";
import { pedirExtension, type AvanceLector, type SesionDropi } from "@/lib/dropi-actualizar/extension";
import type { ResultadoGuiasSolas } from "@/lib/tienda/guias-solas";
import { segundosRestantes, textoDeTiempo, VERSION_INFORME_POR_VENTANAS } from "@/lib/tienda/lecturas-siscore";
import { avanceLecturaSiscore, cargarGuiasNuevasSiscore, empezarLecturaSiscore, fallarLecturaSiscore, lecturasSiscoreEnCurso, ponerAlDiaLogistica, procesarLecturaSiscore, type LecturaEnCurso } from "./siscore-actions";
import { AvisoExtensionVieja } from "@/components/extension/avisos-version";

/** La versión de «Ecomfive · Dropi» que trae el lector de SISCORE. */
export const VERSION_EXTENSION_SISCORE = "0.8.0";
/** Desde la 0.8.3 se saltan las guías ya cerradas (Oferfy: de ~2.500 a ~170 rastreos). Con una anterior lee igual, pero todas: se avisa (19 nov 2026). */
export const VERSION_SISCORE_RAPIDA = "0.8.3";
const avisoLenta = (version: string) =>
  `La extensión de este Chrome es la ${version}: lee todas las guías otra vez y tarda mucho. Recárgala en chrome://extensions (debe decir ${VERSION_SISCORE_RAPIDA} o más) y vuelve a cargar esta página: así salta las guías ya cerradas.`;
/** Cada cuánto se vuelve a leer sola al abrir Logística (por navegador y por tienda). */
const CADA_MS = 15 * 60_000;
const CLAVE_AUTO = "siscore-lectura-auto";

const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const anterior = (tiene: string, pide: string) => {
  const a = tiene.split(".").map(Number);
  const b = pide.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  return false;
};
const pct = (hechos: number, total: number) => (total > 0 ? Math.min(99, Math.floor((hechos / total) * 100)) : 0);
const textoAvance = (tienda: string, hechos: number, total: number) =>
  total > 0 ? `Servientrega de ${tienda}: ${pct(hechos, total)} % (${hechos} de ${total} guías)` : `Servientrega de ${tienda}: leyendo el informe de guías…`;

/**
 * «Actualizar Servientrega» (12 nov 2026): con la extensión «Ecomfive · Dropi» (0.8.0) usa la pestaña de SISCORE abierta en este Chrome (la abre si falta y
 * espera a que la persona entre con la cuenta de la tienda), lee el informe de guías y el rastreo de cada una, y lo guarda. **Solo lectura de SISCORE.**
 * Desde el 14 nov 2026 va **por tienda**: lee la tienda elegida en Logística (si la cuenta abierta en SISCORE es de otra, avisa con cuál entrar), muestra
 * el porcentaje (guías con su rastreo leídas de cuántas) y también el de las lecturas de otras tiendas o de otras personas. Se lee sola al abrir Logística
 * si la última lectura de esa tienda en este navegador tiene más de 15 minutos (si la extensión y la sesión de esa tienda están). Solo para quien puede
 * modificar Logística.
 */
export function LeerSiscore({
  ultima,
  tiendaId,
  tiendaNombre,
  iniciar = false,
  automatico = true,
  ocultarGuia = false,
  destacado = false,
}: {
  ultima: string | null;
  tiendaId: string | null;
  tiendaNombre: string | null;
  /** Desde el panel «Datos» (19 nov 2026): se pulsó «Actualizar», así que lee de una vez (abre SISCORE y espera la sesión si falta). */
  iniciar?: boolean;
  /** Si debe intentar leer solo al abrir la pantalla (en Logística sí; en Pedidos solo cuando lo pulsan). */
  automatico?: boolean;
  /** Oculta el desplegable inferior de instalar extensión (cuando el contenedor ya ofrece su propia guía desplegable). */
  ocultarGuia?: boolean;
  /** El botón en morado (Pedidos de tienda: se pulsa mañana, tarde y noche). */
  destacado?: boolean;
}) {
  const router = useRouter();
  const [estado, setEstado] = useState<{ texto: string; tipo: "info" | "mal" | "bien" } | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  /** Lo que se está haciendo ahora, con su avance (31 dic 2026): una barra con lo hecho y cuánto falta, o la animación de un paso sin total. */
  const [progreso, setProgreso] = useState<{ texto: string; hecho: number; total: number; unidad?: string; estimadoMs?: number } | null>(null);
  const [otras, setOtras] = useState<LecturaEnCurso[]>([]);
  /** La extensión es anterior a la que salta las guías cerradas: lee igual, pero lento (19 nov 2026). */
  const [lenta, setLenta] = useState<string | null>(null);
  const corriendo = useRef(false);
  const propia = useRef<string | null>(null);
  const claveAuto = `${CLAVE_AUTO}:${tiendaId ?? "todas"}`;

  async function leer(sola = false) {
    if (corriendo.current) return;
    corriendo.current = true;
    setLeyendo(true);
    setProgreso(null);
    let id: string | null = null;
    try {
      setEstado({ texto: "Buscando la extensión «Ecomfive · Dropi»…", tipo: "info" });
      const hola = await pedirExtension<{ version: string }>({ tipo: "hola" }, 2500).catch(() => null);
      if (!hola) throw new Error("Falta la extensión «Ecomfive · Dropi» en este Chrome (o hay que recargar la página).");
      if (anterior(hola.version, VERSION_EXTENSION_SISCORE))
        throw new Error(`La extensión es la ${hola.version}: SISCORE necesita la ${VERSION_EXTENSION_SISCORE}. Recárgala en chrome://extensions y vuelve a cargar esta página.`);
      setLenta(anterior(hola.version, VERSION_SISCORE_RAPIDA) ? hola.version : null);
      setEstado({ texto: "Abriendo SISCORE…", tipo: "info" });
      let s = await pedirExtension<SesionDropi>({ tipo: "sesion", pais: "siscore", abrir: !sola }, 45000);
      if (!s.pestana && sola) throw new Error("SISCORE no está abierto en este Chrome: pulsa «Actualizar Servientrega» para abrirlo.");
      if (!s.hay) {
        if (sola) throw new Error("La sesión de SISCORE no está abierta: pulsa «Actualizar Servientrega».");
        await pedirExtension({ tipo: "mostrar", pais: "siscore" }).catch(() => null);
        setEstado({ texto: `Entra a SISCORE con la cuenta de ${tiendaNombre ?? "la tienda"} en la pestaña que abrimos: la lectura sigue sola.`, tipo: "info" });
        for (let i = 0; i < 100 && !s.hay; i++) {
          await esperar(3000);
          s = await pedirExtension<SesionDropi>({ tipo: "sesion", pais: "siscore", abrir: false }, 10000).catch(() => s);
        }
        if (!s.hay) throw new Error("No se inició sesión en SISCORE.");
      }
      // La lectura es de la tienda elegida: si la cuenta abierta en SISCORE es de otra, el servidor no la empieza y dice con qué cuenta entrar.
      const r = await empezarLecturaSiscore(s.tienda, tiendaId, hola.version);
      if ("error" in r) throw new Error(r.error);
      id = r.id;
      propia.current = r.id;
      const nombre = r.tienda ?? s.tienda ?? "la tienda";
      setEstado({ texto: textoAvance(nombre, 0, 0), tipo: "info" });
      setProgreso({ texto: `Servientrega de ${nombre}: leyendo el informe de guías…`, hecho: 0, total: 0, estimadoMs: 45_000 });
      // `saltar`: las guías ya cerradas con su rastreo; la extensión 0.8.3 no las vuelve a rastrear (una anterior lo ignora y rastrea todas).
      await pedirExtension({ tipo: "lanzar", lector: "siscore", subida: r.subida, dias: { pedidos: r.dias, cartera: r.dias }, saltar: r.saltar }, 45000);
      let a: (AvanceLector & { hechos?: number }) | null = null;
      // Sin tope de vueltas (31 dic 2026): una tienda grande (Oferfy) tarda varios minutos y, con esta pestaña tapada, Chrome frena sus temporizadores. Se espera
      // hasta que la lectura termine, hasta 75 minutos, y solo se corta si dejó de avanzar. Cada 6 segundos se guarda el avance.
      const empezo = Date.now();
      let ultimoAvance = 0;
      let inicioRastreo = 0;
      let ultimoHecho = -1;
      let ultimoCambio = Date.now();
      for (;;) {
        await esperar(2000);
        a = await pedirExtension<(AvanceLector & { hechos?: number }) | null>({ tipo: "avance", lector: "siscore" }).catch(() => a);
        const hechos = a?.hechos ?? 0;
        const total = a?.productos ?? 0;
        const ahora = Date.now();
        if (a?.fase === "rastreo" && !inicioRastreo) inicioRastreo = ahora;
        if (hechos !== ultimoHecho) {
          ultimoHecho = hechos;
          ultimoCambio = ahora;
        }
        const falta = inicioRastreo ? segundosRestantes(hechos, total, inicioRastreo, ahora) : null;
        setEstado({ texto: textoAvance(nombre, hechos, total), tipo: "info" });
        setProgreso(
          a?.fase === "rastreo" && total > 0
            ? { texto: `Servientrega de ${nombre}: leyendo el rastreo de cada guía${falta ? ` · faltan ${textoDeTiempo(falta)}` : ""}`, hecho: hechos, total, unidad: "guías" }
            : { texto: `Servientrega de ${nombre}: leyendo el informe de guías…`, hecho: 0, total: 0, estimadoMs: 45_000 },
        );
        if (ahora - ultimoAvance > 6000 || a?.fin) {
          ultimoAvance = ahora;
          await avanceLecturaSiscore(r.id, hechos, total).catch(() => null);
        }
        if (a?.fin) break;
        if (ahora - ultimoCambio > 5 * 60_000) throw new Error("SISCORE dejó de responder: la lectura no avanza hace 5 minutos. Vuelve a pulsar «Actualizar Servientrega».");
        if (ahora - empezo > 75 * 60_000) throw new Error("SISCORE tardó demasiado en responder.");
      }
      if (a.error) throw new Error(a.error);
      setEstado({ texto: `Servientrega de ${nombre}: guardando en el sistema…`, tipo: "info" });
      setProgreso({ texto: `Servientrega de ${nombre}: guardando las guías en el sistema…`, hecho: 0, total: 0, estimadoMs: 40_000 });
      const g = await procesarLecturaSiscore(r.id);
      if ("error" in g) {
        id = null;
        throw new Error(g.error);
      }
      id = null;
      try {
        localStorage.setItem(claveAuto, String(Date.now()));
      } catch {
        /* sin almacenamiento: no pasa nada */
      }
      // Las guías ya están guardadas. Lo que sigue (pedidos al día y guías a Shopify) va de a tandas, con su avance, hasta terminar: una sola pasada dejaba
      // cientos de pedidos «en camino» aunque ya estaban entregados (31 dic 2026).
      let entregadas = 0;
      let devueltas = 0;
      let faltan = 0;
      let avisoEntregas = "";
      for (let pasada = 0; pasada < 15; pasada++) {
        setProgreso(
          pasada === 0
            ? { texto: "Poniendo los pedidos al día (entregados y devueltos)…", hecho: 0, total: 0, estimadoMs: 40_000 }
            : { texto: "Poniendo los pedidos al día (entregados y devueltos)…", hecho: entregadas + devueltas, total: entregadas + devueltas + faltan, unidad: "pedidos" },
        );
        const e = await ponerAlDiaLogistica(pasada === 0).catch((x: unknown) => ({ error: x instanceof Error ? x.message : "No se pudieron poner los pedidos al día." }));
        if ("error" in e) {
          avisoEntregas = e.error;
          break;
        }
        entregadas += e.entregadas;
        devueltas += e.devueltas;
        faltan = e.pendientes;
        if (!faltan) break;
        if (e.entregadas + e.devueltas === 0) {
          avisoEntregas = `Quedan ${faltan} pedidos por actualizar: los toma la próxima carga automática (cada 30 minutos).`;
          break;
        }
      }
      const shopify: ResultadoGuiasSolas = { cargadas: 0, yaTenian: 0, pendientes: 0, quedan: 0, aviso: null, reenviados: 0, porPlantilla: 0 };
      for (let pasada = 0; pasada < 8; pasada++) {
        setProgreso(
          pasada === 0
            ? { texto: "Pasando las guías nuevas a Shopify…", hecho: 0, total: 0, estimadoMs: 40_000 }
            : { texto: "Pasando las guías nuevas a Shopify…", hecho: shopify.cargadas, total: shopify.cargadas + shopify.quedan, unidad: "guías" },
        );
        const sh = await cargarGuiasNuevasSiscore(g.tiendaId).catch((x: unknown) => ({ error: x instanceof Error ? x.message : "No se pudieron cargar las guías en Shopify." }));
        if ("error" in sh) {
          shopify.aviso = sh.error;
          break;
        }
        shopify.cargadas += sh.cargadas;
        shopify.reenviados = (shopify.reenviados ?? 0) + (sh.reenviados ?? 0);
        shopify.porPlantilla = (shopify.porPlantilla ?? 0) + (sh.porPlantilla ?? 0);
        shopify.yaTenian = sh.yaTenian;
        shopify.pendientes = sh.pendientes;
        shopify.quedan = sh.quedan;
        shopify.aviso = sh.aviso;
        if (!sh.quedan || sh.aviso || sh.cargadas === 0) break;
      }
      const saltadas = g.guias - (g.rastreadas ?? g.guias);
      setProgreso(null);
      setEstado({
        texto: `Listo: ${g.guias} guías de ${g.cliente}, ${g.conPedido} unidas a su pedido.${saltadas > 0 ? ` Se rastrearon ${g.rastreadas}; las otras ${saltadas} ya estaban cerradas.` : ""} Pedidos al día: ${entregadas} entregados y ${devueltas} devueltos.${avisoEntregas ? ` ${avisoEntregas}` : ""}${g.rechazadas > 0 ? ` No se guardaron ${g.rechazadas} guías que ya son de pedidos de otra tienda.` : ""}${textoShopify(shopify)}${r.limitado ? ` Con la extensión ${hola.version} solo se leyeron los últimos ${r.dias} días (SISCORE corta el informe en 3000 guías): actualiza la extensión a la ${VERSION_INFORME_POR_VENTANAS} para leer todo.` : ""}${g.cortada ? ` SISCORE cortó el informe en 3000 guías: faltan las más nuevas. Actualiza la extensión a la ${VERSION_INFORME_POR_VENTANAS}.` : ""}`,
        tipo: shopify.aviso || avisoEntregas || g.cortada || r.limitado ? "mal" : "bien",
      });
      router.refresh();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "No se pudo leer SISCORE.";
      if (id) await fallarLecturaSiscore(id, msg).catch(() => null);
      setProgreso(null);
      setEstado({ texto: msg, tipo: "mal" });
    } finally {
      propia.current = null;
      corriendo.current = false;
      setLeyendo(false);
    }
  }

  // Sola al abrir, si en este navegador no se leyó esa tienda en los últimos 30 minutos (sin abrir pestañas ni pedir sesión: si no están, se avisa).
  useEffect(() => {
    if (iniciar) {
      const t = setTimeout(() => void leer(false), 300);
      return () => clearTimeout(t);
    }
    if (!automatico) return;
    let antes = 0;
    try {
      antes = Number(localStorage.getItem(claveAuto) || 0);
    } catch {
      return;
    }
    if (Date.now() - antes < CADA_MS) return;
    const t = setTimeout(() => void leer(true), 1200);
    return () => clearTimeout(t);
    // Solo al abrir (o al cambiar de tienda).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveAuto]);

  // Al abrir: si la extensión es anterior a la que salta las guías cerradas, se avisa antes de leer (la lectura tardaría mucho).
  useEffect(() => {
    let vivo = true;
    pedirExtension<{ version: string }>({ tipo: "hola" }, 2500)
      .then((h) => vivo && h?.version && setLenta(anterior(h.version, VERSION_SISCORE_RAPIDA) ? h.version : null))
      .catch(() => null);
    return () => {
      vivo = false;
    };
  }, []);

  // Las lecturas en curso de otras tiendas o de otras personas, con su porcentaje: se consultan cada 5 segundos mientras haya alguna.
  useEffect(() => {
    let vivo = true;
    let t: ReturnType<typeof setTimeout> | null = null;
    const mirar = async () => {
      const l = await lecturasSiscoreEnCurso().catch(() => [] as LecturaEnCurso[]);
      if (!vivo) return;
      setOtras(l.filter((x) => x.id !== propia.current));
      t = setTimeout(() => void mirar(), l.length ? 5000 : 30000);
    };
    void mirar();
    return () => {
      vivo = false;
      if (t) clearTimeout(t);
    };
  }, []);

  // Otra lectura de esta misma tienda (de otra pestaña o persona): el botón espera, mostrando su avance.
  const mismaTienda = otras.find((o) => o.tiendaId === tiendaId);
  return (
    <div className="flex flex-col items-end gap-1 text-xs">
      <AvisoExtensionVieja />
      <div className="flex flex-wrap items-center justify-end gap-2">
        {estado && !(leyendo && progreso) ? (
          <span role="status" className={estado.tipo === "mal" ? "text-destructive" : estado.tipo === "bien" ? "text-success" : "text-muted-foreground"}>
            {estado.texto}
          </span>
        ) : (
          ultima && <span className="text-muted-foreground">Servientrega{tiendaNombre ? ` de ${tiendaNombre}` : ""} leído {ultima}</span>
        )}
        <Button type="button" variant={destacado ? "primary" : "secondary"} onClick={() => void leer(false)} disabled={leyendo || !!mismaTienda}>
          {leyendo ? "Leyendo…" : mismaTienda ? `Leyendo… ${pct(mismaTienda.hechos, mismaTienda.total)} %` : "Actualizar Servientrega"}
        </Button>
      </div>
      {leyendo && progreso && (
        <div className="w-full max-w-xl text-left">
          {progreso.total > 0 ? (
            <BarraAvance hecho={progreso.hecho} total={progreso.total} texto={progreso.texto} unidad={progreso.unidad} etiqueta={`Avance de Servientrega de ${tiendaNombre ?? "la tienda"}`} />
          ) : (
            <ProgresoEstimado key={progreso.texto} pasos={[progreso.texto]} estimadoMs={progreso.estimadoMs ?? 40_000} etiqueta={`Avance de Servientrega de ${tiendaNombre ?? "la tienda"}`} />
          )}
        </div>
      )}
      {lenta && (
        <span role="alert" className="max-w-md text-right font-semibold text-warning">
          {avisoLenta(lenta)}
        </span>
      )}
      {!ocultarGuia && (
        <div className="w-full max-w-md text-left">
          <InstalarExtension abierto={false} vieja={!!lenta} />
        </div>
      )}
      {otras.map((o) => (
        <span key={o.id} className="text-muted-foreground">
          {textoAvance(o.tienda, o.hechos, o.total)}
          {o.por ? ` · la empezó ${o.por}` : ""}
        </span>
      ))}
    </div>
  );
}

/** Lo que pasó con las guías nuevas en Shopify (24 nov 2026), en una frase; vacío si no había ninguna. */
function textoShopify(r: ResultadoGuiasSolas | null | undefined): string {
  if (!r) return "";
  const partes: string[] = [];
  if (r.cargadas) partes.push(`${r.cargadas} guía${r.cargadas === 1 ? "" : "s"} cargada${r.cargadas === 1 ? "" : "s"} en Shopify con aviso al cliente`);
  if (r.pendientes) partes.push(`${r.pendientes} a «Guía sin cargar» en Pedidos de tienda`);
  if (r.reenviados) partes.push(`${r.reenviados} WhatsApp de guía reenviado${r.reenviados === 1 ? "" : "s"}`);
  if (r.yaTenian) partes.push(`${r.yaTenian} ya tenía${r.yaTenian === 1 ? "" : "n"} guía en Shopify`);
  if (r.quedan && !r.aviso) partes.push(`${r.quedan} entra${r.quedan === 1 ? "" : "n"} en la próxima lectura`);
  return `${partes.length ? ` Shopify: ${partes.join(", ")}.` : ""}${r.aviso ? ` ${r.aviso}` : ""}`;
}
