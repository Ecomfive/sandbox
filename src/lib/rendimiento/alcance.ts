// Equipo › Rendimiento: a quién se le muestra. Rendimiento es de los administradores y trae a todo el equipo. Quien supervisa a los asesores (Pedidos de tienda ›
// Jornada, módulo `tienda-jornada`) y tiene además el permiso de Rendimiento lo abre, pero solo ve a los asesores de la jornada de sus tiendas (14 dic 2026, pedido de
// Jhokser para Beatriz). Sin base ni React, con prueba.

export type AlcanceRendimiento = "todo" | "asesores" | "ninguno";

export function alcanceDeRendimiento(esAdministrador: boolean, modulos: readonly string[]): AlcanceRendimiento {
  if (esAdministrador) return "todo";
  return modulos.includes("rendimiento") && modulos.includes("tienda-jornada") ? "asesores" : "ninguno";
}
