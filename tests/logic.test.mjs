// Testa as regras em JavaScript (usadas na tela e quando a internet cai).
import assert from 'node:assert/strict';
import { vazio, rpc, resumo, sugestoes, alocacao, lerListaTexto, listaFinal, obreiros, nomeComCargo, situacaoObreiro, proximoCargo, cargoNoAno, promocoesDoAno, promocaoDe, aplicar } from '../js/logic.js';

let falhas = 0;
const teste = (n, fn) => { try { fn(); console.log('  ok  ' + n); } catch (e) { falhas++; console.log('  FALHOU  ' + n + '\n        ' + e.message); } };

const db = vazio();
rpc.configuracao_inicial(db, { p_ano_base: 2026, p_ano_novo: 2027, p_data: '2027-01-02',
  p_linhas: lerListaTexto('Congregação Alfa; João Silva;; Presbítero\nCongregação Beta; Pedro Souza\nCongregação Gama\tMarcos Lima\nCongregação Delta;') });
rpc.importar_obreiros(db, { p_linhas: [{ nome: 'Paulo Mendes', cargo: 'Diácono', congregacao: 'Congregação Beta' }, { nome: 'Rui Alves', cargo: 'Auxiliar' }] });
const ano = db.anos.find(a => a.ano === 2027).id;
const cong = n => db.congregacoes.find(c => c.nome === n).id;
const dir = n => db.pessoas.find(p => p.id === alocacao(db, ano, cong(n))?.pessoa_id)?.nome ?? null;
const sit = n => alocacao(db, ano, cong(n)).situacao;
const def = (c, nome, id) => rpc.definir_dirigente(db, { p_ano_id: ano, p_congregacao_id: cong(c), p_nome: nome, p_pessoa_id: id });

