import { notFound } from "next/navigation";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { getUsuarioActual } from "@/lib/auth";
import { administraIntegraciones } from "@/lib/quickbooks/permiso";
import { createServiceClient } from "@/lib/supabase/server";
import { ESPACIO_1_ID } from "@/lib/espacios/constantes";
import { CONEXIONES_CON_CUENTA, SERVICIOS_CONEXION, TAREAS_ESPACIO, variableDe } from "@/lib/espacios/catalogo-conexiones";
import { claveDeConexiones, conexionesDe } from "@/lib/espacios/credenciales";
import { PARAMETRO_ESPACIO } from "@/lib/espacios/rutas-sin-persona";
import { urlDelSistema } from "@/lib/tienda/conectar-shopify";
import { PanelConexiones, type ServicioFila, type TareaFila } from "./panel-conexiones";

export const metadata = { title: "Conexiones del espacio" };
export const dynamic = "force-dynamic";

/**
 * Las conexiones y las tareas automáticas de ESTE espacio: lo que puede modificar quien administra sus usuarios. Las del Espacio 1 siguen en Vercel, así que ahí solo se dice.
 * Al navegador va si una clave está o no, nunca la clave. Con los espacios apagados esta página no existe.
 */
export default async function ConexionesPage() {
  const usuario = await getUsuarioActual();
  if (!usuario?.espacio || !administraIntegraciones(usuario)) notFound();
  const { espacio } = usuario;

  if (espacio.id === ESPACIO_1_ID)
    return (
      <Pagina ancho="media">
        <EncabezadoPagina titulo="Conexiones">Las conexiones y las tareas automáticas de {espacio.nombre} están en el servidor (Vercel) y siguen igual. Esta pantalla es para los demás espacios.</EncabezadoPagina>
      </Pagina>
    );

  const supabase = createServiceClient();
  const [propias, filas, tareas, { data: paises }] = await Promise.all([
    conexionesDe(espacio.id),
    supabase.from("espacio_conexiones").select("servicio, cual, variable, actualizado_en"),
    supabase.from("espacio_tareas").select("tarea, activa, ultima_en, ultimo_ok"),
    supabase.from("paises").select("codigo, nombre").order("nombre"),
  ]);
  if (filas.error || tareas.error) throw new Error("No se pudieron leer las conexiones del espacio.");
  const base = urlDelSistema();

  const servicios: ServicioFila[] = SERVICIOS_CONEXION.map((s) => {
    const suyas = (filas.data ?? []).filter((f) => f.servicio === s.clave);
    const cuales = [...new Set(suyas.map((f) => String(f.cual)))].sort();
    return {
      clave: s.clave,
      nombre: s.nombre,
      para: s.para,
      repetible: s.repetible ?? null,
      campos: s.campos.map((c) => ({ variable: c.variable, etiqueta: c.etiqueta, secreto: c.formato === "clave", opcional: !!c.opcional, ayuda: c.ayuda ?? null })),
      webhook: s.webhook && base ? `${base}${s.webhook}?${PARAMETRO_ESPACIO}=${espacio.id}` : null,
      conectadas: cuales.map((cual) => ({
        cual,
        cuando: suyas.filter((f) => f.cual === cual).map((f) => String(f.actualizado_en)).sort().at(-1) ?? "",
        // De lo secreto, solo si está. Lo demás (un dominio, un correo) se ve para poder corregirlo.
        valores: Object.fromEntries(s.campos.filter((c) => c.formato !== "clave").map((c) => [c.variable, propias[variableDe(c.variable, cual)] ?? ""])),
        guardados: s.campos.filter((c) => propias[variableDe(c.variable, cual)] !== undefined).map((c) => c.variable),
      })),
    };
  });
  const conectados = new Set(servicios.filter((s) => s.conectadas.length).map((s) => s.clave));
  const deBase = new Map((tareas.data ?? []).map((t) => [String(t.tarea), t]));
  const listaTareas: TareaFila[] = TAREAS_ESPACIO.map((t) => ({
    clave: t.clave,
    nombre: t.nombre,
    que: t.que,
    activa: deBase.get(t.clave)?.activa === true,
    ultima: (deBase.get(t.clave)?.ultima_en as string | null) ?? null,
    ultimoOk: (deBase.get(t.clave)?.ultimo_ok as boolean | null) ?? null,
    falta: t.necesita.length && !t.necesita.some((n) => conectados.has(n)) ? t.necesita.map((n) => SERVICIOS_CONEXION.find((s) => s.clave === n)!.nombre).join(" o ") : null,
  }));

  return (
    <Pagina ancho="media">
      <EncabezadoPagina titulo={`Conexiones de ${espacio.nombre}`}>Las claves con las que este espacio trabaja con otras plataformas. Se guardan cifradas, solo sirven aquí y no se vuelven a mostrar.</EncabezadoPagina>
      <PanelConexiones
        servicios={servicios}
        tareas={listaTareas}
        conCuenta={CONEXIONES_CON_CUENTA.map((c) => ({ ...c }))}
        paises={((paises ?? []) as { codigo: string; nombre: string }[]).map((p) => ({ codigo: p.codigo, nombre: p.nombre }))}
        listo={claveDeConexiones() !== null}
      />
    </Pagina>
  );
}
