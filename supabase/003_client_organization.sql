-- Müştərilər cədvəlinə Organization (Şirkət / Təşkilat) sütununun əlavə edilməsi
alter table public.clients
  add column if not exists organization text not null default '';
