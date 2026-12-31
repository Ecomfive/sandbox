import Link from "next/link";
import { notFound } from "next/navigation";
import { CuentasRepartidores } from "@/components/despacho/cuentas-repartidores";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { etiquetasDe } from "@/lib/despacho/etiquetas";
import { esAdministrador } from "@/lib/permisos/acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { urlDelSistema } from "@/lib/tienda/conectar-shopify";
import type { CuentaRepartidorFila } from "../repartidores-actions";
import { listasDelEspacio } from "@/lib/espacios/listas-servidor";
import { MensajesContacto } from "@/components/despacho/mensajes-contacto";
import { cargarPlantillasContacto, tiendasDeMensaje } from "@/lib/despacho/mensajes-contacto-servidor";
import { CobroApp, type RepartidorMipos } from "@/components/despacho/cobro-app";
import { cargarCuentasPago, urlDelQr } from "@/lib/despacho/como-pagar-servidor";
import { repartidoresParaCuenta } from "@/lib/despacho/panel-repartidor";
import { gestionaCuentasRepartidor } from "@/lib/despacho/permiso-cuentas";
import { InterruptorAdelanto } from "@/components/despacho/interruptor-adelanto";
import { leerModoAdelanto } from "@/lib/despacho/pago-adelanto";

export const metadata = { title: "Cuentas de repartidores" };
export const dynamic = "force-dynamic";

/** Envíos Delivery › Cuentas de repartidores (24 nov 2026, migración 0362). Las cuentas: administradores y quien edita `despacho-ciudad-cuentas` (31 dic 2026); «Cobro en la app» y los mensajes, solo administradores. */
export default async function CuentasRepartidoresPage() {
  const usuario = await requireModulo("despacho-ciudad");
  const admin = esAdministrador(usuario);
  if (!gestionaCuentasRepartidor(usuario, admin)) notFound();
  const { data, error } = await createServiceClient().from("despacho_repartidores").select("id, courier, nombre, email, activo, ultimo_ingreso_en").order("nombre");
  const cuentas: CuentaRepartidorFila[] = (data ?? []).map((c) => ({
    id: c.id as string,
    courier: c.courier as string,
    nombre: c.nombre as string,
    email: c.email as string,
    activo: c.activo === true,
    ultimoIngreso: (c.ultimo_ingreso_en as string | null) ?? null,
  }));
  const listas = await listasDelEspacio();
  const entrada = `${urlDelSistema() ?? ""}/login`;
  // Cobro en la app (28 dic 2026): las cuentas de «Cómo pagar» y quién cobra con MiPOS (migración 1244).
  const supabase = createServiceClient();
  const [pago, plantillas, deliverys, config] = await Promise.all([
    cargarCuentasPago(supabase),
    cargarPlantillasContacto(supabase),
    supabase.from("despacho_deliverys").select("id, nombre, activo, usa_mipos, couriers").order("nombre"),
    // El interruptor del pago por adelantado desde la app (31 dic 2026, migración 1276).
    supabase.from("mon_config").select("adelanto_app").limit(1).maybeSingle(),
  ]);
  const cuentasPago = await Promise.all(pago.grupos.map(async (g) => ({ ...pago.cuentas[g], qrUrl: await urlDelQr(supabase, pago.cuentas[g].qrRuta) })));
  const conMipos: RepartidorMipos[] = ((deliverys.data ?? []) as { id: string; nombre: string; activo: boolean | null; usa_mipos: boolean | null }[])
    .filter((d) => d.activo !== false)
    .map((d) => ({ id: d.id, nombre: d.nombre, usaMipos: d.usa_mipos === true }));
  // Los de la lista y los que ya se registraron en Control de envíos (30 dic 2026): así a uno nuevo se le crea su cuenta sin tocar el código.
  const registrados = ((deliverys.data ?? []) as { activo: boolean | null; couriers: string[] | null }[]).filter((d) => d.activo === true).flatMap((d) => d.couriers ?? []);
  const deLaLista = etiquetasDe(listas).courier.opciones.map((o) => o.nombre);
  const repartidores = listas.principal ? repartidoresParaCuenta(deLaLista, registrados) : deLaLista;
  const actualizado = pago.actualizado
    ? `${new Date(pago.actualizado.en).toLocaleString("es-PA", { timeZone: "America/Panama", dateStyle: "short", timeStyle: "short" })}${pago.actualizado.por ? ` por ${pago.actualizado.por}` : ""}`
    : null;
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-4">
      <EncabezadoPagina titulo="Cuentas de repartidores">
        Una cuenta por delivery para entrar a su panel desde el celular: ve solo su ruta del día y lo que marca (entregado, pospuesto o fallido, con el cobro y
        las fotos) aparece al instante en Envíos Delivery. Entran por la misma página de inicio de sesión y llegan directo a su panel.
      </EncabezadoPagina>
      <p className="m-0 text-sm">
        <Link href="/repartidor/vista" className="font-semibold text-primario underline-offset-2 hover:underline">
          Ver la app como un delivery (demostración)
        </Link>
        <span className="text-muted-foreground"> · la ruta real de cualquier repartidor, tal como la ve en el celular; no guarda nada.</span>
      </p>
      {error ? (
        <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
          Falta correr en Supabase la migración 0362 (panel del repartidor).
        </p>
      ) : (
        <CuentasRepartidores cuentas={cuentas} repartidores={repartidores} nuevos={!listas.principal} entrada={entrada} />
      )}
      {admin && <MensajesContacto plantillas={plantillas} tiendas={await tiendasDeMensaje()} />}
      {admin && <InterruptorAdelanto modo={leerModoAdelanto(config.data?.adelanto_app)} faltaMigracion={!!config.error} />}
      {admin && <CobroApp cuentas={cuentasPago} repartidores={conMipos} faltaMigracion={pago.faltaMigracion || !!deliverys.error} actualizado={actualizado} />}
    </Pagina>
  );
}
