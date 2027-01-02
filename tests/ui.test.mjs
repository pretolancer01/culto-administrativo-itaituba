// Teste de ponta a ponta da tela (modo demonstração, navegador real).
// Uso: npm run test:ui   (gera capturas e PDFs em test-results/)
// No Windows, aponte para o Chrome instalado: set CHROME=C:\Program Files\Google\Chrome\Application\chrome.exe
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { iniciarServidor } from './servidor.mjs';

const PORTA = 8199, URL_APP = `http://localhost:${PORTA}/`;
const SAIDA = fileURLToPath(new URL('../test-results/', import.meta.url));
mkdirSync(SAIDA, { recursive: true });
const servidor = await iniciarServidor(PORTA);
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
let falhas = 0;
async function teste(nome, fn) {
  try { await fn(); console.log('  ok  ' + nome); }
  catch (e) { falhas++; console.log('  FALHOU  ' + nome + '\n        ' + e.message.split('\n')[0]); }
}

const CELULAR = { width: 390, height: 844 };
const TABLET_EM_PE = { width: 820, height: 1180 };
const TABLET_DEITADO = { width: 1180, height: 820 };
const COMPUTADOR = { width: 1440, height: 900 };

const ctx = await browser.newContext({ viewport: CELULAR, deviceScaleFactor: 2, locale: 'pt-BR', hasTouch: true });
await ctx.addInitScript(() => { window.print = () => { window.__impresso = (window.__impresso || 0) + 1; }; });
const pc = await ctx.newPage();
const erros = [];
pc.on('pageerror', e => erros.push(e.message));
const card = (p, nome) => p.locator('.cong', { has: p.locator('.cong-nome', { hasText: new RegExp('^' + nome + '$') }) });
const destino = async (p, nome) => { await p.waitForTimeout(120); return card(p, nome).locator('.cong-novo-ano').innerText(); };
const verArea = async (p, area) => { await p.click(`[data-area="${area}"]`); await p.waitForTimeout(120); };
const temToast = (p, trecho) => p.waitForFunction(t => [...document.querySelectorAll('.toast')].some(x => x.textContent.includes(t)), trecho);
const escolherNaVaga = async (p, cong, texto, novo = false) => {
  const inp = card(p, cong).locator('.in-dirigente');
  await inp.click(); await inp.fill(texto);
  await p.waitForSelector(novo ? '.ac-lista li.novo' : '.ac-lista li');
  if (novo) await p.locator('.ac-lista li.novo').click(); else await p.keyboard.press('Enter');
  await p.waitForTimeout(250);
};

console.log('Testes da tela (navegador)');
await pc.goto(URL_APP);

await teste('sem entrar não aparece nenhum dado; a entrada pede o código', async () => {
  await pc.waitForSelector('#tela-login:not([hidden])');
  assert.equal(await pc.locator('#tela-app').isHidden(), true);
  assert.equal(await pc.locator('#form-codigo').isVisible(), true);
  assert.equal(await pc.locator('.login-logo').isVisible(), true);
  await pc.screenshot({ path: SAIDA + '00-entrada-celular.png' });
});

await teste('código inválido é recusado', async () => {
  await pc.fill('[name=codigo]', 'AAAA-BBBB');
  await pc.click('#form-codigo button[type=submit]');
  await pc.waitForFunction(() => document.querySelector('#login-erro').textContent.includes('inválido'));
});

await teste('editor: senha errada é recusada, a certa entra', async () => {
  await pc.click('#trocar-entrada');
  await pc.fill('[name=email]', 'elias@exemplo.com');
  await pc.fill('[name=senha]', 'errada');
  await pc.click('#form-login button[type=submit]');
  await pc.waitForFunction(() => document.querySelector('#login-erro').textContent.includes('incorretos'));
  await pc.fill('[name=senha]', 'demo1234');
  await pc.click('#form-login button[type=submit]');
  await pc.waitForSelector('#tela-app:not([hidden]) .numeros');
  await pc.waitForSelector('#status.online');
  const txt = await pc.locator('.n-aguardando b').innerText();
  assert.equal(txt, '12', 'ano novo começa com tudo aguardando decisão');
});

await teste('modo púlpito dos departamentos percorre apenas as equipes do ano', async () => {
  await pc.click('[data-aba=departamentos]');
  await pc.click('[data-acao=pulpito][data-inicio=departamentos]');
  await pc.waitForSelector('#pulpito:not([hidden]) .pulpito-titulo');
  const secoes = new Set();
  const proximo = pc.locator('#pulpito [data-pulpito="1"]');
  for (let i = 0; i < 90; i++) {
    secoes.add(await pc.locator('.pulpito-topo span').first().innerText());
    if (await proximo.isDisabled()) break;
    await proximo.click();
  }
  assert.ok(await proximo.isDisabled());
  assert.deepEqual([...secoes], ['Diretoria Geral', 'Conselho Fiscal', 'Área Administrativa', 'Departamentos Gerais', 'Templo Central — Departamentos Locais']);
  await pc.keyboard.press('Escape');
  assert.ok(await pc.locator('#pulpito').isHidden());
});

await teste('organograma 2027: cadastro por cargo, vacâncias, funções do Conselho e impressão', async () => {
  const contexto = await browser.newContext({ viewport: CELULAR, serviceWorkers: 'block' });
  try {
    const p = await contexto.newPage();
    p.setDefaultTimeout(8000);
    await p.addInitScript(() => { window.print = () => { window.impresso = true; }; });
    await p.route('**/js/backend-demo.js', async rota => {
      const response = await rota.fetch();
      const body = (await response.text()).replace('return { db, auditoria:', `
        const cargos = [
          ['diretoria', 'Pastor Presidente', ['Pr. João Silva']],
          ['diretoria', '2º Vice-Presidente', []],
          ['diretoria', 'Conselho Fiscal — 2º Efetivo', ['Ana', 'Presidente']],
          ['diretoria', 'Conselho Fiscal — 1º Suplente', ['Rui', 'Relator']],
          ['administrativa', 'Administrativo do CEMINI', ['Pessoa A'], ['Pessoa B']],
          ['administrativa', 'Financeiro', ['Maria dos Santos Souza Silva de Oliveira e Almeida']],
          ['geral', 'Conselho Jurídico', ['Júlia'], ['Paulo'], ['Luís']],
          ['geral', 'Departamento de Patrimônio', ['A & B'], ['C'], ['D']],
        ];
        db.departamentos = []; db.lideres = [];
        for (const [tipo, nome, ...pessoas] of cargos) {
          const id = uuid();
          db.departamentos.push({id, tipo, nome, ativo: true});
          pessoas.forEach(([nome, funcao], ordem) => db.lideres.push({ departamento_id: id,
            ano_id: nome ? 2 : 1, nome: nome || 'Somente 2026', funcao, ordem, id: uuid() }));
        }
        return { db, auditoria:`);
      await rota.fulfill({ response, body });
    });
    await p.goto(URL_APP);
    await p.click('#trocar-entrada');
    await p.fill('[name=email]', 'elias@exemplo.com');
    await p.fill('[name=senha]', 'demo1234');
    await p.click('#form-login button[type=submit]');
    await p.waitForSelector('.numeros');
    await p.click('[data-aba=departamentos]');
    await p.click('[data-acao=organograma-2027]');
    await p.waitForFunction(() => window.impresso);
    const linhas = await p.locator('#impressao .organograma text').allTextContents();
    assert.ok(linhas.includes('Pr. João Silva') && linhas.includes('A & B, C e D'));
    assert.ok(linhas.includes('Pessoa A') && linhas.includes('Pessoa B'));
    assert.ok(linhas.includes('Conselho Jurídico') && linhas.includes('Júlia, Paulo e Luís'));
    assert.equal(linhas.filter(t => t === 'Ana').length, 2);
    assert.equal(linhas.filter(t => t === 'Rui').length, 2);
    assert.doesNotMatch(linhas.join(' '), /Somente 2026|A definir|Fulano de Tal/);
    await p.pdf({ path: SAIDA + 'organograma-2027.pdf', preferCSSPageSize: true });
    await p.evaluate(() => { window.dispatchEvent(new Event('afterprint')); window.impresso = false; });
    await p.selectOption('#seletor-ano', '1');
    await p.click('#btn-imprimir');
    await p.click('[data-modelo=organograma-2027]');
    await p.waitForFunction(() => window.impresso);
    await p.evaluate(() => { window.dispatchEvent(new Event('afterprint')); window.dispatchEvent(new Event('beforeprint')); });
    assert.deepEqual(await p.locator('#impressao .organograma text').allTextContents(), linhas);
  } finally { await contexto.close(); }
});

