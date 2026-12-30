/**
 * Quién empezó a dar un permiso (QuickBooks, Gmail) y en qué espacio: va firmado y tiene que ser lo mismo al volver. Si a mitad de camino cambió de espacio en otra pestaña, el
 * permiso no se guarda en el equivocado. Con los espacios apagados es solo la persona, como siempre.
 */
export const quienConecta = (u: { id: string; espacio: { id: string } | null }): string => (u.espacio ? `${u.id}|${u.espacio.id}` : u.id);

/** El mismo permiso de Google, pedido para el correo de los bancos: el que se empezó para Facturas no sirve aquí, ni al revés. */
export const paraBancos = (quien: string): string => `bancos|${quien}`;
