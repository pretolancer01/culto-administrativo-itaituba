-- =====================================================================
-- Culto Administrativo — esquema do banco (Supabase / PostgreSQL)
-- Rode este arquivo INTEIRO uma vez no SQL Editor do Supabase.
-- Ele pode ser rodado de novo sem apagar dados (é idempotente).
-- Não contém nenhum dado sigiloso.
-- =====================================================================

-- gen_random_uuid() já vem no PostgreSQL 13+ (Supabase).

-- ---------------------------------------------------------------------
-- Utilidades
-- ---------------------------------------------------------------------
create or replace function public.normalizar(t text) returns text
language sql immutable as $$
  select regexp_replace(
           lower(translate(trim(coalesce(t, '')),
             'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
             'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn')),
           '\s+', ' ', 'g')
$$;

create or replace function public.limpar_nome(t text) returns text
language sql immutable as $$
  select regexp_replace(trim(coalesce(t, '')), '\s+', ' ', 'g')
$$;

-- ---------------------------------------------------------------------
-- Usuários autorizados (o login em si é do Supabase Auth)
-- ---------------------------------------------------------------------
create table if not exists public.usuarios_autorizados (
  email     text primary key,
  nome      text,
  criado_em timestamptz not null default now()
);

create or replace function public.email_atual() returns text
language sql stable as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

create or replace function public.autorizado() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.usuarios_autorizados
                 where lower(email) = public.email_atual())
$$;

create or replace function public.exigir_autorizacao() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.autorizado() then
    raise exception 'Acesso negado: usuário não autorizado.' using errcode = '42501';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------
create table if not exists public.configuracoes (
  id                int primary key default 1 check (id = 1),
  nome_igreja       text not null default 'Nome oficial da igreja (configurar)',
  subtitulo         text default '',
  logo              text,                         -- imagem em data URL (PNG/JPG)
  cidade            text not null default 'Itaituba – PA',
  titulo_documento  text not null default 'Culto Administrativo',
  pastor_presidente text not null default 'Pastor presidente (configurar)',
  cargo_assinatura  text not null default 'Pastor Presidente',
  atualizado_em     timestamptz not null default now()
);
insert into public.configuracoes (id) values (1) on conflict do nothing;

create table if not exists public.anos (
  id          serial primary key,
  ano         int not null unique,
  data_culto  date,
  status      text not null default 'aberto' check (status in ('aberto', 'fechado')),
  fechado_em  timestamptz,
  fechado_por text,
  snapshot    jsonb,                              -- lista final do ano fechado
  criado_em   timestamptz not null default now()
);

create table if not exists public.congregacoes (
  id        uuid primary key default gen_random_uuid(),
  nome      text not null,
  area      text,                                 -- opcional
  ordem     int not null default 0,
  ativa     boolean not null default true,
  criado_em timestamptz not null default now()
);

create table if not exists public.pessoas (
  id          uuid primary key default gen_random_uuid(),
  nome        text not null,                      -- nome curto, como aparece na tela e no documento
  nome_norm   text generated always as (public.normalizar(nome)) stored,
  nome_completo text,                             -- nome completo (busca e conferência)
  cargo       text,                               -- Pastor, Evangelista, Presbítero, Diácono, Auxiliar…
  congregacao_id uuid references public.congregacoes(id) on delete set null, -- onde congrega
  ativo       boolean not null default true,      -- false = retirado da lista
  novo_em_ano int,                                -- ano em que entrou como novo
  observacao  text,
  criado_em   timestamptz not null default now(),
  constraint pessoas_nome_unico unique (nome_norm)
);

alter table public.pessoas add column if not exists irma boolean not null default false;
alter table public.pessoas add column if not exists telefone text check (telefone is null or telefone ~ '^[1-9][0-9]{7,14}$');

create table if not exists public.alocacoes (
  id             uuid primary key default gen_random_uuid(),
  ano_id         int  not null references public.anos(id) on delete cascade,
  congregacao_id uuid not null references public.congregacoes(id) on delete cascade,
  pessoa_id      uuid references public.pessoas(id) on delete set null,
  -- aguardando = ainda sem decisão (Fica/Vaga) · vago = decidido que sai, aguardando dirigente
  situacao       text not null default 'aguardando'
                 check (situacao in ('aguardando', 'vago', 'permanece', 'remanejado', 'novo')),
  observacao     text,
  atualizado_em  timestamptz not null default now(),
  constraint alocacao_congregacao_unica unique (ano_id, congregacao_id),
  -- regra central: um dirigente nunca fica em duas congregações no mesmo ano
  constraint alocacao_pessoa_unica unique (ano_id, pessoa_id)
);

alter table public.alocacoes add column if not exists observacao_pulpito text check (char_length(observacao_pulpito) <= 500);

create table if not exists public.departamentos (
  id         uuid primary key default gen_random_uuid(),
  nome       text not null,
  tipo       text not null check (tipo in ('diretoria', 'geral', 'local')),
  ordem      int  not null default 0,
  ativo      boolean not null default true,
  pendente   boolean not null default false,
  observacao text,
  criado_em  timestamptz not null default now()
);

alter table public.departamentos add column if not exists departamento_pai_id uuid references public.departamentos(id) on delete set null;

create table if not exists public.lideres (
  id              uuid primary key default gen_random_uuid(),
  ano_id          int  not null references public.anos(id) on delete cascade,
  departamento_id uuid not null references public.departamentos(id) on delete cascade,
  nome            text not null,
  pessoa_id       uuid references public.pessoas(id) on delete set null, -- se vier do banco de obreiros
  ordem           int  not null default 0,
  criado_em       timestamptz not null default now()
);

create table if not exists public.auditoria (
  id          bigserial primary key,
  tabela      text not null,
  registro_id text,
  acao        text not null,
  antes       jsonb,
  depois      jsonb,
  usuario     text,
  quando      timestamptz not null default now(),
  revertido   boolean not null default false
);
create index if not exists auditoria_quando_idx on public.auditoria (quando desc);

create table if not exists public.backups (
  id        bigserial primary key,
  criado_em timestamptz not null default now(),
  motivo    text not null default 'automatico',
  usuario   text,
  dados     jsonb not null
);

-- Acesso somente leitura por código (pastores que acompanham a reunião)
create table if not exists public.acessos_leitura (
  id            uuid primary key default gen_random_uuid(),
  nome          text not null,
  codigo        text not null unique,
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now(),
  ultimo_acesso timestamptz
);
create table if not exists public.acessos_tentativas (
  id     bigserial primary key,
  quando timestamptz not null default now(),
  origem text,
  ok     boolean not null default false
);
create index if not exists acessos_tentativas_idx on public.acessos_tentativas (origem, quando);

-- ---------------------------------------------------------------------
-- Atualização de bancos criados com versões anteriores deste arquivo
-- (em banco novo estes comandos não mudam nada)
-- ---------------------------------------------------------------------
alter table public.pessoas add column if not exists nome_completo text;
alter table public.pessoas add column if not exists cargo text;
alter table public.pessoas add column if not exists congregacao_id uuid
  references public.congregacoes(id) on delete set null;
alter table public.lideres add column if not exists funcao varchar(80);

alter table public.lideres add column if not exists pessoa_id uuid
  references public.pessoas(id) on delete set null;
do $$
begin
  alter table public.alocacoes drop constraint if exists alocacoes_situacao_check;
  update public.alocacoes set situacao = case when pessoa_id is null then 'aguardando' else 'permanece' end
   where situacao not in ('aguardando', 'vago', 'permanece', 'remanejado', 'novo');
  alter table public.alocacoes add constraint alocacoes_situacao_check
    check (situacao in ('aguardando', 'vago', 'permanece', 'remanejado', 'novo'));
  alter table public.alocacoes alter column situacao set default 'aguardando';
  alter table public.departamentos drop constraint if exists departamentos_tipo_check;
  alter table public.departamentos add constraint departamentos_tipo_check
    check (tipo in ('diretoria', 'geral', 'local'));
end $$;