await teste('departamentos fechados exibem cargos e nomes da época', async () => {
  await pc.click('[data-aba=departamentos]');
  const impressos = await pc.evaluate(async () => {
    const { vazio } = await import('/js/logic.js');
    const { montarDocumento, montarPlanilhaWord } = await import('/js/print.js');
    const db = vazio();
    db.anos = [{ id: 1, ano: 2026, status: 'fechado' }, { id: 2, ano: 2027, status: 'aberto' }];
    db.departamentos = [{ id: 'vice', nome: '2º Vice-Presidente', tipo: 'diretoria', ativo: true }];
    db.lideres = [{ ano_id: 1, departamento_id: 'vice', nome: 'Nome anterior' }];
    return [montarDocumento(db, 2), montarPlanilhaWord(db, 2, { parte: 'departamentos', preenchida: true })];
  });
  for (const impresso of impressos) {
    assert.match(impresso, /2º Vice-Presidente/);
    assert.doesNotMatch(impresso, /Nome anterior|A definir/);
  }
  await pc.selectOption('#seletor-ano', '1');
  await pc.waitForSelector('#conteudo .dep-leitura');
  assert.match(await pc.textContent('#conteudo'), /Departamentos de 2026/);
  assert.equal(await pc.locator('#conteudo .in-lider').count(), 0);
  await pc.selectOption('#seletor-ano', '2');
  await pc.waitForSelector('#conteudo .in-lider');
  await pc.click('[data-aba=congregacoes]');
});

await teste('certificados dos departamentos: histórico, função ajustável e mensagem por equipe', async () => {
  const contexto = await browser.newContext({ viewport: CELULAR, serviceWorkers: 'block' });
  try {
    const p = await contexto.newPage();
    p.setDefaultTimeout(6000);
    await p.addInitScript(() => { window.print = () => { window.impresso = true; }; });
    await p.route('**/js/backend-demo.js', async rota => {
      const response = await rota.fetch();
      const body = (await response.text()).replace('db.anos[0].snapshot = listaFinal(db, 1);', `
        db.anos[0].snapshot = listaFinal(db, 1);
        db.anos[0].snapshot.departamentos = [
          { tipo: 'diretoria', nome: '1ª Tesoureira', lideres: ['Ana Lima'] },
          { tipo: 'geral', nome: 'Som', lideres: ['Pedro Silva', 'João Alves · Coordenador'] },
          { tipo: 'local', nome: 'Jovens', lideres: ['Ana Lima'] },
          { tipo: 'geral', nome: 'Mídia', lideres: [] }
        ];`);
      await rota.fulfill({ response, body });
    });
    await p.goto(URL_APP);
    await p.click('#trocar-entrada');
    await p.fill('[name=email]', 'elias@exemplo.com');
    await p.fill('[name=senha]', 'demo1234');
    await p.click('#form-login button[type=submit]');
    await p.waitForSelector('.numeros');
    const [diretoria, circulo] = await p.evaluate(async () => {
      const { montarCertificados } = await import('/js/print.js');
      return [
        { tipo: 'diretoria', nome: 'Diretoria Geral', setor: '1º Vice-Presidente', funcao: '1º Vice-Presidente' },
        { tipo: 'geral', nome: 'Círculo de Oração', setor: 'Círculo de Oração', funcao: 'Equipe de liderança' },
      ].map(c => montarCertificados([{ ...c, dirigente: 'Nome de teste' }], {}));
    });
    assert.doesNotMatch(diretoria, /presiden/i);
    assert.match(diretoria, /Membro da diretoria.*dedicação à obra do Senhor/s);
    assert.match(circulo, /Círculo de Oração.*dedicação a este departamento/s);
    assert.doesNotMatch(circulo, /dedicação à oração/i);
    await p.click('[data-aba=departamentos]');
    await p.selectOption('#seletor-ano', '1');
    await p.waitForSelector('#conteudo .dep-leitura');
    assert.match(await p.textContent('#conteudo'), /Ana Lima.*Pedro Silva/s);
    await p.selectOption('#seletor-ano', '2');
    await p.waitForSelector('#conteudo .in-lider');
    await p.click('[data-aba=resumo]');
    for (const modo of ['individual','todos']) {
      await p.click('#btn-imprimir');
      await p.click('[data-modelo=certificados-departamentos]');
      await p.waitForSelector('.previa-certificado svg');
      assert.equal(await p.locator('.escolha-certificado option').count(), 4);
      const campo = p.locator('[data-funcao-certificado]');
      assert.equal(await campo.inputValue(), modo === 'individual' ? '1ª Tesoureira' : 'Técnico de som');
      if (modo === 'todos') assert.match(await p.textContent('.previa-certificado'), /Pedro Silva/);
      const busca = p.locator('.escolha-certificado input[type=search]');
      await busca.fill('coordenador');
      assert.match(await p.textContent('.previa-certificado'), /João Alves.*Coordenador/s);
      await busca.fill('pedro');
      assert.equal(await campo.inputValue(), modo === 'individual' ? 'Equipe de liderança' : 'Técnico de som');
      await campo.fill('Técnico de som');
      assert.match(await p.textContent('.previa-certificado'), /Técnico de som.*dedicação a este departamento/s);
      if (modo === 'todos') await busca.fill('templo central');
      await p.click('[data-' + modo + ']');
      await p.waitForFunction(() => window.impresso);
      assert.equal(await p.locator('#impressao .certificado').count(), modo === 'todos' ? 4 : 1);
      const texto = await p.textContent('#impressao');
      assert.match(texto, /Técnico de som/);
      if (modo === 'todos') assert.match(texto, /Diretoria Geral.*dedicação à obra do Senhor.*Jovens — Templo Central.*fortaleceram a obra de Deus/s);
      await p.pdf({ path: SAIDA + 'departamentos-' + modo + '.pdf', preferCSSPageSize: true });
      await p.evaluate(() => { window.dispatchEvent(new Event('afterprint')); window.impresso = false; });
      assert.ok(await p.isVisible('#dialogo'));
      assert.equal(await busca.inputValue(), modo === 'todos' ? 'templo central' : 'pedro');
      if (modo === 'individual') {
        await p.click('.lote-certificados summary');
        await p.check('[data-marcar="1"]');
        await busca.fill('ana');
        await p.check('[data-marcar="3"]');
        await p.check('[data-marcar="0"]');
        await p.click('[data-tirar="0"]');
        assert.equal(await p.locator('[data-miniatura]').count(), 2);
        await p.click('[data-ver="1"]');
        await campo.fill('Técnico de áudio');
        assert.match(await p.textContent('[data-miniatura="1"]'), /Técnico de áudio/);
        await p.click('[data-imprimir-lote]');
        await p.waitForFunction(() => window.impresso);
        const lote = await p.textContent('#impressao');
        assert.match(lote, /Pedro Silva.*Técnico de áudio.*Ana Lima.*Templo Central/s);
        assert.doesNotMatch(lote, /João Alves|Tesoureira/);
        await p.pdf({ path: SAIDA + 'certificados-marcados.pdf', preferCSSPageSize: true });
        await p.evaluate(() => { window.dispatchEvent(new Event('afterprint')); window.impresso = false; });
        assert.equal(await p.locator('[data-miniatura]').count(), 2);
        await p.click('[data-limpar-lote]');
        assert.ok(await p.isDisabled('[data-imprimir-lote]'));
        await p.reload();
        await p.waitForSelector('.numeros');
      }

    }
  } finally { await contexto.close(); }
});

