"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Ventana } from "@/components/ui/ventana";
import { fechaCorta } from "@/lib/af4/fecha";
import { DIAS_PEDIDOS_CSV, leerPedidosCsv, LOTE_PEDIDOS_CSV, MAX_ARCHIVO_CSV, type LecturaCsv } from "@/lib/tienda/pedidos-csv";
import { subirPedidosCliente, terminarSubidaCliente } from "./actions";

const cuantos = (n: number, uno: string, varios: string) => `${n.toLocaleString("es-PA")} ${n === 1 ? uno : varios}`;

/**
 * «Subir pedidos» (28 dic 2026): mientras el Shopify de un cliente no está conectado, sus pedidos entran con el archivo que se exporta allá. El archivo
 * se lee en el navegador, se muestra qué trae y solo se guarda al pulsar «Subir». Solo para quien puede modificar «Clientes de fulfillment».
 */
export function SubirPedidos({ tiendaId, cliente }: { tiendaId: string; cliente: string }) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [lectura, setLectura] = useState<LecturaCsv | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [avance, setAvance] = useState<string | null>(null);
  const [listo, setListo] = useState<string | null>(null);
  const subiendo = useRef(false);

  const cerrar = () => {
    if (subiendo.current) return;
    setAbierto(false);
    setLectura(null);
    setError(null);
    setListo(null);
  };

  const elegir = async (archivo: File | undefined) => {
    setLectura(null);
    setError(null);
    setListo(null);
    if (!archivo) return;
    if (archivo.size > MAX_ARCHIVO_CSV) return setError("El archivo es muy grande: exporta solo los pedidos de los últimos días.");
    const r = leerPedidosCsv(await archivo.text());
    if ("error" in r) setError(r.error);
    else setLectura(r);
  };

  const subir = async () => {
    if (!lectura || subiendo.current) return;
    subiendo.current = true;
    setError(null);
    const total = lectura.pedidos.length;
    let nuevos = 0;
    let actualizados = 0;
    try {
      for (let i = 0; i < total; i += LOTE_PEDIDOS_CSV) {
        setAvance(`Guardando ${Math.min(i + LOTE_PEDIDOS_CSV, total)} de ${total}…`);
        const r = await subirPedidosCliente(tiendaId, lectura.pedidos.slice(i, i + LOTE_PEDIDOS_CSV));
        if ("error" in r) throw new Error(i ? `${r.error} (Ya se guardaron ${i} pedidos.)` : r.error);
        nuevos += r.nuevos;
        actualizados += r.actualizados;
      }
      setAvance("Uniendo las entregas con sus pedidos…");
      const f = await terminarSubidaCliente(tiendaId, nuevos, actualizados);
      const guardado = `${cuantos(nuevos, "pedido nuevo", "pedidos nuevos")}, ${cuantos(actualizados, "actualizado", "actualizados")} y ${total - nuevos - actualizados} sin cambios.`;
      setListo("error" in f ? `${guardado} ${f.error}` : `${guardado} Entregas de ciudad de los últimos 7 días: ${f.conPedido} con su pedido${f.sinPedido ? ` y ${f.sinPedido} todavía sin él` : ""}.`);
      setLectura(null);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Se cortó la subida. Vuelve a subir el archivo: lo que ya entró no se repite.");
    } finally {
      subiendo.current = false;
      setAvance(null);
    }
  };

  return (
    <>
      <Button type="button" variant="secondary" onClick={() => setAbierto(true)}>
        Subir pedidos
      </Button>
      <Ventana abierto={abierto} alCerrar={cerrar} titulo={<span className="text-lg font-semibold">Subir los pedidos de {cliente}</span>}>
        <div className="flex flex-col gap-4 p-5 text-sm">
          <ol className="m-0 flex list-decimal flex-col gap-1 pl-5 text-muted-foreground">
            <li>En el Shopify de {cliente}: Pedidos › Exportar, elige las fechas y «CSV».</li>
            <li>Elige aquí el archivo tal como llega, sin abrirlo en Excel.</li>
          </ol>
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Archivo de pedidos (.csv)</span>
            {/* Al abrir el selector se olvida el anterior: si no, el navegador no avisa al elegir otra vez el mismo archivo. */}
            <input
              data-enfocar
              type="file"
              accept=".csv,text/csv"
              disabled={!!avance}
              onClick={(e) => {
                e.currentTarget.value = "";
              }}
              onChange={(e) => void elegir(e.target.files?.[0])}
            />
          </label>
          {lectura && (
            <div className="flex flex-col gap-1 rounded-lg border border-border p-3">
              <p className="m-0 font-semibold">
                {lectura.pedidos.length
                  ? `${cuantos(lectura.pedidos.length, "pedido", "pedidos")}, del ${fechaCorta(lectura.desde)} al ${fechaCorta(lectura.hasta)}`
                  : `No hay pedidos de los últimos ${DIAS_PEDIDOS_CSV} días en el archivo.`}
              </p>
              {(lectura.sinTelefono > 0 || lectura.sinDireccion > 0) && (
                <p className="m-0 text-warning">
                  Vienen así de Shopify: {lectura.sinTelefono} sin teléfono y {lectura.sinDireccion} sin dirección.
                </p>
              )}
              {lectura.viejos > 0 && <p className="m-0 text-muted-foreground">{cuantos(lectura.viejos, "pedido tiene", "pedidos tienen")} más de {DIAS_PEDIDOS_CSV} días y no se {lectura.viejos === 1 ? "sube" : "suben"}.</p>}
              {lectura.descartados.length > 0 && (
                <p className="m-0 text-warning">
                  Sin fecha o sin productos, no se suben: {lectura.descartados.slice(0, 5).join(", ")}
                  {lectura.descartados.length > 5 ? ` y ${lectura.descartados.length - 5} más` : ""}.
                </p>
              )}
            </div>
          )}
          {error && (
            <p role="alert" className="m-0 text-destructive">
              {error}
            </p>
          )}
          <p role="status" className={`m-0 ${listo ? "text-success" : "text-muted-foreground"}`}>
            {avance ?? listo ?? ""}
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={cerrar} disabled={!!avance}>
              Cerrar
            </Button>
            <Button type="button" onClick={() => void subir()} disabled={!lectura?.pedidos.length || !!avance}>
              {avance ? "Subiendo…" : "Subir"}
            </Button>
          </div>
        </div>
      </Ventana>
    </>
  );
}
