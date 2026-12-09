// Teste de ponta a ponta da tela (modo demonstração, navegador real).
// Uso: npm run test:ui   (gera capturas e PDFs em test-results/)
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { iniciarServidor } from './servidor.mjs';

const PORTA = 8199, URL_APP = `http://localhost:${PORTA}/`;
const SAIDA = new URL('../test-results/', import.meta.url).pathname;
mkdirSync(SAIDA, { recursive: true });
const servidor = await iniciarServidor(PORTA);
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
let falhas = 0;
async function teste(nome, fn) {
  try { await fn(); console.log('  ok  ' + nome); }
  catch (e) { falhas++; console.log('  FALHOU  ' + nome + '\n        ' + e.message.split('\n')[0]); }
}

const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'pt-BR' });
await ctx.addInitScript(() => { window.print = () => { window.__impresso = (window.__impresso || 0) + 1; }; });
const pc = await ctx.newPage();
const erros = [];
pc.on('pageerror', e => erros.push(e.message));
const card = (p, nome) => p.locator('.cong', { has: p.locator('.cong-nome', { hasText: new RegExp('^' + nome + '$') }) });
const valor = (p, nome) => card(p, nome).locator('.in-dirigente').inputValue();
const ultimoToast = p => p.locator('.toast').last().innerText();

console.log('Testes da tela (navegador)');
await pc.goto(URL_APP);

await teste('sem login não aparece nenhum dado (tela de login)', async () => {
  await pc.waitForSelector('#tela-login:not([hidden])');
  assert.equal(await pc.locator('#tela-app').isHidden(), true);
  assert.equal(await pc.locator('.cong').count(), 0);
});

await teste('senha errada é recusada', async () => {
  await pc.fill('[name=email]', 'elias@exemplo.com');
  await pc.fill('[name=senha]', 'errada');
  await pc.click('button[type=submit]');
  await pc.waitForFunction(() => document.querySelector('#login-erro').textContent.includes('incorretos'));
});

await teste('login correto abre o sistema', async () => {
  await pc.fill('[name=senha]', 'demo1234');
  await pc.click('button[type=submit]');
  await pc.waitForSelector('#tela-app:not([hidden]) .numeros');
  await pc.waitForSelector('#status.online');
  await pc.screenshot({ path: SAIDA + '01-resumo-celular.png', fullPage: true });
});

await pc.click('[data-aba=congregacoes]');
await pc.waitForSelector('.cong');

await teste('autocomplete sugere dirigentes cadastrados (sem acento)', async () => {
  const inp = card(pc, 'Congregação Bela Vista').locator('.in-dirigente');
  await inp.click(); await inp.fill('jonas');
  await pc.waitForSelector('.ac-lista li');
  const itens = await pc.locator('.ac-lista li').allInnerTexts();
  assert.ok(itens[0].includes('Jonas Barbosa'), itens.join(' | '));
  assert.ok(itens[0].includes('em Congregação'), 'mostra onde ele está');
  assert.ok(itens.at(-1).includes('Novo dirigente'), 'oferece cadastrar novo');
  await pc.screenshot({ path: SAIDA + '02-autocomplete.png' });
});

let origem;
await teste('mover dirigente: sai da anterior (fica vazia) e o antigo vai para o stand-by', async () => {
  origem = (await pc.locator('.ac-lista li').first().innerText()).split('em ')[1].trim();
  await pc.keyboard.press('Enter');
  await pc.waitForSelector('.toast');
  const t = await ultimoToast(pc);
  assert.ok(t.includes('Jonas Barbosa → Congregação Bela Vista'), t);
  assert.ok(t.includes(`saiu de ${origem}`), t);
  assert.ok(t.includes('Antônio Pereira foi para o stand-by'), t);
  await pc.waitForTimeout(200);
  assert.equal(await valor(pc, 'Congregação Bela Vista'), 'Jonas Barbosa');
  assert.equal(await valor(pc, origem), '');
  assert.equal(await card(pc, 'Congregação Bela Vista').locator('select').inputValue(), 'remanejado');
});

await teste('nome não cadastrado entra como NOVO dirigente', async () => {
  const inp = card(pc, origem).locator('.in-dirigente');
  await inp.click(); await inp.fill('Zacarias Teixeira');
  await pc.waitForSelector('.ac-lista li.novo');
  await pc.keyboard.press('Enter');
  await pc.waitForFunction(() => [...document.querySelectorAll('.toast')].some(t => t.textContent.includes('NOVO')));
  await pc.waitForTimeout(200);
  assert.equal(await valor(pc, origem), 'Zacarias Teixeira');
  assert.equal(await card(pc, origem).locator('.tag-novo').count(), 1);
});