await teste('certificados de 2026: busca, prévia, impressão individual e lote completo', async () => {
  const abrir = async () => {
    await pc.click('#btn-imprimir');
    await pc.click('[data-modelo="certificados"]');
    await pc.waitForSelector('.previa-certificado svg');
  };
  await abrir();
  assert.equal(await pc.locator('.escolha-certificado option').count(), 11);
  await pc.fill('.escolha-certificado input', 'inexistente');
  assert.ok(await pc.isDisabled('[data-individual]'));
  await pc.fill('.escolha-certificado input', 'canaa');
  const previa = await pc.textContent('.previa-certificado');
  assert.match(previa, /Elton Rocha/);
  assert.match(previa, /Congregação Nova Canaã/);
  assert.doesNotMatch(previa, /Congregação Congregação/);
  assert.match(previa, /servir os irmãos/);
  for (const [botao, total] of [['individual', 1], ['todos', 11]]) {
    if (total > 1) {
      assert.ok(await pc.isVisible('#dialogo'));
      await pc.fill('.escolha-certificado input', 'antonio');
      assert.equal(await pc.locator('.escolha-certificado option').count(), 1);
    }
    await pc.click('[data-' + botao + ']');
    await pc.waitForFunction(() => window.__impresso);
    assert.equal(await pc.locator('#impressao .certificado').count(), total);
    await pc.pdf({ path: SAIDA + 'certificado-' + botao + '.pdf', preferCSSPageSize: true });
    await pc.evaluate(() => { window.dispatchEvent(new Event('afterprint')); window.__impresso = 0; });
  }
  await pc.click('#dialogo button[value=cancelar]');
  await abrir();
  assert.match(await pc.textContent('.previa-certificado'), /Elton Rocha/);
  await pc.click('#dialogo button[value=cancelar]');
});


await teste('lote de 54 certificados com nomes longos cabe nas molduras', async () => {
  await pc.evaluate(async () => {
    const { imprimir, montarCertificados } = await import('/js/print.js');
    const registros = Array.from({ length: 54 }, (_, i) => ({
      nome: 'Monte Sinai da Região do Alto Tapajós ' + (i + 1),
      dirigente: 'Pb. João Antônio de Oliveira Souza e Silva ' + (i + 1),
    }));
    imprimir(montarCertificados(registros, { pastor_presidente: 'Pr. Elienai Correa Ribeiro' }));
  });
  await pc.waitForFunction(() => window.__impresso);
  await pc.emulateMedia({ media: 'print' });
  const cabe = await pc.locator('#impressao text').evaluateAll(linhas => linhas.every(el => {
    const caixa = el.getBBox();
    return caixa.x > 34 && caixa.x + caixa.width < 808;
  }));
  assert.ok(cabe);
  await pc.pdf({ path: SAIDA + 'certificados-54.pdf', preferCSSPageSize: true });
  await pc.emulateMedia({ media: 'screen' });
  await pc.evaluate(() => { window.dispatchEvent(new Event('afterprint')); window.__impresso = 0; });
});

await pc.click('[data-aba=congregacoes]');
await pc.waitForSelector('.cong');

await teste('FICA: o dirigente continua (verde) e dá para desfazer', async () => {
  await card(pc, 'Congregação Bela Vista').locator('[data-acao=fica]').click();
  await temToast(pc, 'Antônio Pereira fica em Congregação Bela Vista');
  const d = await destino(pc, 'Congregação Bela Vista');
  assert.ok(d.includes('Pb. Antônio Pereira'), d);
  assert.equal(await card(pc, 'Congregação Bela Vista').getAttribute('class').then(c => c.includes('s-permanece')), true);
  await pc.locator('.toast', { hasText: 'fica em Congregação Bela Vista' }).locator('button').click();
  await temToast(pc, 'Alteração desfeita');
  await pc.waitForTimeout(200);
  assert.ok((await destino(pc, 'Congregação Bela Vista')).includes('Aguardando decisão'));
  await card(pc, 'Congregação Bela Vista').locator('[data-acao=fica]').click();
  await pc.waitForTimeout(200);
});

await teste('VAGA: aparece o campo para escolher o novo dirigente (amarelo)', async () => {
  await card(pc, 'Congregação Boa Esperança').locator('[data-acao=vaga]').click();
  await temToast(pc, 'Congregação Boa Esperança ficou vaga');
  await card(pc, 'Congregação Boa Esperança').locator('.in-dirigente').waitFor({ timeout: 3000 });
});

await teste('autocomplete: busca sem acento, mostra cargo e onde aguarda decisão', async () => {
  const inp = card(pc, 'Congregação Boa Esperança').locator('.in-dirigente');
  await inp.click(); await inp.fill('jonas');
  await pc.waitForSelector('.ac-lista li');
  const itens = await pc.locator('.ac-lista li').allInnerTexts();
  assert.ok(itens[0].includes('Pb. Jonas Barbosa'), itens.join(' | '));
  assert.ok(itens[0].includes('aguarda decisão em Congregação Maranata'), itens[0]);
  assert.ok(!itens.some(i => i.includes('Antônio Pereira')), 'quem já é dirigente não aparece');
  await pc.screenshot({ path: SAIDA + '02-autocomplete-celular.png' });
});

await teste('escolher quem aguardava decisão: pergunta antes, vai remanejado e a congregação dele fica vaga', async () => {
  await pc.keyboard.press('Enter');
  await pc.waitForSelector('#dialogo[open]');
  const pergunta = await pc.locator('#dialogo').innerText();
  assert.ok(pergunta.includes('Congregação Maranata') && pergunta.includes('fica vaga'), pergunta);
  await pc.click('#dialogo button[value=ok]');
  await temToast(pc, 'Congregação Maranata ficou vaga');
  await pc.waitForTimeout(200);
  assert.ok((await destino(pc, 'Congregação Boa Esperança')).includes('Remanejado de Congregação Maranata'));
  await verArea(pc, 'Área 02');
  assert.ok((await destino(pc, 'Congregação Maranata')).includes('Vago'));
  const origem = card(pc, 'Congregação Maranata').locator('.cong-pessoa');
  assert.match(await origem.innerText(), /Jonas Barbosa[\s\S]*Remanejado para Congregação Boa Esperança · Área 01/);
});

await teste('nome que não existe entra como NOVO (azul)', async () => {
  await escolherNaVaga(pc, 'Congregação Maranata', 'Zacarias Teixeira', true);
  await temToast(pc, 'cadastrado como NOVO');
  assert.ok((await destino(pc, 'Congregação Maranata')).includes('Novo dirigente'));
  assert.ok((await destino(pc, 'Congregação Maranata')).includes('Zacarias Teixeira'));
});

await teste('✕ tira o nome e a congregação volta a ficar vaga', async () => {
  await card(pc, 'Congregação Maranata').locator('[data-acao=limpar]').click();
  await temToast(pc, 'Zacarias Teixeira voltou para os disponíveis');
  await pc.waitForTimeout(200);
  assert.equal(await card(pc, 'Congregação Maranata').locator('.in-dirigente').count(), 1);
});