-- ---------------------------------------------------------------------
-- Auditoria automática: quem alterou, o quê e quando
-- ---------------------------------------------------------------------
create or replace function public.registrar_auditoria() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  u text := nullif(public.email_atual(), '');
begin
  if coalesce(current_setting('app.sem_auditoria', true), '') = 'on' then
    return coalesce(new, old);
  end if;
  u := coalesce(u, current_user);
  if tg_op = 'DELETE' then
    insert into auditoria (tabela, registro_id, acao, antes, usuario)
    values (tg_table_name, old.id::text, 'excluiu', to_jsonb(old), u);
    return old;
  elsif tg_op = 'UPDATE' then
    if (to_jsonb(old) - 'atualizado_em') = (to_jsonb(new) - 'atualizado_em') then
      return new;
    end if;
    insert into auditoria (tabela, registro_id, acao, antes, depois, usuario)
    values (tg_table_name, new.id::text, 'alterou', to_jsonb(old), to_jsonb(new), u);
    return new;
  else
    insert into auditoria (tabela, registro_id, acao, depois, usuario)
    values (tg_table_name, new.id::text, 'incluiu', to_jsonb(new), u);
    return new;
  end if;
end $$;

create or replace function public.tocar_atualizado() returns trigger
language plpgsql as $$
begin new.atualizado_em := now(); return new; end $$;

do $$
declare t text;
begin
  foreach t in array array['configuracoes','anos','congregacoes','pessoas',
                           'alocacoes','departamentos','lideres'] loop
    execute format('drop trigger if exists auditoria_%1$s on public.%1$I', t);
    execute format('create trigger auditoria_%1$s after insert or update or delete on public.%1$I
                    for each row execute function public.registrar_auditoria()', t);
  end loop;
end $$;

drop trigger if exists tocar_alocacoes on public.alocacoes;
create trigger tocar_alocacoes before update on public.alocacoes
  for each row execute function public.tocar_atualizado();
drop trigger if exists tocar_configuracoes on public.configuracoes;
create trigger tocar_configuracoes before update on public.configuracoes
  for each row execute function public.tocar_atualizado();

-- ---------------------------------------------------------------------
-- Funções auxiliares de ano
-- ---------------------------------------------------------------------
create or replace function public.ano_anterior_id(p_ano_id int) returns int
language sql stable security definer set search_path = public as $$
  select a2.id from anos a1 join anos a2 on a2.ano < a1.ano
  where a1.id = p_ano_id order by a2.ano desc limit 1
$$;

create or replace function public.exigir_ano_aberto(p_ano_id int) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from anos where id = p_ano_id and status = 'aberto') then
    raise exception 'Este ano está fechado. Reabra o ano para fazer alterações.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- REGRA CENTRAL: definir o dirigente de uma congregação (modelo Fica / Vaga)
