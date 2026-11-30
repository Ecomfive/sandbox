-- Reversa de 0375 (videos reales en «Cuánto hay»). Los videos ya subidos quedan en el almacén; se verían como fotos rotas.
alter table tienda_cuanto_hay_fotos drop column if exists es_video;
update storage.buckets set file_size_limit = 15728640 where id = 'cuanto-hay-fotos';
notify pgrst, 'reload schema';
