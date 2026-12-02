import { PaginaCartera } from "@/components/cartera/pagina-cartera";

export const metadata = { title: "Cuentas por pagar" };

export const dynamic = "force-dynamic";

export default async function CuentasPorPagarPage({ searchParams }: { searchParams: Promise<{ pais?: string | string[] }> }) {
  const sp = await searchParams;
  return <PaginaCartera clase="pagar" pais={typeof sp.pais === "string" ? sp.pais : undefined} />;
}
