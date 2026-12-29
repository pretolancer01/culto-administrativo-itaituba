// Testa o esquema do banco num PostgreSQL embutido (PGlite), simulando o Supabase.
// Uso: npm test
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const SCHEMA = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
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
await db.exec(SCHEMA);
await db.exec(SCHEMA); // rodar de novo não pode dar erro (arquivo idempotente)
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
  { congregacao: 'Congregação Alfa', dirigente: 'João Silva', cargo: 'Presbítero', nome_completo: 'João da Silva Santos' },
  { congregacao: 'Congregação Beta', dirigente: 'Pedro Souza', cargo: 'Diácono' },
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
const estado = async () => (await q(`select congregacao_id, pessoa_id, situacao from alocacoes where ano_id = $1`, [ano]));
const disponiveis = async () => (await q(`
  select p.nome from pessoas p where p.ativo and not exists
  (select 1 from alocacoes a where a.ano_id = $1 and a.pessoa_id = p.id) order by p.nome`, [ano])).map(r => r.nome);

console.log('Testes do banco de dados');

await teste('cargo e nome completo entram pela importação', async () => {
  const p = await um(`select cargo, nome_completo from pessoas where nome = 'João Silva'`);
  assert.deepEqual(p, { cargo: 'Presbítero', nome_completo: 'João da Silva Santos' });
});

await teste('ano novo começa sem dirigentes, tudo "aguardando decisão"', async () => {
  assert.equal(await dirigente('Congregação Alfa'), null);
  assert.equal(await situacao('Congregação Alfa'), 'aguardando');
  assert.equal(await situacao('Congregação Delta'), 'aguardando');
  const snap = await um(`select snapshot from anos where id = $1`, [base]);
  assert.equal(snap.snapshot.congregacoes.length, 4);
  assert.equal(snap.snapshot.congregacoes[0].dirigente, 'Pb. João Silva');
});

await teste('FICA: o dirigente do ano anterior continua, como "permanece"', async () => {
  const r = (await um(`select decidir_fica($1, $2) as r`, [ano, await cong('Congregação Gama')])).r;
  assert.equal(r.nome, 'Marcos Lima');
  assert.equal(await dirigente('Congregação Gama'), 'Marcos Lima');
  assert.equal(await situacao('Congregação Gama'), 'permanece');
  assert.ok(!(await disponiveis()).includes('Marcos Lima'));
});

await teste('VAGA: a congregação fica vaga e o antigo volta aos disponíveis', async () => {
  await q(`select limpar_congregacao($1, $2)`, [ano, await cong('Congregação Gama')]);
  assert.equal(await dirigente('Congregação Gama'), null);
  assert.equal(await situacao('Congregação Gama'), 'vago');
  assert.ok((await disponiveis()).includes('Marcos Lima'));
});

await teste('FICA não é possível onde não havia dirigente', async () => {
  await assert.rejects(q(`select decidir_fica($1, $2)`, [ano, await cong('Congregação Delta')]), /não tinha dirigente/);
});

await teste('escolher dirigente de outra congregação antes da decisão dela: a de origem fica VAGA', async () => {
  const r = (await um(`select definir_dirigente($1, $2, 'joao silva') as r`, [ano, await cong('Congregação Gama')])).r;
  assert.equal(r.situacao, 'remanejado');
  assert.equal(r.vagou, 'Congregação Alfa');
  assert.equal(await dirigente('Congregação Gama'), 'João Silva');
  assert.equal(await situacao('Congregação Alfa'), 'vago');
});

await teste('FICA recusa quem já foi escolhido para outra congregação', async () => {
  await assert.rejects(q(`select decidir_fica($1, $2)`, [ano, await cong('Congregação Alfa')]), /já foi escolhido para Congregação Gama/);
});

await teste('decisão já tomada não é trocada automaticamente', async () => {
  await q(`select decidir_fica($1, $2)`, [ano, await cong('Congregação Beta')]);
  // Pedro já "fica" na Beta; escolhê-lo para a Delta tira ele de lá e a Beta fica vaga
  const r = (await um(`select definir_dirigente($1, $2, 'Pedro Souza') as r`, [ano, await cong('Congregação Delta')])).r;
  assert.equal(r.saiu_de, 'Congregação Beta');
  assert.equal(await situacao('Congregação Beta'), 'vago');
  assert.equal(await situacao('Congregação Delta'), 'remanejado');
});

