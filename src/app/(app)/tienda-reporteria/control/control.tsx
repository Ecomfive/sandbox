"use client";

import { useTransition, type ReactNode } from "react";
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
import { resolverAutorizacionRep, resolverObservacionRep } from "../actions";
import { useFichaRep } from "../ficha";
import { dinero, EnlacePedido, TablaRep } from "../tabla-rep";
import { SubirArchivos } from "./subir-archivos";

const Titulo = ({ children }: { children: ReactNode }) => <h2 className="m-0 text-sm font-semibold">{children}</h2>;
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
}) {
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

      {p.autorizaciones.length > 0 && (
        <TablaRep
          clave="reporteria-autorizaciones"
          etiqueta="Cambios de pedidos cerrados por autorizar"
          filas={p.autorizaciones}
          llave={(a) => a.id}
          vacio=""
          extra={<Titulo>Cambios de pedidos cerrados por autorizar</Titulo>}
          columnas={[
            { id: "pedido", titulo: "Pedido", valor: (a) => a.numero, celda: (a) => pedido(a.ordenId, a.numero) },
            { id: "cambio", titulo: "Cambio", valor: (a) => `${nombreDeCampo(a.campo)}: ${a.antes ?? "vacío"} → ${a.valor ?? "vacío"}` },
            { id: "motivo", titulo: "Motivo", valor: (a) => a.motivo },
            { id: "quien", titulo: "Lo pidió", valor: (a) => a.quien },
            {
              id: "accion",
              titulo: "Administración",
              valor: () => "Pendiente",
              celda: (a) =>
                p.permisos.autorizar ? (
                  <span className="flex gap-2">
                    <Button type="button" disabled={ocupado} onClick={() => hacer(() => resolverAutorizacionRep(a.id, true), "Cambio autorizado y guardado.")}>
                      Autorizar
                    </Button>
                    <Button type="button" variant="secondary" disabled={ocupado} onClick={() => hacer(() => resolverAutorizacionRep(a.id, false), "Cambio rechazado.")}>
                      Rechazar
                    </Button>
                  </span>
                ) : (
                  "Pendiente"
                ),
            },
          ]}
        />
      )}

      <TablaRep
        clave="reporteria-observaciones"
        etiqueta="Observaciones abiertas"
        filas={p.observaciones}
        llave={(o) => o.id}
        vacio="No hay observaciones abiertas."
        extra={<Titulo>Observaciones abiertas</Titulo>}
        columnas={[
          { id: "pedido", titulo: "Pedido", valor: (o) => o.numero, celda: (o) => pedido(o.ordenId, o.numero) },
          { id: "responsable", titulo: "Responsable", valor: (o) => RESPONSABLES[o.responsable as Responsable], celda: (o) => <Badge tone={o.respuesta ? "azul" : "warning"}>{RESPONSABLES[o.responsable as Responsable]}</Badge> },
          { id: "sobre", titulo: "Sobre", valor: (o) => (o.sobre === "deposito" ? "Depósito" : "Pedido") },
          { id: "texto", titulo: "Observación", valor: (o) => o.texto, celda: (o) => <span className="block min-w-56">{o.texto}</span> },
          { id: "respuesta", titulo: "Respuesta", valor: (o) => o.respuesta, celda: (o) => (o.respuesta ? <span className="block min-w-48">{o.respuesta}<span className="block text-xs text-muted-foreground">{o.respondidaPor}</span></span> : "Sin responder") },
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

      <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
        <Titulo>Lecturas</Titulo>
        <dl className="m-0 grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
          {p.lecturas.map((l) => (
            <div key={l.fuente}>
              <dt className="text-xs text-muted-foreground">{l.fuente}</dt>
              <dd className="m-0">
                {l.cuando ? momento(l.cuando) : "Sin lecturas"}
                {l.detalle ? ` · ${l.detalle}` : ""}
              </dd>
            </div>
          ))}
        </dl>
        <p className="m-0 flex items-start gap-2 text-sm">
          <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${p.faltantes.length ? "bg-warning" : "bg-success"}`} />
          {p.faltantes.length ? (
            <span>
              Faltan {p.faltantes.length} {p.faltantes.length === 1 ? "número" : "números"} de pedido entre el primero y el último del mes: {p.faltantes.slice(0, 40).join(", ")}
              {p.faltantes.length > 40 ? "…" : "."}
            </span>
          ) : (
            "No falta ningún número de pedido en el mes."
          )}
        </p>
      </section>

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