--  * o ano novo começa com todas as congregações "aguardando decisão"
--  * nome já cadastrado  -> usa a pessoa (se já estava em outra congregação
--    neste ano, sai de lá e aquela fica "vago")
--  * se a pessoa era dirigente de outra congregação no ano anterior e lá
--    ainda não houve decisão, aquela congregação fica "vago" automaticamente
--  * nome não cadastrado -> cria pessoa nova (marcada como nova)
--  * dirigente que estava na congregação -> volta para os disponíveis
-- ---------------------------------------------------------------------
create or replace function public.definir_dirigente(
  p_ano_id int, p_congregacao_id uuid, p_nome text, p_pessoa_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_nome      text := limpar_nome(p_nome);
  v_ano       int;
  v_pessoa    pessoas%rowtype;
  v_novo_cad  boolean := false;
  v_anterior  uuid;
  v_origem    uuid;
  v_prev      int;
  v_situacao  text;
  v_cong_prev uuid;
  v_vagou     uuid;
begin
  perform exigir_autorizacao();
  perform exigir_ano_aberto(p_ano_id);
  select ano into v_ano from anos where id = p_ano_id;

  if p_pessoa_id is null and v_nome = '' then
    return limpar_congregacao(p_ano_id, p_congregacao_id);
  end if;

  if p_pessoa_id is not null then
    select * into v_pessoa from pessoas where id = p_pessoa_id;
  end if;
  if v_pessoa.id is null then
    select * into v_pessoa from pessoas where nome_norm = normalizar(v_nome);
  end if;
  if v_pessoa.id is null then
    insert into pessoas (nome, novo_em_ano) values (v_nome, v_ano) returning * into v_pessoa;
    v_novo_cad := true;
  elsif not v_pessoa.ativo then
    update pessoas set ativo = true where id = v_pessoa.id;
  end if;

  -- trava a linha da congregação de destino
  select pessoa_id into v_anterior from alocacoes
   where ano_id = p_ano_id and congregacao_id = p_congregacao_id for update;

  if v_anterior = v_pessoa.id then
    return jsonb_build_object('pessoa_id', v_pessoa.id, 'nome', v_pessoa.nome, 'sem_mudanca', true);
  end if;

  -- sai da congregação onde estava neste ano (que fica vaga)
  update alocacoes set pessoa_id = null, situacao = 'vago'
   where ano_id = p_ano_id and pessoa_id = v_pessoa.id
         and congregacao_id <> p_congregacao_id
  returning congregacao_id into v_origem;

  -- situação automática em relação ao ano anterior
  v_prev := ano_anterior_id(p_ano_id);
  select congregacao_id into v_cong_prev from alocacoes
   where ano_id = v_prev and pessoa_id = v_pessoa.id;
  if v_cong_prev = p_congregacao_id then
    v_situacao := 'permanece';
  elsif v_cong_prev is not null then
    v_situacao := 'remanejado';
    -- a congregação dele no ano anterior, se ainda aguardava decisão, fica vaga
    update alocacoes set situacao = 'vago'
     where ano_id = p_ano_id and congregacao_id = v_cong_prev
           and pessoa_id is null and situacao = 'aguardando'
    returning congregacao_id into v_vagou;
  else
    v_situacao := 'novo';
  end if;

  insert into alocacoes (ano_id, congregacao_id, pessoa_id, situacao)
  values (p_ano_id, p_congregacao_id, v_pessoa.id, v_situacao)
  on conflict (ano_id, congregacao_id)
  do update set pessoa_id = excluded.pessoa_id, situacao = excluded.situacao;

  return jsonb_build_object(
    'pessoa_id', v_pessoa.id,
    'nome', v_pessoa.nome,
    'novo_cadastro', v_novo_cad,
    'situacao', v_situacao,
    'saiu_de', (select nome from congregacoes where id = v_origem),
    'vagou', (select nome from congregacoes where id = v_vagou),
    'anterior', (select nome from pessoas where id = v_anterior));
end $$;

-- Botão "Vaga" (e o ✕ do dirigente escolhido): a congregação fica vaga,
-- aguardando dirigente; quem estava nela volta para os disponíveis.
create or replace function public.limpar_congregacao(p_ano_id int, p_congregacao_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_anterior uuid;
begin
  perform exigir_autorizacao();
  perform exigir_ano_aberto(p_ano_id);
  select pessoa_id into v_anterior from alocacoes
   where ano_id = p_ano_id and congregacao_id = p_congregacao_id for update;
  insert into alocacoes (ano_id, congregacao_id, pessoa_id, situacao)
  values (p_ano_id, p_congregacao_id, null, 'vago')
  on conflict (ano_id, congregacao_id) do update set pessoa_id = null, situacao = 'vago';
  return jsonb_build_object('anterior', (select nome from pessoas where id = v_anterior));
end $$;

-- Botão "Fica": o dirigente do ano anterior continua na mesma congregação.
create or replace function public.decidir_fica(p_ano_id int, p_congregacao_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_prev int; v_p uuid; v_outra uuid; v_anterior uuid;
begin
  perform exigir_autorizacao();
  perform exigir_ano_aberto(p_ano_id);
  v_prev := ano_anterior_id(p_ano_id);
  select pessoa_id into v_p from alocacoes where ano_id = v_prev and congregacao_id = p_congregacao_id;
  if v_p is null then
    raise exception 'Esta congregação não tinha dirigente no ano anterior.';
  end if;
  select congregacao_id into v_outra from alocacoes
   where ano_id = p_ano_id and pessoa_id = v_p and congregacao_id <> p_congregacao_id;
  if v_outra is not null then
    raise exception '% já foi escolhido para %. Desfaça lá primeiro.',
      (select nome from pessoas where id = v_p), (select nome from congregacoes where id = v_outra);
  end if;
  select pessoa_id into v_anterior from alocacoes
   where ano_id = p_ano_id and congregacao_id = p_congregacao_id for update;
  insert into alocacoes (ano_id, congregacao_id, pessoa_id, situacao)
  values (p_ano_id, p_congregacao_id, v_p, 'permanece')
  on conflict (ano_id, congregacao_id) do update set pessoa_id = excluded.pessoa_id, situacao = 'permanece';
  return jsonb_build_object('nome', (select nome from pessoas where id = v_p),
    'anterior', (select nome from pessoas where id = v_anterior and id <> v_p));
end $$;

-- "Desfazer" da tela: volta as congregações indicadas para como estavam.
-- p_estado: [{"congregacao_id": "...", "pessoa_id": "..." ou null, "situacao": "..."}]
create or replace function public.restaurar_alocacoes(p_ano_id int, p_estado jsonb)
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_autorizacao();
  perform exigir_ano_aberto(p_ano_id);
  update alocacoes a set pessoa_id = null
    from jsonb_to_recordset(p_estado) x(congregacao_id uuid, pessoa_id uuid, situacao text)
   where a.ano_id = p_ano_id and a.congregacao_id = x.congregacao_id and a.pessoa_id is not null;
  begin
    update alocacoes a set pessoa_id = x.pessoa_id, situacao = x.situacao
      from jsonb_to_recordset(p_estado) x(congregacao_id uuid, pessoa_id uuid, situacao text)
     where a.ano_id = p_ano_id and a.congregacao_id = x.congregacao_id;
  exception when unique_violation then
    raise exception 'Não foi possível desfazer: um dos nomes já está em outra congregação neste ano.';
  end;
end $$;

-- Cadastra (ou reativa) um nome na lista de espera, sem alocar
create or replace function public.adicionar_espera(p_nome text, p_observacao text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_nome text := limpar_nome(p_nome);
  v_p pessoas%rowtype;
  v_ano int;
begin
  perform exigir_autorizacao();
  if v_nome = '' then raise exception 'Informe um nome.'; end if;
  select * into v_p from pessoas where nome_norm = normalizar(v_nome);
  if v_p.id is not null then
    update pessoas set ativo = true,
           observacao = coalesce(nullif(p_observacao, ''), observacao)
     where id = v_p.id;
    return jsonb_build_object('pessoa_id', v_p.id, 'nome', v_p.nome, 'ja_existia', true);
  end if;
  select ano into v_ano from anos where status = 'aberto' order by ano desc limit 1;
  insert into pessoas (nome, observacao, novo_em_ano)
  values (v_nome, nullif(p_observacao, ''), v_ano) returning * into v_p;
  return jsonb_build_object('pessoa_id', v_p.id, 'nome', v_p.nome, 'ja_existia', false);
end $$;

-- ---------------------------------------------------------------------
-- Abrir / fechar ano
-- ---------------------------------------------------------------------
create or replace function public.abrir_ano(p_ano int, p_data date) returns int
language plpgsql security definer set search_path = public as $$
declare v_novo int; v_base int;
begin
  perform exigir_autorizacao();
  if exists (select 1 from anos where ano = p_ano) then
    raise exception 'O ano % já existe.', p_ano;
  end if;
  select id into v_base from anos where ano < p_ano order by ano desc limit 1;
  insert into anos (ano, data_culto, status) values (p_ano, p_data, 'aberto') returning id into v_novo;

  -- todas as congregações começam "aguardando decisão" (Fica / Vaga);
  -- os dirigentes do ano anterior aparecem ao lado para a decisão
  insert into alocacoes (ano_id, congregacao_id, pessoa_id, situacao)
  select v_novo, c.id, null, 'aguardando'
    from congregacoes c
   where c.ativa;

  insert into lideres (ano_id, departamento_id, nome, pessoa_id, ordem, funcao)
  select v_novo, l.departamento_id, l.nome, l.pessoa_id, l.ordem, l.funcao
    from lideres l join departamentos d on d.id = l.departamento_id and d.ativo
   where l.ano_id = v_base;

  perform fazer_backup('abertura do ano ' || p_ano);
  return v_novo;
end $$;

alter table public.alocacoes add column if not exists vice_dirigente varchar(150);

create or replace function public.definir_vice_dirigente(
  p_ano_id int, p_congregacao_id uuid, p_nome text
) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_autorizacao();
  perform exigir_ano_aberto(p_ano_id);
  if p_nome is null then
    update alocacoes set vice_dirigente = null
      where ano_id = p_ano_id and congregacao_id = p_congregacao_id
        and vice_dirigente is not null;
  else
    insert into alocacoes (ano_id, congregacao_id, situacao, vice_dirigente)
    values (p_ano_id, p_congregacao_id, 'aguardando', p_nome)
    on conflict (ano_id, congregacao_id) do update
       set vice_dirigente = excluded.vice_dirigente
     where alocacoes.vice_dirigente is distinct from excluded.vice_dirigente;
  end if;
end $$;

revoke execute on function public.definir_vice_dirigente(int, uuid, text) from public, anon;
grant execute on function public.definir_vice_dirigente(int, uuid, text) to authenticated;

create or replace function public.montar_lista_final(p_ano_id int) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'ano', a.ano,
    'data_culto', a.data_culto,
    'gerado_em', now(),
    'congregacoes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'nome', c.nome, 'area', c.area, 'ordem', c.ordem,
               'dirigente', p.nome, 'situacao', al.situacao)
             order by c.ordem, c.nome)
        from congregacoes c
        left join alocacoes al on al.congregacao_id = c.id and al.ano_id = a.id
        left join pessoas p on p.id = al.pessoa_id
       where c.ativa), '[]'::jsonb),
    'departamentos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'nome', concat_ws(' — ', (select pai.nome from departamentos pai where pai.id=d.departamento_pai_id), d.nome), 'tipo', d.tipo, 'ordem', d.ordem, 'pendente', d.pendente, 'observacao', d.observacao,
               'lideres', coalesce((select jsonb_agg(l.nome order by l.ordem, l.criado_em)
                                      from lideres l
                                     where l.departamento_id = d.id and l.ano_id = a.id),
                                   '[]'::jsonb))
             order by d.tipo, d.ordem, d.nome)
        from departamentos d where d.ativo), '[]'::jsonb))
  from anos a where a.id = p_ano_id
$$;

create or replace function public.fechar_ano(p_ano_id int) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_autorizacao();
  update anos set status = 'fechado', fechado_em = now(), fechado_por = email_atual(),
                  snapshot = montar_lista_final(p_ano_id)
   where id = p_ano_id;
  perform fazer_backup('fechamento do ano ' || (select ano from anos where id = p_ano_id));
end $$;

-- Recomeçar as decisões de um ano aberto: todas as congregações voltam a
-- "aguardando decisão"; opcionalmente os líderes dos departamentos voltam a
-- ser os do ano anterior. Faz um backup antes (pode voltar em Mais -> Backups).
create or replace function public.recomecar_ano(p_ano_id int, p_lideres boolean default true)
returns void
language plpgsql security definer set search_path = public as $$
declare v_base int; v_ano int;
begin
  perform exigir_autorizacao();
  perform exigir_ano_aberto(p_ano_id);
  select ano into v_ano from anos where id = p_ano_id;
  perform fazer_backup('antes de recomeçar ' || v_ano);
  update alocacoes set pessoa_id = null, situacao = 'aguardando' where ano_id = p_ano_id;
  if p_lideres then
    v_base := ano_anterior_id(p_ano_id);
    delete from lideres where ano_id = p_ano_id;
    if v_base is not null then
      insert into lideres (ano_id, departamento_id, nome, pessoa_id, ordem, funcao)
      select p_ano_id, l.departamento_id, l.nome, l.pessoa_id, l.ordem, l.funcao
        from lideres l join departamentos d on d.id = l.departamento_id and d.ativo
       where l.ano_id = v_base;
    end if;
  end if;
end $$;

create or replace function public.reabrir_ano(p_ano_id int) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_autorizacao();
  update anos set status = 'aberto' where id = p_ano_id;
end $$;

