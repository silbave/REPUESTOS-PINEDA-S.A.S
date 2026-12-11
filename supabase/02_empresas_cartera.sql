-- =====================================================================
-- REPUESTOS PINEDA S.A.S. - Migración 02
-- Empresas/clientes, documentos, pagos/abonos, saldos, soportes,
-- roles, auditoría y ampliación del catálogo/inventario.
--
-- REQUISITO: haber ejecutado antes supabase/schema.sql (módulo 1).
-- Ejecutar UNA vez en Supabase > SQL Editor. Es seguro volver a
-- ejecutarlo: usa "if not exists" / "drop ... if exists".
-- No borra productos ni categorías existentes.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 1. ROLES DE USUARIO
--    admin    : puede leer y modificar todo.
--    consulta : solo puede leer (para empleados en el futuro).
--    Un usuario autenticado SIN fila en perfiles no ve nada.
-- ---------------------------------------------------------------------
create table if not exists public.perfiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nombre varchar(120),
  rol varchar(20) not null default 'consulta' check (rol in ('admin','consulta')),
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

create or replace function public.rol_actual()
returns text language sql stable security definer set search_path = public as $$
  select rol from public.perfiles where user_id = auth.uid() and activo
$$;

create or replace function public.es_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.rol_actual() = 'admin', false)
$$;

create or replace function public.tiene_acceso()
returns boolean language sql stable security definer set search_path = public as $$
  select public.rol_actual() is not null
$$;

revoke all on function public.rol_actual(), public.es_admin(), public.tiene_acceso() from public, anon;
grant execute on function public.rol_actual(), public.es_admin(), public.tiene_acceso() to authenticated;

-- Los usuarios que existen HOY en Authentication quedan como administradores.
-- (Hoy solo existe el administrador. Los usuarios que se creen después
--  NO tendrán acceso hasta que se les agregue una fila en perfiles.)
insert into public.perfiles (user_id, rol)
select id, 'admin' from auth.users
on conflict (user_id) do nothing;

alter table public.perfiles enable row level security;
drop policy if exists "perfiles_select" on public.perfiles;
create policy "perfiles_select" on public.perfiles for select to authenticated
  using (user_id = auth.uid() or public.es_admin());
drop policy if exists "perfiles_admin" on public.perfiles;
create policy "perfiles_admin" on public.perfiles for all to authenticated
  using (public.es_admin()) with check (public.es_admin());

-- ---------------------------------------------------------------------
-- 2. FUNCIONES COMUNES
-- ---------------------------------------------------------------------
create or replace function public.set_updated_fields()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  new.updated_by = auth.uid();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. CATÁLOGO: ajustar permisos y ampliar campos de inventario
-- ---------------------------------------------------------------------
-- La descripción original puede venir vacía desde World Office.
-- No se inventa: queda vacía y el producto se marca "pendiente".
alter table public.productos alter column descripcion_original drop not null;

alter table public.productos add column if not exists precio_venta_referencia numeric(14,2);
alter table public.productos add column if not exists existencias_referencia numeric(14,3);
alter table public.productos add column if not exists fecha_existencias date;
alter table public.productos add column if not exists estado_revision varchar(20) not null default 'pendiente';
alter table public.productos add column if not exists observaciones text;
alter table public.productos add column if not exists origen varchar(30) not null default 'manual';

