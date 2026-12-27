// Las palabras de un nombre, para reconocer a un repartidor en la descripción del banco («ACH CRE ANA MARIA EJEMPLO»). Sin base; prueba en `cobros-tiendas.test.ts`.

const RELLENO = new Set(["ACH", "CRE", "XPR", "XPRESS", "BANCA", "MOVIL", "TRANSFERENCIA", "DEPOSITO", "ATM", "DEP", "DEL", "LAS", "LOS", "PAGO", "BANCO", "GENERAL", "OFERFY", "KENKU", "NUVO", "OCEANS"]);

export function palabrasDeNombre(texto: string): string[] {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .split(/[^A-Z]+/)
    .filter((p) => p.length >= 3 && !RELLENO.has(p));
}
