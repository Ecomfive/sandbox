-- Reversa de 1229: quita los ejemplos y las instrucciones de Venezuela y la configuración si sigue apagada.
delete from confirmacion_ia_ejemplos e using paises p where p.id = e.pais_id and p.codigo = 'VE' and e.creado_por_nombre = 'Sistema' and e.origen = 'manual';
update confirmacion_ia_config c set instrucciones = null from paises p where p.id = c.pais_id and p.codigo = 'VE';
delete from confirmacion_ia_config c using paises p where p.id = c.pais_id and p.codigo = 'VE' and c.activa = false and c.enviar_mensajes = false;
notify pgrst, 'reload schema';