await teste('sair do campo sem confirmar não grava nada', async () => {
  const inp = card(pc, 'Congregação Maranata').locator('.in-dirigente');
  await inp.click(); await inp.fill('Nome pela metade');
  await pc.locator('h2.titulo').click();
  await pc.waitForTimeout(400);
  assert.ok((await destino(pc, 'Congregação Maranata')).includes('Vago'));
  await pc.screenshot({ path: SAIDA + '03-congregacoes-celular.png', fullPage: true });
});

await teste('resumo: números de fica, vagas, novos e quem saiu', async () => {
  await pc.click('[data-aba=resumo]');
  assert.equal(await pc.locator('.n-fica b').innerText(), '1');
  assert.equal(await pc.locator('.n-vago b').innerText(), '1');
  assert.equal(await pc.locator('.n-novo b').innerText(), '1');
  const txt = await pc.locator('#conteudo').innerText();
  assert.ok(/Saíram[^\n]*· 1/.test(txt) && txt.includes('Benedito Alves'), 'Benedito saiu da Boa Esperança');
  assert.ok(!txt.includes('Atenção: o mesmo nome'));
  await pc.screenshot({ path: SAIDA + '01-resumo-celular.png', fullPage: true });
});

await teste('obreiros: filtrar por cargo, cadastrar e colocar numa vaga', async () => {
  await pc.click('[data-aba=obreiros]');
  await pc.click('[data-cargo-chip="Diácono"]');
  const nomes = await pc.locator('.obreiro b').allInnerTexts();
  assert.ok(nomes.length && nomes.every(n => ['Davi Nunes', 'Hélio Matos', 'Marcos Viana'].includes(n)), nomes.join(','));
  await pc.click('[data-cargo-chip=""]');
  await pc.click('details.cartao summary');
  await pc.fill('#form-obreiro [name=nome]', 'Rubens Cardoso');
  await pc.selectOption('#form-obreiro [name=cargo]', 'Presbítero');
  await pc.click('#form-obreiro button');
  await temToast(pc, 'Rubens Cardoso cadastrado');
  await pc.fill('#busca-obreiro', 'rubens');
  await pc.waitForTimeout(200);
  await pc.locator('.obreiro', { hasText: 'Rubens Cardoso' }).locator('[data-acao=alocar]').click();
  await pc.fill('#busca-cong', 'maranata');
  await pc.click('[data-escolha]:visible');
  await pc.waitForTimeout(300);
  assert.ok((await pc.locator('.obreiro', { hasText: 'Rubens Cardoso' }).innerText()).includes('Dirigente: Congregação Maranata'));
  await pc.fill('#busca-obreiro', '');
  await pc.screenshot({ path: SAIDA + '04-obreiros-celular.png' });
});

await teste('obreiros: mudar o cargo', async () => {
  await pc.fill('#busca-obreiro', 'nilton');
  await pc.waitForTimeout(150);
  await pc.locator('.obreiro', { hasText: 'Nilton Reis' }).locator('[data-acao=editar-pessoa]').click();
  await pc.selectOption('#dialogo [name=cargo]', 'Diácono');
  await pc.click('#dialogo button[value=ok]');
  await temToast(pc, 'Cargo de Nilton Reis: Diácono');
  await pc.fill('#busca-obreiro', '');
});

await teste('departamentos: líder do banco de obreiros sai com a sigla', async () => {
  await pc.click('[data-aba=departamentos]');
  const dep = pc.locator('.dep', { has: pc.locator('.dep-nome', { hasText: /^Missões$/ }) });
  await dep.getByRole('textbox', { name: 'Função no departamento' }).fill('Tesoureiro');
  await dep.locator('.in-lider').fill('otavio');
  await dep.getByRole('button', { name: /Otávio Lima/ }).click();
  await pc.waitForTimeout(250);
  assert.equal(await dep.locator('.cargo-lider').innerText(), 'Pb.');
  assert.equal(await dep.getByRole('textbox', { name: 'Função no departamento' }).inputValue(), 'Tesoureiro');
  await dep.locator('[data-acao=lider-mais]').click();
  await dep.locator('.in-lider').nth(1).fill('Ir. Marta Souza');
  await dep.locator('.in-lider').nth(1).press('Enter');
  await pc.waitForTimeout(250);
  assert.equal(await dep.locator('.in-lider').count(), 2);
  assert.ok((await pc.locator('#conteudo').innerText()).includes('Diretoria Geral'));
});