await teste('nome não cadastrado vira NOVO dirigente', async () => {
  const r = (await um(`select definir_dirigente($1, $2, '  Ana   Costa ') as r`, [ano, await cong('Congregação Beta')])).r;
  assert.equal(r.novo_cadastro, true);
  assert.equal(r.situacao, 'novo');
  const p = await um(`select nome, novo_em_ano from pessoas where nome_norm = normalizar('ana costa')`);
  assert.deepEqual(p, { nome: 'Ana Costa', novo_em_ano: 2027 });
});

await teste('acentos e maiúsculas não criam cadastro duplicado', async () => {
  const r = (await um(`select definir_dirigente($1, $2, 'MARCOS LIMÁ') as r`, [ano, await cong('Congregação Alfa')])).r;
  assert.equal(r.novo_cadastro, false);
  assert.equal(r.situacao, 'remanejado');
  assert.equal(await dirigente('Congregação Alfa'), 'Marcos Lima');
});

await teste('desfazer da tela volta várias congregações juntas', async () => {
  const antes = await estado();
  await q(`select definir_dirigente($1, $2, 'Ana Costa')`, [ano, await cong('Congregação Alfa')]);
  assert.equal(await dirigente('Congregação Alfa'), 'Ana Costa');
  assert.equal(await situacao('Congregação Beta'), 'vago');
  await q(`select restaurar_alocacoes($1, $2)`, [ano, JSON.stringify(antes)]);
  assert.equal(await dirigente('Congregação Alfa'), 'Marcos Lima');
  assert.equal(await dirigente('Congregação Beta'), 'Ana Costa');
  assert.equal(await situacao('Congregação Beta'), 'novo');
});

await teste('banco de obreiros: importa com cargo e congregação, sem duplicar', async () => {
  const r = (await um(`select importar_obreiros($1) as r`, [JSON.stringify([
    { nome: 'Paulo Mendes', nome_completo: 'Paulo Mendes de Sousa', cargo: 'Auxiliar', congregacao: 'congregação beta' },
    { nome: 'joão silva', cargo: 'Pastor' },
  ])])).r;
  assert.deepEqual(r, { novos: 1, atualizados: 1 });
  const p = await um(`select p.cargo, c.nome as cong from pessoas p left join congregacoes c on c.id = p.congregacao_id where p.nome = 'Paulo Mendes'`);
  assert.deepEqual(p, { cargo: 'Auxiliar', cong: 'Congregação Beta' });
  assert.equal((await um(`select cargo from pessoas where nome = 'João Silva'`)).cargo, 'Pastor');
  assert.ok((await disponiveis()).includes('Paulo Mendes'));
});

await teste('lista de espera: cadastrar sem alocar', async () => {
  const r = (await um(`select adicionar_espera('paulo mendes') as r`)).r;
  assert.equal(r.ja_existia, true);
});

await teste('o banco nunca permite o mesmo nome em duas congregações', async () => {
  const p = (await um(`select id from pessoas where nome = 'João Silva'`)).id;
  await assert.rejects(q(`update alocacoes set pessoa_id = $1 where ano_id = $2 and congregacao_id = $3`,
    [p, ano, await cong('Congregação Alfa')]));
});

await teste('histórico registra quem alterou, o quê e quando', async () => {
  const r = await um(`select usuario, acao, tabela from auditoria where tabela = 'alocacoes' order by id desc limit 1`);
  assert.equal(r.usuario, 'elias@exemplo.com');
});

await teste('desfazer pelo histórico volta à versão anterior', async () => {
  await q(`select limpar_congregacao($1, $2)`, [ano, await cong('Congregação Delta')]);
  const a = await um(`select id from auditoria where tabela='alocacoes' and acao='alterou' order by id desc limit 1`);
  await q(`select reverter_alteracao($1)`, [a.id]);
  assert.equal(await dirigente('Congregação Delta'), 'Pedro Souza');
});

await teste('ano fechado não aceita alterações', async () => {
  await assert.rejects(q(`select definir_dirigente($1, $2, 'X Y')`, [base, await cong('Congregação Alfa')]), /fechado/);
  await assert.rejects(q(`select decidir_fica($1, $2)`, [base, await cong('Congregação Alfa')]), /fechado/);
});

