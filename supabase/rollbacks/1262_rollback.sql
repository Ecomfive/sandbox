-- Reversa de 1262 (aviso de la IA de iComfly sin créditos). El tipo «ia_icomfly» se deja en el check: quitarlo rompería los avisos ya guardados. Los avisos de ese tipo se pasan a «tarea».
update notificaciones_usuario set tipo = 'tarea' where tipo = 'ia_icomfly';
