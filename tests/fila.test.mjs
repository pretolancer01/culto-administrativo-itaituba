// Testa a fila de envio (store.js): nenhuma alteração pode ficar parada no aparelho.
import assert from 'node:assert/strict';
const mem = {};
globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
globalThis.window = { addEventListener() {} };
globalThis.document = { addEventListener() {}, hidden: false };
const { Store } = await import('../js/store.js');
const { vazio } = await import('../js/logic.js');
const espera = ms => new Promise(r => setTimeout(r, ms));

let falhas = 0;
const teste = async (n, fn) => { try { await fn(); console.log('  ok  ' + n); } catch (e) { falhas++; console.log('  FALHOU  ' + n + '\n        ' + e.message); } };

await teste('alteração feita enquanto o sistema recarrega é enviada na hora (não fica parada)', async () => {
  const enviados = []; let lento = false;
  const backend = { papel: 'editor', aoMudar() {}, async executar(op) { enviados.push(op.linha.nome); },
    async carregar() { if (lento) await espera(200); return vazio(); } };
  const s = new Store(backend); await s.iniciar(); lento = true;
  s.acao({ tipo: 'upsert', tabela: 'departamentos', linha: { id: 'a', nome: 'A', tipo: 'geral', ordem: 1, ativo: true } });
  await espera(60); // está recarregando agora
  s.acao({ tipo: 'upsert', tabela: 'departamentos', linha: { id: 'b', nome: 'B', tipo: 'geral', ordem: 2, ativo: true } });
  await espera(1000);
  assert.deepEqual(enviados, ['A', 'B']);
  assert.equal(s.fila.length, 0);
});

await teste('sem internet a fila fica guardada e não fica tentando sem parar', async () => {
  let tentativas = 0;
  const backend = { papel: 'editor', aoMudar() {}, async executar() { tentativas++; const e = new Error('sem rede'); e.rede = true; throw e; },
    async carregar() { return vazio(); } };
  const s = new Store(backend); await s.iniciar();
  s.acao({ tipo: 'upsert', tabela: 'departamentos', linha: { id: 'c', nome: 'C', tipo: 'geral', ordem: 1, ativo: true } });
  await espera(300);
  assert.equal(s.fila.length, 1);
  assert.ok(tentativas <= 2, `${tentativas} tentativas`);
  assert.equal(s.status, 'offline');
});

if (falhas) { console.log(`\n${falhas} teste(s) da fila falharam`); process.exit(1); }
console.log('\nTodos os testes da fila passaram.'); process.exit(0);