await teste('backup e restauração (com cargo)', async () => {
  const id = (await um(`select fazer_backup('teste') as id`)).id;
  await q(`select definir_dirigente($1, $2, 'Alguém Por Engano')`, [ano, await cong('Congregação Alfa')]);
  await q(`update pessoas set cargo = 'Evangelista' where nome = 'Paulo Mendes'`);
  await q(`select restaurar_backup($1)`, [id]);
  assert.equal(await dirigente('Congregação Alfa'), 'Marcos Lima');
  assert.equal((await um(`select count(*)::int n from pessoas where nome = 'Alguém Por Engano'`)).n, 0);
  assert.equal((await um(`select cargo from pessoas where nome = 'Paulo Mendes'`)).cargo, 'Auxiliar');
});

await teste('backup automático só grava quando houve alteração', async () => {
  await comoAdmin();
  await q(`select backup_automatico()`);
  const n1 = (await um(`select count(*)::int n from backups`)).n;
  await q(`select backup_automatico()`);
  const n2 = (await um(`select count(*)::int n from backups`)).n;
  assert.equal(n1, n2);
});

await teste('departamentos iniciais e tipo "diretoria" aceito', async () => {
  await comoUsuario('elias@exemplo.com');
  assert.equal((await q(`select 1 from departamentos where tipo='geral'`)).length, 18);
  assert.equal((await q(`select 1 from departamentos where tipo='local'`)).length, 5);
  await q(`insert into departamentos (nome, tipo, ordem) values ('Presidência de teste', 'diretoria', 1)`);
  await q(`insert into departamentos (nome, tipo, ordem) values ('Zelador de teste', 'administrativa', 1)`);
});

// ---- acesso somente leitura por código
let codigo;
await teste('ACESSO: o editor cria um código para um pastor', async () => {
  const r = (await um(`select criar_acesso('Pr. Fulano') as r`)).r;
  codigo = r.codigo;
  assert.match(codigo, /^[A-HJKMNP-Z2-9]{8}$/);
  assert.equal((await q(`select * from acessos_leitura`)).length, 1);
});

await teste('ACESSO: com o código certo, o pastor (sem login) vê os dados', async () => {
  await comoUsuario('', 'anon');
  const fmt = codigo.slice(0, 4).toLowerCase() + '-' + codigo.slice(4);
  const r = (await um(`select leitura_dados($1) as r`, [fmt])).r;
  assert.equal(r.nome, 'Pr. Fulano');
  assert.ok(r.db.pessoas.some(p => p.nome === 'João Silva'));
  assert.equal(r.db.auditoria, undefined, 'histórico não vai para o pastor');
  const r2 = (await um(`select leitura_dados($1, $2) as r`, [codigo, r.versao])).r;
  assert.equal(r2.sem_mudanca, true);
  await assert.rejects(q("select * from eventos_campo"), /permission denied/);
  await comoUsuario('elias@exemplo.com');
  const evento = await um("insert into eventos_campo(id,data,titulo,tipo) values(gen_random_uuid(),'2027-04-18','Encontro',1) returning id");
  assert.equal((await um("select dados_completos() as dados")).dados.eventos_campo.length, 1);
  await comoUsuario('', 'anon');
  const mudanca = await um("select leitura_dados($1,$2) as r", [codigo, r.versao]);
  assert.equal(mudanca.r.db.eventos_campo[0].titulo, 'Encontro');
  await comoUsuario('elias@exemplo.com');
  await q("delete from eventos_campo where id=$1", [evento.id]);
  await comoUsuario('', 'anon');
});

await teste('ACESSO: o pastor não altera nada', async () => {
  await assert.rejects(q(`select definir_dirigente(1, gen_random_uuid(), 'x')`), /permission denied/);
  await assert.rejects(q(`select decidir_fica(1, gen_random_uuid())`), /permission denied/);
  await assert.rejects(q(`update pessoas set nome = 'x'`), /permission denied/);
  await assert.rejects(q(`select * from acessos_leitura`), /permission denied/);
  await assert.rejects(q(`select criar_acesso('Invasor')`), /permission denied/);
});

await teste('ACESSO: código errado é recusado e muitas tentativas bloqueiam', async () => {
  const r = (await um(`select leitura_dados('ERRADO99') as r`)).r;
  assert.equal(r.invalido, true);
  assert.equal(r.db, undefined);
  for (let i = 0; i < 10; i++) await q(`select leitura_dados('ERRADO99')`);
  const b = (await um(`select leitura_dados($1) as r`, [codigo])).r;
  assert.match(b.erro, /Muitas tentativas/);
  await comoAdmin(); await q(`delete from acessos_tentativas`);
});

