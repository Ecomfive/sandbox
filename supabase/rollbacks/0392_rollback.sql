-- Reversa de 0392: quita la marca «Gestionado» de Logística (los pedidos vuelven a las listas de pendientes).
drop table if exists public.tienda_logistica_gestion;

notify pgrst, 'reload schema';