-- ---------------------------------------------------------------------
-- Importação da lista inicial (congregações + dirigentes atuais)
-- p_linhas: [{"congregacao": "...", "dirigente": "...", "area": "...",
--             "cargo": "...", "nome_completo": "..."}]  (cargo e nome completo opcionais)
-- ---------------------------------------------------------------------
create or replace function public.importar_lista(p_ano_id int, p_linhas jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_c uuid; v_ordem int; v_n int := 0; v_p uuid; v_nome text; v_ano int;
begin
  perform exigir_autorizacao();
  select ano into v_ano from anos where id = p_ano_id;
  select coalesce(max(ordem), 0) into v_ordem from congregacoes;
  for r in select * from jsonb_array_elements(p_linhas) loop
    continue when limpar_nome(r ->> 'congregacao') = '';
    select id into v_c from congregacoes
     where normalizar(nome) = normalizar(r ->> 'congregacao') limit 1;
    if v_c is null then
      v_ordem := v_ordem + 1;
      insert into congregacoes (nome, area, ordem)
      values (limpar_nome(r ->> 'congregacao'), nullif(limpar_nome(r ->> 'area'), ''), v_ordem)
      returning id into v_c;
    elsif nullif(limpar_nome(r ->> 'area'), '') is not null then
      update congregacoes set area = limpar_nome(r ->> 'area'), ativa = true where id = v_c;
    end if;

    v_nome := limpar_nome(r ->> 'dirigente');
    v_p := null;
    if v_nome <> '' then
      select id into v_p from pessoas where nome_norm = normalizar(v_nome);
      if v_p is null then
        insert into pessoas (nome, nome_completo, cargo)
        values (v_nome, nullif(limpar_nome(r ->> 'nome_completo'), ''), nullif(limpar_nome(r ->> 'cargo'), ''))
        returning id into v_p;
      else
        update pessoas set
          nome_completo = coalesce(nullif(limpar_nome(r ->> 'nome_completo'), ''), nome_completo),
          cargo = coalesce(nullif(limpar_nome(r ->> 'cargo'), ''), cargo)
         where id = v_p;
      end if;
      update alocacoes set pessoa_id = null where ano_id = p_ano_id and pessoa_id = v_p;
    end if;
    insert into alocacoes (ano_id, congregacao_id, pessoa_id, situacao)
    values (p_ano_id, v_c, v_p, case when v_p is null then 'aguardando' else 'permanece' end)
    on conflict (ano_id, congregacao_id)
    do update set pessoa_id = excluded.pessoa_id, situacao = excluded.situacao;
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('linhas', v_n);
end $$;

-- Primeiro uso: grava os dirigentes atuais no ano-base, fecha esse ano
-- e abre o ano do próximo culto já partindo dessa lista.
create or replace function public.configuracao_inicial(
  p_ano_base int, p_linhas jsonb, p_ano_novo int, p_data date) returns int
language plpgsql security definer set search_path = public as $$
declare v_base int;
begin
  perform exigir_autorizacao();
  if exists (select 1 from anos) then
    raise exception 'A configuração inicial já foi feita.';
  end if;
  insert into anos (ano, status) values (p_ano_base, 'aberto') returning id into v_base;
  perform importar_lista(v_base, p_linhas);
  perform fechar_ano(v_base);
  return abrir_ano(p_ano_novo, p_data);
end $$;

-- Banco de obreiros (com ou sem congregação dirigida)
-- p_linhas: [{"nome": "...", "nome_completo": "...", "cargo": "...", "congregacao": "..."}]
-- "congregacao" é onde o obreiro congrega (opcional). Nomes já cadastrados são atualizados.
create or replace function public.importar_obreiros(p_linhas jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_nome text; v_p uuid; v_c uuid; v_novos int := 0; v_atual int := 0; v_ano int;
begin
  perform exigir_autorizacao();
  select ano into v_ano from anos where status = 'aberto' order by ano desc limit 1;
  for r in select * from jsonb_array_elements(p_linhas) loop
    v_nome := limpar_nome(r ->> 'nome');
    continue when v_nome = '';
    v_c := null;
    if nullif(limpar_nome(r ->> 'congregacao'), '') is not null then
      select id into v_c from congregacoes where normalizar(nome) = normalizar(r ->> 'congregacao') limit 1;
    end if;
    select id into v_p from pessoas where nome_norm = normalizar(v_nome);
    if v_p is null then
      insert into pessoas (nome, nome_completo, cargo, congregacao_id)
      values (v_nome, nullif(limpar_nome(r ->> 'nome_completo'), ''), nullif(limpar_nome(r ->> 'cargo'), ''), v_c);
      v_novos := v_novos + 1;
    else
      update pessoas set
        nome_completo = coalesce(nullif(limpar_nome(r ->> 'nome_completo'), ''), nome_completo),
        cargo = coalesce(nullif(limpar_nome(r ->> 'cargo'), ''), cargo),
        congregacao_id = coalesce(v_c, congregacao_id),
        ativo = true
       where id = v_p;
      v_atual := v_atual + 1;
    end if;
  end loop;
  return jsonb_build_object('novos', v_novos, 'atualizados', v_atual);
end $$;

-- ---------------------------------------------------------------------
-- Acesso somente leitura por código (sem e-mail e sem senha)
-- O editor cria um código para cada pastor; o pastor digita o código na
-- tela de entrada e acompanha tudo ao vivo, sem poder alterar nada.
-- ---------------------------------------------------------------------
create or replace function public.criar_acesso(p_nome text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_alfa text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   -- sem 0/O, 1/I/L
  v_cod text; b bytea; i int; v_id uuid; v_nome text := limpar_nome(p_nome);
begin
  perform exigir_autorizacao();
  if v_nome = '' then raise exception 'Informe o nome do pastor.'; end if;
  loop
    b := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    v_cod := '';
    foreach i in array array[0, 1, 2, 3, 4, 5, 10, 11] loop   -- bytes aleatórios do UUID
      v_cod := v_cod || substr(v_alfa, (get_byte(b, i) % 31) + 1, 1);
    end loop;
    exit when not exists (select 1 from acessos_leitura where codigo = v_cod);
  end loop;
  insert into acessos_leitura (nome, codigo) values (v_nome, v_cod) returning id into v_id;
  return jsonb_build_object('id', v_id, 'nome', v_nome, 'codigo', v_cod);
end $$;

-- Chamado pelo aparelho do pastor (sem login). Devolve os dados só com código válido.
-- p_versao: versão que o aparelho já tem; se nada mudou, devolve só a versão.
create or replace function public.leitura_dados(p_codigo text, p_versao bigint default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_cod text := upper(regexp_replace(coalesce(p_codigo, ''), '[^A-Za-z0-9]', '', 'g'));
  v_acesso acessos_leitura%rowtype;
  v_origem text;
  v_versao bigint;
begin
  begin
    v_origem := split_part(nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-forwarded-for', ',', 1);
  exception when others then v_origem := null;
  end;
  v_origem := coalesce(nullif(trim(v_origem), ''), 'desconhecida');

  -- proteção contra tentativas em série
  if (select count(*) from acessos_tentativas
       where origem = v_origem and not ok and quando > now() - interval '15 minutes') >= 10 then
    return jsonb_build_object('erro', 'Muitas tentativas com código errado. Aguarde 15 minutos e tente de novo.');
  end if;

  select * into v_acesso from acessos_leitura where codigo = v_cod and ativo;
  if v_acesso.id is null then
    insert into acessos_tentativas (origem, ok) values (v_origem, false);
    delete from acessos_tentativas where quando < now() - interval '1 day';
    return jsonb_build_object('erro', 'Código inválido ou cancelado.', 'invalido', true);
  end if;
  if v_acesso.ultimo_acesso is null or v_acesso.ultimo_acesso < now() - interval '5 minutes' then
    update acessos_leitura set ultimo_acesso = now() where id = v_acesso.id;
  end if;

  select coalesce(max(id), 0) into v_versao from auditoria;
  if p_versao is not null and p_versao = v_versao then
    return jsonb_build_object('versao', v_versao, 'nome', v_acesso.nome, 'sem_mudanca', true);
  end if;
  return jsonb_build_object(
    'versao', v_versao,
    'nome', v_acesso.nome,
    'db', jsonb_build_object(
      'configuracoes', (select to_jsonb(t) from configuracoes t where id = 1),
      'anos',          (select coalesce(jsonb_agg(to_jsonb(t) order by ano), '[]') from anos t),
      'congregacoes',  (select coalesce(jsonb_agg(to_jsonb(t) order by ordem), '[]') from congregacoes t),
      'pessoas',       (select coalesce(jsonb_agg(to_jsonb(t) - 'nome_norm' - 'telefone' order by nome), '[]') from pessoas t),
      'alocacoes',     (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from alocacoes t),
      'departamentos', (select coalesce(jsonb_agg(to_jsonb(t) order by tipo, ordem), '[]') from departamentos t),
      'lideres',       (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from lideres t)));
end $$;

-- ---------------------------------------------------------------------
-- Backups (automáticos e manuais) e restauração
-- ---------------------------------------------------------------------
create or replace function public.dados_completos() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  -- o agendador (sem usuário) pode chamar; usuário logado precisa estar autorizado
  if email_atual() <> '' then perform exigir_autorizacao(); end if;
  return jsonb_build_object(
    'versao', 1,
    'gerado_em', now(),
    'configuracoes', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from configuracoes t),
    'anos',          (select coalesce(jsonb_agg(to_jsonb(t) order by ano), '[]') from anos t),
    'congregacoes',  (select coalesce(jsonb_agg(to_jsonb(t) order by ordem), '[]') from congregacoes t),
    'pessoas',       (select coalesce(jsonb_agg(to_jsonb(t) - 'nome_norm' order by nome), '[]') from pessoas t),
    'alocacoes',     (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from alocacoes t),
    'departamentos', (select coalesce(jsonb_agg(to_jsonb(t) order by tipo, ordem), '[]') from departamentos t),
    'lideres',       (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from lideres t));
end $$;

create or replace function public.fazer_backup(p_motivo text default 'manual') returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  -- pode ser chamado pelo agendador (sem usuário) ou por usuário autorizado
  if email_atual() <> '' then perform exigir_autorizacao(); end if;
  insert into backups (motivo, usuario, dados)
  values (p_motivo, nullif(email_atual(), ''), dados_completos()) returning id into v_id;
  return v_id;
end $$;

-- Backup automático: só grava se houve alteração desde o último backup.
-- Guarda 90 dias de backups automáticos; os manuais ficam para sempre.
create or replace function public.backup_automatico() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from auditoria
              where quando > coalesce((select max(criado_em) from backups), '-infinity')) then
    perform fazer_backup('automatico');
  end if;
  delete from backups where motivo = 'automatico' and criado_em < now() - interval '90 days';
end $$;

create or replace function public.restaurar_dados(p_dados jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_autorizacao();
  if p_dados ->> 'versao' is null then raise exception 'Arquivo de backup inválido.'; end if;
  perform fazer_backup('antes de restaurar');
  perform set_config('app.sem_auditoria', 'on', true);

  delete from lideres; delete from alocacoes; delete from departamentos;
  delete from pessoas; delete from congregacoes; delete from anos;

  update configuracoes c set
    nome_igreja = x.nome_igreja, subtitulo = x.subtitulo, logo = x.logo, cidade = x.cidade,
    titulo_documento = x.titulo_documento, pastor_presidente = x.pastor_presidente,
    cargo_assinatura = x.cargo_assinatura
  from jsonb_populate_recordset(null::configuracoes, p_dados -> 'configuracoes') x where c.id = 1;

  insert into anos select * from jsonb_populate_recordset(null::anos, p_dados -> 'anos');
  insert into congregacoes select * from jsonb_populate_recordset(null::congregacoes, p_dados -> 'congregacoes');
  insert into pessoas (id, nome, nome_completo, cargo, congregacao_id, ativo, novo_em_ano, observacao, criado_em, irma, telefone)
    select id, nome, nome_completo, cargo, congregacao_id, ativo, novo_em_ano, observacao, criado_em, coalesce(irma, false), telefone
      from jsonb_populate_recordset(null::pessoas, p_dados -> 'pessoas');
  insert into alocacoes select * from jsonb_populate_recordset(null::alocacoes, p_dados -> 'alocacoes');
  insert into departamentos select * from jsonb_populate_recordset(null::departamentos, p_dados -> 'departamentos');
  insert into lideres select * from jsonb_populate_recordset(null::lideres, p_dados -> 'lideres');
  perform setval(pg_get_serial_sequence('public.anos', 'id'), greatest((select max(id) from anos), 1));

  perform set_config('app.sem_auditoria', 'off', true);
  insert into auditoria (tabela, acao, usuario, depois)
  values ('sistema', 'restaurou backup', email_atual(), jsonb_build_object('gerado_em', p_dados -> 'gerado_em'));
end $$;

create or replace function public.restaurar_backup(p_backup_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  perform exigir_autorizacao();
  select dados into v from backups where id = p_backup_id;
  if v is null then raise exception 'Backup não encontrado.'; end if;
  perform restaurar_dados(v);
end $$;

-- ---------------------------------------------------------------------
-- Desfazer uma alteração específica do histórico
-- ---------------------------------------------------------------------
create or replace function public.colunas_editaveis(p_tabela text) returns text
language sql stable as $$
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
    from information_schema.columns
   where table_schema = 'public' and table_name = p_tabela and is_generated = 'NEVER'
$$;

create or replace function public.reverter_alteracao(p_auditoria_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r auditoria%rowtype; cols text;
begin
  perform exigir_autorizacao();
  select * into r from auditoria where id = p_auditoria_id;
  if r.id is null then raise exception 'Registro do histórico não encontrado.'; end if;
  if r.tabela not in ('configuracoes','anos','congregacoes','pessoas','alocacoes','departamentos','lideres') then
    raise exception 'Esta alteração não pode ser desfeita por aqui. Use os backups.';
  end if;
  cols := colunas_editaveis(r.tabela);
  begin
    if r.acao = 'incluiu' then
      execute format('delete from public.%I where id::text = $1', r.tabela) using r.registro_id;
    elsif r.acao = 'alterou' then
      execute format('update public.%1$I set (%2$s) = (select %2$s from jsonb_populate_record(null::public.%1$I, $1)) where id::text = $2',
                     r.tabela, cols) using r.antes, r.registro_id;
    elsif r.acao = 'excluiu' then
      execute format('insert into public.%1$I (%2$s) select %2$s from jsonb_populate_record(null::public.%1$I, $1)',
                     r.tabela, cols) using r.antes;
    end if;
  exception when unique_violation then
    raise exception 'Não foi possível desfazer: o nome já está em outra congregação neste ano. Retire-o de lá primeiro.';
  when foreign_key_violation then
    raise exception 'Não foi possível desfazer: um registro ligado a esta alteração não existe mais. Use os backups.';
  end;
  update auditoria set revertido = true where id = p_auditoria_id;
end $$;

-- ---------------------------------------------------------------------
-- Segurança: somente usuários autorizados (RLS em todas as tabelas)
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['usuarios_autorizados','configuracoes','anos','congregacoes',
                           'pessoas','alocacoes','departamentos','lideres','auditoria','backups',
                           'acessos_leitura','acessos_tentativas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists somente_autorizados on public.%I', t);
  end loop;
  -- acessos_tentativas: sem política = ninguém lê pela API (só as funções do sistema)
  foreach t in array array['configuracoes','anos','congregacoes','pessoas',
                           'alocacoes','departamentos','lideres','acessos_leitura'] loop
    execute format('create policy somente_autorizados on public.%I for all to authenticated
                    using (public.autorizado()) with check (public.autorizado())', t);
  end loop;
  -- histórico, backups e lista de usuários: somente leitura pelo app
  foreach t in array array['usuarios_autorizados','auditoria','backups'] loop
    execute format('create policy somente_autorizados on public.%I for select to authenticated
                    using (public.autorizado())', t);
  end loop;
end $$;

-- Quem não fez login não enxerga nada
revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke execute on all functions in schema public from anon, public;
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.configuracoes, public.anos, public.congregacoes,
  public.pessoas, public.alocacoes, public.departamentos, public.lideres,
  public.acessos_leitura to authenticated;
revoke all on public.acessos_tentativas from authenticated;
grant select on public.auditoria, public.backups, public.usuarios_autorizados to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.backup_automatico() from authenticated;
-- funções internas: não ficam expostas para chamada direta pelo app
revoke execute on function public.montar_lista_final(int) from authenticated;
revoke execute on function public.ano_anterior_id(int) from authenticated;
revoke execute on function public.registrar_auditoria() from authenticated;
revoke execute on function public.tocar_atualizado() from authenticated;
revoke execute on function public.exigir_ano_aberto(int) from authenticated;
revoke execute on function public.colunas_editaveis(text) from authenticated;
-- única função liberada para quem não fez login: valida o código e devolve os dados
grant execute on function public.leitura_dados(text, bigint) to anon, authenticated;
-- caminho de busca fixo nas funções utilitárias
alter function public.normalizar(text) set search_path = public;
alter function public.limpar_nome(text) set search_path = public;
alter function public.email_atual() set search_path = public;
alter function public.colunas_editaveis(text) set search_path = public;
alter function public.tocar_atualizado() set search_path = public;

-- ---------------------------------------------------------------------
-- Sincronização em tempo real entre aparelhos (Supabase Realtime)
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['configuracoes','anos','congregacoes','pessoas',
                           'alocacoes','departamentos','lideres'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when others then null;  -- já adicionada ou publicação inexistente
    end;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Backup automático a cada hora (pg_cron, disponível no Supabase)
-- ---------------------------------------------------------------------
do $$
begin
  create extension if not exists pg_cron with schema pg_catalog;
  perform cron.unschedule('backup-culto-administrativo')
    where exists (select 1 from cron.job where jobname = 'backup-culto-administrativo');
  perform cron.schedule('backup-culto-administrativo', '0 * * * *', 'select public.backup_automatico()');
exception when others then
  raise notice 'pg_cron indisponível: ative a extensão pg_cron em Database > Extensions e rode este arquivo de novo.';
end $$;

-- ---------------------------------------------------------------------
-- Departamentos iniciais (só entram se a tabela estiver vazia)
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from public.departamentos) then
    insert into public.departamentos (nome, tipo, ordem, pendente, observacao)
    select x.nome, 'geral', x.ordem, x.nome = 'Conselho Fiscal',
           case when x.nome = 'Conselho Fiscal' then 'Composição a confirmar com documento.' end
      from unnest(array[
        'Primeiro Vice-Presidente', 'Segundo Vice-Presidente', 'Secretária', 'Tesoureira',
        'Conselho Fiscal', 'Círculo de Oração', 'Adolescentes', 'Jovens', 'Crianças',
        'Missões', 'Discipulado', 'Ação Social', 'Cruzadas Evangelísticas',
        'Escola Bíblica Dominical', 'Som Geral', 'Orquestra Geral', 'Diretor da Rádio', 'Zelador'
      ]) with ordinality as x(nome, ordem);
    insert into public.departamentos (nome, tipo, ordem)
    select x.nome, 'local', x.ordem
      from unnest(array[
        'Dirigente do Templo Central', 'Jovens', 'Adolescentes', 'Círculo de Oração', 'Crianças'
      ]) with ordinality as x(nome, ordem);
  end if;
end $$;

-- =====================================================================
-- PROMOÇÕES (versão 2): obreiro promovido no culto do ano
--  * guarda o cargo de antes e o novo, por ano
--  * o cadastro passa a ter o cargo novo; o ano anterior continua mostrando o antigo
-- =====================================================================
create table if not exists public.promocoes (
  id             uuid primary key default gen_random_uuid(),
  ano_id         int  not null references public.anos(id) on delete cascade,
  pessoa_id      uuid not null references public.pessoas(id) on delete cascade,
  cargo_anterior text,
  cargo_novo     text not null,
  criado_em      timestamptz not null default now(),
  constraint promocao_unica unique (ano_id, pessoa_id)
);
alter table public.promocoes enable row level security;
drop policy if exists somente_autorizados on public.promocoes;
create policy somente_autorizados on public.promocoes for all to authenticated
  using (public.autorizado()) with check (public.autorizado());
revoke all on public.promocoes from anon;
grant select, insert, update, delete on public.promocoes to authenticated;
drop trigger if exists auditoria_promocoes on public.promocoes;
create trigger auditoria_promocoes after insert or update or delete on public.promocoes
  for each row execute function public.registrar_auditoria();
do $$ begin
  execute 'alter publication supabase_realtime add table public.promocoes';
exception when others then null; end $$;

-- sigla do cargo, igual à do aplicativo
create or replace function public.sigla_cargo(p_cargo text) returns text
language sql immutable set search_path = public as $$
  select case normalizar(p_cargo)
    when 'pastor' then 'Pr.' when 'evangelista' then 'Ev.' when 'presbitero' then 'Pb.'
    when 'diacono' then 'Dc.' when 'auxiliar' then 'Aux.' else null end
$$;
create or replace function public.nome_com_cargo(p_cargo text, p_nome text) returns text
language sql immutable set search_path = public as $$
  select concat_ws(' ', sigla_cargo(p_cargo), p_nome)
$$;

create or replace function public.promover_obreiro(p_ano_id int, p_pessoa_id uuid, p_cargo_novo text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_p pessoas%rowtype; v_pr promocoes%rowtype; v_novo text := nullif(limpar_nome(p_cargo_novo), '');
begin
  perform exigir_autorizacao();
  perform exigir_ano_aberto(p_ano_id);
  if v_novo is null then raise exception 'Escolha o novo cargo.'; end if;
  select * into v_p from pessoas where id = p_pessoa_id;
  if v_p.id is null then raise exception 'Obreiro não encontrado.'; end if;
  select * into v_pr from promocoes where ano_id = p_ano_id and pessoa_id = p_pessoa_id;
  if v_pr.id is not null then
    if normalizar(v_novo) = normalizar(coalesce(v_pr.cargo_anterior, '')) then
      delete from promocoes where id = v_pr.id;
    else
      update promocoes set cargo_novo = v_novo where id = v_pr.id;
    end if;
  else
    if normalizar(v_novo) = normalizar(coalesce(v_p.cargo, '')) then
      raise exception '% já é %.', v_p.nome, v_novo;
    end if;
    insert into promocoes (ano_id, pessoa_id, cargo_anterior, cargo_novo)
    values (p_ano_id, p_pessoa_id, v_p.cargo, v_novo);
  end if;
  update pessoas set cargo = v_novo where id = p_pessoa_id;
  return jsonb_build_object('nome', v_p.nome, 'cargo_anterior', coalesce(v_pr.cargo_anterior, v_p.cargo), 'cargo_novo', v_novo);
end $$;

create or replace function public.desfazer_promocao(p_ano_id int, p_pessoa_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_pr promocoes%rowtype;
begin
  perform exigir_autorizacao();
  perform exigir_ano_aberto(p_ano_id);
  select * into v_pr from promocoes where ano_id = p_ano_id and pessoa_id = p_pessoa_id;
  if v_pr.id is null then return; end if;
  update pessoas set cargo = v_pr.cargo_anterior where id = p_pessoa_id;
  delete from promocoes where id = v_pr.id;
end $$;

-- Recomeçar também desfaz as promoções do ano
create or replace function public.recomecar_ano(p_ano_id int, p_lideres boolean default true)
returns void
language plpgsql security definer set search_path = public as $$
declare v_base int; v_ano int;
begin
  perform exigir_autorizacao();
  perform exigir_ano_aberto(p_ano_id);
  select ano into v_ano from anos where id = p_ano_id;
  perform fazer_backup('antes de recomeçar ' || v_ano);
  update alocacoes set pessoa_id = null, situacao = 'aguardando' where ano_id = p_ano_id;
  update pessoas p set cargo = pr.cargo_anterior from promocoes pr where pr.ano_id = p_ano_id and pr.pessoa_id = p.id;
  delete from promocoes where ano_id = p_ano_id;
  if p_lideres then
    v_base := ano_anterior_id(p_ano_id);
    delete from lideres where ano_id = p_ano_id;
    if v_base is not null then
      insert into lideres (ano_id, departamento_id, nome, pessoa_id, ordem, funcao)
      select p_ano_id, l.departamento_id, l.nome, l.pessoa_id, l.ordem, l.funcao
        from lideres l join departamentos d on d.id = l.departamento_id and d.ativo
       where l.ano_id = v_base;
    end if;
  end if;
end $$;

-- Lista final guardada ao fechar o ano: agora com a sigla do cargo e as promoções
alter table public.alocacoes add column if not exists vice_pessoa_id uuid
  references public.pessoas(id) on delete set null;
create index if not exists alocacoes_vice_pessoa_idx on public.alocacoes (vice_pessoa_id);

update public.alocacoes a
   set vice_pessoa_id = p.id
  from public.pessoas p
 where a.vice_pessoa_id is null and a.vice_dirigente <> '' and p.ativo
   and p.nome_norm = public.normalizar(a.vice_dirigente);

create or replace function public.vincular_vice_dirigente(
  p_ano_id int, p_congregacao_id uuid, p_ativo boolean, p_pessoa_id uuid
) returns void
language plpgsql security definer set search_path = public as $$
declare v_nome text;
begin
  perform exigir_autorizacao();
  perform exigir_ano_aberto(p_ano_id);
  if not p_ativo then
    update alocacoes set vice_dirigente = null, vice_pessoa_id = null
      where ano_id = p_ano_id and congregacao_id = p_congregacao_id;
    return;
  end if;
  if p_pessoa_id is not null then
    select nome into v_nome from pessoas where id = p_pessoa_id and ativo;
    if not found then raise exception 'Selecione um obreiro ativo do cadastro.'; end if;
  end if;
  insert into alocacoes (ano_id, congregacao_id, situacao, vice_dirigente, vice_pessoa_id)
  values (p_ano_id, p_congregacao_id, 'aguardando', coalesce(v_nome, ''), p_pessoa_id)
  on conflict (ano_id, congregacao_id) do update
    set vice_dirigente = excluded.vice_dirigente, vice_pessoa_id = excluded.vice_pessoa_id;
end $$;

revoke execute on function public.vincular_vice_dirigente(int, uuid, boolean, uuid) from public, anon;
grant execute on function public.vincular_vice_dirigente(int, uuid, boolean, uuid) to authenticated;

-- Mantém as alterações da versão anterior na fila compatíveis com o novo cadastro.
create or replace function public.definir_vice_dirigente(
  p_ano_id int, p_congregacao_id uuid, p_nome text
) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform exigir_autorizacao();
  if nullif(btrim(p_nome), '') is not null then
    select id into v_id from pessoas where nome_norm = normalizar(p_nome) and ativo;
    if not found then raise exception 'Selecione um obreiro ativo do cadastro.'; end if;
  end if;
  perform vincular_vice_dirigente(p_ano_id, p_congregacao_id, p_nome is not null, v_id);
end $$;

create or replace function public.montar_lista_final(p_ano_id int) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'ano', a.ano,
    'data_culto', a.data_culto,
    'gerado_em', now(),
    'congregacoes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'nome', c.nome, 'area', c.area, 'ordem', c.ordem,
               'vice_dirigente', case when vice.id is null then nullif(al.vice_dirigente, '') else nome_com_cargo(vice.cargo, vice.nome) end,
               'dirigente', case when p.id is null then null else nome_com_cargo(p.cargo, p.nome) end,
               'observacao_pulpito', al.observacao_pulpito,
               'situacao', coalesce(al.situacao, 'aguardando'))
             order by c.ordem, c.nome)
        from congregacoes c
        left join alocacoes al on al.congregacao_id = c.id and al.ano_id = a.id
        left join pessoas p on p.id = al.pessoa_id
        left join pessoas vice on vice.id = al.vice_pessoa_id
       where c.ativa), '[]'::jsonb),
    'departamentos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'nome', concat_ws(' — ', (select pai.nome from departamentos pai where pai.id=d.departamento_pai_id), d.nome), 'tipo', d.tipo, 'ordem', d.ordem, 'pendente', d.pendente, 'observacao', d.observacao,
               'lideres', coalesce((select jsonb_agg(concat_ws(' · ', case when lp.id is null then l.nome else nome_com_cargo(lp.cargo, lp.nome) end, nullif(l.funcao, ''))
                                                      order by l.ordem, l.criado_em)
                                      from lideres l left join pessoas lp on lp.id = l.pessoa_id
                                     where l.departamento_id = d.id and l.ano_id = a.id),
                                   '[]'::jsonb))
             order by d.tipo, d.ordem, d.nome)
        from departamentos d where d.ativo), '[]'::jsonb),
    'promocoes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'nome', p.nome, 'cargo_anterior', pr.cargo_anterior, 'cargo_novo', pr.cargo_novo,
               'congregacao', (select c.nome from congregacoes c where c.id = p.congregacao_id))
             order by pr.cargo_novo, p.nome)
        from promocoes pr join pessoas p on p.id = pr.pessoa_id
       where pr.ano_id = a.id), '[]'::jsonb))
  from anos a where a.id = p_ano_id
