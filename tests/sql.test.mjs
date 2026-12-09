// Testa o esquema do banco num PostgreSQL embutido (PGlite), simulando o Supabase.
// Uso: npm test
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite();
let falhas = 0;
async function teste(nome, fn) {
  try { await fn(); console.log('  ok  ' + nome); }
  catch (e) { falhas++; console.log('  FALHOU  ' + nome + '\n        ' + e.message); }
}

// --- simulação mínima do Supabase: esquema auth, papéis e e-mail do usuário logado
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create or replace function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('teste.jwt', true), ''), '{}')::jsonb $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.jwt() to anon, authenticated;
`);
await db.exec(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));
await db.exec(`grant usage on schema public to anon;`);

const comoAdmin = async () => { await db.exec(`reset role; select set_config('teste.jwt','',false);`); };
const comoUsuario = async (email, papel = 'authenticated') => {
  await db.exec(`reset role; select set_config('teste.jwt', '${JSON.stringify({ email })}', false); set role ${papel};`);
};
const q = async (sql, p) => (await db.query(sql, p)).rows;
const um = async (sql, p) => (await q(sql, p))[0];

// --- preparação: Elias autorizado, ano base 2026 com dirigentes atuais, ano 2027 aberto
await comoAdmin();
await db.exec(`insert into usuarios_autorizados (email, nome) values ('elias@exemplo.com', 'Elias Ribeiro');`);
await comoUsuario('elias@exemplo.com');
const base = (await um(`insert into anos (ano, data_culto, status) values (2026, '2026-01-02', 'aberto') returning id`)).id;
await q(`select importar_lista($1, $2)`, [base, JSON.stringify([
  { congregacao: 'Congregação Alfa', dirigente: 'João Silva' },
  { congregacao: 'Congregação Beta', dirigente: 'Pedro Souza' },
  { congregacao: 'Congregação Gama', dirigente: 'Marcos Lima' },
  { congregacao: 'Congregação Delta', dirigente: '' },
])]);
await q(`select fechar_ano($1)`, [base]);
const ano = await um(`select abrir_ano(2027, '2027-01-02') as id`).then(r => r.id);
const cong = async (nome) => (await um(`select id from congregacoes where nome = $1`, [nome])).id;
const dirigente = async (c) => (await um(
  `select p.nome from alocacoes a left join pessoas p on p.id = a.pessoa_id where a.ano_id = $1 and a.congregacao_id = $2`,
  [ano, await cong(c)]))?.nome ?? null;
const situacao = async (c) => (await um(`select situacao from alocacoes where ano_id=$1 and congregacao_id=$2`, [ano, await cong(c)])).situacao;
const standby = async () => (await q(`
  select p.nome from pessoas p where p.ativo and not exists
  (select 1 from alocacoes a where a.ano_id = $1 and a.pessoa_id = p.id) order by p.nome`, [ano])).map(r => r.nome);

console.log('Testes do banco de dados');

await teste('novo ano parte da lista final do ano anterior', async () => {
  assert.equal(await dirigente('Congregação Alfa'), 'João Silva');
  assert.equal(await dirigente('Congregação Delta'), null);
  assert.equal(await situacao('Congregação Alfa'), 'a_definir');
  const snap = await um(`select snapshot from anos where id = $1`, [base]);
  assert.equal(snap.snapshot.congregacoes.length, 4);
});

await teste('mover dirigente: sai da anterior (fica vazia) e entra na nova', async () => {
  const r = (await um(`select definir_dirigente($1, $2, 'joao silva') as r`, [ano, await cong('Congregação Beta')])).r;
  assert.equal(r.saiu_de, 'Congregação Alfa');
  assert.equal(r.anterior, 'Pedro Souza');
  assert.equal(r.situacao, 'remanejado');
  assert.equal(await dirigente('Congregação Alfa'), null);
  assert.equal(await dirigente('Congregação Beta'), 'João Silva');
});

await teste('dirigente anterior vai para o stand-by sem ser apagado', async () => {
  assert.deepEqual(await standby(), ['Pedro Souza']);
});

await teste('nome não cadastrado vira NOVO dirigente', async () => {
  const r = (await um(`select definir_dirigente($1, $2, '  Ana   Costa ') as r`, [ano, await cong('Congregação Delta')])).r;
  assert.equal(r.novo_cadastro, true);
  assert.equal(r.situacao, 'novo');
  const p = await um(`select nome, novo_em_ano from pessoas where nome_norm = normalizar('ana costa')`);
  assert.deepEqual(p, { nome: 'Ana Costa', novo_em_ano: 2027 });
});

await teste('acentos e maiúsculas não criam cadastro duplicado', async () => {
  const r = (await um(`select definir_dirigente($1, $2, 'PEDRO SOUZÁ') as r`, [ano, await cong('Congregação Alfa')])).r;
  assert.equal(r.novo_cadastro, false);
  assert.equal(await dirigente('Congregação Alfa'), 'Pedro Souza');
});

await teste('manter o mesmo dirigente marca "permanece"', async () => {
  await q(`select definir_dirigente($1, $2, 'Marcos Lima')`, [ano, await cong('Congregação Gama')]);
  assert.equal(await situacao('Congregação Gama'), 'a_definir'); // sem mudança: continua como estava
  await q(`select limpar_congregacao($1, $2)`, [ano, await cong('Congregação Gama')]);
  assert.deepEqual(await standby(), ['Marcos Lima']);
  await q(`select definir_dirigente($1, $2, 'Marcos Lima')`, [ano, await cong('Congregação Gama')]);
  assert.equal(await situacao('Congregação Gama'), 'permanece');
});

await teste('botão limpar devolve o dirigente ao stand-by', async () => {
  await q(`select limpar_congregacao($1, $2)`, [ano, await cong('Congregação Delta')]);
  assert.equal(await dirigente('Congregação Delta'), null);
  assert.ok((await standby()).includes('Ana Costa'));
});

await teste('lista de espera: cadastrar sem alocar', async () => {
  await q(`select adicionar_espera('Paulo Mendes', 'observado pelo pastor')`);
  assert.ok((await standby()).includes('Paulo Mendes'));
  const r = (await um(`select adicionar_espera('paulo mendes') as r`)).r;
  assert.equal(r.ja_existia, true);
});

await teste('o banco nunca permite o mesmo nome em duas congregações', async () => {
  const p = (await um(`select id from pessoas where nome = 'João Silva'`)).id;
  await assert.rejects(q(`update alocacoes set pessoa_id = $1 where ano_id = $2 and congregacao_id = $3`,
    [p, ano, await cong('Congregação Delta')]));
});

await teste('histórico registra quem alterou, o quê e quando', async () => {
  const r = await um(`select usuario, acao, tabela from auditoria where tabela = 'alocacoes' order by id desc limit 1`);
  assert.equal(r.usuario, 'elias@exemplo.com');
});

await teste('desfazer alteração volta à versão anterior', async () => {
  await q(`select definir_dirigente($1, $2, 'Paulo Mendes')`, [ano, await cong('Congregação Delta')]);
  const a = await um(`select id from auditoria where tabela='alocacoes' and acao='alterou' order by id desc limit 1`);
  await q(`select reverter_alteracao($1)`, [a.id]);
  assert.equal(await dirigente('Congregação Delta'), null);
});

await teste('ano fechado não aceita alterações', async () => {
  await assert.rejects(q(`select definir_dirigente($1, $2, 'X Y')`, [base, await cong('Congregação Alfa')]), /fechado/);
});

await teste('backup e restauração', async () => {
  const id = (await um(`select fazer_backup('teste') as id`)).id;
  await q(`select definir_dirigente($1, $2, 'Alguém Por Engano')`, [ano, await cong('Congregação Beta')]);
  await q(`select restaurar_backup($1)`, [id]);
  assert.equal(await dirigente('Congregação Beta'), 'João Silva');
  assert.equal((await um(`select count(*)::int n from pessoas where nome = 'Alguém Por Engano'`)).n, 0);
});

await teste('backup automático só grava quando houve alteração', async () => {
  await comoAdmin();
  await q(`select backup_automatico()`);
  const n1 = (await um(`select count(*)::int n from backups`)).n;
  await q(`select backup_automatico()`);
  const n2 = (await um(`select count(*)::int n from backups`)).n;
  assert.equal(n1, n2);
});

await teste('departamentos iniciais e Conselho Fiscal pendente', async () => {
  await comoUsuario('elias@exemplo.com');
  const g = (await q(`select nome, pendente from departamentos where tipo='geral'`));
  assert.equal(g.length, 18);
  assert.equal(g.find(d => d.nome === 'Conselho Fiscal').pendente, true);
  assert.equal((await q(`select 1 from departamentos where tipo='local'`)).length, 5);
});

await teste('PRIVACIDADE: visitante sem login não vê nada', async () => {
  await comoUsuario('', 'anon');
  await assert.rejects(q(`select * from pessoas`), /permission denied/);
  await assert.rejects(q(`select definir_dirigente(1, gen_random_uuid(), 'x')`), /permission denied/);
});

await teste('PRIVACIDADE: usuário logado mas não autorizado não vê nada', async () => {
  await comoUsuario('intruso@exemplo.com');
  assert.equal((await q(`select * from pessoas`)).length, 0);
  assert.equal((await q(`select * from alocacoes`)).length, 0);
  await assert.rejects(q(`select adicionar_espera('Invasor')`), /Acesso negado/);
  await assert.rejects(q(`insert into pessoas (nome) values ('Invasor')`), /row-level security/);
  await assert.rejects(q(`select dados_completos()`), /Acesso negado/);
  await assert.rejects(q(`select montar_lista_final(1)`), /permission denied/);
});

await teste('configuração inicial num banco vazio', async () => {
  const novo = new PGlite();
  await novo.exec(`create role anon nologin; create role authenticated nologin; create schema auth;
    create function auth.jwt() returns jsonb language sql stable as $$ select '{"email":"elias@exemplo.com"}'::jsonb $$;`);
  await novo.exec(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));
  await novo.exec(`insert into usuarios_autorizados (email) values ('elias@exemplo.com')`);
  await novo.query(`select configuracao_inicial(2026, $1, 2027, '2027-01-02')`,
    [JSON.stringify([{ congregacao: 'C1', dirigente: 'Fulano' }, { congregacao: 'C2', dirigente: 'Beltrano', area: 'Área 1' }])]);
  const anos = (await novo.query(`select ano, status from anos order by ano`)).rows;
  assert.deepEqual(anos, [{ ano: 2026, status: 'fechado' }, { ano: 2027, status: 'aberto' }]);
  const n = (await novo.query(`select count(*)::int n from alocacoes a join anos y on y.id=a.ano_id where y.ano=2027 and pessoa_id is not null`)).rows[0].n;
  assert.equal(n, 2);
  await assert.rejects(novo.query(`select configuracao_inicial(2026, '[]', 2027, null)`), /já foi feita/);
});

console.log(falhas ? `\n${falhas} teste(s) falharam` : '\nTodos os testes do banco passaram.');
process.exit(falhas ? 1 : 0);