let codigo;
await teste('acessos: o editor cria o código de um pastor', async () => {
  await pc.click('[data-aba=mais]');
  await pc.waitForSelector('#area-acessos .vazio, #area-acessos ul');
  await pc.click('[data-acao=acesso-novo]');
  await pc.fill('#dialogo [name=nome]', 'Pr. Visitante');
  await pc.click('#dialogo button[value=ok]');
  await pc.waitForSelector('#dialogo .codigo-grande');
  codigo = await pc.locator('#dialogo .codigo-grande').innerText();
  assert.match(codigo, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  await pc.screenshot({ path: SAIDA + '05-codigo-pastor.png' });
  await pc.click('#dialogo button[value=cancelar]');
});

// ---- pastor no tablet (modo leitura), outra aba do mesmo navegador
const pastor = await ctx.newPage();
pastor.on('pageerror', e => erros.push('pastor: ' + e.message));
await pastor.setViewportSize(TABLET_EM_PE);
await teste('pastor entra com o código e vê tudo, sem poder alterar', async () => {
  await pastor.goto(URL_APP);
  await pastor.fill('[name=codigo]', codigo.toLowerCase());
  await pastor.click('#form-codigo button[type=submit]');
  await pastor.waitForSelector('#tela-app:not([hidden]) .numeros');
  assert.ok((await pastor.locator('#selo-leitura').innerText()).includes('Pr. Visitante'));
  await pastor.click('[data-aba=congregacoes]');
  await pastor.waitForSelector('.cong');
  assert.equal(await pastor.locator('.btn-decisao, .in-dirigente, [data-acao=limpar]').count(), 0);
  assert.ok((await destino(pastor, 'Congregação Bela Vista')).includes('Antônio Pereira'));
  await pastor.click('[data-aba=obreiros]');
  assert.equal(await pastor.locator('#form-obreiro, [data-acao=alocar], [data-acao=editar-pessoa]').count(), 0);
  await pastor.click('[data-aba=mais]');
  assert.equal(await pastor.locator('[data-acao=acesso-novo], [data-acao=fazer-backup], #form-config').count(), 0);
  await pastor.click('[data-aba=congregacoes]');
  await verArea(pastor, 'Área 02');
});

await teste('o que o editor muda aparece sozinho na tela do pastor', async () => {
  await pc.click('[data-aba=congregacoes]');
  await card(pc, 'Congregação Peniel').locator('[data-acao=fica]').click();
  await pastor.waitForFunction(() => {
    const c = [...document.querySelectorAll('.cong')].find(x => x.querySelector('.cong-nome').textContent === 'Congregação Peniel');
    return c?.querySelector('.cong-novo-ano').textContent.includes('Lucas Teles') && c.classList.contains('s-permanece');
  }, null, { timeout: 8000 });
  await pastor.screenshot({ path: SAIDA + '06-pastor-tablet-em-pe.png' });
});

// ---- dois aparelhos do editor e internet caindo
const cel2 = await ctx.newPage();
await cel2.goto(URL_APP + '#congregacoes');
await cel2.click('#trocar-entrada');
await cel2.fill('[name=email]', 'elias@exemplo.com'); await cel2.fill('[name=senha]', 'demo1234');
await cel2.click('#form-login button[type=submit]');
await cel2.waitForSelector('.cong');
await verArea(cel2, 'Área 02');

await teste('internet cai: alteração fica guardada e é enviada quando volta', async () => {
  try {
    await ctx.setOffline(true);
    await pc.evaluate(() => window.dispatchEvent(new Event('offline')));
    await card(pc, 'Congregação Shalom').locator('.in-dirigente').waitFor();
    await escolherNaVaga(pc, 'Congregação Shalom', 'Tiago Offline', true);
    await pc.waitForFunction(() => document.querySelector('#status').textContent.includes('pendente'));
    await pc.screenshot({ path: SAIDA + '07-sem-internet.png' });
    const d = await destino(pc, 'Congregação Shalom');
    assert.ok(d.includes('Tiago Offline'), JSON.stringify(d));
  } finally {
    await ctx.setOffline(false);
    await pc.evaluate(() => window.dispatchEvent(new Event('online')));
  }
  await pc.waitForSelector('#status.online', { timeout: 8000 });
  await cel2.waitForFunction(() => document.body.innerText.includes('Tiago Offline'), null, { timeout: 6000 });
});

await teste('nunca o mesmo nome em duas congregações', async () => {
  const nomes = await pc.locator('.cong-novo-ano b').allInnerTexts();
  assert.equal(new Set(nomes).size, nomes.length);
});

await teste('busca mostra quem já foi escolhido, avisando onde está (Enter não move sem querer)', async () => {
  await pc.click('[data-aba=congregacoes]');
  await verArea(pc, 'Área 01');
  const escolhido = (await pc.locator('.cong-novo-ano .dest-linha b').first().innerText()).replace(/^(Pr|Ev|Pb|Dc|Aux)\.\s*/, '');
  const ultimo = pc.locator('.cong:visible').last();
  if (!(await ultimo.locator('.in-dirigente').count())) { await ultimo.locator('[data-acao=vaga]').click(); await pc.waitForTimeout(200); }
  const vaga = pc.locator('.cong:visible').last().locator('.in-dirigente');
  await vaga.click(); await vaga.fill(escolhido);
  await pc.waitForSelector('.ac-lista li.ja');
  const t = await pc.locator('.ac-lista li.ja').first().innerText();
  assert.ok(t.includes('já está em') && t.includes('tocar move para cá'), t);
  assert.equal(await pc.locator('.ac-lista li.ja.sel').count(), 0, 'não vem pré-selecionado');
  await pc.keyboard.press('Escape');
});

await teste('promoção: Diácono → Presbítero aparece no Resumo, no filtro, no selo e no documento', async () => {
  await pc.click('[data-aba=obreiros]');
  await pc.fill('#busca-obreiro', 'Davi Nunes');
  const linha = pc.locator('.obreiro', { hasText: 'Davi Nunes' });
  await linha.locator('[data-acao=promover]').click();
  assert.equal(await pc.locator('#dialogo select[name=cargo]').inputValue(), 'Presbítero', 'sugere o próximo cargo');
  await pc.click('#dialogo button[value=ok]');
  await pc.waitForSelector('.toast >> text=Diácono → Presbítero');
  assert.ok((await linha.innerText()).includes('Diácono → Presbítero'));
  await pc.selectOption('#filtro-situacao', 'promovido');
  assert.equal(await pc.locator('.obreiro').count(), 1);
  await pc.selectOption('#filtro-situacao', ''); await pc.fill('#busca-obreiro', '');
  await pc.click('[data-aba=resumo]');
  const quadro = await pc.locator('.cartao-promocoes').innerText();
  assert.ok(quadro.includes('Davi Nunes') && quadro.includes('Diácono → Presbítero') && !quadro.includes('Dc. Davi Nunes'), quadro);
  await pc.click('#btn-imprimir');
  await pc.click('[data-modelo=preenchido]');
  const impresso = await pc.locator('#impressao').innerText();
  assert.ok(/Promoções[\s\S]*Dc\. Davi Nunes[\s\S]*Diácono → Presbítero/.test(impresso), 'seção Promoções no documento');
  await pc.evaluate(() => window.dispatchEvent(new Event('afterprint')));
});

await teste('modo púlpito: um item por vez, letra grande, avança e volta, Esc fecha', async () => {
  await pc.click('[data-aba=dirigentes]');
  await pc.click('#conteudo [data-acao=pulpito]');
  await pc.waitForSelector('#pulpito:not([hidden]) .pulpito-titulo');
  await pc.click('[data-pulpito="1"]');
  const tamanho = await pc.locator('.pulpito-nome').first().evaluate(e => parseFloat(getComputedStyle(e).fontSize));
  if (tamanho < 30) await pc.keyboard.press('Escape');
  assert.ok(tamanho >= 30, `letra ${tamanho}px`);
  const t1 = await pc.locator('.pulpito-titulo').innerText();
  await pc.keyboard.press('ArrowRight');
  assert.notEqual(await pc.locator('.pulpito-titulo').innerText(), t1);
  await pc.keyboard.press('ArrowLeft');
  assert.equal(await pc.locator('.pulpito-titulo').innerText(), t1);
  await pc.keyboard.press('End').catch(() => {});
  for (let i = 0; i < 80; i++) await pc.keyboard.press('ArrowRight');
  assert.equal(await pc.locator('.pulpito-topo span').first().innerText(), 'Promoções', 'termina nas promoções');
  await pc.keyboard.press('Escape');
  assert.ok(await pc.locator('#pulpito').isHidden());
});

await teste('anotação na congregação: só o editor vê', async () => {
  await pc.click('[data-aba=congregacoes]');
  await verArea(pc, 'Área 01');
  const c = pc.locator('.cong:visible').first();
  await c.locator('[data-acao=anotar]').click();
  await pc.fill('#dialogo textarea[name=texto]', 'Conversar com o pastor da área antes.');
  await pc.click('#dialogo button[value=ok]');
  await pc.waitForSelector('.cong-anotacao');
  assert.ok((await pc.locator('.cong:visible').first().innerText()).includes('Conversar com o pastor'));
});

await teste('áreas em abas: só uma área por vez, arrastar para o lado troca', async () => {
  await pc.click('[data-aba=congregacoes]');
  await verArea(pc, 'Área 01');
  const nomes = await pc.locator('.cong-nome').allInnerTexts();
  assert.ok(nomes.includes('Congregação Bela Vista') && !nomes.includes('Congregação Shalom'), nomes.join(','));
  await pc.screenshot({ path: SAIDA + '08-areas-celular.png' });
  const box = await pc.locator('#congs-area').boundingBox();
  const y = box.y + 60;
  await pc.evaluate(({ y }) => {
    const el = document.querySelector('#congs-area .cong');
    const t = (x) => new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
    el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [t(330)], changedTouches: [t(330)] }));
    el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [t(80)] }));
  }, { y });
  await pc.waitForTimeout(200);
  assert.ok((await pc.locator('.aba-area.ativa').innerText()).startsWith('Área 02'));
  await pc.fill('#busca', 'shalom');
  await pc.waitForTimeout(150);
  assert.equal(await pc.locator('.cong').count(), 1, 'busca procura em todas as áreas');
  await pc.fill('#busca', '');
});

