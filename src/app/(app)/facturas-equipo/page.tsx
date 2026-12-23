import { EncabezadoAF4 } from "@/components/af4/encabezado-af4";
import { EstadoVacioAF4 } from "@/components/af4/estado-af4";
import { Pagina } from "@/components/ui/pagina";
import { fechaCorta } from "@/lib/af4/fecha";
import { dinero2, SIN_DATO } from "@/lib/af4/formato";
import { requireModulo } from "@/lib/auth";
import { leerConexionesGmail } from "@/lib/finanzas/facturas-gmail";
import { variablesGmailFaltantes } from "@/lib/finanzas/facturas-gmail-oauth";
import { createServiceClient } from "@/lib/supabase/server";
import { leerFacturas } from "./datos";
import { CorreoConectado } from "./lector-correos";
import { TablaMisFacturas } from "./tabla-mis-facturas";
import { esEspacioPrincipal } from "@/lib/espacios/listas-servidor";

export const metadata = { title: "Facturas del equipo" };
export const dynamic = "force-dynamic";
// Cada tanda de «Leer mis correos» lee hasta 12 correos con IA.
export const maxDuration = 300;

const MENSAJES: Record<string, string> = {
  conectado: "Listo: tu correo quedó conectado. Pulsa «Leer mis correos» para buscar tus facturas.",
  cancelado: "No se conectó: cancelaste en la pantalla de Google.",
  "sin-variables": "Falta configurar la conexión con Google en el sistema (avísale a quien administra el sistema).",
  "state-invalido": "La conexión no se pudo comprobar: vuelve a pulsar «Conectar mi correo».",
  "sin-codigo": "Google no devolvió la autorización: vuelve a intentarlo.",
  "sin-permiso": "Hay que marcar el permiso de leer el correo en la pantalla de Google.",
  error: "No se pudo conectar el correo: vuelve a pulsar el botón. Si Google dice que la app no está verificada, entra por «Configuración avanzada» › «Ir a Ecomfive · Facturas».",
  "de-otra-persona": "Ese correo ya lo conectó otra persona del equipo: sus facturas ya se están leyendo desde su cuenta.",
};

export default async function MisFacturasPage({ searchParams }: { searchParams: Promise<{ gmail?: string }> }) {
  const usuario = await requireModulo("facturas-equipo");
  const puedeEscribir = !usuario.modulosSoloLectura.includes("facturas-equipo");
  const quienRevisa = (await esEspacioPrincipal()) ? "María José" : "Finanzas";
  const supabase = createServiceClient();
  const [conexiones, facturas, { gmail }] = await Promise.all([leerConexionesGmail(supabase, usuario.id), leerFacturas(supabase, usuario.id), searchParams]);
  if ("error" in conexiones || facturas === null) {
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-6">
        <EncabezadoAF4 titulo="Facturas del equipo" imprimir={false} />
        <EstadoVacioAF4 titulo="Falta la base de Facturas del equipo">Correr las migraciones 1033 y 1034 en Supabase.</EstadoVacioAF4>
      </Pagina>
    );
  }
  const faltan = variablesGmailFaltantes(process.env);
  const mensaje = gmail ? MENSAJES[gmail] : null;
  const devueltas = facturas.filter((f) => f.estado === "devuelta");

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-5">
      <EncabezadoAF4 titulo="Facturas del equipo" imprimir={false} />
      {mensaje && <p className="rounded-md border border-border bg-accent px-3 py-2 text-sm text-accent-foreground">{mensaje}</p>}

      <section className="flex flex-col gap-3 rounded-md border border-border bg-card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold">{conexiones.length > 1 ? `Tus correos (${conexiones.length})` : "Tu correo"}</h2>
          {conexiones.length > 0 && <span className="text-xs text-muted-foreground">Solo lectura · el sistema nunca envía, borra ni cambia nada de tu correo</span>}
        </div>
        {conexiones.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Conecta el correo donde te llegan las facturas (el de @ecomfive.io, un Gmail de trabajo como el de marketing o tu Gmail personal si pagas cosas de la empresa con él) y el sistema busca solo las facturas y recibos de lo que pagamos (apps, publicidad, servicios) de los últimos 12 meses; tus gastos personales se saltan. {quienRevisa} las revisa y pasan al libro con su PDF. Los demás correos no se guardan.
          </p>
        )}
        {conexiones.map((c) => (
          <CorreoConectado
            key={c.id}
            conexionId={c.id}
            correo={c.correo}
            leerDesde={fechaCorta(c.leer_desde)}
            ultimaLectura={c.ultima_lectura ? fechaCorta(c.ultima_lectura.slice(0, 10)) : null}
            ultimoError={c.ultimo_error}
            puedeEscribir={puedeEscribir && !faltan.length}
          />
        ))}
        {faltan.length ? (
          <p className="text-sm text-muted-foreground">Falta configurar la conexión con Google en el sistema: {faltan.join(", ")}.</p>
        ) : puedeEscribir ? (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            {conexiones.length === 0 ? (
              <a href="/api/facturas/gmail/conectar" className="boton-neon rounded-md px-3 py-1.5 font-medium text-white">
                Conectar mi correo
              </a>
            ) : (
              <a href="/api/facturas/gmail/conectar?otro=1" className="rounded-md border border-border-control bg-card px-3 py-1.5 font-medium hover:bg-accent">
                + Agregar otro correo
              </a>
            )}
            <span className="text-xs text-muted-foreground">
              {conexiones.length === 0 ? "Google te pide elegir la cuenta." : "Otra cuenta donde te lleguen facturas (de @ecomfive.io, de trabajo o tu Gmail personal). Google te pide elegirla."}{" "}
              Si sale «Google no verificó esta app», pulsa «Configuración avanzada» › «Ir a Ecomfive · Facturas»: es nuestra.
            </span>
          </div>
        ) : null}
      </section>

      {devueltas.length > 0 && (
        <section className="flex flex-col gap-1 rounded-md border border-border bg-card p-4 text-sm">
          <h2 className="font-semibold">{quienRevisa} te devolvió {devueltas.length === 1 ? "una factura" : `${devueltas.length} facturas`}</h2>
          {devueltas.map((f) => (
            <p key={f.id}>
              <span className="font-medium">{f.servicio ?? "Factura"}</span> · {f.fecha ? fechaCorta(f.fecha) : SIN_DATO} · {dinero2(f.total, f.moneda)}: <span className="text-muted-foreground">{f.nota}</span>
            </p>
          ))}
        </section>
      )}

      <section className="flex flex-col rounded-md border border-border bg-card">
        <h2 className="border-b border-border bg-muted px-4 py-2 text-sm font-semibold">Lo que encontró el sistema en tu correo ({facturas.length})</h2>
        {facturas.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">{conexiones.length ? "Todavía no hay facturas: pulsa «Leer mis correos»." : "Conecta tu correo para empezar."}</p>
        ) : (
          <TablaMisFacturas facturas={facturas} />
        )}
      </section>
    </Pagina>
  );
}