console.log('Testes das regras (JavaScript)');
teste('importação lê ; e tabulação, com cargo', () => {
  assert.equal(db.congregacoes.length, 4);
  assert.equal(db.pessoas.find(p => p.nome === 'João Silva').cargo, 'Presbítero');
  assert.equal(nomeComCargo(db.pessoas.find(p => p.nome === 'João Silva')), 'Pb. João Silva');
});
teste('ano novo começa todo "aguardando decisão"', () => {
  assert.equal(dir('Congregação Alfa'), null);
  assert.equal(resumo(db, ano).aguardando.length, 4);
});
teste('Fica e Vaga', () => {
  rpc.decidir_fica(db, { p_ano_id: ano, p_congregacao_id: cong('Congregação Gama') });
  assert.equal(dir('Congregação Gama'), 'Marcos Lima'); assert.equal(sit('Congregação Gama'), 'permanece');
  rpc.limpar_congregacao(db, { p_ano_id: ano, p_congregacao_id: cong('Congregação Beta') });
  assert.equal(sit('Congregação Beta'), 'vago');
  assert.throws(() => rpc.decidir_fica(db, { p_ano_id: ano, p_congregacao_id: cong('Congregação Delta') }), /não tinha dirigente/);
});
teste('autocomplete: só quem não é dirigente no ano, sem acento', () => {
  const s = sugestoes(db, ano, 'joao');
  assert.equal(s[0].pessoa.nome, 'João Silva'); assert.equal(s[0].aguardaEm.nome, 'Congregação Alfa');
  const m = sugestoes(db, ano, 'marcos');
  assert.equal(m[0].jaEm.nome, 'Congregação Gama', 'Marcos aparece avisando que já está na Gama');
});
teste('escolher dirigente que aguardava decisão: a congregação dele fica vaga', () => {
  const r = def('Congregação Beta', 'João Silva');
  assert.equal(r.situacao, 'remanejado'); assert.equal(r.vagou, 'Congregação Alfa');
  assert.equal(sit('Congregação Alfa'), 'vago');
  const origem = resumo(db, ano).vagas.find(l => l.congregacao.id === cong('Congregação Alfa'));
  assert.equal(origem.destinoAnterior.nome, 'Congregação Beta');
  assert.throws(() => rpc.decidir_fica(db, { p_ano_id: ano, p_congregacao_id: cong('Congregação Alfa') }), /já foi escolhido/);
});
teste('nome novo vira novo dirigente', () => {
  const r = def('Congregação Delta', 'Ana Costa');
  assert.equal(r.novo_cadastro, true); assert.equal(r.situacao, 'novo');
  assert.deepEqual(resumo(db, ano).novos.map(l => l.pessoa.nome), ['Ana Costa']);
});
teste('desfazer volta várias congregações juntas', () => {
  const antes = db.alocacoes.filter(a => a.ano_id === ano).map(a => ({ congregacao_id: a.congregacao_id, pessoa_id: a.pessoa_id, situacao: a.situacao }));
  def('Congregação Alfa', 'Ana Costa');
  assert.equal(sit('Congregação Delta'), 'vago');
  rpc.restaurar_alocacoes(db, { p_ano_id: ano, p_estado: antes });
  assert.equal(dir('Congregação Delta'), 'Ana Costa'); assert.equal(sit('Congregação Alfa'), 'vago');
});
teste('resumo: vagas, fica, saíram, sem duplicados', () => {
  const r = resumo(db, ano);
  assert.equal(r.vagas.length, 1); assert.equal(r.fica.length, 1); assert.equal(r.duplicados.length, 0);
  assert.deepEqual(r.sairam.map(s => s.pessoa.nome), ['Pedro Souza']);
});
teste('resumo detecta duplicado se o dado vier corrompido', () => {
  const c = JSON.parse(JSON.stringify(db));
  c.alocacoes.find(a => a.ano_id === ano && !a.pessoa_id).pessoa_id = c.pessoas.find(p => p.nome === 'Ana Costa').id;
  assert.equal(resumo(c, ano).duplicados.length, 1);
});
teste('aba Obreiros: filtro por cargo e situação', () => {
  assert.deepEqual(obreiros(db, ano, { cargo: 'Diácono' }).map(o => o.pessoa.nome), ['Paulo Mendes']);
  assert.ok(obreiros(db, ano, { situacao: 'disponivel' }).some(o => o.pessoa.nome === 'Rui Alves'));
  assert.ok(obreiros(db, ano, { situacao: 'dirigente' }).some(o => o.pessoa.nome === 'João Silva'));
  assert.ok(obreiros(db, ano, { busca: 'mend' }).length === 1);
});
teste('líder de departamento aparece na situação do obreiro', () => {
  db.departamentos.push({ id: 'd1', nome: 'Jovens', tipo: 'geral', ordem: 1, ativo: true });
  db.lideres.push({ id: 'l1', ano_id: ano, departamento_id: 'd1', nome: 'Rui Alves', pessoa_id: db.pessoas.find(p => p.nome === 'Rui Alves').id, ordem: 1 });
  assert.equal(situacaoObreiro(db, ano, db.pessoas.find(p => p.nome === 'Rui Alves')).lider[0].nome, 'Jovens');
});
teste('lista final traz a sigla do cargo', () => {
  const l = listaFinal(db, ano);
  assert.equal(l.congregacoes.length, 4); assert.equal(l.ano, 2027);
  assert.equal(l.congregacoes.find(c => c.nome === 'Congregação Beta').dirigente, 'Pb. João Silva');
  assert.equal(l.departamentos[0].lideres[0], 'Aux. Rui Alves');
});
teste('ano fechado bloqueia alterações', () => {
  const base = db.anos.find(a => a.ano === 2026).id;
  assert.throws(() => rpc.definir_dirigente(db, { p_ano_id: base, p_congregacao_id: cong('Congregação Alfa'), p_nome: 'X' }), /fechado/);
});
teste('recomeçar o ano: tudo volta a aguardar e os líderes voltam aos do ano anterior', () => {
  const base = db.anos.find(a => a.ano === 2026).id;
  db.lideres.push({ id: 'l26', ano_id: base, departamento_id: 'd1', nome: 'Líder Antigo', pessoa_id: null, ordem: 1 });
  assert.ok(db.alocacoes.some(a => a.ano_id === ano && a.situacao !== 'aguardando'));
  rpc.recomecar_ano(db, { p_ano_id: ano, p_lideres: true });
  const al = db.alocacoes.filter(a => a.ano_id === ano);
  assert.ok(al.length && al.every(a => a.situacao === 'aguardando' && !a.pessoa_id));
  assert.deepEqual(db.lideres.filter(l => l.ano_id === ano).map(l => l.nome), ['Líder Antigo']);
  assert.ok(db.lideres.some(l => l.id === 'l26' && l.ano_id === base), '2026 não muda');
  db.lideres.push({ id: 'lx', ano_id: ano, departamento_id: 'd1', nome: 'Fica', pessoa_id: null, ordem: 2 });
  rpc.recomecar_ano(db, { p_ano_id: ano, p_lideres: false });
  assert.ok(db.lideres.some(l => l.id === 'lx'), 'sem a opção, líderes ficam');
  assert.throws(() => rpc.recomecar_ano(db, { p_ano_id: base }), /fechado/);
});
teste('promoção: guarda o antes e o novo, o ano anterior mostra o cargo antigo, e recomeçar desfaz', () => {
  const p = db.pessoas.find(x => x.cargo === 'Diácono') || db.pessoas[0];
  const antes = p.cargo;
  const base = db.anos.find(a => a.ano === 2026).id;
  const r = rpc.promover_obreiro(db, { p_ano_id: ano, p_pessoa_id: p.id, p_cargo_novo: proximoCargo(antes) });
  assert.equal(r.cargo_anterior, antes);
  assert.equal(p.cargo, proximoCargo(antes));
  assert.equal(cargoNoAno(db, p, base), antes, '2026 continua com o cargo antigo');
  assert.equal(listaFinal(db, ano).promocoes[0].cargo_novo, p.cargo);
  assert.throws(() => rpc.promover_obreiro(db, { p_ano_id: base, p_pessoa_id: p.id, p_cargo_novo: 'Pastor' }), /fechado/);
  rpc.promover_obreiro(db, { p_ano_id: ano, p_pessoa_id: p.id, p_cargo_novo: antes || 'Auxiliar' });
  assert.equal(promocoesDoAno(db, ano).length, antes ? 0 : 1);
  rpc.desfazer_promocao(db, { p_ano_id: ano, p_pessoa_id: p.id });
  assert.equal(p.cargo, antes);
  rpc.promover_obreiro(db, { p_ano_id: ano, p_pessoa_id: p.id, p_cargo_novo: 'Pastor' });
  rpc.recomecar_ano(db, { p_ano_id: ano, p_lideres: false });
  assert.equal(p.cargo, antes); assert.equal(promocoesDoAno(db, ano).length, 0);
  assert.equal(proximoCargo('Auxiliar'), 'Diácono'); assert.equal(proximoCargo('Diácono'), 'Presbítero'); assert.equal(proximoCargo(null), 'Auxiliar'); assert.equal(proximoCargo('Pastor'), null);
});
teste('promoção acompanha o cargo trocado pelo ✎ (igual ao banco)', () => {
  const p = db.pessoas.find(x => x.cargo === 'Diácono');
  rpc.promover_obreiro(db, { p_ano_id: ano, p_pessoa_id: p.id, p_cargo_novo: 'Presbítero' });
  aplicar(db, { tipo: 'update', tabela: 'pessoas', id: p.id, patch: { cargo: 'Pastor' } });
  assert.equal(promocaoDe(db, ano, p.id).cargo_novo, 'Pastor');
  aplicar(db, { tipo: 'update', tabela: 'pessoas', id: p.id, patch: { cargo: 'Diácono' } });
  assert.equal(promocaoDe(db, ano, p.id), undefined, 'voltou ao cargo de antes: promoção some');
  aplicar(db, { tipo: 'update', tabela: 'pessoas', id: p.id, patch: { nome_completo: 'Teste' } });
  assert.equal(p.cargo, 'Diácono');
});
console.log(falhas ? `\n${falhas} falha(s)` : '\nTodos os testes das regras passaram.');
process.exit(falhas ? 1 : 0);