await teste('ACESSO: código cancelado deixa de funcionar na hora', async () => {
  await comoUsuario('elias@exemplo.com');
  await q(`update acessos_leitura set ativo = false`);
  await comoUsuario('', 'anon');
  assert.equal((await um(`select leitura_dados($1) as r`, [codigo])).r.invalido, true);
});

await teste('PRIVACIDADE: visitante sem login não vê nada', async () => {
  await comoUsuario('', 'anon');
  await assert.rejects(q(`select * from pessoas`), /permission denied/);
  await assert.rejects(q(`select * from acessos_tentativas`), /permission denied/);
  await assert.rejects(q(`select definir_dirigente(1, gen_random_uuid(), 'x')`), /permission denied/);
});

await teste('PRIVACIDADE: usuário logado mas não autorizado não vê nada', async () => {
  await comoUsuario('intruso@exemplo.com');
  assert.equal((await q(`select * from pessoas`)).length, 0);
  assert.equal((await q(`select * from alocacoes`)).length, 0);
  assert.equal((await q(`select * from acessos_leitura`)).length, 0);
  await assert.rejects(q(`select adicionar_espera('Invasor')`), /Acesso negado/);
  await assert.rejects(q(`select criar_acesso('Invasor')`), /Acesso negado/);
  await assert.rejects(q(`insert into pessoas (nome) values ('Invasor')`), /row-level security/);
  await assert.rejects(q(`select dados_completos()`), /Acesso negado/);
  await assert.rejects(q(`select montar_lista_final(1)`), /permission denied/);
});

await teste('PROMOÇÃO: guarda cargo de antes e o novo; ano fechado mantém a sigla antiga; desfazer volta', async () => {
  await comoUsuario('elias@exemplo.com');
  const pid = (await um(`select id from pessoas where nome = 'Pedro Souza'`)).id;
  const r = (await um(`select promover_obreiro($1, $2, 'Presbítero') as r`, [ano, pid])).r;
  assert.equal(r.cargo_anterior, 'Diácono');
  assert.equal((await um(`select cargo from pessoas where id = $1`, [pid])).cargo, 'Presbítero');
  // trocar de novo mantém o cargo original; voltar ao original apaga a promoção
  await q(`select promover_obreiro($1, $2, 'Evangelista')`, [ano, pid]);
  assert.deepEqual(await um(`select cargo_anterior, cargo_novo from promocoes where pessoa_id = $1`, [pid]), { cargo_anterior: 'Diácono', cargo_novo: 'Evangelista' });
  await q(`select promover_obreiro($1, $2, 'Diácono')`, [ano, pid]);
  assert.equal((await q(`select 1 from promocoes where pessoa_id = $1`, [pid])).length, 0);
  await assert.rejects(q(`select promover_obreiro($1, $2, 'Diácono')`, [ano, pid]), /já é Diácono/);
  await q(`select promover_obreiro($1, $2, 'Presbítero')`, [ano, pid]);
  await comoAdmin(); const lf = (await um(`select montar_lista_final($1) as l`, [ano])).l; await comoUsuario('elias@exemplo.com');
  assert.deepEqual(lf.promocoes.map(p => [p.nome, p.cargo_anterior, p.cargo_novo]), [['Pedro Souza', 'Diácono', 'Presbítero']]);
  await assert.rejects(q(`select promover_obreiro($1, $2, 'Pastor')`, [base, pid]), /fechado/);
  await q(`select desfazer_promocao($1, $2)`, [ano, pid]);
  assert.equal((await um(`select cargo from pessoas where id = $1`, [pid])).cargo, 'Diácono');
  await q(`select promover_obreiro($1, $2, 'Presbítero')`, [ano, pid]);
  await q(`select recomecar_ano($1, false)`, [ano]);
  assert.equal((await um(`select cargo from pessoas where id = $1`, [pid])).cargo, 'Diácono', 'recomeçar desfaz promoções');
  assert.equal((await q(`select 1 from promocoes`)).length, 0);
});