await teste('documento final: timbrado, siglas e ordem das seções', async () => {
  await pc.click('#btn-imprimir');
  await pc.click('[data-modelo=preenchido]');
  await pc.waitForFunction(() => window.__impresso >= 1);
  const doc = await pc.locator('#impressao').innerText();
  assert.equal(await pc.locator('#impressao .folha-departamentos header img').count(), 4);
  assert.ok(doc.includes('2 de janeiro de 2027'));
  assert.ok(doc.includes('Pb. Jonas Barbosa') && doc.includes('Pb. Otávio Lima'));
  const i = s => doc.indexOf(s);
  assert.ok(i('DIRETORIA GERAL') < i('DIRIGENTES DAS CONGREGAÇÕES') || i('Diretoria Geral') < i('Dirigentes das Congregações'));
  assert.ok(i('Departamentos Gerais') < i('Templo Central — Departamentos Locais') || i('DEPARTAMENTOS GERAIS') < i('TEMPLO CENTRAL — DEPARTAMENTOS LOCAIS'));
  const j = s => doc.toUpperCase().indexOf(s);
  assert.ok(j('DIRETORIA GERAL') < j('ÁREA ADMINISTRATIVA') && j('ÁREA ADMINISTRATIVA') < j('DIRIGENTES DAS CONGREGAÇÕES'), 'Área Administrativa logo depois da Diretoria');
  for (const c of ['Diretor Financeiro', 'Secretária Administrativa', 'Secretário de Expediente', '1ª Tesoureira', '2ª Tesoureira', 'Assistente de Tesouraria', 'Zelador']) assert.ok(doc.includes(c), 'falta ' + c);
  await pc.emulateMedia({ media: 'print' });
  await pc.pdf({ path: SAIDA + 'documento-final.pdf', format: 'A4', printBackground: true, preferCSSPageSize: true });
  await pc.emulateMedia({ media: 'screen' });
});

await teste('folha em branco deixa todas as funções livres', async () => {
  await pc.click('[data-aba=mais]');
  await pc.click('[data-acao=imprimir-final]');
  await pc.click('[data-modelo=branco]');
  await pc.waitForFunction(() => window.__impresso >= 2);
  const doc = await pc.locator('#impressao').innerText();
  assert.ok(!doc.includes('Benedito Alves') && !doc.includes('Jonas Barbosa'));
  assert.equal(await pc.locator('#impressao .item-valor').count(), 0);
  assert.equal(await pc.locator('#impressao .folha-area:not(.folha-departamentos) .pauta-obs').count(), 12);
  await pc.emulateMedia({ media: 'print' });
  await pc.pdf({ path: SAIDA + 'folha-em-branco.pdf', format: 'A4', printBackground: true, preferCSSPageSize: true });
  await pc.emulateMedia({ media: 'screen' });
});

await teste('arquivo dos dirigentes (Word): só congregações, sem telefones', async () => {
  await pc.click('[data-aba=mais]');
  const [baixado] = await Promise.all([pc.waitForEvent('download'), (async () => { await pc.click('[data-acao=baixar-dirigentes]'); await pc.click('[data-modelo=branco]'); })()]);
  assert.match(baixado.suggestedFilename(), /^Dirigentes - Culto Administrativo .*\.doc$/);
  const arq = await baixado.path();
  const doc = readFileSync(arq, 'utf8');
  assert.ok(doc.includes('Boa Esperança') && !doc.includes('Benedito Alves'), 'congregação sem dirigente');
  assert.ok(doc.includes('Área 01') && doc.includes('Folha de anotações'), 'áreas e título do timbrado');
  assert.ok(!/\b9\d \d{4}-\d{4}\b/.test(doc), 'sem telefones');
  assert.ok(doc.includes('DIRIGENTES DAS CONGREGAÇÕES') && doc.includes('Área 01'), 'o arquivo de dirigentes traz as congregações');
  for (const [acao, nome, marca] of [['baixar-departamentos', /^Departamentos - Culto Administrativo .*\.doc$/, 'Diretoria Geral'], ['baixar-templo', /^Templo Central - Culto Administrativo .*\.doc$/, 'Templo Central — Departamentos Locais']]) {
    const [outro] = await Promise.all([pc.waitForEvent('download'), (async () => { await pc.click(`[data-acao=${acao}]`); await pc.click('[data-modelo=branco]'); })()]);
    assert.match(outro.suggestedFilename(), nome);
    const txt = readFileSync(await outro.path(), 'utf8');
    assert.ok(txt.includes('pauta-obs') && !txt.includes('Contato'));
    assert.ok(txt.includes(marca), `${acao} traz ${marca}`);
    assert.ok(!txt.includes('Dirigentes das Congregações'), `${acao} não traz as congregações`);
  }
});

await teste('cancelar o acesso tira o pastor na hora', async () => {
  await pc.waitForSelector('[data-acao=acesso-ativo]');
  await pc.click('[data-acao=acesso-ativo]');
  await pc.click('#dialogo button[value=ok]');
  await pastor.waitForSelector('#tela-login:not([hidden])', { timeout: 8000 });
  await pastor.waitForFunction(() => document.querySelector('#login-erro').textContent.length > 0);
  assert.equal(await pastor.locator('.cong').count(), 0);
});

await teste('fechar o ano e abrir o próximo: tudo volta a "aguardando decisão"', async () => {
  await pc.click('[data-acao=fechar-ano]');
  await pc.click('#dialogo button[value=ok]');
  await pc.waitForSelector('[data-acao=reabrir-ano]');
  await pc.click('#form-novo-ano button');
  await pc.click('#dialogo button[value=ok]').catch(() => {});
  await pc.waitForFunction(() => document.querySelector('#seletor-ano').selectedOptions[0]?.textContent.startsWith('2028'));
  await pc.click('[data-aba=congregacoes]');
  await verArea(pc, 'Área 01');
  const t = await card(pc, 'Congregação Boa Esperança').innerText();
  assert.ok(t.includes('Pb. Jonas Barbosa') && t.includes('Aguardando decisão'), t);
});

await teste('aba Dirigentes: lista só os escolhidos do ano, sem botões de alterar', async () => {
  await card(pc, 'Congregação Boa Esperança').locator('[data-acao=fica]').click();
  await pc.click('[data-aba=dirigentes]');
  await pc.waitForSelector('.dir-lista');
  assert.ok((await pc.locator('h2.titulo').innerText()).includes('Dirigentes de 2028'));
  const linha = pc.locator('.dir-linha', { hasText: 'Congregação Boa Esperança' });
  assert.ok((await linha.innerText()).includes('Pb. Jonas Barbosa') && (await linha.innerText()).includes('Fica'));
  assert.equal(await pc.locator('#conteudo [data-acao=fica], #conteudo input.in-dirigente').count(), 0, 'só consulta');
  await pc.click('[data-dir-filtro=com]');
  assert.equal(await pc.locator('.dir-linha').count(), 1);
  await pc.click('[data-dir-filtro=todas]');
});

await teste('recomeçar o ano: pede confirmação escrita, faz backup e volta tudo a "aguardando"', async () => {
  await pc.click('[data-aba=mais]');
  await pc.click('[data-acao=recomecar-ano]');
  await pc.fill('#dialogo [name=conf]', 'outra coisa');
  await pc.click('#dialogo button[value=ok]');
  await pc.waitForSelector('.toast >> text=não confere');
  await pc.click('[data-aba=dirigentes]');
  assert.equal(await pc.locator('.dir-linha:not(.sem)').count(), 1, 'palavra errada não muda nada');
  await pc.click('[data-aba=mais]');
  await pc.click('[data-acao=recomecar-ano]');
  await pc.fill('#dialogo [name=conf]', 'recomeçar');
  await pc.click('#dialogo button[value=ok]');
  await pc.waitForSelector('.toast >> text=recomeçado');
  assert.ok((await pc.locator('#area-backups').innerText()).includes('antes de recomeçar'));
  await pc.click('[data-aba=dirigentes]');
  assert.equal(await pc.locator('.dir-linha:not(.sem)').count(), 0);
});

