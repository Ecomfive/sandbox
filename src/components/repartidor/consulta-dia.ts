/** `?dia=` para los enlaces del panel cuando se mira otro día de la semana (vacío si es hoy) y `?ficha=` si el delivery tiene varias cargas. */
export const consultaDia = (dia: string, hoy: string, ficha: string | null = null) => {
  const partes = [...(dia === hoy ? [] : [`dia=${dia}`]), ...(ficha ? [`ficha=${encodeURIComponent(ficha)}`] : [])];
  return partes.length ? `?${partes.join("&")}` : "";
};
