import { PaginaCartera } from "@/components/cartera/pagina-cartera";

export const metadata = { title: "Cuentas por cobrar" };

export const dynamic = "force-dynamic";

export default async function CuentasPorCobrarPage({ searchParams }: { searchParams: Promise<{ pais?: string | string[] }> }) {
  const sp = await searchParams;
  return <PaginaCartera clase="cobrar" pais={typeof sp.pais === "string" ? sp.pais : undefined} />;
}