await teste('diretoria: "＋ Vice-presidente" cria o próximo número logo depois do último', async () => {
  await pc.click('[data-aba=departamentos]');
  const vices = () => pc.evaluate(() => [...document.querySelectorAll('.dep .dep-nome')].map(e => e.textContent.trim()));
  await pc.click('[data-acao=vice-adicionar]');
  await pc.waitForFunction(() => [...document.querySelectorAll('.dep .dep-nome')].some(e => e.textContent.trim() === '3º Vice-Presidente'));
  await pc.click('[data-acao=vice-adicionar]');
  await pc.waitForFunction(() => [...document.querySelectorAll('.dep .dep-nome')].some(e => e.textContent.trim() === '4º Vice-Presidente'));
  const nomes = await vices();
  const i2 = nomes.indexOf('2º Vice-Presidente');
  assert.equal(nomes[i2 + 1], '3º Vice-Presidente', `o 3º vem logo depois do 2º: ${nomes.join(' | ')}`);
  assert.equal(nomes[i2 + 2], '4º Vice-Presidente', `o 4º vem logo depois do 3º: ${nomes.join(' | ')}`);
});

await teste('líder: nome digitado sem a grafia do cadastro é completado com o nome certo e vinculado ao salvar', async () => {
  await pc.click('[data-aba=departamentos]');
  const nomeCad = await pc.evaluate(() => JSON.parse(localStorage.getItem('demo-servidor')).db.pessoas.find(x => x.nome.length >= 8 && x.ativo !== false).nome);
  const campo = pc.locator('.in-lider').last();
  await campo.click(); await campo.fill(nomeCad.toLowerCase()); await pc.waitForTimeout(200);
  assert.equal(await campo.inputValue(), nomeCad, 'o nome foi completado com a grafia do cadastro');
  await campo.locator('..').getByRole('button', { name: 'Salvar', exact: true }).click();
  await pc.waitForTimeout(500);
  const achou = await pc.evaluate(n => { const s = JSON.parse(localStorage.getItem('demo-servidor')); return s.db.lideres.some(l => l.pessoa_id && s.db.pessoas.find(x => x.id === l.pessoa_id)?.nome === n); }, nomeCad);
  assert.ok(achou, 'ficou vinculado ao cadastro');
});

await teste('decidir em sequência: uma por vez (Fica / Sai), pular, e no fim ver só as vagas', async () => {
  await pc.click('[data-aba=congregacoes]');
  await pc.click('[data-acao=seq-iniciar]');
  await pc.waitForSelector('.seq-cartao');
  const primeira = await pc.locator('.seq-cong').innerText();
  await pc.click('[data-acao=seq-pular]');
  await pc.waitForTimeout(50);
  assert.notEqual(await pc.locator('.seq-cong').innerText(), primeira, 'pular vai para a próxima');
  let fica = 0, sai = 0;
  for (let i = 0; i < 40 && await pc.locator('.seq-cartao').count(); i++) {
    const botao = i % 3 === 2 || !(await pc.locator('[data-acao=seq-fica]').count()) ? 'seq-vaga' : 'seq-fica';
    const antes = await pc.locator('.seq-cong').innerText();
    await pc.waitForTimeout(380); // ritmo de gente (toque duplo rápido é ignorado de propósito)
    await pc.click(`[data-acao=${botao}]`);
    await pc.waitForFunction(a => document.querySelector('.seq-cong')?.textContent !== a, antes);
    botao === 'seq-fica' ? fica++ : sai++;
  }
  await pc.waitForSelector('.seq-fim');
  assert.ok(fica > 0 && sai > 0);
  await pc.click('[data-acao=seq-ver-vagas]');
  await pc.waitForSelector('.chip.ativo[data-filtro-chip=vagas]');
  const cartoes = await pc.locator('.cong').evaluateAll(els => els.map(e => e.className));
  assert.ok(cartoes.length && cartoes.every(c => c.includes('s-vago')), 'só vagas');
  assert.equal(await pc.locator('[data-acao=seq-iniciar]').count(), 0, 'sem aguardando, o botão some');
  await pc.click('[data-filtro-chip=todas]');
});

await teste('apagar todos os códigos de acesso, com confirmação', async () => {
  await pc.click('[data-aba=mais]');
  await pc.click('[data-acao=acesso-novo]'); await pc.fill('#dialogo [name=nome]', 'Pr. Teste A'); await pc.click('#dialogo button[value=ok]');
  await pc.click('#dialogo button[value=cancelar], #dialogo button[value=ok]').catch(() => {});
  await pc.waitForSelector('[data-acao=acessos-apagar-todos]');
  await pc.click('[data-acao=acessos-apagar-todos]');
  await pc.click('#dialogo button[value=cancelar]');
  assert.ok(await pc.locator('#area-acessos li').count() > 0, 'cancelar não apaga');
  await pc.click('[data-acao=acessos-apagar-todos]');
  await pc.click('#dialogo button[value=ok]');
  await pc.waitForSelector('#area-acessos .vazio');
  assert.equal(await pc.locator('[data-acao=acessos-apagar-todos]').count(), 0);
});