await teste('PROMOÇÃO acompanha o cargo: ✎ do cadastro e Desfazer do histórico não deixam promoção errada', async () => {
  await comoUsuario('elias@exemplo.com');
  const pid = (await um(`select id from pessoas where nome = 'Pedro Souza'`)).id;
  await q(`select promover_obreiro($1, $2, 'Presbítero')`, [ano, pid]);
  // ✎ troca para outro cargo: a promoção passa a mostrar o cargo novo
  await q(`update pessoas set cargo = 'Pastor' where id = $1`, [pid]);
  assert.deepEqual(await um(`select cargo_anterior, cargo_novo from promocoes where pessoa_id = $1`, [pid]), { cargo_anterior: 'Diácono', cargo_novo: 'Pastor' });
  // Desfazer do histórico (volta para Presbítero) acompanha também
  const aud = (await um(`select id from auditoria where tabela = 'pessoas' and registro_id = $1::text order by id desc limit 1`, [pid])).id;
  await q(`select reverter_alteracao($1)`, [aud]);
  assert.equal((await um(`select cargo_novo from promocoes where pessoa_id = $1`, [pid])).cargo_novo, 'Presbítero');
  // voltar ao cargo de antes pelo ✎ apaga a promoção
  await q(`update pessoas set cargo = 'Diácono' where id = $1`, [pid]);
  assert.equal((await q(`select 1 from promocoes where pessoa_id = $1`, [pid])).length, 0);
  // promover e desfazer pelos caminhos normais continuam iguais
  await q(`select promover_obreiro($1, $2, 'Presbítero')`, [ano, pid]);
  assert.equal((await um(`select cargo_novo from promocoes where pessoa_id = $1`, [pid])).cargo_novo, 'Presbítero');
  await q(`select desfazer_promocao($1, $2)`, [ano, pid]);
  assert.equal((await um(`select cargo from pessoas where id = $1`, [pid])).cargo, 'Diácono');
  assert.equal((await q(`select 1 from promocoes`)).length, 0);
});

await teste('LISTA FINAL: dirigente e líder saem com a sigla do cargo', async () => {
  await comoUsuario('elias@exemplo.com');
  await q(`select decidir_fica($1, $2)`, [ano, await cong('Congregação Alfa')]);
  await comoAdmin();
  const l = (await um(`select montar_lista_final($1) as l`, [ano])).l;
  assert.match(l.congregacoes.find(c => c.nome === 'Congregação Alfa').dirigente, /^(Pr|Pb)\. João Silva$/);
});

await teste('configuração inicial num banco vazio', async () => {
  const novo = new PGlite();
  await novo.exec(`create role anon nologin; create role authenticated nologin; create schema auth;
    create function auth.jwt() returns jsonb language sql stable as $$ select '{"email":"elias@exemplo.com"}'::jsonb $$;`);
  await novo.exec(SCHEMA);
  await novo.exec(`insert into usuarios_autorizados (email) values ('elias@exemplo.com')`);
  await novo.query(`select configuracao_inicial(2026, $1, 2027, '2027-01-02')`,
    [JSON.stringify([{ congregacao: 'C1', dirigente: 'Fulano', cargo: 'Presbítero' }, { congregacao: 'C2', dirigente: 'Beltrano', area: 'Área 1' }])]);
  const anos = (await novo.query(`select ano, status from anos order by ano`)).rows;
  assert.deepEqual(anos, [{ ano: 2026, status: 'fechado' }, { ano: 2027, status: 'aberto' }]);
  const r = (await novo.query(`select count(*)::int n from alocacoes a join anos y on y.id=a.ano_id
    where y.ano=2027 and pessoa_id is null and situacao='aguardando'`)).rows[0].n;
  assert.equal(r, 2);
  await assert.rejects(novo.query(`select configuracao_inicial(2026, '[]', 2027, null)`), /já foi feita/);
});

await teste('cadastro de obreiro no departamento vincula a função e aceita reenvio', async () => {
  await comoUsuario('elias@exemplo.com');
  const dep = await um("insert into departamentos(nome,tipo) values ('Departamento de teste','geral') returning id");
  const { lider, pessoa } = await um('select gen_random_uuid() as lider, gen_random_uuid() as pessoa');
  const args = [ano, dep.id, lider, pessoa, 'Obreira de teste', 'Tesoureira'];
  await q('select cadastrar_obreiro_lider($1,$2,$3,$4,$5,$6)', args);
  await q('select cadastrar_obreiro_lider($1,$2,$3,$4,$5,$6)', args);
  assert.deepEqual(await um('select pessoa_id,funcao from lideres where id=$1', [lider]),
    { pessoa_id: pessoa, funcao: 'Tesoureira' });
  assert.equal((await q("select id from pessoas where nome='Obreira de teste'")).length, 1);
});

console.log(falhas ? `\n${falhas} teste(s) falharam` : '\nTodos os testes do banco passaram.');
process.exit(falhas ? 1 : 0);
