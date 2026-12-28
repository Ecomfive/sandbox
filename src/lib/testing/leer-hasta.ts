/** Lee el cuerpo por trozos y corta al pasar del tope: un sitio que no dice el tamaño no llena la memoria del servidor (28 dic 2026). */
export async function leerHasta(r: Response, maximo: number): Promise<Uint8Array> {
  if (!r.body) return new Uint8Array();
  const trozos: Uint8Array[] = [];
  let total = 0;
  const lector = r.body.getReader();
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    total += value.byteLength;
    if (total > maximo) {
      await lector.cancel().catch(() => undefined);
      throw new Error("El video pesa más de 100 MB.");
    }
    trozos.push(value);
  }
  const bytes = new Uint8Array(total);
  let desde = 0;
  for (const t of trozos) {
    bytes.set(t, desde);
    desde += t.byteLength;
  }
  return bytes;
}