// ---- os três layouts
async function capturas(nome, viewport) {
  const c = await browser.newContext({ viewport, locale: 'pt-BR', deviceScaleFactor: 1, hasTouch: nome !== 'computador' });
  const p = await c.newPage();
  p.on('pageerror', e => erros.push(nome + ': ' + e.message));
  await p.goto(URL_APP);
  await p.click('#trocar-entrada');
  await p.fill('[name=email]', 'elias@exemplo.com'); await p.fill('[name=senha]', 'demo1234');
  await p.click('#form-login button[type=submit]');
  await p.waitForSelector('.numeros');
  await p.selectOption('#seletor-ano', { label: '2027 (fechado)' }).catch(() => {});
  await p.screenshot({ path: SAIDA + `10-resumo-${nome}.png` });
  await p.click('[data-aba=congregacoes]'); await p.waitForSelector('.cong');
  await p.screenshot({ path: SAIDA + `11-congregacoes-${nome}.png` });
  // sem rolagem para o lado em nenhum tamanho
  const largura = await p.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(largura <= viewport.width + 1, `${nome}: conteúdo mais largo que a tela (${largura}px)`);
  return { c, p };
}
await teste('layout do tablet em pé: menu em cima, cartão com "antes" e "depois" lado a lado', async () => {
  const { c, p } = await capturas('tablet-em-pe', TABLET_EM_PE);
  const menu = await p.locator('#abas').boundingBox();
  assert.ok(menu.y < 200 && menu.width > 700, 'menu horizontal em cima');
  const col = await p.locator('.cong').first().locator('.cong-col').evaluateAll(els => els.map(e => e.getBoundingClientRect().top));
  assert.ok(Math.abs(col[0] - col[1]) < 5, 'colunas lado a lado');
  await c.close();
});
await teste('layout do tablet deitado: menu na lateral e duas colunas de congregações', async () => {
  const { c, p } = await capturas('tablet-deitado', TABLET_DEITADO);
  const menu = await p.locator('#abas').boundingBox();
  assert.ok(menu.x < 5 && menu.width < 260 && menu.height > 400, 'menu lateral');
  const tops = await p.locator('.congs').first().locator('.cong').evaluateAll(els => els.slice(0, 2).map(e => e.getBoundingClientRect().top));
  assert.ok(Math.abs(tops[0] - tops[1]) < 5, 'duas colunas');
  // em cada cartão, 2027 fica embaixo de 2026 (campo do dirigente com a largura toda)
  const col = await p.locator('.cong').first().locator('.cong-col').evaluateAll(els => els.map(e => e.getBoundingClientRect().top));
  assert.ok(col[1] > col[0] + 20, '2027 embaixo de 2026 no tablet deitado');
  // nomes compridos (como os reais) quebram a linha em vez de alargar a tela
  await p.evaluate(() => {
    document.querySelector('.cong-nome').textContent = 'Tupagũ Dukũa (Casa de Deus) Congregação de Nome Muito Comprido';
    document.querySelector('.cong-col').insertAdjacentHTML('beforeend', '<b>Pb. Francinaldo Pereira dos Santos de Oliveira Magalhães</b>');
  });
  const larg = await p.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(larg <= TABLET_DEITADO.width + 1, `nome comprido alargou a tela (${larg}px)`);
  await p.click('[data-aba=departamentos]');
  const deps = await p.locator('.colunas-3 > *').evaluateAll(els => els.slice(0, 2).map(e => e.getBoundingClientRect().left));
  assert.ok(Math.abs(deps[0] - deps[1]) < 5, 'departamentos em uma coluna no tablet');
  await c.close();
});
await teste('agenda do campo: ano inteiro e cadastro no celular', async () => {
  const pagina = await browser.newPage({ viewport: CELULAR, hasTouch: true });
  try {
    await pagina.goto(URL_APP);
    await pagina.click('#trocar-entrada');
    await pagina.fill('#form-login [name=email]', 'agenda@example.test');
    await pagina.fill('#form-login [name=senha]', 'demo1234');
    await pagina.click('#form-login [type=submit]');
    await pagina.click('[data-aba=calendario]');
    assert.equal(await pagina.locator('.cal-mes').count(), 1);
    await pagina.click('[data-acao=cal-ano]');
    assert.equal(await pagina.locator('[data-acao=cal-dia]').count(), 365);
    await pagina.click('[data-mes="2"][data-dia="5"]');
    await pagina.click('[data-acao=cal-novo]');
    assert.equal(await pagina.inputValue('#dialogo [name=data]'), '2027-03-05');
    await pagina.fill('#dialogo [name=titulo]', 'Reunião do campo');
    await pagina.click('#dialogo button[value=ok]');
    await pagina.getByText('Reunião do campo').waitFor();
    assert.ok(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  } finally { await pagina.close(); }
});

await teste('layout do celular: menu embaixo', async () => {
  const { c, p } = await capturas('celular', CELULAR);
  const menu = await p.locator('#abas').boundingBox();
  assert.ok(menu.y > 700, 'menu embaixo');
  // obreiros: nome e etiquetas com a largura toda (botões embaixo), nada espremido
  await p.click('[data-aba=obreiros]'); await p.waitForSelector('.obreiro');
  const info = await p.locator('.obreiro-info').first().boundingBox();
  assert.ok(info.width > CELULAR.width * 0.7, `nome do obreiro espremido (${Math.round(info.width)}px)`);
  const cargo = await p.locator('.obreiro .cargo').first().boundingBox();
  assert.ok(cargo.height < 40, 'cargo numa linha só');
  await p.click('[data-aba=dirigentes]');
  const larg = await p.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(larg <= CELULAR.width + 1, `aba Dirigentes mais larga que a tela (${larg}px)`);
  await c.close();
});
await teste('layout do computador', async () => { const { c } = await capturas('computador', COMPUTADOR); await c.close(); });

// ---- instalar no celular e app Android
const UA_ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const UA_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
async function telaInstalar(nome, opcoes, url = URL_APP + '#instalar') {
  const c = await browser.newContext({ viewport: CELULAR, locale: 'pt-BR', hasTouch: true, ...opcoes });
  const p = await c.newPage();
  p.on('pageerror', e => erros.push(nome + ': ' + e.message));
  await p.goto(url);
  await p.waitForSelector('#dialogo[open] .instalar');
  await p.screenshot({ path: SAIDA + `40-instalar-${nome}.png` });
  return { c, p, texto: await p.locator('#dialogo .instalar').innerText() };
}
await teste('link #instalar no Android: botão para baixar o APK da última versão', async () => {
  const { c, p, texto } = await telaInstalar('android', { userAgent: UA_ANDROID });
  const href = await p.locator('[data-apk]').getAttribute('href');
  assert.equal(href, 'https://github.com/pretolancer01/culto-administrativo-itaituba/releases/latest/download/CultoAdministrativo.apk');
  assert.ok(texto.includes('Instalar'), texto);
  await c.close();
});
await teste('link #instalar no iPhone (Safari): passo a passo da Tela de Início', async () => {
  const { c, texto } = await telaInstalar('iphone', { userAgent: UA_IPHONE });
  assert.ok(texto.includes('Adicionar à Tela de Início') && texto.includes('Compartilhar'), texto);
  await c.close();
});
await teste('computador: botão "Instalar no celular" mostra o link para abrir no celular', async () => {
  const c = await browser.newContext({ viewport: COMPUTADOR, locale: 'pt-BR' });
  const p = await c.newPage();
  await p.goto(URL_APP);
  await p.click('#btn-instalar');
  const t = await p.locator('#dialogo .instalar').innerText();
  assert.ok(t.includes('culto-administrativo-itaituba/#instalar'), t);
  await c.close();
});
await teste('dentro do app Android: sem botão de instalar, versão em Mais, impressão e backup pelo Android', async () => {
  const c = await browser.newContext({ viewport: CELULAR, locale: 'pt-BR', hasTouch: true, userAgent: UA_ANDROID + ' CultoAndroid/1.0' });
  await c.addInitScript(() => {
    window.__nativo = { impressoes: 0, arquivos: [] };
    window.CultoNative = {
      info: () => JSON.stringify({ app: 'android', versao: '1.0', codigo: 105 }),
      print: () => { window.__nativo.impressoes++; },
      saveFile: (nome) => { window.__nativo.arquivos.push(nome); },
      downloadUpdate: () => {},
    };
  });
  const p = await c.newPage();
  p.on('pageerror', e => erros.push('app: ' + e.message));
  await p.goto(URL_APP);
  await p.waitForSelector('#tela-login:not([hidden])');
  assert.equal(await p.locator('#btn-instalar').isHidden(), true, 'no app não oferece instalar');
  await p.click('#trocar-entrada');
  await p.fill('[name=email]', 'elias@exemplo.com'); await p.fill('[name=senha]', 'demo1234');
  await p.click('#form-login button[type=submit]');
  await p.waitForSelector('.numeros');
  await p.click('#btn-imprimir');
  await p.click('[data-modelo=organograma-2027]');
  await p.waitForFunction(() => window.__nativo.impressoes === 1);
  for (const formato of ['portrait', 'landscape']) {
    await p.evaluate(() => {
      window.dispatchEvent(new Event('afterprint'));
      window.dispatchEvent(new Event('beforeprint'));
    });
    const estilo = await p.addStyleTag({ content: '@page homenagem {size: A4 ' + formato + '; margin: 0}' });
    const pdf = await p.pdf({ preferCSSPageSize: true, path: SAIDA + 'android-organograma-' + formato + '.pdf' });
    assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length, 1);
    assert.equal(await p.locator('#impressao .organograma').count(), 1);
    assert.equal(await p.locator('#impressao .documento').count(), 0);
    await estilo.evaluate(el => el.remove());
  }
  await p.click('#btn-imprimir');
  await p.click('[data-modelo=preenchido]');
  await p.waitForFunction(() => window.__nativo.impressoes === 2);
  await p.click('[data-aba=mais]');
  const mais = await p.locator('#conteudo').innerText();
  assert.ok(mais.includes('versão 1.0.105') && mais.includes('Procurar atualização do app'), 'versão do app em Mais');
  await p.click('[data-acao=exportar-backup]');
  await p.waitForFunction(() => window.__nativo.arquivos.some(n => n.startsWith('backup-culto-administrativo-')));
  await p.screenshot({ path: SAIDA + '41-app-android-mais.png' });
  await c.close();
});

await teste('nenhum erro de JavaScript', async () => { assert.deepEqual(erros, []); });

await browser.close(); servidor.close();
console.log(falhas ? `\n${falhas} teste(s) falharam` : '\nTodos os testes da tela passaram.');
process.exit(falhas ? 1 : 0);