await teste('situação: marcar "aguardando ligação"', async () => {
  await card(pc, origem).locator('select').selectOption('aguardando_ligacao');
  await pc.waitForTimeout(200);
  assert.equal(await card(pc, origem).locator('select').inputValue(), 'aguardando_ligacao');
});

await teste('botão limpar devolve o dirigente ao stand-by', async () => {
  await card(pc, 'Congregação Betel').locator('[data-acao=limpar]').click();
  await pc.waitForFunction(() => [...document.querySelectorAll('.toast')].some(t => t.textContent.includes('voltou para o stand-by')));
  await pc.waitForTimeout(200);
  assert.equal(await valor(pc, 'Congregação Betel'), '');
});

await teste('sair do campo sem confirmar não grava nada', async () => {
  const inp = card(pc, 'Congregação Shalom').locator('.in-dirigente');
  await inp.click(); await inp.fill('Nome pela metade');
  await pc.locator('h2.titulo').click();
  await pc.waitForTimeout(300);
  assert.equal(await valor(pc, 'Congregação Shalom'), '');
  await pc.screenshot({ path: SAIDA + '03-congregacoes-celular.png', fullPage: true });
});

await teste('resumo mostra quem ficou de fora e os novos', async () => {
  await pc.click('[data-aba=resumo]');
  const txt = await pc.locator('#conteudo').innerText();
  assert.ok(/Ficaram de fora[^\n]*· 2/.test(txt), 'dois de fora');
  assert.ok(txt.includes('Antônio Pereira') && txt.includes('Gilson Prado'));
  assert.ok(/Novos dirigentes · 1/.test(txt) && txt.includes('Zacarias Teixeira'));
  assert.ok(!txt.includes('Atenção: o mesmo nome'));
});

await teste('stand-by: cadastrar na lista de espera e alocar', async () => {
  await pc.click('[data-aba=standby]');
  await pc.fill('#form-espera [name=nome]', 'Rubens Cardoso');
  await pc.click('#form-espera button');
  await pc.waitForSelector('text=Rubens Cardoso');
  await pc.locator('li', { hasText: 'Rubens Cardoso' }).locator('[data-acao=alocar]').click();
  await pc.fill('#busca-cong', 'shalom');
  await pc.click('[data-escolha]:visible');
  await pc.waitForTimeout(300);
  await pc.click('[data-aba=congregacoes]');
  assert.equal(await valor(pc, 'Congregação Shalom'), 'Rubens Cardoso');
});

await teste('departamentos: adicionar dois líderes', async () => {
  await pc.click('[data-aba=departamentos]');
  const dep = pc.locator('.dep', { has: pc.locator('.dep-nome', { hasText: /^Missões$/ }) });
  await dep.locator('.in-lider').fill('Carlos Missionário');
  await dep.locator('.in-lider').press('Enter');
  await pc.waitForTimeout(200);
  await dep.locator('[data-acao=lider-mais]').click();
  await dep.locator('.in-lider').nth(1).fill('Paulo Enviado');
  await dep.locator('.in-lider').nth(1).press('Enter');
  await pc.waitForTimeout(200);
  assert.equal(await dep.locator('.in-lider').count(), 2);
  assert.ok(await pc.locator('.dep', { hasText: 'Conselho Fiscal' }).locator('.sit').count() === 1, 'conselho pendente');
});

// ---- dois aparelhos
const cel2 = await ctx.newPage();
await cel2.goto(URL_APP + '#congregacoes');
await cel2.waitForSelector('.cong');

await teste('sincronização: alteração em um aparelho aparece no outro', async () => {
  await pc.click('[data-aba=congregacoes]');
  const inp = card(pc, 'Congregação Getsêmani').locator('.in-dirigente');
  await inp.click(); await inp.fill('Fábio Santos');
  await pc.waitForSelector('.ac-lista li');
  await pc.keyboard.press('Enter');
  await cel2.waitForFunction(() => {
    const c = [...document.querySelectorAll('.cong')].find(x => x.querySelector('.cong-nome').textContent === 'Congregação Getsêmani');
    return c?.querySelector('.in-dirigente').value === 'Fábio Santos';
  }, null, { timeout: 5000 });
});

