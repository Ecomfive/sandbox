"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useMomento } from "@/components/ui/fecha-hora";
import { useToast } from "@/components/ui/toast";
import { RESPONSABLES, type Responsable } from "@/lib/reporteria/cobros";
import type { PermisosRep } from "@/lib/reporteria/contexto";
import type { AutorizacionRep, CambioRep, CargaRep, LecturaFuente } from "@/lib/reporteria/datos";
import { nombreDeCampo } from "@/lib/reporteria/editables";
import type { ObservacionRep, PedidoRep } from "@/lib/reporteria/tipos";
import { resolverObservacionRep } from "../actions";
import { useFichaRep } from "../ficha";
import { PorAutorizar } from "../por-autorizar";
import { BotonFiltro, dinero, EnlacePedido, TablaRep } from "../tabla-rep";
import { SubirArchivos } from "./subir-archivos";

const Titulo = ({ children }: { children: ReactNode }) => <h2 className="m-0 text-sm font-semibold">{children}</h2>;
const DONDE: Record<Responsable, string> = { seguimiento: "Reportería", conciliacion: "Reportería › Cobros", atc: "Alerta en Pedidos de tienda", despacho: "Alerta en Despacho" };
const HORAS_SIN_LEER = 24;
const FALLO = { error: "No se pudo completar. Revisa tu conexión y vuelve a intentarlo." };

