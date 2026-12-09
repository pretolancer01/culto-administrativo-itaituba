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
  pastor_presidente text not null default 'Leonay Ribeiro',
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
  nome        text not null,
  nome_norm   text generated always as (public.normalizar(nome)) stored,
  ativo       boolean not null default true,      -- false = retirado da lista
  novo_em_ano int,                                -- ano em que entrou como novo
  observacao  text,
  criado_em   timestamptz not null default now(),
  constraint pessoas_nome_unico unique (nome_norm)
);

create table if not exists public.alocacoes (
  id             uuid primary key default gen_random_uuid(),
  ano_id         int  not null references public.anos(id) on delete cascade,
  congregacao_id uuid not null references public.congregacoes(id) on delete cascade,
  pessoa_id      uuid references public.pessoas(id) on delete set null,
  situacao       text not null default 'a_definir'
                 check (situacao in ('a_definir', 'permanece', 'remanejado', 'novo',
                                     'aguardando_ligacao', 'confirmado')),
  observacao     text,
  atualizado_em  timestamptz not null default now(),
  constraint alocacao_congregacao_unica unique (ano_id, congregacao_id),
  -- regra central: um dirigente nunca fica em duas congregações no mesmo ano
  constraint alocacao_pessoa_unica unique (ano_id, pessoa_id)
);

create table if not exists public.departamentos (
  id         uuid primary key default gen_random_uuid(),
  nome       text not null,
  tipo       text not null check (tipo in ('geral', 'local')),
  ordem      int  not null default 0,
  ativo      boolean not null default true,
  pendente   boolean not null default false,
  observacao text,
  criado_em  timestamptz not null default now()
);

create table if not exists public.lideres (
  id              uuid primary key default gen_random_uuid(),
  ano_id          int  not null references public.anos(id) on delete cascade,
  departamento_id uuid not null references public.departamentos(id) on delete cascade,
  nome            text not null,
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
-- REGRA CENTRAL: definir o dirigente de uma congregação
--  * nome já cadastrado  -> usa a pessoa (sai da congregação anterior, que fica vazia)
--  * nome não cadastrado -> cria pessoa nova (marcada como nova)
--  * dirigente que estava na congregação -> vai para o stand-by (continua cadastrado)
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

  -- sai da congregação onde estava (que fica vazia)
  update alocacoes set pessoa_id = null, situacao = 'a_definir'
   where ano_id = p_ano_id and pessoa_id = v_pessoa.id
         and congregacao_id <> p_congregacao_id
  returning congregacao_id into v_origem;

  -- situação automática em relação ao ano anterior
  v_prev := ano_anterior_id(p_ano_id);
  if exists (select 1 from alocacoes where ano_id = v_prev
               and congregacao_id = p_congregacao_id and pessoa_id = v_pessoa.id) then
    v_situacao := 'permanece';
  elsif exists (select 1 from alocacoes where ano_id = v_prev and pessoa_id = v_pessoa.id) then
    v_situacao := 'remanejado';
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
    'anterior', (select nome from pessoas where id = v_anterior));
end $$;

create or replace function public.limpar_congregacao(p_ano_id int, p_congregacao_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_anterior uuid;
begin
  perform exigir_autorizacao();
  perform exigir_ano_aberto(p_ano_id);
  select pessoa_id into v_anterior from alocacoes
   where ano_id = p_ano_id and congregacao_id = p_congregacao_id for update;
  update alocacoes set pessoa_id = null, situacao = 'a_definir'
   where ano_id = p_ano_id and congregacao_id = p_congregacao_id;
  return jsonb_build_object('anterior', (select nome from pessoas where id = v_anterior));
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

  -- parte da lista final do ano anterior como "dirigentes atuais"
  insert into alocacoes (ano_id, congregacao_id, pessoa_id, situacao)
  select v_novo, c.id, a.pessoa_id, 'a_definir'
    from congregacoes c
    left join alocacoes a on a.congregacao_id = c.id and a.ano_id = v_base
   where c.ativa;

  insert into lideres (ano_id, departamento_id, nome, ordem)
  select v_novo, l.departamento_id, l.nome, l.ordem
    from lideres l join departamentos d on d.id = l.departamento_id and d.ativo
   where l.ano_id = v_base;

  perform fazer_backup('abertura do ano ' || p_ano);
  return v_novo;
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
               'dirigente', p.nome, 'situacao', al.situacao)
             order by c.ordem, c.nome)
        from congregacoes c
        left join alocacoes al on al.congregacao_id = c.id and al.ano_id = a.id
        left join pessoas p on p.id = al.pessoa_id
       where c.ativa), '[]'::jsonb),
    'departamentos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'nome', d.nome, 'tipo', d.tipo, 'ordem', d.ordem, 'pendente', d.pendente,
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

create or replace function public.reabrir_ano(p_ano_id int) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_autorizacao();
  update anos set status = 'aberto' where id = p_ano_id;
end $$;

-- ---------------------------------------------------------------------
-- Importação da lista inicial (congregações + dirigentes atuais)
-- p_linhas: [{"congregacao": "...", "dirigente": "...", "area": "..."}]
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
        insert into pessoas (nome) values (v_nome) returning id into v_p;
      end if;
      update alocacoes set pessoa_id = null where ano_id = p_ano_id and pessoa_id = v_p;
    end if;
    insert into alocacoes (ano_id, congregacao_id, pessoa_id, situacao)
    values (p_ano_id, v_c, v_p, case when v_p is null then 'a_definir' else 'confirmado' end)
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
  insert into pessoas (id, nome, ativo, novo_em_ano, observacao, criado_em)
    select id, nome, ativo, novo_em_ano, observacao, criado_em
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
                           'pessoas','alocacoes','departamentos','lideres','auditoria','backups'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists somente_autorizados on public.%I', t);
  end loop;
  foreach t in array array['configuracoes','anos','congregacoes','pessoas',
                           'alocacoes','departamentos','lideres'] loop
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
  public.pessoas, public.alocacoes, public.departamentos, public.lideres to authenticated;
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