$$;

-- Agenda compartilhada do campo, independente do fechamento dos anos.
create table if not exists public.eventos_campo (
  id uuid primary key,
  data date not null check (data >= date '2027-01-01' and data < date '2028-01-01'),
  hora text not null default '' check (hora = '' or hora ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  titulo varchar(90) not null check (length(trim(titulo)) > 0),
  local varchar(100) not null default '',
  nota varchar(400) not null default '',
  tipo smallint not null check (tipo between 0 and 4),
  revisao uuid not null default gen_random_uuid()
);
alter table public.eventos_campo enable row level security;
revoke all on public.eventos_campo from anon, public;
grant select, insert, update, delete on public.eventos_campo to authenticated;
drop policy if exists somente_autorizados on public.eventos_campo;
create policy somente_autorizados on public.eventos_campo for all to authenticated
  using ((select public.autorizado())) with check ((select public.autorizado()));
drop trigger if exists auditoria_eventos on public.eventos_campo;
create trigger auditoria_eventos after insert or update or delete on public.eventos_campo
  for each row execute function public.registrar_auditoria();
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
                     and schemaname = 'public' and tablename = 'eventos_campo') then
    alter publication supabase_realtime add table public.eventos_campo;
  end if;
end $$;

create or replace function public.dados_completos() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if email_atual() <> '' then perform exigir_autorizacao(); end if;
  return jsonb_build_object(
    'versao', 2,
    'gerado_em', now(),
    'configuracoes', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from configuracoes t),
    'anos',          (select coalesce(jsonb_agg(to_jsonb(t) order by ano), '[]') from anos t),
    'congregacoes',  (select coalesce(jsonb_agg(to_jsonb(t) order by ordem), '[]') from congregacoes t),
    'pessoas',       (select coalesce(jsonb_agg(to_jsonb(t) - 'nome_norm' order by nome), '[]') from pessoas t),
    'alocacoes',     (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from alocacoes t),
    'departamentos', (select coalesce(jsonb_agg(to_jsonb(t) order by tipo, ordem), '[]') from departamentos t),
    'lideres',       (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from lideres t),
    'eventos_campo', (select coalesce(jsonb_agg(to_jsonb(t) order by data, hora), '[]') from eventos_campo t),
    'promocoes',     (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from promocoes t));
