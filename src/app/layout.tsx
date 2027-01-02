import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { headers } from "next/headers";
import { SinRuedaEnNumeros } from "@/components/sin-rueda-en-numeros";
import { VersionNueva } from "@/components/version-nueva";
import { identidadDelEspacio } from "@/lib/espacios/identidad";
import { versionDelServidor } from "@/lib/version-nueva";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

export async function generateMetadata(): Promise<Metadata> {
  const { marca, nombre } = await identidadDelEspacio();
  const icono = marca ? "icono-x" : "icono-ecomfive";
  return {
    // Cada página pone su nombre («Retiros») y la plantilla le agrega el del espacio: «Retiros · Ecomfive».
    title: { default: marca ? nombre : "Ecomfive Business OS", template: `%s · ${nombre}` },
    description: `Gestión operativa, financiera y de inteligencia competitiva${marca ? "" : " de Ecomfive"} por país y plataforma`,
    icons: {
      icon: { url: `/brand/${icono}.png`, sizes: "512x512", type: "image/png" },
      apple: { url: `/brand/${icono}-apple.png`, sizes: "180x180", type: "image/png" },
    },
  };
}

const SCRIPT_TEMA = `
try {
  var tema = localStorage.getItem("tema");
  if (tema === "dark") document.documentElement.dataset.theme = "dark";
} catch (e) {}
`;

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // El nonce de la política de contenido que puso el middleware (auditoría de seguridad, 18 nov 2026): sin él el
  // navegador no corre este script. Leer la cabecera hace dinámicas todas las páginas (ya lo eran, salvo /login).
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // El color del espacio (morado en Ecomfive, azul verdoso en los demás) va desde el primer pintado. `MarcaEspacio` lo mantiene al entrar y al salir.
  const { marca } = await identidadDelEspacio();
  return (
    <html lang="es" data-marca={marca} suppressHydrationWarning className={`${inter.variable} h-full antialiased`}>
      <head>
        {/* Antes del primer pintado, para que no haya parpadeo claro->oscuro al cargar. El navegador esconde el nonce
            del DOM, de ahí `suppressHydrationWarning`. */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: SCRIPT_TEMA }} />
      </head>
      <body className="min-h-full bg-background text-foreground">
        <SinRuedaEnNumeros />
        {children}
        <VersionNueva version={versionDelServidor()} />
      </body>
    </html>
  );
}