export function ControlReporteria(p: {
  observaciones: ObservacionRep[];
  autorizaciones: AutorizacionRep[];
  cambios: CambioRep[];
  lecturas: LecturaFuente[];
  cargas: CargaRep[];
  faltantes: number[];
  pedidos: PedidoRep[];
  permisos: PermisosRep;
  conCostos: boolean;
  puedeSubir: boolean;
  /** La hora del servidor, para contar los días. */
  ahora: string;
}) {
  const [de, setDe] = useState<Responsable | null>(null);
  const dias = (iso: string) => Math.max(0, Math.floor((Date.parse(p.ahora) - Date.parse(iso)) / 86_400_000));
  const horas = (iso: string) => (Date.parse(p.ahora) - Date.parse(iso)) / 3_600_000;
  const router = useRouter();
  const momento = useMomento();
  const { mostrarToast } = useToast();
  const [ocupado, iniciar] = useTransition();
  const { abrir, ficha } = useFichaRep(p.pedidos, p.permisos, p.conCostos);
  const delMes = new Set(p.pedidos.map((x) => x.id));
  const pedido = (id: string, numero: string) => (delMes.has(id) ? <EnlacePedido numero={numero} alAbrir={() => abrir(id)} /> : <span className="font-semibold">{numero}</span>);
  const sinSku = p.pedidos.flatMap((x) => x.lineas.filter((l) => !l.servicio && !l.skuId).map((linea, i) => ({ clave: `${x.id}-${i}`, pedido: x, linea })));
  const hacer = (accion: () => Promise<{ error?: string }>, listo: string) =>
    iniciar(async () => {
      const r = await accion().catch(() => FALLO);
      if (r.error) mostrarToast(r.error, "destructive");
      else mostrarToast(listo);
      router.refresh();
    });

  // El pistoleo depende de que despacho reciba o mande algo: un día sin lecturas no es un fallo.
  const aRevisar = (l: LecturaFuente) => !l.cuando || (l.fuente !== "Pistoleo de despacho" && horas(l.cuando) > HORAS_SIN_LEER) || (l.fuente === "Shopify" && (p.faltantes.length > 0 || sinSku.length > 0));

  return (
    <>
      {p.puedeSubir && <SubirArchivos />}
      {p.cargas.length > 0 && (
        <TablaRep
          clave="reporteria-cargas"
          etiqueta="Archivos cargados"
          filas={p.cargas}
          llave={(c) => c.id}
          vacio="Sin archivos."
          extra={<Titulo>Archivos cargados</Titulo>}
          columnas={[
            { id: "tipo", titulo: "Archivo", valor: (c) => (c.tipo === "prefactura" ? "Prefactura" : "Informe de pagos") },
            { id: "nombre", titulo: "Nombre", valor: (c) => c.archivo },
            { id: "filas", titulo: "Filas", valor: (c) => c.filas, derecha: true },
            { id: "nuevas", titulo: "Guardadas", valor: (c) => c.nuevas, derecha: true },
            { id: "total", titulo: "Total", valor: (c) => c.total, celda: (c) => dinero(c.total), derecha: true },
            { id: "quien", titulo: "Lo subió", valor: (c) => c.quien },
            { id: "cuando", titulo: "Cuándo", valor: (c) => momento(c.cuando) },
          ]}
        />
      )}

      <PorAutorizar autorizaciones={p.autorizaciones} puede={p.permisos.autorizar} pedido={pedido} />

      <TablaRep
        clave="reporteria-observaciones"
        etiqueta="Observaciones abiertas"
        filas={p.observaciones.filter((o) => !de || o.responsable === de)}
        llave={(o) => o.id}
        vacio="No hay observaciones abiertas."
        extra={
          <>
            <Titulo>Observaciones abiertas</Titulo>
            {(Object.keys(RESPONSABLES) as Responsable[]).map((r) => (
              <BotonFiltro key={r} activo={de === r} alPulsar={() => setDe(de === r ? null : r)}>
                {RESPONSABLES[r]} · {p.observaciones.filter((o) => o.responsable === r).length}
              </BotonFiltro>
            ))}
          </>
        }
        columnas={[
          { id: "pedido", titulo: "Pedido", valor: (o) => o.numero, celda: (o) => pedido(o.ordenId, o.numero) },
          { id: "responsable", titulo: "Responsable", valor: (o) => RESPONSABLES[o.responsable as Responsable], celda: (o) => <Badge tone={o.respuesta ? "azul" : "warning"}>{RESPONSABLES[o.responsable as Responsable]}</Badge> },
          { id: "sobre", titulo: "Sobre", valor: (o) => (o.sobre === "deposito" ? "Depósito" : "Pedido") },
          { id: "texto", titulo: "Observación", valor: (o) => o.texto, celda: (o) => <span className="block min-w-56">{o.texto}</span> },
          { id: "respuesta", titulo: "Respuesta", valor: (o) => o.respuesta, celda: (o) => (o.respuesta ? <span className="block min-w-48">{o.respuesta}<span className="block text-xs text-muted-foreground">{o.respondidaPor}</span></span> : "Sin responder") },
          { id: "donde", titulo: "Dónde la ve", valor: (o) => DONDE[o.responsable as Responsable] },
          { id: "dias", titulo: "Días", valor: (o) => dias(o.creadoEn), celda: (o) => <span className={dias(o.creadoEn) > 7 ? "font-semibold text-destructive" : ""}>{dias(o.creadoEn)}</span>, derecha: true },
          { id: "cuando", titulo: "Desde", valor: (o) => `${momento(o.creadoEn)} · ${o.creadoPor ?? ""}` },
          ...(p.permisos.editar
            ? [
                {
                  id: "accion",
                  titulo: "Resolver",
                  valor: () => null,
                  celda: (o: ObservacionRep) => (
                    <Button type="button" variant="secondary" disabled={ocupado} onClick={() => hacer(() => resolverObservacionRep(o.id), "Observación resuelta.")}>
                      Resolver
                    </Button>
                  ),
                },
              ]
            : []),
        ]}
      />

      <TablaRep
        clave="reporteria-lecturas"
        etiqueta="Lecturas automáticas"
        filas={p.lecturas}
        llave={(l) => l.fuente}
        vacio="Sin lecturas."
        extra={<Titulo>Lecturas automáticas</Titulo>}
        columnas={[
          { id: "fuente", titulo: "Fuente", valor: (l) => l.fuente },
          { id: "cuando", titulo: "Última lectura", valor: (l) => (l.cuando ? `${momento(l.cuando)}${l.detalle ? ` · ${l.detalle}` : ""}` : "Sin lecturas") },
          { id: "secuencia", titulo: "Secuencia", valor: (l) => (l.fuente !== "Shopify" ? null : p.faltantes.length ? `${p.faltantes.length === 1 ? "Falta" : "Faltan"} ${p.faltantes.length}` : "Completa") },
          { id: "sku", titulo: "Líneas sin SKU", valor: (l) => (l.fuente === "Shopify" ? sinSku.length : null), derecha: true },
          { id: "estado", titulo: "Estado", valor: (l) => (aRevisar(l) ? "Revisar" : "OK"), celda: (l) => <Badge tone={aRevisar(l) ? "warning" : "success"}>{aRevisar(l) ? "Revisar" : "OK"}</Badge> },
        ]}
      />
      <div className="flex flex-col gap-3">
        <p className="m-0 flex items-start gap-2 text-sm">
          <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${p.faltantes.length ? "bg-warning" : "bg-success"}`} />
          {p.faltantes.length ? (
            <span>
              {p.faltantes.length === 1 ? "Falta" : "Faltan"} {p.faltantes.length} {p.faltantes.length === 1 ? "número" : "números"} de pedido entre el primero y el último del mes: {p.faltantes.slice(0, 40).join(", ")}
              {p.faltantes.length > 40 ? "…" : "."}
            </span>
          ) : (
            "No falta ningún número de pedido en el mes."
          )}
        </p>
      </div>

      <TablaRep
        clave="reporteria-sin-sku"
        etiqueta="Líneas sin SKU"
        filas={sinSku}
        llave={(x) => x.clave}
        vacio="Todas las líneas del mes están unidas con Producto."
        extra={<Titulo>Líneas sin producto vinculado</Titulo>}
        columnas={[
          { id: "pedido", titulo: "Pedido", valor: (x) => x.pedido.numero, celda: (x) => pedido(x.pedido.id, x.pedido.numero) },
          { id: "producto", titulo: "En Shopify", valor: (x) => x.linea.producto },
          { id: "sku", titulo: "SKU de Shopify", valor: (x) => x.linea.sku ?? "Sin SKU" },
          { id: "cantidad", titulo: "Cantidad", valor: (x) => x.linea.vigente, derecha: true },
        ]}
      />

      <TablaRep
        clave="reporteria-cambios"
        etiqueta="Cambios a mano"
        filas={p.cambios}
        llave={(c) => c.id}
        vacio="No hay cambios a mano."
        extra={<Titulo>Cambios a mano</Titulo>}
        columnas={[
          { id: "cuando", titulo: "Cuándo", valor: (c) => momento(c.cuando) },
          { id: "pedido", titulo: "Pedido", valor: (c) => c.numero, celda: (c) => pedido(c.ordenId, c.numero) },
          { id: "dato", titulo: "Dato", valor: (c) => nombreDeCampo(c.campo) },
          { id: "antes", titulo: "Antes", valor: (c) => c.antes },
          { id: "despues", titulo: "Después", valor: (c) => c.despues },
          { id: "motivo", titulo: "Motivo", valor: (c) => c.motivo },
          { id: "quien", titulo: "Quién", valor: (c) => [c.quien, c.autorizo && `autorizó ${c.autorizo}`].filter(Boolean).join(" · ") },
        ]}
      />
      {ficha}
    </>
  );
}
