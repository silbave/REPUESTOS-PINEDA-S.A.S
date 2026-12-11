-- REPEUSTOS PINEDA S.A.S. - Módulo 1: Catálogo maestro
-- Ejecutar en Supabase > SQL Editor. Revisar antes de aplicar en producción.

create extension if not exists pgcrypto;

create table if not exists public.categorias (
  id uuid primary key default gen_random_uuid(),
  nombre varchar(120) not null unique,
  descripcion text,
  activa boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.productos (
  id uuid primary key default gen_random_uuid(),
  codigo varchar(80) not null unique,
  descripcion_original varchar(500) not null,
  descripcion_estandarizada varchar(500),
  marca varchar(120),
  categoria varchar(120),
  unidad_medida varchar(30) not null default 'UND',
  referencia_fabricante varchar(120),
  stock_minimo numeric(14,3),
  stock_maximo numeric(14,3),
  punto_reorden numeric(14,3),
  iva_porcentaje numeric(5,2),
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint productos_stock_min_check check (stock_minimo is null or stock_minimo >= 0),
  constraint productos_stock_max_check check (stock_maximo is null or stock_maximo >= 0),
  constraint productos_reorden_check check (punto_reorden is null or punto_reorden >= 0),
  constraint productos_iva_check check (iva_porcentaje is null or (iva_porcentaje >= 0 and iva_porcentaje <= 100)),
  constraint productos_stock_range_check check (
    stock_minimo is null or stock_maximo is null or stock_minimo <= stock_maximo
  )
);

create index if not exists idx_productos_codigo on public.productos (codigo);
create index if not exists idx_productos_descripcion_original on public.productos using gin (to_tsvector('simple', coalesce(descripcion_original,'')));
create index if not exists idx_productos_descripcion_estandarizada on public.productos using gin (to_tsvector('simple', coalesce(descripcion_estandarizada,'')));
create index if not exists idx_productos_marca on public.productos (marca);
create index if not exists idx_productos_categoria on public.productos (categoria);

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_productos_updated_at on public.productos;
create trigger trg_productos_updated_at
before update on public.productos
for each row execute function public.set_updated_at();

alter table public.categorias enable row level security;
alter table public.productos enable row level security;

-- Permisos explicitos para la Data API: solo usuarios autenticados.
-- Las politicas RLS de abajo determinan las operaciones permitidas.
grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.categorias, public.productos to authenticated;

-- Para esta primera versión, solo usuarios autenticados pueden consultar y modificar.
-- Crear únicamente el usuario administrador desde Supabase Authentication.
drop policy if exists "auth_read_categories" on public.categorias;
create policy "auth_read_categories" on public.categorias
for select to authenticated using (true);

drop policy if exists "auth_manage_categories" on public.categorias;
create policy "auth_manage_categories" on public.categorias
for all to authenticated using (true) with check (true);

drop policy if exists "auth_read_products" on public.productos;
create policy "auth_read_products" on public.productos
for select to authenticated using (true);

drop policy if exists "auth_manage_products" on public.productos;
create policy "auth_manage_products" on public.productos
for all to authenticated using (true) with check (true);

insert into public.categorias (nombre) values
('Motor'), ('Frenos'), ('Suspensión y dirección'), ('Transmisión y embrague'),
('Eléctrico y electrónico'), ('Refrigeración'), ('Carrocería'),
('Lubricantes y consumibles'), ('Rodamientos'), ('Llantas y cámaras')
on conflict (nombre) do nothing;

-- No se cargan productos ficticios. Importar los registros reales después de depuración.