await teste('internet cai: alteração fica guardada e é enviada quando volta', async () => {
  await ctx.setOffline(true);
  await pc.evaluate(() => window.dispatchEvent(new Event('offline')));
  const inp = card(pc, 'Congregação Maranata').locator('.in-dirigente');
  await inp.click(); await inp.fill('Tiago Offline');
  await pc.waitForSelector('.ac-lista li.novo');
  await pc.keyboard.press('Enter');
  await pc.waitForFunction(() => document.querySelector('#status').textContent.includes('pendente'));
  assert.equal(await valor(pc, 'Congregação Maranata'), 'Tiago Offline');
  await pc.screenshot({ path: SAIDA + '04-sem-internet.png' });
  await ctx.setOffline(false);
  await pc.evaluate(() => window.dispatchEvent(new Event('online')));
  await pc.waitForSelector('#status.online', { timeout: 8000 });
  await cel2.waitForFunction(() => [...document.querySelectorAll('.in-dirigente')].some(i => i.value === 'Tiago Offline'), null, { timeout: 5000 });
});

await teste('nunca o mesmo nome em dois lugares', async () => {
  const nomes = (await pc.locator('.in-dirigente').evaluateAll(els => els.map(e => e.value))).filter(Boolean);
  assert.equal(new Set(nomes).size, nomes.length);
});

await teste('Ctrl+P / botão imprimir gera o documento final', async () => {
  await pc.click('#btn-imprimir');
  await pc.waitForFunction(() => window.__impresso >= 1);
  const doc = await pc.locator('#impressao').innerText();
  assert.ok(doc.includes('CULTO ADMINISTRATIVO') || doc.includes('Culto Administrativo'));
  assert.ok(doc.includes('2 de janeiro de 2027'));
  assert.ok(doc.includes('Jonas Barbosa') && doc.includes('Leonay Ribeiro'));
  assert.ok(doc.indexOf('Dirigentes das Congregações') < doc.indexOf('Departamentos Gerais'));
  assert.ok(doc.indexOf('Departamentos Gerais') < doc.indexOf('Departamentos Locais'));
  await pc.emulateMedia({ media: 'print' });
  await pc.pdf({ path: SAIDA + 'documento-final.pdf', format: 'A4', printBackground: true, preferCSSPageSize: true });
  await pc.emulateMedia({ media: 'screen' });
});

await teste('folha em branco para a reunião', async () => {
  await pc.click('[data-aba=mais]');
  await pc.click('[data-acao=imprimir-branco]');
  await pc.waitForFunction(() => window.__impresso >= 2);
  assert.equal(await pc.locator('#impressao .documento-branco').count(), 1);
  await pc.emulateMedia({ media: 'print' });
  await pc.pdf({ path: SAIDA + 'folha-em-branco.pdf', format: 'A4', printBackground: true, preferCSSPageSize: true });
  await pc.emulateMedia({ media: 'screen' });
  await pc.screenshot({ path: SAIDA + '05-mais.png', fullPage: true });
});

await teste('fechar o ano guarda o histórico e abrir o próximo parte da lista final', async () => {
  pc.once('dialog', d => d.accept());
  await pc.click('[data-acao=fechar-ano]');
  await pc.click('#dialogo button[value=ok]');
  await pc.waitForSelector('[data-acao=reabrir-ano]');
  await pc.click('#form-novo-ano button');
  await pc.click('#dialogo button[value=ok]').catch(() => {});
  await pc.waitForFunction(() => document.querySelector('#seletor-ano').selectedOptions[0]?.textContent.startsWith('2028'));
  await pc.click('[data-aba=congregacoes]');
  assert.equal(await valor(pc, 'Congregação Bela Vista'), 'Jonas Barbosa');
  assert.equal(await card(pc, 'Congregação Bela Vista').locator('select').inputValue(), 'a_definir');
});

// ---- computador
const desk = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'pt-BR' });
await teste('visual no computador', async () => {
  const p = await desk.newPage();
  await p.goto(URL_APP);
  await p.fill('[name=email]', 'elias@exemplo.com'); await p.fill('[name=senha]', 'demo1234');
  await p.click('button[type=submit]');
  await p.waitForSelector('.numeros');
  await p.screenshot({ path: SAIDA + '06-resumo-computador.png', fullPage: true });
  await p.click('[data-aba=congregacoes]'); await p.waitForSelector('.cong');
  await p.screenshot({ path: SAIDA + '07-congregacoes-computador.png' });
});

await teste('nenhum erro de JavaScript', async () => { assert.deepEqual(erros, []); });

await browser.close(); servidor.close();
console.log(falhas ? `\n${falhas} teste(s) falharam` : '\nTodos os testes da tela passaram.');
process.exit(falhas ? 1 : 0);