end $$;

create or replace function public.restaurar_dados(p_dados jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_autorizacao();
  if p_dados ->> 'versao' is null then raise exception 'Arquivo de backup inválido.'; end if;
  perform fazer_backup('antes de restaurar');
  perform set_config('app.sem_auditoria', 'on', true);

  if jsonb_typeof(p_dados -> 'eventos_campo') = 'array' then
    delete from eventos_campo;
    insert into eventos_campo select * from jsonb_populate_recordset(null::eventos_campo, p_dados -> 'eventos_campo');
  end if;
  delete from promocoes;
  delete from lideres; delete from alocacoes; delete from departamentos;
  delete from pessoas; delete from congregacoes; delete from anos;

  update configuracoes c set
    nome_igreja = x.nome_igreja, subtitulo = x.subtitulo, logo = x.logo, cidade = x.cidade,
    titulo_documento = x.titulo_documento, pastor_presidente = x.pastor_presidente,
    cargo_assinatura = x.cargo_assinatura
  from jsonb_populate_recordset(null::configuracoes, p_dados -> 'configuracoes') x where c.id = 1;

  insert into anos select * from jsonb_populate_recordset(null::anos, p_dados -> 'anos');
  insert into congregacoes select * from jsonb_populate_recordset(null::congregacoes, p_dados -> 'congregacoes');
  insert into pessoas (id, nome, nome_completo, cargo, congregacao_id, ativo, novo_em_ano, observacao, criado_em, irma, telefone)
    select id, nome, nome_completo, cargo, congregacao_id, ativo, novo_em_ano, observacao, criado_em, coalesce(irma, false), telefone
      from jsonb_populate_recordset(null::pessoas, p_dados -> 'pessoas');
  insert into alocacoes select * from jsonb_populate_recordset(null::alocacoes, p_dados -> 'alocacoes');
  insert into departamentos select * from jsonb_populate_recordset(null::departamentos, p_dados -> 'departamentos');
  insert into lideres select * from jsonb_populate_recordset(null::lideres, p_dados -> 'lideres');
  insert into promocoes select * from jsonb_populate_recordset(null::promocoes, coalesce(p_dados -> 'promocoes', '[]'));
  perform setval(pg_get_serial_sequence('public.anos', 'id'), greatest((select max(id) from anos), 1));

  perform set_config('app.sem_auditoria', 'off', true);
  insert into auditoria (tabela, acao, usuario, depois)
  values ('sistema', 'restaurou backup', email_atual(), jsonb_build_object('gerado_em', p_dados -> 'gerado_em'));
end $$;

-- Leitura dos pastores: inclui as promoções; as anotações do editor não vão
create or replace function public.leitura_dados(p_codigo text, p_versao bigint default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_cod text := upper(regexp_replace(coalesce(p_codigo, ''), '[^A-Za-z0-9]', '', 'g'));
  v_acesso acessos_leitura%rowtype;
  v_origem text;
  v_versao bigint;
begin
  begin
    v_origem := split_part(nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-forwarded-for', ',', 1);
  exception when others then v_origem := null;
  end;
  v_origem := coalesce(nullif(trim(v_origem), ''), 'desconhecida');

  if (select count(*) from acessos_tentativas
       where origem = v_origem and not ok and quando > now() - interval '15 minutes') >= 10 then
    return jsonb_build_object('erro', 'Muitas tentativas com código errado. Aguarde 15 minutos e tente de novo.');
  end if;

  select * into v_acesso from acessos_leitura where codigo = v_cod and ativo;
  if v_acesso.id is null then
    insert into acessos_tentativas (origem, ok) values (v_origem, false);
    delete from acessos_tentativas where quando < now() - interval '1 day';
    return jsonb_build_object('erro', 'Código inválido ou cancelado.', 'invalido', true);
  end if;
  if v_acesso.ultimo_acesso is null or v_acesso.ultimo_acesso < now() - interval '5 minutes' then
    update acessos_leitura set ultimo_acesso = now() where id = v_acesso.id;
  end if;

  select coalesce(max(id), 0) into v_versao from auditoria;
  if p_versao is not null and p_versao = v_versao then
    return jsonb_build_object('versao', v_versao, 'nome', v_acesso.nome, 'sem_mudanca', true);
  end if;
  return jsonb_build_object(
    'versao', v_versao,
    'nome', v_acesso.nome,
    'db', jsonb_build_object(
      'configuracoes', (select to_jsonb(t) from configuracoes t where id = 1),
      'anos',          (select coalesce(jsonb_agg(to_jsonb(t) order by ano), '[]') from anos t),
      'congregacoes',  (select coalesce(jsonb_agg(to_jsonb(t) order by ordem), '[]') from congregacoes t),
      'pessoas',       (select coalesce(jsonb_agg(to_jsonb(t) - 'nome_norm' - 'telefone' order by nome), '[]') from pessoas t),
      'alocacoes',     (select coalesce(jsonb_agg(to_jsonb(t) - 'observacao'), '[]') from alocacoes t),
      'departamentos', (select coalesce(jsonb_agg(to_jsonb(t) order by tipo, ordem), '[]') from departamentos t),
      'lideres',       (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from lideres t),
      'eventos_campo', (select coalesce(jsonb_agg(to_jsonb(t) order by data, hora), '[]') from eventos_campo t),
      'promocoes',     (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from promocoes t)));
end $$;

revoke execute on function public.promover_obreiro(int, uuid, text), public.desfazer_promocao(int, uuid),
  public.recomecar_ano(int, boolean), public.sigla_cargo(text), public.nome_com_cargo(text, text) from anon, public;
grant execute on function public.promover_obreiro(int, uuid, text), public.desfazer_promocao(int, uuid),
  public.recomecar_ano(int, boolean), public.sigla_cargo(text), public.nome_com_cargo(text, text) to authenticated;
revoke execute on function public.montar_lista_final(int) from authenticated;
grant execute on function public.leitura_dados(text, bigint) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Cargo e promoção sempre combinando (versão 3)
-- Se o cargo de um promovido mudar por outro caminho (✎ do cadastro ou
-- "Desfazer" do histórico), a promoção do ano aberto acompanha:
--   voltou ao cargo de antes (ou ficou sem cargo) → a promoção some;
--   outro cargo → a promoção passa a mostrar esse cargo novo.
-- ---------------------------------------------------------------------
create or replace function public.ajustar_promocao_ao_mudar_cargo() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from promocoes pr using anos a
   where a.id = pr.ano_id and a.status = 'aberto' and pr.pessoa_id = new.id
     and (new.cargo is null or normalizar(new.cargo) = normalizar(coalesce(pr.cargo_anterior, '')));
  update promocoes pr set cargo_novo = new.cargo from anos a
   where a.id = pr.ano_id and a.status = 'aberto' and pr.pessoa_id = new.id
     and new.cargo is not null and pr.cargo_novo is distinct from new.cargo;
  return null;
end $$;
revoke execute on function public.ajustar_promocao_ao_mudar_cargo() from public, anon, authenticated;
drop trigger if exists promocao_acompanha_cargo on public.pessoas;
create trigger promocao_acompanha_cargo after update of cargo on public.pessoas
  for each row when (old.cargo is distinct from new.cargo)
  execute function public.ajustar_promocao_ao_mudar_cargo();

-- ---------------------------------------------------------------------
-- Área Administrativa (dez/2026): seção própria, logo depois da Diretoria Geral
-- (Diretor Financeiro, Secretária Administrativa, Secretário de Expediente, tesoureiras, Assistente de Tesouraria, Zelador)
alter table public.departamentos drop constraint if exists departamentos_tipo_check;
alter table public.departamentos add constraint departamentos_tipo_check
  check (tipo in ('diretoria', 'administrativa', 'geral', 'local'));

create or replace function public.cadastrar_obreiro_lider(
  p_ano_id int, p_departamento_id uuid, p_lider_id uuid, p_obreiro_id uuid, p_nome text, p_funcao text
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_nome text := limpar_nome(p_nome);
  v_p pessoas%rowtype;
begin
  perform exigir_autorizacao();
  perform exigir_ano_aberto(p_ano_id);
  perform 1 from departamentos where id = p_departamento_id and ativo for update;
  if not found then raise exception 'Departamento indisponível.'; end if;
  if length(v_nome) < 3 then raise exception 'Informe o nome do obreiro.'; end if;
  if exists (select 1 from lideres where id = p_lider_id
             and (ano_id <> p_ano_id or departamento_id <> p_departamento_id)) then
    raise exception 'Liderança de outro departamento ou ano.';
  end if;

  insert into pessoas (id, nome, novo_em_ano)
  values (p_obreiro_id, v_nome, (select ano from anos where id = p_ano_id))
  on conflict (nome_norm) do nothing;

  select * into v_p from pessoas where nome_norm = normalizar(v_nome);
  if not v_p.ativo then raise exception 'Este obreiro está inativo no cadastro.'; end if;
  if exists (select 1 from lideres where ano_id = p_ano_id and departamento_id = p_departamento_id
             and pessoa_id = v_p.id and id <> p_lider_id) then
    raise exception 'Este obreiro já é líder neste departamento.';
  end if;

  insert into lideres (id, ano_id, departamento_id, nome, pessoa_id, ordem, funcao)
  values (p_lider_id, p_ano_id, p_departamento_id, v_p.nome, v_p.id,
    (select coalesce(max(ordem), 0) + 1 from lideres where ano_id = p_ano_id and departamento_id = p_departamento_id),
    nullif(trim(p_funcao), ''))
  on conflict (id) do update set nome = excluded.nome, pessoa_id = excluded.pessoa_id, funcao = excluded.funcao
    where lideres.ano_id = p_ano_id and lideres.departamento_id = p_departamento_id;
  if not found then raise exception 'Liderança de outro departamento ou ano.'; end if;
end $$;

revoke execute on function public.cadastrar_obreiro_lider(int, uuid, uuid, uuid, text, text) from public, anon;
grant execute on function public.cadastrar_obreiro_lider(int, uuid, uuid, uuid, text, text) to authenticated;