do $$ begin
  alter table public.productos add constraint productos_estado_revision_check
    check (estado_revision in ('pendiente','revisado'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.productos add constraint productos_precio_check
    check (precio_venta_referencia is null or precio_venta_referencia >= 0);
exception when duplicate_object then null; end $$;

drop policy if exists "auth_read_categories" on public.categorias;
drop policy if exists "auth_manage_categories" on public.categorias;
drop policy if exists "auth_read_products" on public.productos;
drop policy if exists "auth_manage_products" on public.productos;
drop policy if exists "categorias_select" on public.categorias;
drop policy if exists "categorias_admin" on public.categorias;
drop policy if exists "productos_select" on public.productos;
drop policy if exists "productos_admin" on public.productos;

create policy "categorias_select" on public.categorias for select to authenticated using (public.tiene_acceso());
create policy "categorias_admin"  on public.categorias for all to authenticated using (public.es_admin()) with check (public.es_admin());
create policy "productos_select"  on public.productos  for select to authenticated using (public.tiene_acceso());
create policy "productos_admin"   on public.productos  for all to authenticated using (public.es_admin()) with check (public.es_admin());

-- ---------------------------------------------------------------------
-- 4. EMPRESAS / CLIENTES  (NO proveedores)
-- ---------------------------------------------------------------------
create table if not exists public.empresas (
  id uuid primary key default gen_random_uuid(),
  nombre varchar(200) not null,
  tipo_identificacion varchar(20) not null default 'NIT'
    check (tipo_identificacion in ('NIT','CC','CE','PASAPORTE','OTRO','POR_CONFIRMAR')),
  identificacion varchar(30),
  contacto varchar(150),
  telefono varchar(60),
  correo varchar(150),
  direccion varchar(250),
  ciudad varchar(100),
  plazo_pago_dias integer check (plazo_pago_dias is null or plazo_pago_dias >= 0),
  notas text,
  datos_por_confirmar boolean not null default false,
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  updated_by uuid
);

-- No permitir dos empresas con la misma identificación (ignorando puntos/guiones).
create unique index if not exists ux_empresas_identificacion
  on public.empresas (regexp_replace(identificacion, '[^0-9A-Za-z]', '', 'g'))
  where identificacion is not null and identificacion <> '';
create index if not exists idx_empresas_nombre on public.empresas (lower(nombre));

drop trigger if exists trg_empresas_updated on public.empresas;
create trigger trg_empresas_updated before update on public.empresas
for each row execute function public.set_updated_fields();

-- ---------------------------------------------------------------------
-- 5. DOCUMENTOS POR EMPRESA
--    tipo  : cotizacion | factura | cuenta_cobro | remision | recibo |
--            nota_credito | otro
--    estado: por_verificar | borrador | enviada | aceptada | facturada |
--            confirmada | anulada
--
--    REGLA DE SALDO: solo suman a la cartera los documentos tipo
--    factura o cuenta_cobro en estado 'confirmada'. Una cotización
--    NUNCA suma a la deuda, aunque esté 'aceptada' o 'facturada'.
--    'pagada' / 'parcialmente pagada' NO se marcan a mano: se calculan
--    con los pagos confirmados (ver vista v_documentos_saldo).
-- ---------------------------------------------------------------------
create table if not exists public.documentos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete restrict,
  tipo varchar(20) not null
    check (tipo in ('cotizacion','factura','cuenta_cobro','remision','recibo','nota_credito','otro')),
  numero varchar(50),
  fecha date,
  fecha_vencimiento date,
  placa varchar(20),
  kilometraje varchar(60),
  descripcion text,
  subtotal numeric(14,2) check (subtotal is null or subtotal >= 0),
  iva numeric(14,2) check (iva is null or iva >= 0),
  total numeric(14,2) check (total is null or total >= 0),
  estado varchar(20) not null default 'por_verificar'
    check (estado in ('por_verificar','borrador','enviada','aceptada','facturada','confirmada','anulada')),
  factura_electronica_ref varchar(50),
  factura_id uuid references public.documentos(id) on delete set null,
  observaciones text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  -- Estados permitidos según el tipo de documento
  constraint documentos_estado_tipo_check check (
    (tipo = 'cotizacion' and estado in ('por_verificar','borrador','enviada','aceptada','facturada','anulada'))
    or (tipo <> 'cotizacion' and estado in ('por_verificar','borrador','confirmada','anulada'))
  ),
  -- Un documento cobrable confirmado debe tener número, fecha y total
  constraint documentos_confirmado_completo check (
    estado <> 'confirmada' or (numero is not null and fecha is not null and total is not null)
  ),
  constraint documentos_vencimiento_check check (
    fecha_vencimiento is null or fecha is null or fecha_vencimiento >= fecha
  ),
  constraint documentos_no_autoreferencia check (factura_id is null or factura_id <> id)
);

create unique index if not exists ux_documentos_tipo_numero
  on public.documentos (tipo, numero) where numero is not null and numero <> '';
create index if not exists idx_documentos_empresa on public.documentos (empresa_id, fecha desc);
create index if not exists idx_documentos_estado on public.documentos (estado);
create index if not exists idx_documentos_factura on public.documentos (factura_id);
create index if not exists idx_documentos_placa on public.documentos (upper(placa));

-- Validar el vínculo cotización/remisión/nota crédito -> factura
create or replace function public.validar_documento()
returns trigger language plpgsql as $$
declare f record;
begin
  if new.factura_id is not null then
    if new.tipo not in ('cotizacion','remision','nota_credito','otro') then
      raise exception 'Solo cotizaciones, remisiones, notas crédito u otros pueden vincularse a una factura.';
    end if;
    select tipo, empresa_id into f from public.documentos where id = new.factura_id;
    if f.tipo not in ('factura','cuenta_cobro') then
      raise exception 'El documento vinculado debe ser una factura o cuenta de cobro.';
    end if;
    if f.empresa_id <> new.empresa_id then
      raise exception 'La factura vinculada pertenece a otra empresa.';
    end if;
  end if;
  if tg_op = 'UPDATE' and new.empresa_id <> old.empresa_id
     and exists (select 1 from public.aplicaciones_pago where documento_id = new.id) then
    raise exception 'No se puede cambiar la empresa de un documento que ya tiene pagos aplicados.';
  end if;
  if tg_op = 'UPDATE' and new.estado = 'anulada' and old.estado <> 'anulada'
     and exists (select 1 from public.aplicaciones_pago a join public.pagos p on p.id = a.pago_id
                  where a.documento_id = new.id and p.estado <> 'anulado') then
    raise exception 'Este documento tiene pagos aplicados. Primero anule o reasigne esos pagos.';
  end if;
  if tg_op = 'UPDATE' and new.total is distinct from old.total
     and coalesce(new.total,0) < (select coalesce(sum(a.valor),0) from public.aplicaciones_pago a
                                    join public.pagos p on p.id = a.pago_id
                                   where a.documento_id = new.id and p.estado <> 'anulado') then
    raise exception 'El nuevo total es menor que los pagos ya aplicados a este documento.';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 6. DETALLE (renglones) DE CADA DOCUMENTO
-- ---------------------------------------------------------------------
create table if not exists public.detalle_documento (
  id uuid primary key default gen_random_uuid(),
  documento_id uuid not null references public.documentos(id) on delete cascade,
  linea integer not null default 1,
  cantidad numeric(14,3) check (cantidad is null or cantidad >= 0),
  descripcion text not null,
  valor_unitario numeric(14,2) check (valor_unitario is null or valor_unitario >= 0),
  valor_total numeric(14,2) check (valor_total is null or valor_total >= 0),
  producto_id uuid references public.productos(id) on delete set null,
  por_confirmar boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists idx_detalle_documento on public.detalle_documento (documento_id, linea);

-- ---------------------------------------------------------------------
-- 7. PAGOS / ABONOS (movimientos separados)
--    estado: por_verificar | confirmado | anulado
--    Solo los pagos 'confirmado' reducen el saldo.
-- ---------------------------------------------------------------------
create table if not exists public.pagos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete restrict,
  fecha date not null,
  valor numeric(14,2) not null check (valor > 0),
  medio varchar(20) not null default 'transferencia'
    check (medio in ('efectivo','transferencia','consignacion','cheque','tarjeta','compensacion','otro')),
  referencia varchar(120),
  estado varchar(20) not null default 'por_verificar'
    check (estado in ('por_verificar','confirmado','anulado')),
  observaciones text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create index if not exists idx_pagos_empresa on public.pagos (empresa_id, fecha desc);

-- Cómo se reparte cada pago entre las facturas de la empresa
create table if not exists public.aplicaciones_pago (
  id uuid primary key default gen_random_uuid(),
  pago_id uuid not null references public.pagos(id) on delete cascade,
  documento_id uuid not null references public.documentos(id) on delete restrict,
  valor numeric(14,2) not null check (valor > 0),
  created_at timestamptz not null default now(),
  unique (pago_id, documento_id)
);
create index if not exists idx_aplicaciones_documento on public.aplicaciones_pago (documento_id);

create or replace function public.validar_aplicacion()
returns trigger language plpgsql as $$
declare p record; d record; aplicado_pago numeric; aplicado_doc numeric;
begin
  select * into p from public.pagos where id = new.pago_id;
  select * into d from public.documentos where id = new.documento_id;
  if d.tipo not in ('factura','cuenta_cobro') then
    raise exception 'Los pagos solo se aplican a facturas o cuentas de cobro (no a cotizaciones).';
  end if;
  if d.estado = 'anulada' then
    raise exception 'No se puede aplicar un pago a un documento anulado.';
  end if;
  if d.empresa_id <> p.empresa_id then
    raise exception 'El documento y el pago pertenecen a empresas diferentes.';
  end if;
  select coalesce(sum(valor),0) into aplicado_pago from public.aplicaciones_pago
   where pago_id = new.pago_id and id <> new.id;
  if aplicado_pago + new.valor > p.valor then
    raise exception 'La suma aplicada (%) supera el valor del pago (%).', aplicado_pago + new.valor, p.valor;
  end if;
  select coalesce(sum(a.valor),0) into aplicado_doc from public.aplicaciones_pago a
    join public.pagos x on x.id = a.pago_id
   where a.documento_id = new.documento_id and a.id <> new.id and x.estado <> 'anulado';
  if d.total is not null and aplicado_doc + new.valor > d.total then
    raise exception 'Con este abono el documento % quedaría pagado por encima de su total.', d.numero;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_aplicaciones_validar on public.aplicaciones_pago;
create trigger trg_aplicaciones_validar before insert or update on public.aplicaciones_pago
for each row execute function public.validar_aplicacion();

create or replace function public.validar_pago()
returns trigger language plpgsql as $$
begin
  if new.empresa_id <> old.empresa_id and exists (select 1 from public.aplicaciones_pago where pago_id = new.id) then
    raise exception 'No se puede cambiar la empresa de un pago que ya está aplicado a documentos.';
  end if;
  if new.valor < (select coalesce(sum(valor),0) from public.aplicaciones_pago where pago_id = new.id) then
    raise exception 'El valor del pago no puede ser menor que lo ya aplicado a documentos.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_pagos_validar on public.pagos;
create trigger trg_pagos_validar before update on public.pagos
for each row execute function public.validar_pago();
drop trigger if exists trg_pagos_updated on public.pagos;
create trigger trg_pagos_updated before update on public.pagos
for each row execute function public.set_updated_fields();

drop trigger if exists trg_documentos_validar on public.documentos;
create trigger trg_documentos_validar before insert or update on public.documentos
for each row execute function public.validar_documento();
drop trigger if exists trg_documentos_updated on public.documentos;
create trigger trg_documentos_updated before update on public.documentos
for each row execute function public.set_updated_fields();

-- ---------------------------------------------------------------------
-- 8. ARCHIVOS DE SOPORTE (fotos / PDF en Supabase Storage)
-- ---------------------------------------------------------------------
create table if not exists public.archivos_soporte (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete restrict,
  documento_id uuid references public.documentos(id) on delete restrict,
  pago_id uuid references public.pagos(id) on delete restrict,
  ruta_storage text not null unique,
  nombre_original varchar(255),
  tipo_mime varchar(100),
  tamano_bytes bigint,
  descripcion varchar(255),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index if not exists idx_soportes_documento on public.archivos_soporte (documento_id);
create index if not exists idx_soportes_pago on public.archivos_soporte (pago_id);
create index if not exists idx_soportes_empresa on public.archivos_soporte (empresa_id);

-- Bucket privado "soportes" (máx. 10 MB por archivo, imágenes y PDF)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('soportes', 'soportes', false, 10485760,
        array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf'])
on conflict (id) do nothing;

drop policy if exists "soportes_leer" on storage.objects;
create policy "soportes_leer" on storage.objects for select to authenticated
  using (bucket_id = 'soportes' and public.tiene_acceso());
drop policy if exists "soportes_subir" on storage.objects;
create policy "soportes_subir" on storage.objects for insert to authenticated
  with check (bucket_id = 'soportes' and public.es_admin());
drop policy if exists "soportes_modificar" on storage.objects;
create policy "soportes_modificar" on storage.objects for update to authenticated
  using (bucket_id = 'soportes' and public.es_admin());
drop policy if exists "soportes_borrar" on storage.objects;
create policy "soportes_borrar" on storage.objects for delete to authenticated
  using (bucket_id = 'soportes' and public.es_admin());

-- ---------------------------------------------------------------------
-- 9. AUDITORÍA: quién creó/modificó/borró qué y cuándo
-- ---------------------------------------------------------------------
create table if not exists public.auditoria (
  id bigint generated always as identity primary key,
  tabla varchar(60) not null,
  registro_id uuid,
  accion varchar(10) not null,
  usuario_id uuid,
  usuario_email varchar(255),
  antes jsonb,
  despues jsonb,
  fecha timestamptz not null default now()
);
create index if not exists idx_auditoria_registro on public.auditoria (tabla, registro_id, fecha desc);
create index if not exists idx_auditoria_fecha on public.auditoria (fecha desc);

create or replace function public.registrar_auditoria()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_email text; v_id uuid;
begin
  select email into v_email from auth.users where id = auth.uid();
  if tg_op = 'DELETE' then v_id := old.id; else v_id := new.id; end if;
  insert into public.auditoria (tabla, registro_id, accion, usuario_id, usuario_email, antes, despues)
  values (tg_table_name, v_id, tg_op, auth.uid(), v_email,
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end);
  return coalesce(new, old);
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['empresas','documentos','detalle_documento','pagos',
                           'aplicaciones_pago','archivos_soporte','productos','perfiles']
  loop
    execute format('drop trigger if exists trg_auditoria on public.%I', t);
    execute format('create trigger trg_auditoria after insert or update or delete on public.%I
                    for each row execute function public.registrar_auditoria()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 10. SEGURIDAD (RLS): leer = cualquier perfil activo; escribir = admin
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['empresas','documentos','detalle_documento','pagos',
                           'aplicaciones_pago','archivos_soporte']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "%s_select" on public.%I', t, t);
    execute format('create policy "%s_select" on public.%I for select to authenticated using (public.tiene_acceso())', t, t);
    execute format('drop policy if exists "%s_admin" on public.%I', t, t);
    execute format('create policy "%s_admin" on public.%I for all to authenticated using (public.es_admin()) with check (public.es_admin())', t, t);
  end loop;
end $$;

alter table public.auditoria enable row level security;
drop policy if exists "auditoria_select" on public.auditoria;
create policy "auditoria_select" on public.auditoria for select to authenticated using (public.es_admin());

-- ---------------------------------------------------------------------
-- 11. VISTAS DE SALDOS (respetan RLS: security_invoker)
-- ---------------------------------------------------------------------
drop view if exists public.v_estado_cuenta_empresas;
drop view if exists public.v_documentos_saldo;

create view public.v_documentos_saldo with (security_invoker = true) as
with pagado as (
  select a.documento_id, sum(a.valor) as valor
    from public.aplicaciones_pago a
    join public.pagos p on p.id = a.pago_id
   where p.estado = 'confirmado'
   group by a.documento_id
), notas as (
  select factura_id as documento_id, sum(total) as valor
    from public.documentos
   where tipo = 'nota_credito' and estado = 'confirmada' and factura_id is not null
   group by factura_id
), soportes as (
  select documento_id, count(*) as n from public.archivos_soporte
   where documento_id is not null group by documento_id
)
select d.*,
       e.nombre as empresa_nombre,
       (d.tipo in ('factura','cuenta_cobro') and d.estado = 'confirmada') as es_cobrable,
       case when d.tipo in ('factura','cuenta_cobro') and d.estado = 'confirmada'
            then coalesce(d.total,0) else 0 end as valor_cobrable,
       coalesce(pg.valor,0) as valor_pagado,
       coalesce(nc.valor,0) as valor_notas_credito,
       case when d.tipo in ('factura','cuenta_cobro') and d.estado = 'confirmada'
            then greatest(coalesce(d.total,0) - coalesce(pg.valor,0) - coalesce(nc.valor,0), 0)
            else 0 end as saldo,
       case
         when not (d.tipo in ('factura','cuenta_cobro') and d.estado = 'confirmada') then 'no_aplica'
         when coalesce(pg.valor,0) + coalesce(nc.valor,0) >= coalesce(d.total,0) then 'pagada'
         when coalesce(pg.valor,0) + coalesce(nc.valor,0) > 0 then 'parcial'
         else 'pendiente'
       end as estado_pago,
       case when d.tipo in ('factura','cuenta_cobro') and d.estado = 'confirmada'
            then (current_date - coalesce(d.fecha_vencimiento, d.fecha)) end as dias_vencido,
       coalesce(s.n,0) as num_soportes
  from public.documentos d
  join public.empresas e on e.id = d.empresa_id
  left join pagado pg on pg.documento_id = d.id
  left join notas nc on nc.documento_id = d.id
  left join soportes s on s.documento_id = d.id;

create view public.v_estado_cuenta_empresas with (security_invoker = true) as
with docs as (
  select empresa_id,
         sum(case when tipo = 'cotizacion' and estado <> 'anulada' then coalesce(total,0) else 0 end) as total_cotizado,
         count(*) filter (where tipo = 'cotizacion' and estado in ('borrador','enviada','aceptada')) as cotizaciones_abiertas,
         sum(case when tipo in ('factura','cuenta_cobro') and estado = 'confirmada' then coalesce(total,0) else 0 end) as total_facturado,
         sum(case when tipo = 'nota_credito' and estado = 'confirmada' then coalesce(total,0) else 0 end) as total_notas_credito,
         count(*) filter (where estado = 'por_verificar') as documentos_por_verificar,
         count(*) filter (where tipo in ('factura','cuenta_cobro') and estado = 'confirmada') as facturas_confirmadas,
         max(fecha) as ultimo_documento
    from public.documentos group by empresa_id
), pag as (
  select empresa_id,
         sum(valor) filter (where estado = 'confirmado') as total_pagado,
         count(*) filter (where estado = 'por_verificar') as pagos_por_verificar,
         sum(valor) filter (where estado = 'por_verificar') as valor_pagos_por_verificar,
         max(fecha) filter (where estado = 'confirmado') as ultimo_pago
    from public.pagos group by empresa_id
), apl as (
  select p.empresa_id, sum(a.valor) as total_aplicado
    from public.aplicaciones_pago a join public.pagos p on p.id = a.pago_id
   where p.estado = 'confirmado' group by p.empresa_id
)
select e.id as empresa_id, e.nombre, e.identificacion, e.activo, e.datos_por_confirmar,
       coalesce(d.total_cotizado,0) as total_cotizado,
       coalesce(d.cotizaciones_abiertas,0) as cotizaciones_abiertas,
       coalesce(d.total_facturado,0) as total_facturado,
       coalesce(d.total_notas_credito,0) as total_notas_credito,
       coalesce(p.total_pagado,0) as total_pagado,
       coalesce(p.total_pagado,0) - coalesce(a.total_aplicado,0) as pagos_sin_aplicar,
       coalesce(d.total_facturado,0) - coalesce(d.total_notas_credito,0) - coalesce(p.total_pagado,0) as saldo,
       coalesce(d.documentos_por_verificar,0) as documentos_por_verificar,
       coalesce(p.pagos_por_verificar,0) as pagos_por_verificar,
       coalesce(p.valor_pagos_por_verificar,0) as valor_pagos_por_verificar,
       coalesce(d.facturas_confirmadas,0) as facturas_confirmadas,
       d.ultimo_documento, p.ultimo_pago
  from public.empresas e
  left join docs d on d.empresa_id = e.id
  left join pag p on p.empresa_id = e.id
  left join apl a on a.empresa_id = e.id;

-- ---------------------------------------------------------------------
-- 12. PERMISOS PARA LA API (Data API). RLS decide qué se permite.
-- ---------------------------------------------------------------------
grant usage on schema public to authenticated;
grant select, insert, update, delete on table
  public.perfiles, public.empresas, public.documentos, public.detalle_documento,
  public.pagos, public.aplicaciones_pago, public.archivos_soporte
  to authenticated;
grant select on table public.auditoria to authenticated;
grant select on public.v_documentos_saldo, public.v_estado_cuenta_empresas to authenticated;

revoke all on table
  public.perfiles, public.empresas, public.documentos, public.detalle_documento,
  public.pagos, public.aplicaciones_pago, public.archivos_soporte, public.auditoria,
  public.v_documentos_saldo, public.v_estado_cuenta_empresas
  from anon;

-- Fin de la migración 02.
