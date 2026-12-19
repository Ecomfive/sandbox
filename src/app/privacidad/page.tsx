import type { Metadata } from "next";
import Image from "next/image";

// Política de privacidad pública (sin sesión) de la app de Google «Ecomfive · Facturas» (16 dic 2026): Google la pide para
// publicar la app como «Externa», que es lo que deja conectar Gmail de trabajo y personales además de las cuentas @ecomfive.io. Describe lo
// que hace `src/lib/finanzas/facturas-procesar.ts`: solo lectura, solo los correos de cobros, tokens cifrados.

export const metadata: Metadata = { title: "Privacidad · Ecomfive · Facturas" };

const SECCIONES: { titulo: string; parrafos: string[] }[] = [
  {
    titulo: "Qué es",
    parrafos: [
      "«Ecomfive · Facturas» es la parte del sistema interno de Ecomfive que junta las facturas y recibos de los servicios que paga la empresa. Solo la usan personas del equipo de Ecomfive con acceso al sistema; no está abierta al público.",
    ],
  },
  {
    titulo: "Qué datos de Google usa",
    parrafos: [
      "Con tu autorización, el sistema pide a Google permiso de solo lectura de Gmail (gmail.readonly). Con él busca los correos de los últimos 12 meses cuyo asunto o adjunto habla de facturas, recibos, pagos o cobros.",
      "De esos correos, la inteligencia artificial decide cuáles son un cobro de verdad. De cada cobro se guarda el servicio, la fecha, el monto, la moneda, el período, el plan y el PDF de la factura o el recibo. Los correos que no son cobros no se guardan.",
      "El sistema nunca envía, borra, mueve ni cambia nada de tu correo.",
    ],
  },
  {
    titulo: "Con quién se comparte",
    parrafos: [
      "Las facturas guardadas las ven la persona que conectó el correo y quien revisa las facturas en Ecomfive, para pasarlas a la contabilidad de la empresa.",
      "Para reconocer cada cobro, el texto del correo se envía a un proveedor de inteligencia artificial que lo procesa y no lo usa para entrenar sus modelos. Los datos no se venden ni se usan para publicidad.",
      "El uso de la información recibida de las API de Google cumple la Política de datos de usuario de los servicios de API de Google, incluidos los requisitos de uso limitado.",
    ],
  },
  {
    titulo: "Cómo se protege",
    parrafos: [
      "El permiso de Google (los tokens de acceso) se guarda cifrado y solo lo usa el servidor del sistema. El acceso al sistema requiere una cuenta del equipo con su contraseña.",
    ],
  },
  {
    titulo: "Cómo quitar el permiso",
    parrafos: [
      "En el sistema: Facturas del equipo › Mis facturas › «Desconectar este correo». El sistema le devuelve el permiso a Google, deja de leer ese correo y borra el permiso guardado.",
      "También puedes quitarlo desde tu cuenta de Google, en myaccount.google.com/permissions. Para borrar las facturas ya guardadas, pídelo a quien administra el sistema.",
    ],
  },
];

export default function PrivacidadPage() {
  return (
    <main className="min-h-screen bg-muted px-4 py-10">
      <div className="mx-auto w-full max-w-2xl rounded-xl border border-border bg-card p-8 shadow-sm">
        <Image src="/brand/ecomfive-rojo.png" alt="Ecomfive" width={161} height={44} className="h-8 w-auto" />
        <h1 className="mt-6 text-xl font-semibold tracking-tight">Política de privacidad · Ecomfive · Facturas</h1>
        <p className="mt-1 text-xs text-muted-foreground">Última actualización: 16 de diciembre de 2026</p>
        <div className="mt-6 flex flex-col gap-5">
          {SECCIONES.map((s) => (
            <section key={s.titulo} className="flex flex-col gap-1.5">
              <h2 className="text-sm font-semibold">{s.titulo}</h2>
              {s.parrafos.map((p) => (
                <p key={p} className="text-sm text-muted-foreground">
                  {p}
                </p>
              ))}
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}
