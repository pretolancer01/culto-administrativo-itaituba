// Testa as regras em JavaScript (usadas na tela e quando a internet cai).
import assert from 'node:assert/strict';
import { vazio, rpc, resumo, sugestoes, uuid, alocacao, lerListaTexto, listaFinal } from '../js/logic.js';

let falhas = 0;
const teste = (n, fn) => { try { fn(); console.log('  ok  ' + n); } catch (e) { falhas++; console.log('  FALHOU  ' + n + '\n        ' + e.message); } };

const db = vazio();
rpc.configuracao_inicial(db, { p_ano_base: 2026, p_ano_novo: 2027, p_data: '2027-01-02',
  p_linhas: lerListaTexto('Congregação Alfa; João Silva\nCongregação Beta; Pedro Souza\nCongregação Gama\tMarcos Lima\nCongregação Delta;') });
const ano = db.anos.find(a => a.ano === 2027).id;
const cong = n => db.congregacoes.find(c => c.nome === n).id;
const dir = n => db.pessoas.find(p => p.id === alocacao(db, ano, cong(n))?.pessoa_id)?.nome ?? null;
const def = (c, nome, id) => rpc.definir_dirigente(db, { p_ano_id: ano, p_congregacao_id: cong(c), p_nome: nome, p_pessoa_id: id });

console.log('Testes das regras (JavaScript)');
teste('importação lê ; e tabulação', () => { assert.equal(db.congregacoes.length, 4); assert.equal(dir('Congregação Gama'), 'Marcos Lima'); });
teste('autocomplete ignora acento e acha por parte do nome', () => {
  const s = sugestoes(db, ano, 'joao');
  assert.equal(s[0].pessoa.nome, 'João Silva'); assert.equal(s[0].congregacao.nome, 'Congregação Alfa');
  assert.equal(sugestoes(db, ano, 'souza')[0].pessoa.nome, 'Pedro Souza');
});
teste('mover dirigente deixa a anterior vazia e manda o antigo para o stand-by', () => {
  const r = def('Congregação Beta', 'João Silva');
  assert.equal(r.saiu_de, 'Congregação Alfa'); assert.equal(r.anterior, 'Pedro Souza'); assert.equal(r.situacao, 'remanejado');
  assert.equal(dir('Congregação Alfa'), null);
  assert.deepEqual(resumo(db, ano).ficaramDeFora.map(p => p.nome), ['Pedro Souza']);
});
teste('nome novo vira novo dirigente', () => {
  const r = def('Congregação Delta', 'Ana Costa');
  assert.equal(r.novo_cadastro, true);
  assert.deepEqual(resumo(db, ano).novos.map(l => l.pessoa.nome), ['Ana Costa']);
});
teste('resumo: vazias, com dirigente, sem duplicados', () => {
  const r = resumo(db, ano);
  assert.equal(r.comDirigente.length, 3); assert.equal(r.vazias.length, 1); assert.equal(r.duplicados.length, 0);
});
teste('resumo detecta duplicado se o dado vier corrompido', () => {
  const c = JSON.parse(JSON.stringify(db));
  c.alocacoes.find(a => a.ano_id === ano && !a.pessoa_id).pessoa_id = c.pessoas.find(p => p.nome === 'Ana Costa').id;
  assert.equal(resumo(c, ano).duplicados.length, 1);
});
teste('limpar devolve ao stand-by', () => {
  rpc.limpar_congregacao(db, { p_ano_id: ano, p_congregacao_id: cong('Congregação Delta') });
  assert.ok(resumo(db, ano).listaEspera.some(p => p.nome === 'Ana Costa'));
});
teste('lista final agrupa departamentos e congregações', () => {
  const l = listaFinal(db, ano); assert.equal(l.congregacoes.length, 4); assert.equal(l.ano, 2027);
});
teste('ano fechado bloqueia alterações', () => {
  const base = db.anos.find(a => a.ano === 2026).id;
  assert.throws(() => rpc.definir_dirigente(db, { p_ano_id: base, p_congregacao_id: cong('Congregação Alfa'), p_nome: 'X' }), /fechado/);
});
console.log(falhas ? `\n${falhas} falha(s)` : '\nTodos os testes das regras passaram.');
process.exit(falhas ? 1 : 0);
