// El color de cada espacio (1 ene 2027, pedido de Hernán: «Proveeduría X» en azul verdoso). Ecomfive conserva su morado; los demás espacios van en azul verdoso.
// Los dos layouts lo ponen en `<html data-marca>` y `globals.css` cambia las variables: ninguna pantalla pregunta de qué color es.
import { ESPACIO_1_ID, aislamientoActivo } from "@/lib/espacios/constantes";

export type Marca = "verdoso";

/** La marca del espacio; `undefined` = la de siempre (Ecomfive, los espacios apagados o nadie con sesión). */
export const marcaDe = (espacioId: string | null): Marca | undefined => (aislamientoActivo() && espacioId && espacioId !== ESPACIO_1_ID ? "verdoso" : undefined);
