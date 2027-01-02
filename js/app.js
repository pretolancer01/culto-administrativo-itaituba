import { criarCalendario } from './calendario.js';
import { Store } from './store.js';
import { criarBackendSupabase } from './backend-supabase.js';
import { criarBackendDemo } from './backend-demo.js';
import { montarDirigentesPaisagem, montarDepartamentosPaisagem, montarOrganograma2027, liderancas2026, dirigentes2026, montarCertificados, montarDocumento, montarPlanilhaWord, PARTES_PLANILHA, imprimir, dataPorExtenso } from './print.js';
import { nativo, infoApp, corpoInstalar, instalarNoNavegador, procurarAtualizacao, baixarAtualizacao, salvarNoApp, LINK } from './nativo.js';
import {
  SITUACOES, CARGOS, sigla, nomeComCargo, nomeLider, normalizar, limparNome, uuid, porId, congregacoesAtivas,
  departamentosAtivos, grupoDepartamento, anosOrdenados, anoAnterior, alocacao, alocacaoDaPessoa, lideresDe, sugestoes, resumo,
  lerListaTexto, obreiros, situacaoObreiro, dirigenteAnterior, pessoaPorNome,
  proximoCargo, promocoesDoAno, promocaoDe, nomeNoAno, descreverCargo, listaFinal,
} from './logic.js';

// ======================================================== utilidades
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dataHora = iso => iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';
const fmtCodigo = c => String(c || '').replace(/^(.{4})(.+)$/, '$1-$2');

function toast(msg, { erro = false, acao = null, tempo = 6000 } = {}) {
  // no Decidir em sequência o aviso fica dentro da tela (embaixo do contador), sem cobrir nada
  if (typeof ui !== 'undefined' && ui.seq && aba === 'congregacoes' && !erro) { ui.seqAviso = { msg, acao }; return; }
  const el = document.createElement('div');
  el.className = 'toast' + (erro ? ' erro' : '');
  el.innerHTML = `<span title="Toque para fechar">${h(msg)}</span>`;
  el.firstChild.onclick = () => { el.remove(); if (!$('#toasts').children.length) document.body.classList.remove('com-aviso'); };
  if (acao) tempo = Math.max(tempo, 12000); // tempo para pensar antes de desfazer
  if (acao) {
    const b = document.createElement('button'); b.textContent = acao.rotulo;
    b.onclick = () => { el.remove(); acao.fn(); }; el.append(b);
  }
  // um aviso por vez (o novo substitui o anterior), embaixo, sem cobrir o topo
  $('#toasts').replaceChildren(el);
  document.body.classList.add('com-aviso');
  setTimeout(() => { el.remove(); if (!$('#toasts').children.length) document.body.classList.remove('com-aviso'); }, tempo);
}
function limparAvisos() { $('#toasts').replaceChildren(); document.body.classList.remove('com-aviso'); }

// Diálogo simples que devolve os campos do formulário (ou null se cancelar)
function dialogo({ titulo, corpo = '', ok = 'Salvar', cancelar = 'Cancelar', perigo = false, aoAbrir }) {
  const d = $('#dialogo');
  if (d.open) return Promise.resolve(null); // toque repetido: não empilha outro diálogo
  d.innerHTML = `<form method="dialog"><h3>${h(titulo)}</h3>${corpo}
    <div class="rodape">${cancelar ? `<button value="cancelar" class="btn" formnovalidate>${h(cancelar)}</button>` : ''}
    ${ok ? `<button value="ok" class="btn ${perigo ? 'btn-perigo' : 'btn-primario'}">${h(ok)}</button>` : ''}</div></form>`;
  return new Promise(res => {
    const f = $('form', d);
    d.onclose = () => { res(d.returnValue === 'ok' ? Object.fromEntries(new FormData(f)) : null); };
    d.returnValue = '';
    d.showModal(); marcarHistorico();
    limitarCampos(d);
    aoAbrir?.(d, v => { d.returnValue = 'ok'; d.close(); res(v); });
    $('input:not([type=hidden]), textarea', d)?.focus();
  });
}
// "Voltar" do celular/navegador: fecha o diálogo ou o modo púlpito, em vez de sair do sistema
// guarda um passo no histórico enquanto há diálogo ou púlpito aberto (sem voltar sozinho ao fechar)
function marcarHistorico() { if (!history.state?.camada) history.pushState({ camada: 1 }, ''); }
window.addEventListener('popstate', () => {
  const d = $('#dialogo'); if (d.open) { d.returnValue = ''; d.close(); return; }
  if (!$('#pulpito').hidden) fecharPulpito();
});
// campos de texto com limite (nome gigante não quebra a tela nem o documento)
function limitarCampos(raiz = document) {
  for (const i of raiz.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=date]):not([type=number]):not([maxlength])')) i.maxLength = 120;
}
const confirmar = (titulo, texto, ok = 'Confirmar', perigo = false) =>
  dialogo({ titulo, corpo: `<p>${h(texto)}</p>`, ok, perigo }).then(r => r !== null);

function baixar(nome, conteudo, tipo = 'application/json') {
  if (salvarNoApp(nome, tipo, conteudo)) return; // no app Android: salvar ou enviar pelo próprio celular
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  const a = Object.assign(document.createElement('a'), { href: url, download: nome });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const opcoesCargo = (atual = '') => `<option value="">— sem cargo —</option>${CARGOS.map(c =>
  `<option value="${h(c.nome)}" ${normalizar(c.nome) === normalizar(atual) ? 'selected' : ''}>${h(c.nome)}</option>`).join('')}`;
const opcoesCongregacao = (atual = '') => `<option value="">— não informada —</option>${congregacoesAtivas(store.db).map(c =>
  `<option value="${c.id}" ${c.id === atual ? 'selected' : ''}>${h(c.nome)}</option>`).join('')}`;
const tagCargo = p => p?.cargo ? `<span class="cargo">${h(p.cargo)}</span>` : '';
// selo "promovido" (no ano escolhido), com o cargo de antes e o novo
const seloPromocao = (p, anoId = store?.anoId) => {
  const pr = p && promocaoDe(store.db, anoId, p.id);
  return pr ? `<span class="selo-promo" title="Promovido de ${h(descreverCargo(pr.cargo_anterior))} para ${h(pr.cargo_novo)}">⬆ promovido</span>` : '';
};
const textoPromocao = pr => `${descreverCargo(pr.cargo_anterior)} → ${pr.cargo_novo}`;

// ======================================================== instalar no celular e atualizar o app
async function copiarLink() {
  try { await navigator.clipboard.writeText(LINK); toast('Link copiado. Cole no Safari.'); }
  catch { prompt('Copie o link:', LINK); }
}
function abrirInstalar() {
  dialogo({ titulo: '📲 Instalar no celular', corpo: `<div class="instalar">${corpoInstalar()}</div>`, ok: 'Fechar', cancelar: null,
    aoAbrir: d => {
      $('[data-copiar-link]', d)?.addEventListener('click', copiarLink);
      $('[data-instalar-pc]', d)?.addEventListener('click', async () => { if (await instalarNoNavegador()) d.close(); });
    } });
}
async function verificarAtualizacao(forcar = false) {
  try {
    const u = await procurarAtualizacao({ forcar });
    if (u?.nova) toast('Saiu uma versão nova do aplicativo.', { tempo: 20000, acao: { rotulo: 'Atualizar', fn: () => baixarAtualizacao(u) } });
    else if (forcar && u) toast(`O aplicativo já está na versão mais nova (${u.versao}.${u.codigo}).`);
  } catch (e) { if (forcar) toast(e.message, { erro: true }); }
}
window.addEventListener('culto:apk', e => {
  const m = { baixando: 'Baixando a atualização… acompanhe na barra de notificações.', instalar: 'Pronto: toque em Atualizar/Instalar na janela do Android.',
    erro: 'Não foi possível baixar a atualização. Tente de novo com internet.' }[e.detail];
  if (m) toast(m, { erro: e.detail === 'erro', tempo: 9000 });
});
function cartaoAplicativo() {
  const info = nativo ? infoApp() : null;
  return `<div class="cartao"><h3 class="subtitulo" style="margin-top:0">📲 Aplicativo</h3>
    ${nativo ? `<p>Aplicativo Android, versão <b>${h(info?.versao || '?')}.${h(info?.codigo || '?')}</b>. As telas se atualizam sozinhas.</p>
      <button class="btn" data-acao="app-atualizar">Procurar atualização do app</button>`
    : `<p>Use no celular ou tablet como aplicativo: Android baixa o app; iPhone/iPad coloca o ícone na tela inicial.</p>
      <button class="btn" data-acao="app-instalar">Instalar no celular</button>`}
  </div>`;
}

// ======================================================== inicialização
const CFG = window.CONFIG || {};
const backend = CFG.demo ? criarBackendDemo() : (CFG.supabaseUrl && CFG.supabaseKey ? criarBackendSupabase(CFG) : null);
let store = null;
let usuario = null;          // { papel: 'editor', email } ou { papel: 'leitura', nome }
let aba = (location.hash.slice(1) || 'resumo');
const rascunhosLideres = new Map();
const chaveLider = foco => store.anoId + ':' + foco;
const ui = { busca: '', filtro: 'todas', editarDeps: false, novosLideres: new Set(), historico: null, backups: null,
             acessos: null, obBusca: '', obIrmas: false, obCargo: '', obSituacao: '' };
const leitura = () => usuario?.papel === 'leitura';

const calendario = criarCalendario({ h, leitura, render, dialogo, confirmar, toast, uuid,
  demo: CFG.demo, obterStore: () => store });
$('#abas').classList.add('com-calendario');
$('#abas [data-aba=mais]').insertAdjacentHTML('beforebegin',
    '<button data-aba="calendario" aria-label="Calendário 2027"><span class="aba-ic">📅</span><span>Agenda</span></button>');

async function iniciar() {
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  if (!backend) {
    mostrarLogin('O sistema ainda não foi configurado (falta o arquivo config.js). Veja o README.');
    $$('#tela-login button[type=submit]').forEach(b => { b.disabled = true; });
    return;
  }
  if (CFG.demo) $('#login-modo').textContent = 'Modo demonstração: dados fictícios, senha demo1234.';
  $('#btn-instalar').hidden = nativo || matchMedia('(display-mode: standalone)').matches;
  if (location.hash === '#instalar') { history.replaceState(null, '', location.pathname); aba = 'resumo'; setTimeout(abrirInstalar, 300); }
  if (nativo) setTimeout(() => verificarAtualizacao(), 4000);
  usuario = await backend.sessao();
  if (usuario) abrirSistema(); else mostrarLogin();
}

function mostrarLogin(msg = '') {
  $('#tela-app').hidden = true; $('#tela-login').hidden = false;
  $('#login-erro').textContent = msg;
}

$('#form-login').addEventListener('submit', async e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  const btn = $('button[type=submit]', e.target);
  btn.disabled = true; $('#login-erro').textContent = '';
  try { usuario = await backend.entrar(f.email.trim(), f.senha); abrirSistema(); }
  catch (err) { $('#login-erro').textContent = err.rede ? 'Sem internet para entrar. Verifique a conexão.' : err.message; }
  finally { btn.disabled = false; }
});
$('#form-codigo').addEventListener('submit', async e => {
  e.preventDefault();
  const cod = new FormData(e.target).get('codigo');
  const btn = $('button[type=submit]', e.target);
  btn.disabled = true; $('#login-erro').textContent = '';
  try { usuario = await backend.entrarCodigo(cod); abrirSistema(); }
  catch (err) { $('#login-erro').textContent = err.rede ? 'Sem internet para entrar. Verifique a conexão.' : err.message; }
  finally { btn.disabled = false; }
});
$('#esqueci').addEventListener('click', async () => {
  const email = $('#form-login [name=email]').value.trim();
  if (!email) { $('#login-erro').textContent = 'Digite seu e-mail acima e clique de novo.'; return; }
  try { await backend.recuperarSenha(email); $('#login-erro').textContent = 'Se o e-mail estiver cadastrado, você vai receber um link para criar nova senha.'; }
  catch (err) { $('#login-erro').textContent = err.message; }
});
$('#btn-instalar').addEventListener('click', abrirInstalar);
$('#trocar-entrada').addEventListener('click', () => {
  const cod = $('#form-codigo').hidden;
  $('#form-codigo').hidden = !cod; $('#form-login').hidden = cod;
  $('#trocar-entrada').textContent = cod ? 'Sou o editor: entrar com e-mail e senha' : 'Sou pastor: entrar com código de acesso';
  $('#login-erro').textContent = '';
});

async function abrirSistema() {
  try {
    if (navigator.onLine && !(await backend.autorizado())) {
      await backend.sair();
      return mostrarLogin('Este usuário não está autorizado. Peça ao administrador para liberar o seu e-mail.');
    }
  } catch (e) { if (!e.rede) return mostrarLogin(e.message); }
  $('#tela-login').hidden = true; $('#tela-app').hidden = false;
  document.body.classList.toggle('modo-leitura', leitura());
  $('#selo-leitura').hidden = !leitura();
  if (leitura()) $('#selo-leitura').textContent = `Modo leitura${usuario.nome ? ' · ' + usuario.nome : ''}`;
  store = new Store(backend);
  store.ouvir(ev => {
    if (ev.tipo === 'erro') toast(ev.mensagem, { erro: true, tempo: 9000 });
    if (ev.tipo === 'status') renderStatus();
    if (ev.tipo === 'dados') agendarRender();
    if (ev.tipo === 'revogado') encerrarLeitura(ev.mensagem);
  });
  renderStatus(); render();
  manterTelaLigada();
  await store.iniciar();
}

// Tela sempre acesa enquanto o sistema está aberto (no app Android isso já vem do próprio app).
// O navegador solta o pedido quando a aba some; ao voltar, pede de novo.
let travaTela = null;
async function manterTelaLigada() {
  if (nativo || !('wakeLock' in navigator) || document.hidden || travaTela) return;
  try {
    travaTela = await navigator.wakeLock.request('screen');
    travaTela.addEventListener('release', () => { travaTela = null; });
  } catch { travaTela = null; /* aparelho não permitiu (ex.: bateria fraca) */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && store) manterTelaLigada(); });
// alguns navegadores (Safari) só liberam depois de um toque na tela
document.addEventListener('pointerdown', () => { if (store) manterTelaLigada(); }, { passive: true });

async function encerrarLeitura(msg) {
  sessionStorage.setItem('culto-adm-aviso', msg || 'Acesso encerrado.');
  await backend.sair(); store?.limparAparelho();
  location.hash = ''; location.reload();
}
if (sessionStorage.getItem('culto-adm-aviso')) {
  setTimeout(() => { $('#login-erro').textContent = sessionStorage.getItem('culto-adm-aviso'); sessionStorage.removeItem('culto-adm-aviso'); }, 300);
}

// ======================================================== estrutura geral
$('#abas').addEventListener('click', e => {
  const b = e.target.closest('button[data-aba]'); if (!b) return;
  aba = b.dataset.aba; history.replaceState(null, '', '#' + aba); limparAvisos();
  ui.historico = null; ui.backups = null; ui.acessos = null;
  render(); window.scrollTo(0, 0);
});
$('#seletor-ano').addEventListener('change', e => store.mudarAno(Number(e.target.value)));
$('#btn-imprimir').addEventListener('click', () => escolherImpressao());
window.addEventListener('beforeprint', () => {
  if (nativo && $('#impressao').firstElementChild) return;
  if (!document.body.classList.contains('imprimindo') && store?.ano) $('#impressao').innerHTML = montarDocumento(store.db, store.anoId);
});

const AVISO_IMPRESSAO = '🖨️ Abrindo a impressão… Para PDF, escolha “Salvar como PDF”.';
async function certificados2026(departamentos = false) {
  const lista = departamentos ? liderancas2026(store.db) : dirigentes2026(store.db);
  const funcoes = lista.map(c => c.funcao);
  const descricao = c => [c.dirigente, c.nome, c.funcao].filter(Boolean).join(' — ');
  if (!lista.length) return toast('Nenhum registro encontrado em 2026.');
  const cfg = store.db.configuracoes;
  const versao = store.db.anos.find(a => Number(a.ano) === 2026)?.snapshot?.gerado_em || '';
  const chave = JSON.stringify(['culto-certificados-2026', backend.nome, usuario.papel,
    usuario.email || usuario.nome, departamentos ? 'departamentos' : 'congregacoes']);
  let ultimo = null;
  try {
    const salvo = JSON.parse(localStorage.getItem(chave));
    if (salvo?.versao === versao && Number.isInteger(salvo.indice) && lista[salvo.indice]) {
      ultimo = salvo.indice;
      if (departamentos && typeof salvo.funcao === 'string' && salvo.funcao.trim()) {
        lista[ultimo].funcao = salvo.funcao.trim().slice(0, 80);
      }
    }
  } catch { /* A impressão também funciona sem armazenamento local. */ }
  await dialogo({
    titulo: departamentos ? 'Certificados dos departamentos • 2026' : 'Certificados de gratidão • 2026',
    corpo: `<div class="escolha-certificado">
      <label>${departamentos ? 'Buscar por nome, função ou departamento' : 'Buscar dirigente ou congregação'}<input type="search" placeholder="Digite um nome" autocomplete="off"></label>
      <details class="lote-certificados">
        <summary>Selecionar vários <span data-contagem></span></summary>
        <div class="lista-certificados"></div>
        <div class="grupo-btn">
          <button type="button" class="btn btn-primario" data-imprimir-lote disabled>Imprimir selecionados (0)</button>
          <button type="button" class="btn btn-peq" data-limpar-lote disabled>Limpar seleção</button>
        </div>
        <p class="dica">Prévia dos selecionados em ordem de impressão. Toque na miniatura para abrir o certificado abaixo.</p>
        <div class="galeria-certificados"></div>
      </details>
      <label>Certificado individual<select aria-label="Certificado individual"></select></label>
      ${departamentos ? `<label>Função no certificado<input data-funcao-certificado maxlength="80" autocomplete="off"></label>
        <p class="dica">Quando a função não consta no histórico, usamos “Equipe de liderança”. A última função enviada individualmente para impressão fica salva neste aparelho.</p>` : ''}
      <div class="previa-certificado"></div>
      <button type="button" class="btn btn-primario" data-individual>Imprimir este certificado</button>
      <button type="button" class="btn" data-todos>Imprimir todos (${lista.length})</button>
      <p class="dica" data-ultima-impressao hidden aria-live="polite"></p>
      <p class="dica">“Imprimir todos” inclui ${departamentos ? 'todas as lideranças de 2026' : 'todos os dirigentes de 2026'}, mesmo com a busca ativa. Cada certificado ocupa uma folha A4 horizontal.</p>
    </div>`,
    ok: null, cancelar: 'Fechar',
    aoAbrir(d) {
      const busca = $('input', d), opcoes = $('select', d), individual = $('[data-individual]', d);
      const marcados = new Set();
      const listaVisual = $('.lista-certificados', d);
      const galeria = $('.galeria-certificados', d);
      const imprimirLote = $('[data-imprimir-lote]', d);
      const limparLote = $('[data-limpar-lote]', d);
      const indices = () => [...marcados].sort((a, b) => a - b);
      const miniatura = i => `<button type="button" data-ver="${i}" aria-label="Ver ${h(descricao(lista[i]))}">
        ${montarCertificados([lista[i]], cfg)}<span>${h(descricao(lista[i]))}</span></button>
        <button type="button" class="btn btn-peq" data-tirar="${i}">Remover</button>`;
      function marcar(i, ativo) {
        if (ativo) {
          marcados.add(i);
          const item = document.createElement('div');
          item.dataset.miniatura = i;
          item.innerHTML = miniatura(i);
          galeria.insertBefore(item, galeria.children[indices().indexOf(i)] || null);
        } else {
          marcados.delete(i);
          $(`[data-miniatura="${i}"]`, galeria)?.remove();
        }
        const caixa = $(`[data-marcar="${i}"]`, listaVisual);
        if (caixa) caixa.checked = ativo;
        imprimirLote.disabled = limparLote.disabled = !marcados.size;
        imprimirLote.textContent = `Imprimir selecionados (${marcados.size})`;
        $('[data-contagem]', d).textContent = marcados.size ? `(${marcados.size})` : '';
      }
      listaVisual.onchange = e => marcar(Number(e.target.dataset.marcar), e.target.checked);
      galeria.onclick = e => {
        const botao = e.target.closest('button');
        if (!botao) return;
        if (botao.dataset.tirar != null) return marcar(Number(botao.dataset.tirar), false);
        busca.value = '';
        busca.oninput();
        opcoes.value = botao.dataset.ver;
        atualizar();
        opcoes.scrollIntoView({ block: 'center' });
      };
      limparLote.onclick = () => indices().forEach(i => marcar(i, false));
      imprimirLote.onclick = () => {
        if (marcados.size) imprimir(montarCertificados(indices().map(i => lista[i]), cfg));
      };
      const atualizar = () => {
        individual.disabled = opcoes.disabled = !opcoes.value;
        if (campo) {
          campo.disabled = !opcoes.value;
          campo.value = lista[opcoes.value]?.funcao || '';
        }
        previa();
      };
      const campo = $('[data-funcao-certificado]', d);
      const previa = () => {
        $('.previa-certificado', d).innerHTML = opcoes.value
          ? montarCertificados([lista[opcoes.value]], cfg) : '<p>Nenhum resultado encontrado.</p>';
      };
      busca.oninput = () => {
        const termo = normalizar(busca.value);
        listaVisual.innerHTML = lista.map((c, i) => normalizar(descricao(c)).includes(termo)
          ? `<label><input type="checkbox" data-marcar="${i}" ${marcados.has(i) ? 'checked' : ''}><span>${h(descricao(c))}</span></label>`
          : '').join('') || '<p>Nenhum resultado encontrado.</p>';
        opcoes.innerHTML = lista.map((c, i) => normalizar(descricao(c)).includes(termo)
          ? `<option value="${i}">${h(descricao(c))}</option>` : '').join('');
        atualizar();
      };
      busca.onkeydown = e => { if (e.key === 'Enter') e.preventDefault(); };
      if (campo) {
        campo.onkeydown = busca.onkeydown;
        campo.oninput = () => {
          const i = opcoes.value, c = lista[i];
          c.funcao = campo.value.trim() || funcoes[i];
          opcoes.selectedOptions[0].textContent = descricao(c);
          const caixa = $(`[data-marcar="${i}"]`, listaVisual);
          if (caixa) caixa.nextElementSibling.textContent = descricao(c);
          if (marcados.has(Number(i))) $(`[data-miniatura="${i}"]`, galeria).innerHTML = miniatura(i);
          previa();
        };
        campo.onblur = () => { if (opcoes.value) campo.value = lista[opcoes.value].funcao; };
      }
      opcoes.onchange = atualizar;
      const aviso = $('[data-ultima-impressao]', d);
      const mostrarUltimo = () => {
        aviso.hidden = ultimo === null;
        if (ultimo !== null) aviso.textContent = 'Último envio individual para impressão: ' +
          (ultimo + 1) + ' de ' + lista.length + ' • ' + descricao(lista[ultimo]);
      };
      busca.oninput();
      if (ultimo !== null) {
        opcoes.value = String(ultimo);
        atualizar();
      }
      mostrarUltimo();
      // A janela nativa não informa se o usuário confirmou ou cancelou.
      // Registramos o envio e mantemos a prévia e o filtro abertos nos dois casos.
      individual.onclick = () => {
        if (!opcoes.value) return;
        ultimo = Number(opcoes.value);
        const registro = lista[ultimo];
        mostrarUltimo();
        try {
          localStorage.setItem(chave, JSON.stringify({ versao, indice: ultimo, funcao: registro.funcao }));
        } catch { aviso.textContent += ' • Não foi possível salvar neste aparelho.'; }
        imprimir(montarCertificados([registro], cfg));
      };
      $('[data-todos]', d).onclick = () => imprimir(montarCertificados(lista, cfg));
    },
  });
}

function imprimirOrganograma2027() {
  const html = montarOrganograma2027(store.db);
  if (!html) return toast('O ano de 2027 ainda não está cadastrado.');
  toast(store.status === 'online' ? AVISO_IMPRESSAO : 'Impressão com os dados disponíveis neste aparelho.');
  imprimir(html);
}

function imprimirDepartamentosPaisagem(ano = store?.ano) {
  const html = montarDepartamentosPaisagem(store.db, ano);
  if (!html) return toast('Nenhum departamento para imprimir neste ano.');
  toast(AVISO_IMPRESSAO, { tempo: 5000 });
  imprimir(html);
}

function imprimirDirigentesPaisagem(ano = store?.ano) {
  const html = montarDirigentesPaisagem(store.db, ano);
  if (!html) return toast('Nenhuma congregação para imprimir neste ano.');
  toast(AVISO_IMPRESSAO, { tempo: 5000 });
  imprimir(html);
}

async function escolherModelo(comCertificados = false) {
  return dialogo({
    titulo: 'Como deseja imprimir?',
    corpo: `<div style="display:grid; gap:12px">
      <button type="button" data-modelo="preenchido" class="btn btn-primario">Preenchido</button>
      <p class="dica">Mostra os nomes escolhidos. Para decisões pendentes, indica o nome anterior com o ano de referência.</p>
      <button type="button" data-modelo="branco" class="btn">Em branco</button>
      <p class="dica">Deixa os nomes livres para preencher à mão. Os dois modelos têm espaço para observações.</p>
      ${comCertificados ? '<button type="button" data-modelo="departamentos-paisagem" class="btn">Departamentos em paisagem</button><button type="button" data-modelo="dirigentes-paisagem" class="btn">Dirigentes em paisagem</button>' : ''}
      ${comCertificados && store.db.anos.some(a => a.ano === 2027) ? '<button type="button" data-modelo="organograma-2027" class="btn">Organograma de 2027</button>' : ''}
      ${comCertificados ? '<button type="button" data-modelo="certificados" class="btn">Certificados dos dirigentes de 2026</button><button type="button" data-modelo="certificados-departamentos" class="btn">Certificados dos departamentos de 2026</button>' : ''}
    </div>`,
    ok: null,
    aoAbrir: (d, fechar) => {
      for (const botao of $$('[data-modelo]', d)) botao.onclick = () => fechar(botao.dataset.modelo);
    },
  });
}

async function escolherImpressao(ano = store?.ano) {
  if (!ano) return;
  const modo = await escolherModelo(true);
  if (modo === 'dirigentes-paisagem') return imprimirDirigentesPaisagem(ano);
  if (modo === 'departamentos-paisagem') return imprimirDepartamentosPaisagem(ano);
  if (modo === 'organograma-2027') return imprimirOrganograma2027();
  if (modo === 'certificados' || modo === 'certificados-departamentos') {
    // O mesmo diálogo será reutilizado. Aguarda o fechamento do menu anterior.
    await new Promise(resolve => $('#dialogo').addEventListener('close', resolve, { once: true }));
    return certificados2026(modo === 'certificados-departamentos');
  }
  if (!modo) return;
  toast(AVISO_IMPRESSAO, { tempo: 5000 });
  imprimir(montarDocumento(store.db, ano.id, { modo }));
}

// Logo do timbrado em data URL (o arquivo .doc precisa levar a imagem dentro dele)
async function logoEmDataUrl() {
  const fonte = store?.db?.configuracoes?.logo;
  if (fonte) return fonte;
  try {
    const blob = await (await fetch('img/logo.png')).blob();
    return await new Promise((ok, falha) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = falha; r.readAsDataURL(blob); });
  } catch { return ''; }
}
async function baixarPlanilha(parte) {
  if (!store?.ano) return;
  const modo = await escolherModelo();
  if (!modo) return;
  const logo = await logoEmDataUrl();
  const html = montarPlanilhaWord(store.db, store.anoId, { parte, preenchida: modo === 'preenchido', logo });
  const nomes = { dirigentes: 'Dirigentes', departamentos: 'Departamentos', templo: 'Templo Central' };
  baixar(`${nomes[parte]} - Culto Administrativo ${store.ano.ano}.doc`, '\ufeff' + html, 'application/msword');
  toast(`Arquivo de ${nomes[parte].toLowerCase()} baixado. Abra no Word ou no LibreOffice para imprimir.`, { tempo: 5000 });
}

function renderStatus() {
  const el = $('#status'); if (!el || !store) return;
  const n = store.fila.length;
  const txt = { online: leitura() ? '● Ao vivo' : '● Sincronizado', sincronizando: `↻ Enviando${n ? ` (${n})` : ''}`,
    offline: `⚠ Sem internet${n ? ` · ${n} pendente${n > 1 ? 's' : ''}` : ''}`, erro: '⚠ Erro', carregando: '… Carregando' }[store.status];
  // no celular estreito fica só o símbolo (●, ↻, ⚠); o texto completo vai no título
  el.innerHTML = `<span class="status-ic">${h(txt.slice(0, 1))}</span><span class="status-txt">${h(txt.slice(1))}</span>`;
  el.title = txt.slice(1).trim(); el.className = 'status ' + store.status;
}

const anoFechado = () => store.ano?.status !== 'aberto';
const bloqueado = () => leitura() || anoFechado();

// Junta várias mudanças seguidas numa só atualização de tela (depois que o foco já mudou)
let renderPendente = false;
function agendarRender() {
  if (renderPendente) return;
  renderPendente = true;
  requestAnimationFrame(() => { renderPendente = false; render(); });
}

function render() {
  if (!store) return;
  const db = store.db;
  const sel = $('#seletor-ano');
  sel.innerHTML = anosOrdenados(db).map(a => `<option value="${a.id}" ${a.id === store.anoId ? 'selected' : ''}>${a.ano}${a.status === 'fechado' ? ' (fechado)' : ''}</option>`).join('');
  const emCalendario = aba === 'calendario';
  sel.hidden = !db.anos.length || emCalendario;
  $('#btn-imprimir').hidden = emCalendario;
  const aviso = $('#aviso-ano');
  aviso.hidden = emCalendario || !(store.ano && anoFechado());
  document.body.classList.toggle('ano-fechado', !aviso.hidden);
  if (store.ano && anoFechado()) aviso.textContent = `O ano ${store.ano.ano} está fechado: somente consulta.${leitura() ? '' : ' Para alterar, reabra em Mais → Ano.'}`;
  $$('#abas button').forEach(b => b.classList.toggle('ativa', b.dataset.aba === aba));

  // guarda o campo em edição para não atrapalhar quem está digitando
  const ativo = document.activeElement;
  const foco = ativo?.closest?.('#conteudo') && ativo.dataset.foco
    ? { chave: ativo.dataset.foco, valor: ativo.value, ini: ativo.selectionStart, fim: ativo.selectionEnd, lista: !!ativo.parentElement.querySelector('.ac-lista') }
    : null;

  const c = $('#conteudo');
  if (emCalendario) c.innerHTML = calendario.tela();
  else if (!db.anos.length && aba !== 'mais') c.innerHTML = telaPrimeiroUso();
  else c.innerHTML = ({ resumo: telaResumo, congregacoes: telaCongregacoes, obreiros: telaObreiros,
    departamentos: telaDepartamentos, dirigentes: telaDirigentes, mais: telaMais }[aba] || telaResumo)();

  if (foco) {
    const el = $(`[data-foco="${CSS.escape(foco.chave)}"]`, c);
    if (el) {
      el.value = foco.valor; el.focus();
      try { el.setSelectionRange(foco.ini, foco.fim); } catch {}
      if (foco.lista) abrirSugestoes(el);
      if (el.matches('[data-vice-busca], .in-lider')) sugerirObreiros(el);
    }
  }
  if (aba === 'mais' && !leitura()) carregarListasMais();
  limitarCampos(conteudo);
}

function telaPrimeiroUso() {
  if (leitura()) return `<h2 class="titulo">Aguardando dados</h2><div class="cartao"><p>O editor ainda não cadastrou as congregações.</p></div>`;
  return `<h2 class="titulo">Bem-vindo</h2>
  <div class="cartao"><p>O banco ainda está vazio. Faça a <b>configuração inicial</b> em <b>Mais → Configuração inicial</b>:
  cole a lista das congregações com os dirigentes atuais e o sistema prepara o próximo culto administrativo.</p>
  <button class="btn btn-primario" onclick="location.hash='mais';location.reload()">Ir para a configuração inicial</button></div>`;
}

// ======================================================== RESUMO
function telaResumo() {
  const db = store.db, ano = store.ano;
  if (!ano) return '';
  const r = resumo(db, ano.id);
  const prev = anoAnterior(db, ano.id);
  const decididas = r.total - r.aguardando.length;
  const pct = r.total ? Math.round(decididas / r.total * 100) : 0;
  const item = l => `<li><span><b>${h(l.congregacao.nome)}</b></span><span class="dica">${l.anterior ? h(prev ? nomeNoAno(db, l.anterior, prev.id) : nomeComCargo(l.anterior)) : ''}${destinoAnterior(l)}</span></li>`;
  const pessoaCong = l => `<li><span>${h(nomeComCargo(l.pessoa))}</span><small class="dica">${h(l.congregacao.nome)}</small></li>`;
  return `
  <h2 class="titulo">Culto Administrativo ${ano.ano}${ano.data_culto ? ` · ${h(dataPorExtenso(ano.data_culto))}` : ''}</h2>
  ${lembreteBackup()}
  ${r.duplicados.length ? `<div class="alerta-caixa">⚠ Atenção: o mesmo nome aparece em mais de um lugar:
     ${r.duplicados.map(d => `<br>• <b>${h(d.nome)}</b> em ${h(d.congregacoes.join(' e '))}`).join('')}</div>` : ''}
  <div class="numeros">
    <button class="numero n-aguardando" data-ir="congregacoes" data-filtro="aguardando"><b>${r.aguardando.length}</b><span>aguardando decisão</span></button>
    <button class="numero n-fica" data-ir="congregacoes" data-filtro="fica"><b>${r.fica.length}</b><span>ficam</span></button>
    <button class="numero n-vago" data-ir="congregacoes" data-filtro="vagas"><b>${r.vagas.length}</b><span>${r.vagas.length === 1 ? 'vaga' : 'vagas'} sem dirigente</span></button>
    <button class="numero n-novo" data-ir="congregacoes" data-filtro="novos"><b>${r.novos.length + r.remanejados.length}</b><span>novos e remanejados</span></button>
  </div>
  <div class="cartao">
    <div style="display:flex;justify-content:space-between;gap:.2rem .5rem;flex-wrap:wrap"><b>Andamento</b><span>${decididas} de ${r.total} decididas (${pct}%) · ${r.comDirigente.length} com dirigente</span></div>
    <div class="barra"><div style="width:${pct}%"></div></div>
  </div>
  <div class="colunas">
    <div class="cartao"><h3 class="subtitulo" style="margin-top:0">Vagas sem dirigente · ${r.vagas.length}</h3>
      ${r.vagas.length ? `<ul class="lista-nomes">${r.vagas.map(item).join('')}</ul>` : '<p class="vazio">Nenhuma.</p>'}
    </div>
    <div class="cartao"><h3 class="subtitulo" style="margin-top:0">Novos dirigentes · ${r.novos.length}</h3>
      ${r.novos.length ? `<ul class="lista-nomes">${r.novos.map(pessoaCong).join('')}</ul>` : '<p class="vazio">Nenhum ainda.</p>'}
    </div>
    <div class="cartao"><h3 class="subtitulo" style="margin-top:0">Remanejados · ${r.remanejados.length}</h3>
      ${r.remanejados.length ? `<ul class="lista-nomes">${r.remanejados.map(pessoaCong).join('')}</ul>` : '<p class="vazio">Nenhum ainda.</p>'}
    </div>
    ${cartaoPromocoes(ano)}
    <div class="cartao"><h3 class="subtitulo" style="margin-top:0">Saíram ${prev ? `(eram dirigentes em ${prev.ano})` : ''} · ${r.sairam.length}</h3>
      ${r.sairam.length ? `<ul class="lista-nomes">${r.sairam.map(s => `<li><span>${h(nomeComCargo(s.pessoa))}</span><small class="dica">estava em ${h(s.congregacao.nome)}</small></li>`).join('')}</ul>` : '<p class="vazio">Ninguém.</p>'}
    </div>
  </div>
  ${resumoDepartamentos(db, ano)}`;
}

function resumoDepartamentos(db, ano) {
  const lista = ano.status === 'fechado' && ano.snapshot
    ? ano.snapshot.departamentos || [] : listaFinal(db, ano.id).departamentos;
  const grupos = SECOES_DEP.map(([tipo, titulo]) => ({
    titulo, setores: lista.filter(d => grupoDepartamento(d) === tipo),
  })).filter(g => g.setores.length);
  if (!grupos.length) return '';
  const preenchido = d => (d.lideres || []).some(nome => String(nome || '').trim());
  const comEquipe = lista.filter(preenchido).length;
  const vagas = lista.length - comEquipe;
  return `<section class="resumo-departamentos" aria-labelledby="titulo-resumo-departamentos">
    <h2 class="titulo" id="titulo-resumo-departamentos">Resumo da Diretoria e dos Departamentos</h2>
    <p class="dica">${comEquipe} com responsáveis · ${vagas} em aberto · ${lista.length} no total</p>
    <div class="colunas">
      ${grupos.map(({ titulo, setores }) => {
        const emAberto = setores.filter(d => !preenchido(d)).length;
        return `<details class="cartao">
          <summary><b>${h(titulo)}</b> · ${setores.length - emAberto} de ${setores.length} preenchidos</summary>
          <ul class="lista-nomes">
            ${setores.map(d => {
              const nomes = (d.lideres || []).filter(nome => String(nome || '').trim());
              return `<li class="resumo-departamento"><div><b>${h(d.nome)}</b>
                ${d.pendente ? '<span class="sit sit-aguardando">A confirmar</span>' : ''}
                ${nomes.length ? nomes.map(nome => `<div>${h(nome)}</div>`).join('') : '<div class="dica">Sem responsável</div>'}
              </div></li>`;
            }).join('')}
          </ul>
        </details>`;
      }).join('')}
    </div>
  </section>`;
}

// ======================================================== DIRIGENTES DO ANO (só leitura)
// Lista limpa só com quem fica à frente de cada congregação no ano escolhido.
function telaDirigentes() {
  const db = store.db, ano = store.ano;
  if (!ano) return '';
  const r = resumo(db, ano.id);
  const prev = anoAnterior(db, ano.id);
  const numero = new Map(r.linhas.map((l, i) => [l.congregacao.id, i + 1]));
  const so = ui.dirFiltro || 'todas';
  const linhas = r.linhas.filter(l => so === 'com' ? l.pessoa : so === 'sem' ? !l.pessoa : true);
  const rotulo = l => {
    if (l.situacao === 'permanece') return '<span class="sit sit-fica">Fica</span>';
    if (l.situacao === 'novo') return '<span class="sit sit-novo">Novo</span>';
    if (l.situacao === 'remanejado') return '<span class="sit sit-novo">Remanejado</span>';
    return l.situacao === 'vago' ? '<span class="sit sit-vago">Vaga</span>' : '<span class="sit sit-aguardando">Aguardando</span>';
  };
  // de onde veio o remanejado (linha pequena embaixo do nome, sem cortar)
  const origem = l => {
    const de = l.situacao === 'remanejado' && prev && l.pessoa ? porId(db.congregacoes, alocacaoDaPessoa(db, prev.id, l.pessoa.id)?.congregacao_id)?.nome : null;
    return de ? `<small class="dir-origem">veio de ${h(de)}</small>` : '';
  };
  const linha = l => `<li class="dir-linha ${l.pessoa ? '' : 'sem'}"><span class="dir-num">${numero.get(l.congregacao.id)}.</span>
    <span class="dir-cong">${h(l.congregacao.nome)}</span>
    <span class="dir-nome">${l.pessoa ? h(nomeComCargo(l.pessoa)) + ' ' + seloPromocao(l.pessoa, ano.id) : '<span class="dica">ainda sem dirigente</span>'}${origem(l)}${destinoAnterior(l, true)}
      ${l.alocacao?.observacao_pulpito ? `<small class="dir-observacao">${h(l.alocacao.observacao_pulpito)}</small>` : ''}
      ${!bloqueado() && l.alocacao ? `<button type="button" class="btn btn-peq" data-acao="observacao-pulpito" data-cong="${h(l.congregacao.id)}">${l.alocacao.observacao_pulpito ? 'Editar observação para o púlpito' : 'Adicionar observação para o púlpito'}</button>` : ''}
    </span>${rotulo(l)}</li>`;
  const areas = areasDe(linhas);
  const corpo = areas.map(a => {
    const da = linhas.filter(l => (l.congregacao.area || 'Sem área') === a);
    return `<div class="cartao dir-area">${areas.length > 1 || a !== 'Sem área' ? `<h3 class="subtitulo" style="margin-top:0">${h(a)} <small class="dica">${da.filter(l => l.pessoa).length}/${da.length}</small></h3>` : ''}
      <ul class="dir-lista">${da.map(linha).join('')}</ul></div>`;
  }).join('');
  const filtros = [['todas', 'Todas'], ['com', `Com dirigente (${r.comDirigente.length})`], ['sem', `Sem dirigente (${r.total - r.comDirigente.length})`]];
  return `
  <h2 class="titulo">Dirigentes de ${ano.ano} <small class="dica">${r.comDirigente.length} de ${r.total} definidos</small></h2>
  <p class="dica" style="margin-top:0">Para alterar o dirigente, use a aba Congregações.</p>
  <button class="btn btn-primario btn-sequencia" data-acao="pulpito" data-inicio="congregacoes">📖 Modo púlpito: ler em letra grande, um por vez</button>
  <button type="button" class="btn btn-sequencia" data-acao="dirigentes-paisagem">🖨️ Dirigentes em paisagem</button>
  <div class="chips" style="margin-bottom:.6rem">${filtros.map(([k, v]) => `<button class="chip ${so === k ? 'ativo' : ''}" data-dir-filtro="${k}">${v}</button>`).join('')}</div>
  ${linhas.length ? `<div class="colunas colunas-dir">${corpo}</div>` : '<p class="vazio">Nenhuma congregação neste filtro.</p>'}`;
}

// Lembrete: guardar uma cópia do backup fora do sistema (Drive, pendrive) pelo menos 1 vez por semana
const CHAVE_ARQUIVO = 'culto-adm-ultimo-arquivo';
function lembreteBackup() {
  if (leitura() || anoFechado()) return '';
  const ultimo = localStorage.getItem(CHAVE_ARQUIVO);
  const dias = ultimo ? Math.floor((Date.now() - new Date(ultimo)) / 864e5) : null;
  if (dias != null && dias < 7) return '';
  return `<div class="lembrete-backup"><span>💾 ${dias == null ? 'Guarde uma cópia dos dados' : `Última cópia guardada há ${dias} dias`} (Drive ou pendrive).</span>
    <button class="btn btn-peq" data-acao="exportar-backup">Baixar cópia</button></div>`;
}

// Quadro "Promoções do ano": quem foi promovido, o que era e o novo cargo
function cartaoPromocoes(ano) {
  const db = store.db;
  const lista = promocoesDoAno(db, ano.id).map(pr => ({ pr, p: porId(db.pessoas, pr.pessoa_id) })).filter(x => x.p)
    .sort((a, b) => CARGOS.findIndex(c => c.nome === a.pr.cargo_novo) - CARGOS.findIndex(c => c.nome === b.pr.cargo_novo) || a.p.nome.localeCompare(b.p.nome, 'pt-BR'));
  return `<div class="cartao cartao-promocoes"><h3 class="subtitulo" style="margin-top:0">⬆ Promoções de ${ano.ano} · ${lista.length}</h3>
    ${lista.length ? `<ul class="lista-nomes">${lista.map(({ pr, p }) => `<li><span><b>${h(p.nome)}</b><br>
      <span class="promo-cargos">${h(textoPromocao(pr))}</span>${p.congregacao_id ? `<br><small class="dica">congrega em ${h(porId(db.congregacoes, p.congregacao_id)?.nome || '')}</small>` : ''}</span>
      ${bloqueado() ? '' : `<button class="btn btn-peq" data-acao="desfazer-promocao" data-pessoa="${p.id}">Desfazer</button>`}</li>`).join('')}</ul>`
      : `<p class="vazio">Nenhuma ainda.${bloqueado() ? '' : ' Use “⬆ Promover” na aba Obreiros.'}</p>`}
  </div>`;
}

// ======================================================== CONGREGAÇÕES (Fica / Vaga)
const areasDe = linhas => [...new Set(linhas.map(l => l.congregacao.area || 'Sem área'))]
  .sort((a, b) => (a === 'Sem área') - (b === 'Sem área') || a.localeCompare(b, 'pt-BR', { numeric: true }));

function trocarArea(delta) {
  const areas = areasDe(resumo(store.db, store.anoId).linhas);
  const i = areas.indexOf(ui.area);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= areas.length) return;
  ui.area = areas[j]; render();
  requestAnimationFrame(() => $('.aba-area.ativa')?.scrollIntoView({ inline: 'center', block: 'nearest' }));
}

function telaCongregacoes() {
  const db = store.db, ano = store.ano;
  if (!ano) return '';
  if (ui.seq && !bloqueado()) return telaSequencia();
  const r = resumo(db, ano.id);
  const prev = anoAnterior(db, ano.id);
  const busca = normalizar(ui.busca);
  const numero = new Map(r.linhas.map((l, i) => [l.congregacao.id, i + 1]));
  const linhas = r.linhas.filter(l => {
    if (busca && !normalizar([l.congregacao.nome, l.pessoa?.nome, l.pessoa?.nome_completo, l.anterior?.nome, l.anterior?.nome_completo, l.congregacao.area].join(' ')).includes(busca)) return false;
    switch (ui.filtro) {
      case 'aguardando': return l.situacao === 'aguardando';
      case 'vagas': return l.situacao === 'vago';
      case 'fica': return l.situacao === 'permanece';
      case 'novos': return l.situacao === 'novo' || l.situacao === 'remanejado';
      default: return true;
    }
  });
  const filtros = [['todas', 'Todas'], ['aguardando', 'Aguardando decisão'], ['vagas', 'Vagas'], ['fica', 'Ficam'], ['novos', 'Novos e remanejados']];
  const card = l => cartaoCongregacao(l, numero.get(l.congregacao.id), prev, ano);
  // Áreas em abas (uma área por vez; tocar ou arrastar para o lado troca de área).
  // Com a busca preenchida, procura em todas as áreas.
  const areas = areasDe(r.linhas);
  let corpo, abasArea = '';
  if (areas.length > 1 && !busca) {
    if (!areas.includes(ui.area)) ui.area = areas[0];
    const conta = a => linhas.filter(l => (l.congregacao.area || 'Sem área') === a).length;
    if (ui.areaAuto && !conta(ui.area)) ui.area = areas.find(a => conta(a)) || ui.area;
    ui.areaAuto = false;
    abasArea = `<div class="abas-area" role="tablist">${areas.map(a => `<button role="tab" class="aba-area ${a === ui.area ? 'ativa' : ''}" data-area="${h(a)}" aria-selected="${a === ui.area}">${h(a)} <span class="conta">${conta(a)}</span></button>`).join('')}</div>`;
    const daArea = linhas.filter(l => (l.congregacao.area || 'Sem área') === ui.area);
    corpo = daArea.length ? `<div class="congs" id="congs-area">${daArea.map(card).join('')}</div>`
      : '<p class="vazio">Nenhuma congregação desta área neste filtro.</p>';
    if (!linhas.length) corpo = '';
  } else corpo = `<div class="congs">${linhas.map(card).join('')}</div>`;
  return `
  <h2 class="titulo">Congregações <small class="dica">${r.total - r.aguardando.length}/${r.total} decididas · ${r.vagas.length} ${r.vagas.length === 1 ? 'vaga' : 'vagas'}</small></h2>
  <div class="filtros">
    <input type="search" id="busca" data-foco="busca" placeholder="Buscar congregação ou dirigente…" value="${h(ui.busca)}">
  </div>
  ${!bloqueado() && r.aguardando.length ? `<button class="btn btn-primario btn-sequencia" data-acao="seq-iniciar">▶ Decidir em sequência: Fica ou Sai <span class="conta">${r.aguardando.length} aguardando</span></button>` : ''}
  <div class="chips" style="margin-bottom:.6rem">${filtros.map(([k, v]) => `<button class="chip ${ui.filtro === k ? 'ativo' : ''}" data-filtro-chip="${k}">${v}</button>`).join('')}</div>
  ${abasArea}
  ${linhas.length ? corpo : '<p class="vazio">Nenhuma congregação neste filtro.</p>'}
  ${bloqueado() ? '' : `<p class="dica" style="margin-top:1rem"><b>Fica</b>: o dirigente de ${prev?.ano ?? 'antes'} continua. <b>Vaga</b>: a congregação aguarda novo dirigente e o antigo volta para os disponíveis.
  Na vaga, digite o nome e escolha na lista; nome que não existe é cadastrado como <b>novo</b>. Toda ação tem <b>Desfazer</b>.</p>`}`;
}

// --- Decidir em sequência: uma congregação por vez, só Fica ou Sai.
// Depois, "Ver só as vagas" mostra as que precisam de novo dirigente.
// toque duplo sem querer: o 2º toque cairia na próxima congregação, então ignora toques muito rápidos
let ultimoToqueSeq = 0;
function toqueCedo() { const agora = Date.now(); if (agora - ultimoToqueSeq < 350) return true; ultimoToqueSeq = agora; return false; }
function telaSequencia() {
  const db = store.db, ano = store.ano;
  const r = resumo(db, ano.id);
  const prev = anoAnterior(db, ano.id);
  const decididas = r.total - r.aguardando.length;
  const pct = r.total ? Math.round(decididas / r.total * 100) : 0;
  const ids = r.linhas.map(l => l.congregacao.id);
  // a próxima que aguarda decisão, a partir da posição atual (dá a volta no fim)
  const ini = Math.max(0, ids.indexOf(ui.seqAtual));
  const ordem = [...r.linhas.slice(ini), ...r.linhas.slice(0, ini)];
  const l = ordem.find(x => x.situacao === 'aguardando' && !ui.seqPulados?.has(x.congregacao.id))
    || ordem.find(x => x.situacao === 'aguardando');
  const topo = `<div class="seq-topo"><h2 class="titulo" style="margin:0">Decidir em sequência</h2>
    <button class="btn" data-acao="seq-sair">✕ Sair</button></div>
    <div class="cartao"><div style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap"><b>${decididas} de ${r.total} decididas</b>
    <span>${r.fica.length} ${r.fica.length === 1 ? 'fica' : 'ficam'} · ${r.vagas.length} ${r.vagas.length === 1 ? 'vaga' : 'vagas'}</span></div><div class="barra"><div style="width:${pct}%"></div></div>
    <div class="seq-aviso" aria-live="polite">${ui.seqAviso ? `<span>${h(ui.seqAviso.msg)}</span>${ui.seqAviso.acao ? `<button class="btn btn-peq" data-acao="seq-desfazer">↶ ${h(ui.seqAviso.acao.rotulo)}</button>` : ''}` : '<span class="dica">Toque em Fica ou Sai. Dá para desfazer aqui.</span>'}</div></div>`;
  if (!l) return `${topo}
    <div class="cartao seq-fim"><p class="seq-grande">✓ Todas as congregações foram decididas.</p>
      <p><b>${r.fica.length}</b> ficam · <b>${r.vagas.length}</b> vagas · <b>${r.novos.length + r.remanejados.length}</b> novos e remanejados</p>
      <button class="btn btn-primario btn-grande" data-acao="seq-ver-vagas">Ver só as vagas (${r.vagas.length})</button></div>`;
  ui.seqAtual = l.congregacao.id;
  const c = l.congregacao, ant = l.anterior;
  const num = ids.indexOf(c.id) + 1;
  return `${topo}
  <div class="cartao seq-cartao" data-cong="${c.id}">
    <div class="seq-onde">${num}. ${c.area ? h(c.area) : ''}</div>
    <div class="seq-cong">${h(c.nome)}</div>
    <div class="cong-ano">Dirigente em ${prev ? prev.ano : 'antes'}</div>
    <div class="seq-pessoa">${ant ? h(prev ? nomeNoAno(db, ant, prev.id) : nomeComCargo(ant)) + ' ' + seloPromocao(ant) : '<i class="dica">sem dirigente</i>'}</div>
    <div class="decisao seq-decisao">
      ${ant ? `<button class="btn-decisao fica" data-acao="seq-fica" data-cong="${c.id}">✓ Fica</button>` : ''}
      <button class="btn-decisao vaga${ant ? '' : ' sozinho'}" data-acao="seq-vaga" data-cong="${c.id}">${ant ? '✕ Sai' : 'Fica vaga'}</button>
    </div>
    <div class="grupo-btn seq-nav">
      <button class="btn" data-acao="seq-pular">Pular por enquanto →</button>
    </div>
  </div>
  <p class="dica">${r.aguardando.length} aguardando. Toda decisão tem <b>Desfazer</b> logo abaixo do contador. Quem sai volta para os disponíveis; o novo dirigente é escolhido depois, em “Ver só as vagas”.</p>`;
}

function destinoAnterior(linha, mostrarNome = false) {
  const destino = linha.destinoAnterior;
  if (!destino) return '';
  const nome = mostrarNome ? h(linha.anterior.nome) + ' · ' : '';
  const area = destino.area ? ' · ' + h(destino.area) : '';
  return `<small class="dir-origem">${nome}Remanejado para ${h(destino.nome)}${area}</small>`;
}

function cartaoCongregacao(l, num, prev, ano) {
  const c = l.congregacao, p = l.pessoa, ant = l.anterior, sit = l.situacao;
  const trava = bloqueado();
  const vagaAtiva = sit === 'vago' || ((sit === 'novo' || sit === 'remanejado') && ant && (!p || p.id !== ant.id));
  const origemPrev = sit === 'remanejado' && prev && p ? porId(store.db.congregacoes, alocacaoDaPessoa(store.db, prev.id, p.id)?.congregacao_id)?.nome : null;
  const vice = l.alocacao?.vice_dirigente;
  const viceNome = nomeNoAno(store.db, porId(store.db.pessoas, l.alocacao?.vice_pessoa_id), ano.id) || vice;
  const campoVice = trava ? (viceNome ? '<p class="cong-vice">Vice-dirigente · ' + h(viceNome) + '</p>' : '')
    : `<div class="cong-vice">
        <label><input type="checkbox" data-campo="vice-ativo" data-cong="${c.id}" ${vice != null ? 'checked' : ''}> Vice-dirigente</label>
        ${vice != null ? `${viceNome ? '<p class="dica">' + h(viceNome) + '</p>' : ''}
          <input type="search" aria-label="Buscar vice-dirigente para ${h(c.nome)}" placeholder="Buscar no cadastro de obreiros"
            maxlength="150" data-vice-busca data-foco="vice-${c.id}" data-cong="${c.id}" autocomplete="off">
          <div class="busca-obreiros-resultados"></div>` : ''}
      </div>`;
  let depois;
  if (p && sit === 'permanece') depois = `<div class="dest dest-fica"><span class="dest-rot">✓ Fica</span><b>${h(nomeComCargo(p))}</b> ${seloPromocao(p)}</div>`;
  else if (p) depois = `<div class="dest dest-novo"><span class="dest-rot">${sit === 'novo' ? '★ Novo dirigente' : '↔ Remanejado' + (origemPrev ? ' de ' + h(origemPrev) : '')}</span>
      <div class="dest-linha"><b>${h(nomeComCargo(p))} ${seloPromocao(p)}</b>${trava ? '' : `<button class="btn btn-icone btn-peq" data-acao="limpar" data-cong="${c.id}" title="Tirar este nome: a congregação volta a ficar vaga">✕</button>`}</div></div>`;
  else if (sit === 'vago' || !ant) depois = `<div class="dest dest-vago"><span class="dest-rot">${sit === 'vago' ? '● Vago — aguardando dirigente' : '● Sem dirigente'}</span>
      ${trava ? '' : `<div class="ac"><input class="in-dirigente" data-foco="cong-${c.id}" data-cong="${c.id}" value=""
        placeholder="Escolher dirigente…" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="next"
        aria-label="Dirigente de ${h(c.nome)}"></div>`}</div>`;
  else depois = `<div class="dest dest-aguardando"><span class="dest-rot">Aguardando decisão</span></div>`;
  return `<div class="cong s-${sit} ${ui.destaque === c.id ? 'destaque' : ''}" data-cong="${c.id}" id="cong-${c.id}">
    <div class="cong-cab"><span class="cong-num">${num}.</span><span class="cong-nome">${h(c.nome)}</span>
      ${leitura() || anoFechado() ? '' : `<button class="btn btn-icone btn-peq btn-anotar ${l.alocacao?.observacao ? 'tem' : ''}" data-acao="anotar" data-cong="${c.id}" title="Anotação (só você vê)" aria-label="Anotação de ${h(c.nome)}">📝</button>`}</div>
    ${l.alocacao?.observacao && !leitura() ? `<div class="cong-anotacao">📝 ${h(l.alocacao.observacao)}</div>` : ''}
    <div class="cong-grade">
      <div class="cong-col">
        <div class="cong-ano">${prev ? prev.ano : 'Antes'}</div>
        <div class="cong-pessoa">${ant ? `${h(prev ? nomeNoAno(store.db, ant, prev.id) : nomeComCargo(ant))}` : '<i class="dica">sem dirigente</i>'}${destinoAnterior(l)}</div>
        ${ant && !trava ? `<div class="decisao">
          <button class="btn-decisao fica ${sit === 'permanece' ? 'ativo' : ''}" data-acao="fica" data-cong="${c.id}" ${sit === 'permanece' ? 'aria-pressed="true"' : ''}>Fica</button>
          <button class="btn-decisao vaga ${vagaAtiva ? 'ativo' : ''}" data-acao="vaga" data-cong="${c.id}" ${vagaAtiva ? 'aria-pressed="true"' : ''}>Vaga</button>
        </div>` : ''}
      </div>
      <div class="cong-col cong-novo-ano">
        <div class="cong-ano">${ano.ano}</div>
        ${depois}
        ${campoVice}
      </div>
    </div>
  </div>`;
}

// --- Desfazer: guarda como estavam as congregações e volta tudo de uma vez
function fotoAno() {
  return store.db.alocacoes.filter(a => a.ano_id === store.anoId)
    .map(a => ({ congregacao_id: a.congregacao_id, pessoa_id: a.pessoa_id || null, situacao: a.situacao }));
}
function comDesfazer(op, mensagem) {
  const anoId = store.anoId;
  const antes = fotoAno();
  let r;
  try { r = store.acao(op); } catch (e) { toast(e.message, { erro: true }); return null; }
  if (r?.sem_mudanca) return r;
  const depois = new Map(fotoAno().map(x => [x.congregacao_id, x]));
  const mudou = antes.filter(x => { const d = depois.get(x.congregacao_id); return !d || d.pessoa_id !== x.pessoa_id || d.situacao !== x.situacao; });
  const congsNovas = [...depois.values()].filter(d => !antes.some(x => x.congregacao_id === d.congregacao_id))
    .map(d => ({ congregacao_id: d.congregacao_id, pessoa_id: null, situacao: 'aguardando' }));
  const estado = [...mudou, ...congsNovas];
  if (estado.length) toast(mensagem(r), { tempo: 9000, acao: { rotulo: 'Desfazer', fn: () => {
    try {
      store.acao({ tipo: 'rpc', fn: 'restaurar_alocacoes', args: { p_ano_id: anoId, p_estado: estado } });
      toast('Alteração desfeita.' + (r?.novo_cadastro ? ` “${r.nome}” continua cadastrado; remova na aba Obreiros se foi engano.` : ''));
    } catch (e) { toast(e.message, { erro: true }); }
  } } });
  return r;
}

function destacar(congId) {
  ui.destaque = congId;
  setTimeout(() => { if (ui.destaque === congId) ui.destaque = null; }, 1500);
}

function decidirFica(congId) {
  const cong = porId(store.db.congregacoes, congId)?.nome;
  comDesfazer({ tipo: 'rpc', fn: 'decidir_fica', args: { p_ano_id: store.anoId, p_congregacao_id: congId } },
    r => `${r.nome} fica em ${cong}.` + (r.anterior ? ` ${r.anterior} voltou para os disponíveis.` : ''));
  destacar(congId);
}
function decidirVaga(congId) {
  const cong = porId(store.db.congregacoes, congId)?.nome;
  comDesfazer({ tipo: 'rpc', fn: 'limpar_congregacao', args: { p_ano_id: store.anoId, p_congregacao_id: congId } },
    r => `${cong} ficou vaga.` + (r.anterior ? ` ${r.anterior} voltou para os disponíveis.` : ''));
  destacar(congId);
}

// --- autocomplete de dirigentes (só quem ainda não é dirigente no ano novo)
let ac = null; // { input, itens, sel }
function abrirSugestoes(input) {
  fecharSugestoes();
  // quem digita o título por hábito ("Pb João", "Pr.") busca só pelo nome
  const texto = input.value.replace(/^\s*(pr|pb|dc|ev|aux|ir|irm[ãa]|pastor|presb[íi]tero|di[áa]cono|evangelista|auxiliar)\.?(\s+|$)/i, '');
  const lista = sugestoes(store.db, store.anoId, texto);
  const exatoNoBanco = pessoaPorNome(store.db, texto);
  const exato = lista.find(s => normalizar(s.pessoa.nome) === normalizar(texto));
  const congAtual = input.dataset.cong;
  const itens = lista.filter(s => s.jaEm?.id !== congAtual).map(s => ({ tipo: 'pessoa', pessoa: s.pessoa, aguardaEm: s.aguardaEm, jaEm: s.jaEm }));
  if (limparNome(texto).length >= 3 && !exatoNoBanco) itens.push({ tipo: 'novo', nome: limparNome(texto) });
  if (!itens.length) return;
  let sel = exato ? itens.findIndex(i => i.pessoa === exato.pessoa) : 0;
  if (sel < 0 || itens[sel]?.jaEm) sel = itens.findIndex(i => !i.jaEm); // Enter nunca move alguém já escolhido sem querer
  const ul = document.createElement('ul');
  ul.className = 'ac-lista'; ul.setAttribute('role', 'listbox');
  ul.innerHTML = itens.map((it, i) => it.tipo === 'novo'
    ? `<li class="novo ${i === sel ? 'sel' : ''}" data-i="${i}">＋ Novo obreiro: “${h(it.nome)}”</li>`
    : `<li class="${i === sel ? 'sel' : ''} ${it.jaEm ? 'ja' : ''}" data-i="${i}"><span>${h(nomeComCargo(it.pessoa))}${it.pessoa.nome_completo && normalizar(it.pessoa.nome_completo) !== normalizar(it.pessoa.nome) ? `<br><small class="dica">${h(it.pessoa.nome_completo)}</small>` : ''}</span><small>${
        it.jaEm ? `já está em <b>${h(it.jaEm.nome)}</b> · tocar move para cá`
        : it.aguardaEm ? 'aguarda decisão em ' + h(it.aguardaEm.nome) : (it.pessoa.ativo === false ? 'retirado da lista' : 'disponível')}</small></li>`).join('');
  ul.addEventListener('mousedown', e => e.preventDefault());
  ul.addEventListener('click', e => { const li = e.target.closest('li'); if (li) escolher(input, itens[+li.dataset.i]); });
  input.parentElement.append(ul);
  ac = { input, itens, sel, ul };
}
function fecharSugestoes() { ac?.ul.remove(); ac = null; }
function moverSel(d) {
  if (!ac) return;
  ac.sel = (ac.sel + d + ac.itens.length) % ac.itens.length;
  $$('li', ac.ul).forEach((li, i) => li.classList.toggle('sel', i === ac.sel));
  $$('li', ac.ul)[ac.sel]?.scrollIntoView({ block: 'nearest' });
}

async function escolher(input, item) {
  const congId = input.dataset.cong;
  fecharSugestoes();
  if (!item) return;
  const pessoaId = item.tipo === 'pessoa' ? item.pessoa.id : null;
  const nome = item.tipo === 'pessoa' ? item.pessoa.nome : item.nome;
  input.value = '';
  input.blur();
  // quem já está (ou aguarda decisão) em outra congregação: pergunta antes de deixar aquela vaga
  const outra = item.jaEm || item.aguardaEm;
  if (outra) {
    const aqui = porId(store.db.congregacoes, congId)?.nome;
    const ok = await dialogo({ titulo: 'Mover dirigente?', ok: 'Mover e deixar vaga', corpo:
      `<p><b>${h(nomeComCargo(item.pessoa))}</b> ${item.jaEm ? 'já está' : 'aguarda decisão'} em <b>${h(outra.nome)}</b>.</p>
       <p>Se mover para <b>${h(aqui)}</b>, a <b>${h(outra.nome)}</b> fica vaga.</p>` }).then(r => r !== null);
    if (!ok) return;
  }
  definirDirigente(congId, nome, pessoaId);
  // passa para a próxima vaga (agiliza a digitação no computador)
  requestAnimationFrame(() => {
    const prox = $$('.in-dirigente').find(i => i.dataset.cong !== congId);
    if (prox && matchMedia('(min-width: 900px) and (hover: hover)').matches) prox.focus();
  });
}

function definirDirigente(congId, nome, pessoaId) {
  const cong = porId(store.db.congregacoes, congId)?.nome;
  comDesfazer({ tipo: 'rpc', fn: 'definir_dirigente', args: { p_ano_id: store.anoId, p_congregacao_id: congId, p_nome: nome, p_pessoa_id: pessoaId } },
    r => {
      const partes = [`${r.nome} → ${cong}`];
      if (r.novo_cadastro) partes.push('cadastrado como NOVO');
      if (r.saiu_de) partes.push(`saiu de ${r.saiu_de} (ficou vaga)`);
      if (r.vagou) partes.push(`${r.vagou} ficou vaga`);
      if (r.anterior) partes.push(`${r.anterior} voltou para os disponíveis`);
      return partes.join(' · ');
    });
  destacar(congId);
}

const conteudo = $('#conteudo');
conteudo.addEventListener('input', e => {
  const campo = e.target;
  if (campo.matches('.in-lider, .in-funcao-lider')) rascunhosLideres.set(chaveLider(campo.dataset.foco), campo.value);
  if (campo.matches('[data-vice-busca], .in-lider')) sugerirObreiros(campo);
  if (e.target.matches('.in-dirigente')) abrirSugestoes(e.target);
  if (e.target.id === 'busca') { ui.busca = e.target.value; render(); }
  if (e.target.id === 'busca-obreiro') { ui.obBusca = e.target.value; render(); }
});
conteudo.addEventListener('keydown', e => {
  const t = e.target;
  if (!t.matches('.in-dirigente')) return;
  if (e.key === 'ArrowDown') { e.preventDefault(); ac ? moverSel(1) : abrirSugestoes(t); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); moverSel(-1); }
  else if (e.key === 'Escape') { fecharSugestoes(); t.value = ''; }
  else if (e.key === 'Enter') {
    e.preventDefault();
    if (!limparNome(t.value)) return;
    if (!ac) abrirSugestoes(t);
    if (ac && ac.sel >= 0) escolher(t, ac.itens[ac.sel]);
    else if (ac) toast('Esse nome já está em outra congregação. Toque nele na lista para mover para cá.', { tempo: 5000 });
  }
});
conteudo.addEventListener('focusout', e => {
  if (e.target.matches('.in-dirigente')) setTimeout(() => {
    if (!e.target.isConnected || document.activeElement === e.target) return;
    fecharSugestoes();
    // sair do campo sem escolher na lista não grava nada
    if (limparNome(e.target.value)) toast('Nome não confirmado. Para gravar, escolha na lista ou pressione Enter.', { tempo: 4000 });
    e.target.value = '';
  }, 150);
});

conteudo.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'filtro-cargo') { ui.obCargo = t.value; render(); }
  if (t.id === 'filtro-situacao') { ui.obSituacao = t.value; render(); }
  if (t.dataset.campo) salvarCampo(t);
});

conteudo.addEventListener('click', async e => {
  const t = e.target.closest('[data-acao], [data-ir], [data-filtro-chip], [data-dir-filtro], [data-cargo-chip], [data-area]');
  if (!t) return;
  if (t.dataset.ir) {
    aba = t.dataset.ir; if (t.dataset.filtro) { ui.filtro = t.dataset.filtro; ui.areaAuto = true; }
    history.replaceState(null, '', '#' + aba); render(); window.scrollTo(0, 0); return;
  }
  if (t.dataset.filtroChip) { ui.filtro = t.dataset.filtroChip; ui.areaAuto = true; render(); return; }
  if (t.dataset.dirFiltro) { ui.dirFiltro = t.dataset.dirFiltro; render(); return; }
  if (t.dataset.area) { ui.area = t.dataset.area; render(); requestAnimationFrame(() => $('.aba-area.ativa')?.scrollIntoView({ inline: 'center', block: 'nearest' })); return; }
  if (t.dataset.cargoChip != null) { ui.obCargo = t.dataset.cargoChip; render(); return; }
  const fn = ACOES[t.dataset.acao];
  if (fn) { try { await fn(t); } catch (err) { toast(err.message, { erro: true }); } }
});

// arrastar a lista para o lado troca de área (celular e tablet)
let toque = null;
conteudo.addEventListener('touchstart', e => {
  if (aba !== 'congregacoes' || e.touches.length !== 1 || e.target.closest('input, .ac-lista, .abas-area, .chips')) { toque = null; return; }
  toque = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
}, { passive: true });
conteudo.addEventListener('touchend', e => {
  if (!toque) return;
  const dx = e.changedTouches[0].clientX - toque.x, dy = e.changedTouches[0].clientY - toque.y;
  if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 2 && Date.now() - toque.t < 700) trocarArea(dx < 0 ? 1 : -1);
  toque = null;
}, { passive: true });

// ======================================================== OBREIROS
function telefoneWhatsApp(valor) {
  const entrada = String(valor || '').trim();
  if (!entrada) return null;
  const digitos = entrada.replace(/\D/g, '');
  const internacional = entrada.startsWith('+');
  const numero = !internacional && [10, 11].includes(digitos.length) ? '55' + digitos : digitos;
  const valido = numero.startsWith('55') ? /^55[1-9]\d{9,10}$/.test(numero)
    : internacional && /^[1-9]\d{7,14}$/.test(numero);
  if (!/^\+?[\d\s().-]+$/.test(entrada) || !valido) {
    throw new Error('Informe o telefone com DDD. Para outro país, inclua + e o código do país.');
  }
  return numero;
}

function linkWhatsApp(pessoa) {
  const numero = pessoa.telefone;
  if (leitura() || !numero || !/^[1-9]\d{7,14}$/.test(numero)) return '';
  const br = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(numero);
  const exibicao = br ? '(' + br[1] + ') ' + br[2] + '-' + br[3] : '+' + numero;
  const destino = nativo ? '' : ' target="_blank" rel="noopener noreferrer"';
  return '<div><a href="https://wa.me/' + numero + '"' + destino + ' aria-label="Abrir WhatsApp de ' +
    h(pessoa.nome) + '">' + exibicao + '</a></div>';
}

function telaObreiros() {
  const db = store.db, ano = store.ano;
  if (!ano) return '';
  const irma = p => Boolean(p.irma) === ui.obIrmas;
  const pessoas = db.pessoas.filter(irma);
  const cadastro = { ...db, pessoas };
  const lista = obreiros(cadastro, ano.id, { busca: ui.obBusca, cargo: ui.obCargo, situacao: ui.obSituacao });
  const disponiveis = ui.obIrmas ? 0 : obreiros(cadastro, ano.id, { situacao: 'disponivel' }).length;
  const total = pessoas.filter(p => p.ativo !== false).length;
  const porCargo = new Map();
  for (const p of pessoas.filter(p => p.ativo !== false)) porCargo.set(p.cargo || '', (porCargo.get(p.cargo || '') || 0) + 1);
  const retirados = pessoas.filter(p => p.ativo === false).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const LIMITE = 150;
  const trava = bloqueado();
  const linha = o => {
    const p = o.pessoa;
    const onde = porId(db.congregacoes, p.congregacao_id)?.nome;
    const sits = [];
    if (o.dirigente) sits.push(`<span class="sit sit-${alocacaoDaPessoa(db, ano.id, p.id)?.situacao}">Dirigente: ${h(o.dirigente.nome)}</span>`);
    if (o.aguardaEm) sits.push(`<span class="sit sit-aguardando">Aguarda decisão em ${h(o.aguardaEm.nome)}</span>`);
    if (o.lider.length) sits.push(`<span class="sit sit-lider">Líder: ${h(o.lider.map(d => d.nome).join(', '))}</span>`);
    if (!sits.length) sits.push('<span class="sit sit-livre">Disponível</span>');
    return `<li class="obreiro"><div class="obreiro-info">
        <div><b>${h(p.nome)}</b> ${tagCargo(p)} ${o.promocao ? `<span class="selo-promo">⬆ ${h(textoPromocao(o.promocao))}</span>` : ''}</div>
        ${linkWhatsApp(p)}
        <small class="dica">${[p.nome_completo && normalizar(p.nome_completo) !== normalizar(p.nome) ? h(p.nome_completo) : '', onde ? 'congrega em ' + h(onde) : ''].filter(Boolean).join(' · ')}</small>
        <div class="obreiro-sits">${sits.join(' ')}</div>
      </div>
      ${leitura() ? '' : `<span class="grupo-btn obreiro-acoes">
        ${!trava && !ui.obIrmas ? `<button class="btn btn-peq" data-acao="promover" data-pessoa="${p.id}" title="Promover no culto de ${ano.ano}">⬆ Promover</button>` : ''}
        ${!trava && !ui.obIrmas && !o.dirigente ? `<button class="btn btn-peq" data-acao="alocar" data-pessoa="${p.id}">Colocar em…</button>` : ''}
        <button class="btn btn-peq btn-icone" data-acao="editar-pessoa" data-pessoa="${p.id}" title="Editar cadastro e cargo">✎</button>
      </span>`}</li>`;
  };
  return `
  <div class="grupo-btn" aria-label="Cadastros"><button class="btn ${!ui.obIrmas ? 'btn-primario' : ''}" data-acao="lista-pessoas" data-irmas="false">Obreiros</button><button class="btn ${ui.obIrmas ? 'btn-primario' : ''}" data-acao="lista-pessoas" data-irmas="true">Dados das irmãs</button></div>
  <h2 class="titulo">${ui.obIrmas ? 'Dados das irmãs' : 'Obreiros'} <small class="dica">${total} no banco${ui.obIrmas ? '' : ' · ' + disponiveis + (disponiveis === 1 ? ' disponível' : ' disponíveis')}</small></h2>
  <div class="filtros">
    <input type="search" id="busca-obreiro" data-foco="busca-obreiro" placeholder="Buscar pelo nome…" value="${h(ui.obBusca)}">
    <select id="filtro-situacao" aria-label="Situação no ano" style="flex:0 1 230px">
      ${[['', 'Todas as situações'], ['disponivel', 'Disponíveis'], ['aguardando', 'Aguardando decisão'], ['dirigente', `Dirigentes em ${ano.ano}`], ['lider', 'Líderes de departamento'], ['promovido', `Promovidos em ${ano.ano} (${promocoesDoAno(db, ano.id).length})`]]
        .map(([k, v]) => `<option value="${k}" ${ui.obSituacao === k ? 'selected' : ''}>${v}</option>`).join('')}
    </select>
  </div>
  <div class="chips" style="margin-bottom:.8rem">
    <button class="chip ${!ui.obCargo ? 'ativo' : ''}" data-cargo-chip="">Todos</button>
    ${CARGOS.map(c => `<button class="chip ${ui.obCargo === c.nome ? 'ativo' : ''}" data-cargo-chip="${h(c.nome)}">${h(c.nome)} · ${porCargo.get(c.nome) || 0}</button>`).join('')}
  </div>
  ${leitura() ? '' : `<details class="cartao" ${db.pessoas.length ? '' : 'open'}><summary><b>＋ ${ui.obIrmas ? 'Cadastrar irmã' : 'Cadastrar obreiro'}</b></summary>
    <form id="form-obreiro" class="form-obreiro">
      <label>Nome (como aparece na lista) <input name="nome" required autocapitalize="words"></label>
      <label>Nome completo (opcional) <input name="nome_completo" autocapitalize="words"></label>
      <label>Telefone / WhatsApp (com DDD) <input name="telefone" type="tel" autocomplete="tel" maxlength="30"></label>
      <div class="colunas">
        <label>Cargo <select name="cargo">${opcoesCargo()}</select></label>
        <label>Congrega em <select name="congregacao_id">${opcoesCongregacao()}</select></label>
      </div>
      <button class="btn btn-primario" style="margin-top:.6rem">Cadastrar</button>
    </form></details>`}
  <div class="cartao">
    <p class="dica" style="margin-top:0">${lista.length} ${lista.length === 1 ? 'cadastro' : 'cadastros'} neste filtro${lista.length > LIMITE ? ` · mostrando ${LIMITE}; use a busca para achar os demais` : ''}.</p>
    ${lista.length ? `<ul class="lista-nomes lista-obreiros">${lista.slice(0, LIMITE).map(linha).join('')}</ul>` : '<p class="vazio">Ninguém neste filtro.</p>'}
  </div>
  ${retirados.length && !leitura() ? `<details class="cartao"><summary>Retirados da lista (${retirados.length})</summary>
    <ul class="lista-nomes">${retirados.map(p => `<li><span>${h(p.nome)} ${tagCargo(p)}</span><button class="btn btn-peq" data-acao="reativar" data-pessoa="${p.id}">Voltar para a lista</button></li>`).join('')}</ul></details>` : ''}`;
}

conteudo.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'form-obreiro') {
    const d = Object.fromEntries(new FormData(f));
    if (!limparNome(d.nome)) { toast('Digite o nome do obreiro.', { erro: true }); return; }
    try {
      store.acao({ tipo: 'upsert', tabela: 'pessoas', linha: { id: uuid(), nome: limparNome(d.nome), nome_completo: limparNome(d.nome_completo) || null,
        cargo: d.cargo || null, telefone: telefoneWhatsApp(d.telefone), irma: ui.obIrmas, congregacao_id: d.congregacao_id || null, ativo: true, novo_em_ano: store.ano?.ano ?? null, observacao: null } });
      toast(`${limparNome(d.nome)} cadastrado.`);
    } catch (err) { toast(err.message, { erro: true }); }
  }
  if (f.id === 'form-inicial') configuracaoInicial(f);
  if (f.id === 'form-config') salvarConfig(f);
  if (f.id === 'form-importar') importarLista(f);
  if (f.id === 'form-novo-ano') novoAno(f);
});

// ======================================================== DEPARTAMENTOS
const TIPOS_DEP = [['diretoria', 'Diretoria Geral'], ['administrativa', 'Área Administrativa'], ['geral', 'Departamentos Gerais'], ['local', 'Templo Central']];
const SECOES_APOS_DIRETORIA = [
  ['conselho-fiscal', 'Conselho Fiscal'],
  ['apoio-estatuto', 'Demais Órgãos de Apoio à Diretoria'],
  ['conselho-juridico', 'Conselho Jurídico'],
];
const SECOES_DEP = [TIPOS_DEP[0], ...SECOES_APOS_DIRETORIA, ...TIPOS_DEP.slice(1)];
function campoLider(departamento, lider = null) {
  const foco = lider ? 'lider-' + lider.id : 'novo-' + departamento.id;
  const etiqueta = (lider ? 'Líder de ' : 'Novo líder de ') + departamento.nome;
  return `<input class="in-lider" data-foco="${foco}" data-lider="${lider?.id || ''}" data-dep="${departamento.id}"
    value="${h(rascunhosLideres.get(chaveLider(foco)) ?? lider?.nome)}" placeholder="Buscar obreiro" autocapitalize="words" autocomplete="off" aria-label="${h(etiqueta)}">
    <input class="in-funcao-lider" data-foco="${foco}-funcao" maxlength="80" autocomplete="off"
      value="${h(rascunhosLideres.get(chaveLider(foco + '-funcao')) ?? lider?.funcao)}"
      aria-label="Função no departamento" placeholder="Função (opcional)">
    <button type="button" class="btn btn-peq" data-acao="lider-confirmar">Salvar</button>
    <div class="busca-obreiros-resultados"></div>`;
}

const BOTAO_PULPITO_PAISAGEM = '<button type="button" class="btn" data-acao="pulpito" data-inicio="paisagem">Modo púlpito em paisagem</button>';
const BOTAO_DEPARTAMENTOS_PAISAGEM = '<button type="button" class="btn" data-acao="departamentos-paisagem">🖨️ Departamentos em paisagem</button>';
const BOTAO_PULPITO_DEPARTAMENTOS = '<button type="button" class="btn btn-primario" data-acao="pulpito" data-inicio="departamentos">📖 Modo púlpito dos departamentos</button>';

function telaDepartamentos() {
  const db = store.db, ano = store.ano;
  if (!ano) return '';
  if (ano.status === 'fechado' && Array.isArray(ano.snapshot?.departamentos)) {
    // Os nomes e a estrutura dos cargos podem mudar no cadastro do ano aberto.
    const historico = ano.snapshot.departamentos;
    return `<h2 class="titulo">Departamentos de ${h(ano.ano)}</h2>
      ${historico.length ? BOTAO_PULPITO_DEPARTAMENTOS + BOTAO_PULPITO_PAISAGEM + BOTAO_DEPARTAMENTOS_PAISAGEM : ''}
      <div class="colunas colunas-3">${SECOES_DEP.map(([tipo, titulo]) => {
        const grupo = historico.filter(d => grupoDepartamento(d) === tipo);
        return grupo.length ? `<div><h3 class="subtitulo">${h(titulo)}</h3>
          ${grupo.map(d => `<div class="dep"><div class="dep-cab"><span class="dep-nome">${h(d.nome)}</span></div>
            ${(d.lideres || []).map(nome => `<div class="dep-leitura">${h(nome)}</div>`).join('') || '<div class="dep-leitura vazio">—</div>'}
          </div>`).join('')}</div>` : '';
      }).join('')}</div>`;
  }
  const trava = bloqueado();
  const bloco = (tipo, titulo) => {
    const deps = ui.editarDeps ? departamentosAtivos(db, tipo)
      : departamentosAtivos(db).filter(d => grupoDepartamento(d) === tipo);
    if (!deps.length && !ui.editarDeps) return '';
    const cartao = (d, i) => {
      const ls = lideresDe(db, ano.id, d.id);
      const extra = ui.novosLideres.has(d.id) || !ls.length;
      if (ui.editarDeps) return `<div class="dep">
        <div class="dep-edicao"><input data-campo="dep-nome" data-id="${d.id}" value="${h(d.nome)}" aria-label="Nome do departamento">
          <span style="display:flex;gap:.3rem">
            <button class="btn btn-icone btn-peq" data-acao="dep-mover" data-id="${d.id}" data-d="-1" ${i === 0 ? 'disabled' : ''} title="Subir">↑</button>
            <button class="btn btn-icone btn-peq" data-acao="dep-mover" data-id="${d.id}" data-d="1" ${i === deps.length - 1 ? 'disabled' : ''} title="Descer">↓</button>
            <button class="btn btn-icone btn-peq btn-perigo" data-acao="dep-remover" data-id="${d.id}" title="Remover">🗑</button>
          </span></div>
        <label style="display:flex;align-items:center;gap:.4rem;color:var(--tinta)"><input type="checkbox" style="width:1.3rem;height:1.3rem;min-height:0;flex:none" data-campo="dep-pendente" data-id="${d.id}" ${d.pendente ? 'checked' : ''}> Item pendente (a confirmar)</label>
        <input data-campo="dep-obs" data-id="${d.id}" value="${h(d.observacao || '')}" placeholder="Observação (ex.: composição a confirmar)">
      </div>`;
      if (trava) return `<div class="dep">
        <div class="dep-cab"><span class="dep-nome">${h(d.nome)}</span>${d.pendente ? '<span class="sit sit-vago">pendente</span>' : ''}</div>
        ${d.observacao ? `<div class="dep-pend">${h(d.observacao)}</div>` : ''}
        ${ls.length ? ls.map(l => `<div class="dep-leitura">${h(nomeLider(db, l))}</div>`).join('') : '<div class="dep-leitura vazio">a definir</div>'}
      </div>`;
      return `<div class="dep">
        <div class="dep-cab"><span class="dep-nome">${h(d.nome)}</span>${d.pendente ? '<span class="sit sit-vago">pendente</span>' : ''}
          <small class="dica">${ls.length} líder${ls.length === 1 ? '' : 'es'}</small></div>
        ${d.observacao ? `<div class="dep-pend"><strong>Observação</strong> · ${h(d.observacao)}</div>` : ''}
        ${ls.map(l => { const p = l.pessoa_id ? porId(db.pessoas, l.pessoa_id) : null; return `<div class="dep-lider">
          ${campoLider(d, l)}
          ${p?.cargo ? `<span class="cargo cargo-lider" title="${h(p.cargo)}">${h(sigla(p.cargo))}</span>` : ''}
          <button class="btn btn-icone" data-acao="lider-remover" data-lider="${l.id}" title="Remover líder">✕</button></div>`; }).join('')}
        ${extra ? `<div class="dep-lider">${campoLider(d)}</div>` : ''}
        ${d.tipo === 'administrativa' ? `<button class="btn btn-peq" data-acao="observacao-departamento" data-id="${d.id}">${d.observacao ? 'Editar observação' : 'Adicionar observação'}</button>` : ''}
        ${!ls.length || !extra ? `<button class="btn btn-peq" data-acao="lider-mais" data-dep="${d.id}">＋ Adicionar líder</button>` : ''}
      </div>`;
    };
    const temPai = d => deps.some(pai => pai.id === d.departamento_pai_id && pai.id !== d.id);
    const lista = ui.editarDeps ? deps : deps.filter(d => !temPai(d));
    return `<h3 class="subtitulo">${titulo}</h3>
    ${lista.map((d, i) => {
      const filhos = ui.editarDeps ? [] : deps.filter(f => f.departamento_pai_id === d.id && f.id !== d.id);
      return cartao(d, i) + (filhos.length ? `<section class="dep-filhos" aria-label="Subdepartamentos de ${h(d.nome)}"><small class="dica">Subdepartamentos de ${h(d.nome)}</small>${filhos.map(cartao).join('')}</section>` : '');
    }).join('')}
    ${ui.editarDeps ? `<button class="btn" data-acao="dep-adicionar" data-tipo="${tipo}">＋ Novo em “${titulo}”</button>` : ''}`;
  };
  return `
  <div style="display:flex;justify-content:space-between;align-items:center;gap:.5rem;flex-wrap:wrap">
    <h2 class="titulo" style="margin:0">Departamentos</h2>
    ${departamentosAtivos(db).length ? BOTAO_PULPITO_DEPARTAMENTOS + BOTAO_PULPITO_PAISAGEM + BOTAO_DEPARTAMENTOS_PAISAGEM : ''}
    ${ano.ano === 2027 ? '<button type="button" class="btn" data-acao="organograma-2027">🖨️ Imprimir organograma de 2027</button>' : ''}
    ${leitura() ? '' : `<button class="btn ${ui.editarDeps ? 'btn-primario' : ''}" data-acao="dep-editar">${ui.editarDeps ? '✓ Concluir edição' : '✎ Editar departamentos'}</button>`}
  </div>
  ${!leitura() && anoFechado() ? '<p class="dica">Este ano está fechado. Selecione o ano aberto para adicionar lideranças.</p>' : ''}
  ${!trava && ui.editarDeps ? '<p class="dica">Toque em “Concluir edição” para voltar à lista de lideranças.</p>' : ''}
  ${!trava && !ui.editarDeps ? '<p class="dica">Toque em “Adicionar líder”, busque o nome e selecione o obreiro na lista. Use “Salvar” para confirmar um nome digitado.</p>' : ''}
  <div class="colunas colunas-3">
    ${TIPOS_DEP.map(([t, titulo]) => `<div>${bloco(t, titulo)}${t === 'diretoria' && !ui.editarDeps ? SECOES_APOS_DIRETORIA.map(([tipo, titulo]) => bloco(tipo, titulo)).join('') : ''}${t === 'diretoria' && !trava ? '<button class="btn btn-peq" data-acao="vice-adicionar" style="margin-top:.4rem">＋ Vice-presidente</button>' : ''}</div>`).join('')}
  </div>`;
}

function salvarLider(input, p = null) {
  if (bloqueado()) return;
  if (p?.ativo === false) { toast('Este obreiro está inativo no cadastro.', { erro: true }); return; }
  const nome = limparNome(input.value);
  const id = input.dataset.lider, depId = input.dataset.dep;
  const pessoa_id = p?.id || null;
  const nomeFinal = p ? p.nome : nome;
  const funcao = limparNome($('.in-funcao-lider', input.parentElement).value).slice(0, 80).trim() || null;
  const limparRascunho = () => {
    rascunhosLideres.delete(chaveLider(input.dataset.foco));
    rascunhosLideres.delete(chaveLider(input.dataset.foco + '-funcao'));
  };
  const dep = porId(store.db.departamentos, depId || porId(store.db.lideres, id)?.departamento_id)?.nome || 'o departamento';
  if (pessoa_id && lideresDe(store.db, store.anoId, depId).some(l => l.id !== id && l.pessoa_id === pessoa_id)) {
    toast('Este obreiro já é líder neste departamento.', { erro: true });
    return;
  }
  if (!p) {
    store.acao({ tipo: 'rpc', fn: 'cadastrar_obreiro_lider', args: {
      p_ano_id: store.anoId, p_departamento_id: depId, p_lider_id: id || uuid(),
      p_obreiro_id: uuid(), p_nome: nome, p_funcao: funcao,
    } });
    ui.novosLideres.delete(depId);
    limparRascunho();
    toast(nome + ' cadastrado como obreiro e vinculado a ' + dep + '.');
    return;
  }
  if (id) {
    const l = porId(store.db.lideres, id);
    if (!l) return;
    if (l.nome === nomeFinal && (l.pessoa_id || null) === pessoa_id && (l.funcao || null) === funcao) {
      limparRascunho();
      input.value = nomeFinal;
      $('.busca-obreiros-resultados', input.parentElement).replaceChildren();
      return;
    }
    if (!nome && !p) return;
    const anterior = { nome: l.nome, pessoa_id: l.pessoa_id || null, funcao: l.funcao || null };
    store.acao({ tipo: 'update', tabela: 'lideres', id, patch: { nome: nomeFinal, pessoa_id, funcao } });
    limparRascunho();
    toast(`Líder de ${dep}: ${nomeFinal}.`, { acao: { rotulo: 'Desfazer', fn: () => store.acao({ tipo: 'update', tabela: 'lideres', id, patch: anterior }) } });
  } else if (nome || p) {
    const ordem = Math.max(0, ...lideresDe(store.db, store.anoId, depId).map(l => l.ordem || 0)) + 1;
    ui.novosLideres.delete(depId);
    const novo = uuid();
    limparRascunho();
    store.acao({ tipo: 'upsert', tabela: 'lideres', linha: { id: novo, ano_id: store.anoId, departamento_id: depId, nome: nomeFinal, pessoa_id, ordem, funcao } });
    toast(`${nomeFinal} agora é líder de ${dep}.`, { acao: { rotulo: 'Desfazer', fn: () => store.acao({ tipo: 'delete', tabela: 'lideres', id: novo }) } });
  }
}
function tirarLider(id) {
  const l = porId(store.db.lideres, id); if (!l) return;
  const dep = porId(store.db.departamentos, l.departamento_id)?.nome || 'o departamento';
  rascunhosLideres.delete(chaveLider('lider-' + id));
  rascunhosLideres.delete(chaveLider('lider-' + id + '-funcao'));
  const linha = { id: l.id, ano_id: l.ano_id, departamento_id: l.departamento_id, nome: l.nome, pessoa_id: l.pessoa_id || null, ordem: l.ordem, funcao: l.funcao || null };
  store.acao({ tipo: 'delete', tabela: 'lideres', id });
  toast(`${l.nome} saiu de ${dep}.`, { acao: { rotulo: 'Desfazer', fn: () => store.acao({ tipo: 'upsert', tabela: 'lideres', linha }) } });
}
function confirmarLider(campo) {
  if (bloqueado() || !limparNome(campo.value)) return;
  const pessoa = pessoaPorNome(store.db, campo.value);
  if (pessoa?.ativo === false) {
    toast('Este obreiro está inativo no cadastro.', { erro: true });
    return;
  }
  const sugestao = $('[data-acao=lider-escolher]', campo.parentElement);
  if (pessoa) salvarLider(campo, pessoa);
  else if (sugestao) { sugestao.focus(); toast('Escolha o obreiro na lista.'); }
  else salvarLider(campo);
}

conteudo.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !e.target.matches('.in-lider, .in-funcao-lider')) return;
  e.preventDefault();
  confirmarLider($('.in-lider', e.target.parentElement));
});
// nome digitado igual ao do cadastro: puxa o nome completo e grava na hora (sem precisar de Enter)
conteudo.addEventListener('input', e => {
  const i = e.target;
  if (!(i.matches('.in-lider') || i.matches('.in-dirigente')) || bloqueado() || leitura()) return;
  const texto = limparNome(i.value);
  if (texto.length < 5) return;
  const p = pessoaPorNome(store.db, texto);
  if (!p || p.ativo === false) return;
  // só puxa se nenhum outro cadastro começa com esse texto (ex.: "Ana" não puxa "Ana Paula" sem querer)
  const achados = store.db.pessoas.filter(x => x.ativo !== false && normalizar(x.nome).startsWith(normalizar(texto)));
  if (achados.length > 1) return;
  i.value = p.nome;
  // o nome fica completo aqui; a gravação segue o caminho normal (Enter ou sair do campo), sem salvar duas vezes
  if (i.matches('.in-lider')) return;
  else { const it = sugestoes(store.db, store.anoId, p.nome).find(s => s.pessoa.id === p.id); if (it && !it.jaEm && !it.aguardaEm) escolher(i, { tipo: 'pessoa', pessoa: p }); }
});

function salvarVice(anoId, congregacaoId, ativo, pessoaId) {
  store.acao({ tipo: 'rpc', fn: 'vincular_vice_dirigente', args: {
    p_ano_id: anoId, p_congregacao_id: congregacaoId, p_ativo: ativo, p_pessoa_id: pessoaId,
  } });
}

function sugerirObreiros(campo) {
  const busca = normalizar(campo.value);
  const resultados = $('.busca-obreiros-resultados', campo.parentElement);
  if (busca.length < 2) { resultados.replaceChildren(); return; }
  const partes = busca.split(' ');
  const nomes = store.db.pessoas.filter(p => {
    if (p.ativo === false) return false;
    const nome = normalizar([p.nome, p.nome_completo].filter(Boolean).join(' '));
    return partes.every(parte => nome.includes(parte));
  }).sort((a, b) => Number(normalizar(b.nome) === busca) - Number(normalizar(a.nome) === busca)
    || a.nome.localeCompare(b.nome, 'pt-BR')).slice(0, 10);
  const acao = campo.matches('.in-lider') ? 'lider-escolher' : 'vice-escolher';
  const opcoes = nomes.map(p =>
    `<button type="button" class="btn btn-peq" data-acao="${acao}" data-cong="${campo.dataset.cong || ''}"
      data-pessoa="${p.id}">${h(nomeNoAno(store.db, p, store.anoId))}${p.nome_completo && p.nome_completo !== p.nome ? ' · ' + h(p.nome_completo) : ''}</button>`
  ).join('');
  const nomeDigitado = limparNome(campo.value);
  const cadastrar = acao === 'lider-escolher' && nomeDigitado.length >= 3 && !pessoaPorNome(store.db, nomeDigitado);
  resultados.innerHTML = opcoes + (cadastrar
    ? '<button type="button" class="btn btn-peq" data-acao="lider-cadastrar">Cadastrar obreiro: ' + h(nomeDigitado) + '</button>' : '');
  if (!resultados.innerHTML) resultados.innerHTML = '<p class="dica">Nenhum obreiro encontrado.</p>';
}

function conflitosVice(db, anoId, congregacaoId, pessoa) {
  const congregacao = id => porId(db.congregacoes, id)?.nome || 'Congregação';
  return [
    ...db.alocacoes.filter(a => a.ano_id === anoId && a.pessoa_id === pessoa.id)
      .map(a => 'Dirigente · ' + congregacao(a.congregacao_id)),
    ...db.alocacoes.filter(a => a.ano_id === anoId && a.congregacao_id !== congregacaoId &&
      (a.vice_pessoa_id === pessoa.id || (!a.vice_pessoa_id && a.vice_dirigente &&
        normalizar(a.vice_dirigente) === normalizar(pessoa.nome))))
      .map(a => 'Vice-dirigente · ' + congregacao(a.congregacao_id)),
    ...db.lideres.filter(l => l.ano_id === anoId && (l.pessoa_id === pessoa.id ||
      (!l.pessoa_id && l.nome && normalizar(l.nome) === normalizar(pessoa.nome))))
      .filter(l => porId(db.departamentos, l.departamento_id)?.ativo !== false)
      .map(l => 'Líder · ' + (porId(db.departamentos, l.departamento_id)?.nome || 'Departamento')),
  ];
}

function salvarCampo(t) {
  if (t.dataset.campo === 'vice-ativo') {
    if (!bloqueado()) salvarVice(store.anoId, t.dataset.cong, t.checked, null);
    return;
  }
  const id = t.dataset.id;
  const v = t.type === 'checkbox' ? t.checked : t.value.trim();
  const mapa = {
    'dep-nome': ['departamentos', 'nome'], 'dep-obs': ['departamentos', 'observacao'], 'dep-pendente': ['departamentos', 'pendente'],
    'cong-nome': ['congregacoes', 'nome'], 'cong-area': ['congregacoes', 'area'],
  }[t.dataset.campo];
  if (!mapa) return;
  if (mapa[1] === 'nome' && !v) { toast('O nome não pode ficar vazio.', { erro: true }); render(); return; }
  store.acao({ tipo: 'update', tabela: mapa[0], id, patch: { [mapa[1]]: v === '' ? null : v } });
}

function reordenar(lista, tabela, id, delta) {
  const i = lista.findIndex(x => x.id === id), j = i + delta;
  if (j < 0 || j >= lista.length) return;
  [lista[i], lista[j]] = [lista[j], lista[i]];
  lista.forEach((x, k) => { if (x.ordem !== k + 1) store.acao({ tipo: 'update', tabela, id: x.id, patch: { ordem: k + 1 } }); });
}

// ======================================================== ações (botões)
const ACOES = {
  ...calendario.acoes,
  'lider-confirmar': t => confirmarLider($('.in-lider', t.closest('.dep-lider'))),
  'lider-cadastrar': t => {
    const campo = $('.in-lider', t.closest('.dep-lider'));
    if (!bloqueado()) salvarLider(campo, pessoaPorNome(store.db, campo.value));
  },
  'lider-escolher': t => {
    if (bloqueado()) return;
    const pessoa = porId(store.db.pessoas, t.dataset.pessoa);
    const campo = $('.in-lider', t.closest('.dep-lider'));
    if (pessoa && pessoa.ativo !== false) salvarLider(campo, pessoa);
  },
  'vice-escolher': async t => {
    if (bloqueado()) return;
    const anoId = store.anoId;
    const { cong, pessoa: pessoaId } = t.dataset;
    const pessoa = porId(store.db.pessoas, pessoaId);
    const atual = () => alocacao(store.db, anoId, cong);
    if (!pessoa || pessoa.ativo === false || atual()?.vice_dirigente == null || atual()?.vice_pessoa_id === pessoaId) return;
    const conflitos = [...new Set(conflitosVice(store.db, anoId, cong, pessoa))];
    if (conflitos.length && !await dialogo({
      titulo: 'Obreiro com outras funções',
      corpo: '<p>' + h(pessoa.nome) + ' já consta nas seguintes funções neste ano:</p><ul>' +
        conflitos.map(c => '<li>' + h(c) + '</li>').join('') +
        '</ul><p>Deseja continuar com a escolha de vice-dirigente?</p>',
      ok: 'Continuar',
    })) return;
    if (bloqueado() || store.anoId !== anoId || atual()?.vice_dirigente == null) return;
    salvarVice(anoId, cong, true, pessoaId);
  },
  'app-instalar': () => abrirInstalar(),
  'app-atualizar': () => verificarAtualizacao(true),
  'seq-desfazer': () => { const a = ui.seqAviso?.acao; ui.seqAviso = null; a?.fn();
    if (ui.seqUltima) { ui.seqAtual = ui.seqUltima; ui.seqPulados?.delete(ui.seqUltima); ui.seqUltima = null; } render(); },
  'seq-iniciar': () => { ui.seqAviso = null; limparAvisos(); ui.seq = true; ui.seqPulados = new Set(); ui.seqAtual = null; fecharSugestoes(); render(); window.scrollTo(0, 0); },
  'seq-sair': () => { ui.seq = false; ui.seqAviso = null; render(); window.scrollTo(0, 0); },
  'seq-fica': t => { if (toqueCedo()) return; ui.seqUltima = t.dataset.cong; decidirFica(t.dataset.cong); render(); },
  'seq-vaga': t => { if (toqueCedo()) return; ui.seqUltima = t.dataset.cong; decidirVaga(t.dataset.cong); render(); },
  'seq-pular': () => { ui.seqPulados.add(ui.seqAtual); const ids = resumo(store.db, store.anoId).linhas.map(l => l.congregacao.id);
    ui.seqAtual = ids[(ids.indexOf(ui.seqAtual) + 1) % ids.length]; render(); },
  'seq-ver-vagas': () => { ui.seq = false; ui.filtro = 'vagas'; ui.busca = ''; ui.areaAuto = true; render(); window.scrollTo(0, 0); },
  'acessos-apagar-todos': async () => {
    const n = ui.acessos?.length || 0;
    if (!await confirmar('Apagar todos os códigos', `Os ${n} código(s) de acesso deixam de funcionar na hora e somem da lista. Quem estiver vendo é desconectado. Depois você gera códigos novos.`, 'Apagar todos', true)) return;
    await backend.removerTodosAcessos();
    ui.acessos = await backend.acessos(); render();
    toast('Todos os códigos foram apagados.');
  },
  fica: t => decidirFica(t.dataset.cong),
  vaga: t => decidirVaga(t.dataset.cong),
  limpar: t => decidirVaga(t.dataset.cong),
  alocar: async t => {
    const p = porId(store.db.pessoas, t.dataset.pessoa);
    const r0 = resumo(store.db, store.anoId);
    const ordem = { vago: 0, aguardando: 1 };
    const linhas = [...r0.linhas].sort((a, b) => (ordem[a.situacao] ?? 2) - (ordem[b.situacao] ?? 2));
    const r = await dialogo({ titulo: `Colocar ${nomeComCargo(p)} em…`, ok: null,
      corpo: `<input type="search" id="busca-cong" placeholder="Buscar congregação"><div class="lista-escolha">${linhas.map(l => {
        const atual = l.pessoa ? nomeComCargo(l.pessoa) : SITUACOES[l.situacao];
        return `<button type="button" data-escolha="${l.congregacao.id}" data-busca="${h(normalizar(l.congregacao.nome + ' ' + (l.pessoa?.nome || '')))}"><b>${h(l.congregacao.nome)}</b><small class="sit sit-${l.situacao}">${h(atual)}</small></button>`;
      }).join('')}</div>`,
      aoAbrir: (d, fechar) => {
        $('#busca-cong', d).addEventListener('input', ev => {
          const q = normalizar(ev.target.value);
          $$('[data-escolha]', d).forEach(b => { b.hidden = q && !b.dataset.busca.includes(q); });
        });
        $$('[data-escolha]', d).forEach(b => b.addEventListener('click', () => fechar({ cong: b.dataset.escolha })));
      } });
    if (r?.cong) definirDirigente(r.cong, p.nome, p.id);
  },
  promover: async t => {
    const p = porId(store.db.pessoas, t.dataset.pessoa);
    const pr = promocaoDe(store.db, store.anoId, p.id);
    const original = pr ? pr.cargo_anterior : p.cargo;
    const sugerido = pr ? pr.cargo_novo : proximoCargo(p.cargo);
    const r = await dialogo({ titulo: `Promover ${p.nome}`, ok: 'Promover',
      corpo: `<p>Cargo atual${pr ? ' (antes da promoção)' : ''}: <b>${h(descreverCargo(original))}</b></p>
        <label>Novo cargo no culto de ${store.ano.ano}
          <select name="cargo">${CARGOS.slice().reverse().map(c => `<option ${c.nome === sugerido ? 'selected' : ''} ${normalizar(c.nome) === normalizar(original || '') ? 'disabled' : ''}>${h(c.nome)}</option>`).join('')}</select></label>
        <p class="dica">Fica registrado como promoção de ${store.ano.ano}: a lista de ${anoAnterior(store.db, store.anoId)?.ano ?? 'antes'} continua com o cargo antigo, e o documento traz a seção “Promoções”.</p>` });
    if (!r) return;
    const antes = p.cargo;
    try {
      const x = store.acao({ tipo: 'rpc', fn: 'promover_obreiro', args: { p_ano_id: store.anoId, p_pessoa_id: p.id, p_cargo_novo: r.cargo } });
      toast(`${p.nome}: ${descreverCargo(x.cargo_anterior)} → ${x.cargo_novo}.`, { tempo: 9000, acao: { rotulo: 'Desfazer', fn: () => {
        try { store.acao({ tipo: 'rpc', fn: 'promover_obreiro', args: { p_ano_id: store.anoId, p_pessoa_id: p.id, p_cargo_novo: antes || original } }); toast('Promoção desfeita.'); }
        catch { try { store.acao({ tipo: 'rpc', fn: 'desfazer_promocao', args: { p_ano_id: store.anoId, p_pessoa_id: p.id } }); toast('Promoção desfeita.'); } catch (e) { toast(e.message, { erro: true }); } }
      } } });
    } catch (e) { toast(e.message, { erro: true }); }
  },
  'desfazer-promocao': async t => {
    const p = porId(store.db.pessoas, t.dataset.pessoa);
    const pr = promocaoDe(store.db, store.anoId, p.id);
    if (!pr || !await confirmar('Desfazer promoção', `${p.nome} volta a ser ${descreverCargo(pr.cargo_anterior)}.`, 'Desfazer')) return;
    store.acao({ tipo: 'rpc', fn: 'desfazer_promocao', args: { p_ano_id: store.anoId, p_pessoa_id: p.id } });
    toast(`Promoção de ${p.nome} desfeita.`);
  },
  'observacao-departamento': async t => {
    if (bloqueado()) return;
    const setor = porId(store.db.departamentos, t.dataset.id);
    if (!setor) return;
    const dados = await dialogo({ titulo: 'Observação · ' + setor.nome, corpo:
      `<label>Observação <textarea name="observacao" maxlength="400">${h(setor.observacao || '')}</textarea></label>` });
    if (dados) store.acao({ tipo: 'update', tabela: 'departamentos', id: setor.id,
      patch: { observacao: dados.observacao.trim() || null } });
  },
  'lista-pessoas': t => { ui.obIrmas = t.dataset.irmas === 'true'; ui.obBusca = ''; ui.obCargo = ''; ui.obSituacao = ''; render(); },
  'editar-pessoa': async t => {
    const p = porId(store.db.pessoas, t.dataset.pessoa);
    const alocado = alocacaoDaPessoa(store.db, store.anoId, p.id);
    const r = await dialogo({ titulo: 'Cadastro da pessoa', corpo: `
      <label>Nome (como aparece na lista e no documento) <input name="nome" value="${h(p.nome)}" required></label>
      <label>Nome completo <input name="nome_completo" value="${h(p.nome_completo || '')}"></label>
      <label>Telefone / WhatsApp (com DDD) <input name="telefone" type="tel" autocomplete="tel" maxlength="30" value="${p.telefone ? '+' + h(p.telefone) : ''}"></label>
      <label>Cargo <select name="cargo">${opcoesCargo(p.cargo)}</select></label>
      <p class="dica" style="margin:.1rem 0 .4rem">Aqui é só para corrigir o cadastro. Promoção no culto: use <b>⬆ Promover</b> (fica registrada).</p>
      <label>Congrega em <select name="congregacao_id">${opcoesCongregacao(p.congregacao_id)}</select></label>
      <label>Lista do cadastro <select name="irma"><option value="false">Obreiros</option><option value="true" ${p.irma ? 'selected' : ''}>Dados das irmãs</option></select></label>
      <label>Observação <input name="obs" value="${h(p.observacao || '')}"></label>
      ${alocado ? '' : '<label style="display:flex;gap:.4rem;align-items:center;color:var(--tinta)"><input type="checkbox" name="retirar" style="width:1.3rem;height:1.3rem;min-height:0;flex:none"> Retirar da lista (não aparece mais nas sugestões)</label>'}` });
    if (!r) return;
    const patch = {};
    if (limparNome(r.nome) !== p.nome) patch.nome = limparNome(r.nome);
    if ((limparNome(r.nome_completo) || null) !== (p.nome_completo || null)) patch.nome_completo = limparNome(r.nome_completo) || null;
    if ((r.cargo || null) !== (p.cargo || null)) patch.cargo = r.cargo || null;
    if ((r.congregacao_id || null) !== (p.congregacao_id || null)) patch.congregacao_id = r.congregacao_id || null;
    if ((r.obs || null) !== (p.observacao || null)) patch.observacao = r.obs || null;
    const telefone = telefoneWhatsApp(r.telefone);
    if (telefone !== (p.telefone || null)) patch.telefone = telefone;
    if ((r.irma === 'true') !== Boolean(p.irma)) patch.irma = r.irma === 'true';
    if (r.retirar) patch.ativo = false;
    if (!Object.keys(patch).length) return;
    store.acao({ tipo: 'update', tabela: 'pessoas', id: p.id, patch });
    if (patch.cargo !== undefined) toast(`Cargo de ${patch.nome || p.nome}: ${patch.cargo || 'sem cargo'}.`);
    // líderes ligados a esta pessoa acompanham a troca de nome
    if (patch.nome) for (const l of store.db.lideres.filter(l => l.pessoa_id === p.id && l.ano_id === store.anoId))
      store.acao({ tipo: 'update', tabela: 'lideres', id: l.id, patch: { nome: patch.nome } });
  },
  reativar: t => store.acao({ tipo: 'update', tabela: 'pessoas', id: t.dataset.pessoa, patch: { ativo: true } }),
  'lider-mais': t => {
    if (bloqueado()) return;
    const seletor = `[data-foco="novo-${t.dataset.dep}"]`;
    if (!$(seletor)) {
      ui.novosLideres.add(t.dataset.dep);
      render();
    }
    $(seletor)?.focus();
  },
  'lider-remover': t => tirarLider(t.dataset.lider),
  'dep-editar': () => { ui.editarDeps = !ui.editarDeps; render(); },
  'dep-mover': t => {
    const d = porId(store.db.departamentos, t.dataset.id);
    reordenar(departamentosAtivos(store.db, d.tipo), 'departamentos', d.id, Number(t.dataset.d));
  },
  'dep-remover': async t => {
    const d = porId(store.db.departamentos, t.dataset.id);
    if (await confirmar('Remover departamento', `Remover “${d.nome}”? Os anos já fechados continuam com o histórico.`, 'Remover', true))
      store.acao({ tipo: 'update', tabela: 'departamentos', id: d.id, patch: { ativo: false } });
  },
  'vice-adicionar': () => {
    const deps = departamentosAtivos(store.db, 'diretoria');
    const numeroDe = d => { const m = /^(\d+)º/.exec(d.nome); return m ? Number(m[1]) : 0; };
    const vices = deps.filter(d => /vice/i.test(d.nome));
    const prox = Math.max(vices.length, ...vices.map(numeroDe)) + 1;
    const nome = `${prox}º Vice-Presidente`;
    const ultimo = vices.length ? deps.indexOf(vices[vices.length - 1]) : deps.length - 1;
    const nova = [...deps.slice(0, ultimo + 1), { id: uuid(), nome }, ...deps.slice(ultimo + 1)];
    const antes = deps.map(d => ({ id: d.id, ordem: d.ordem }));
    const id = nova.find(d => d.nome === nome).id;
    store.acao({ tipo: 'upsert', tabela: 'departamentos', linha: { id, nome, tipo: 'diretoria', ordem: ultimo + 2, ativo: true, pendente: false } });
    nova.forEach((d, i) => { if (d.id === id) return; const velha = deps.find(x => x.id === d.id); if (velha && velha.ordem !== i + 1) store.acao({ tipo: 'update', tabela: 'departamentos', id: d.id, patch: { ordem: i + 1 } }); });
    toast(`${nome} criado. Escolha quem é o líder logo abaixo.`, { acao: { rotulo: 'Desfazer', fn: () => {
      store.acao({ tipo: 'update', tabela: 'departamentos', id, patch: { ativo: false } });
      for (const a of antes) { const d = porId(store.db.departamentos, a.id); if (d && d.ordem !== a.ordem) store.acao({ tipo: 'update', tabela: 'departamentos', id: a.id, patch: { ordem: a.ordem } }); }
    } } });
  },
  'dep-adicionar': async t => {
    const r = await dialogo({ titulo: 'Novo departamento', corpo: '<label>Nome <input name="nome" required></label>' });
    if (!r || !limparNome(r.nome)) return;
    const ordem = Math.max(0, ...departamentosAtivos(store.db, t.dataset.tipo).map(d => d.ordem || 0)) + 1;
    store.acao({ tipo: 'upsert', tabela: 'departamentos', linha: { id: uuid(), nome: limparNome(r.nome), tipo: t.dataset.tipo, ordem, ativo: true, pendente: false } });
  },
  'cong-mover': t => reordenar(congregacoesAtivas(store.db), 'congregacoes', t.dataset.id, Number(t.dataset.d)),
  'cong-remover': async t => {
    const c = porId(store.db.congregacoes, t.dataset.id);
    if (await confirmar('Remover congregação', `Remover “${c.nome}” da lista? O dirigente escolhido volta para os disponíveis. Anos fechados mantêm o histórico.`, 'Remover', true)) {
      const al = alocacao(store.db, store.anoId, c.id);
      if (al?.pessoa_id && !anoFechado()) store.acao({ tipo: 'rpc', fn: 'limpar_congregacao', args: { p_ano_id: store.anoId, p_congregacao_id: c.id } });
      store.acao({ tipo: 'update', tabela: 'congregacoes', id: c.id, patch: { ativa: false } });
    }
  },
  'cong-adicionar': async () => {
    const areas = [...new Set(store.db.congregacoes.map(c => c.area).filter(Boolean))];
    const r = await dialogo({ titulo: 'Nova congregação', corpo: `<label>Nome <input name="nome" required></label>
      <label>Área (opcional) <input name="area" list="lista-areas"></label><datalist id="lista-areas">${areas.map(a => `<option value="${h(a)}">`).join('')}</datalist>` });
    if (!r || !limparNome(r.nome)) return;
    const ordem = Math.max(0, ...store.db.congregacoes.map(c => c.ordem || 0)) + 1;
    store.acao({ tipo: 'upsert', tabela: 'congregacoes', linha: { id: uuid(), nome: limparNome(r.nome), area: limparNome(r.area) || null, ordem, ativa: true } });
  },
  'cong-reativar': t => store.acao({ tipo: 'update', tabela: 'congregacoes', id: t.dataset.id, patch: { ativa: true } }),
  'organograma-2027': imprimirOrganograma2027,
  'dirigentes-paisagem': () => imprimirDirigentesPaisagem(),
  'departamentos-paisagem': () => imprimirDepartamentosPaisagem(),
  'certificados-2026': () => certificados2026(),
  'certificados-departamentos': () => certificados2026(true),
  'imprimir-final': () => escolherImpressao(),
  'baixar-dirigentes': () => baixarPlanilha('dirigentes'),
  'baixar-departamentos': () => baixarPlanilha('departamentos'),
  'baixar-templo': () => baixarPlanilha('templo'),
  pulpito: t => abrirPulpito(t.dataset.inicio),
  'observacao-pulpito': async t => {
    if (bloqueado()) return;
    const anoId = store.anoId;
    const al = alocacao(store.db, anoId, t.dataset.cong);
    const congregacao = porId(store.db.congregacoes, t.dataset.cong);
    if (!al || !congregacao) return;
    const dados = await dialogo({
      titulo: 'Observação para o púlpito · ' + congregacao.nome,
      corpo: `<label>Texto para exibir abaixo do nome<textarea name="observacao" rows="4" maxlength="500">${h(al.observacao_pulpito || '')}</textarea></label>`,
    });
    if (!dados || store.anoId !== anoId || bloqueado()) return;
    const observacao = dados.observacao.trim().slice(0, 500) || null;
    store.acao({ tipo: 'update', tabela: 'alocacoes', id: al.id, patch: { observacao_pulpito: observacao } });
    toast(observacao ? 'Observação salva para o púlpito.' : 'Observação retirada do púlpito.');
  },
  'anotar': async t => {
    const al = alocacao(store.db, store.anoId, t.dataset.cong);
    const c = porId(store.db.congregacoes, t.dataset.cong);
    if (!al) return;
    const r = await dialogo({ titulo: `Anotação · ${c.nome}`, ok: 'Salvar',
      corpo: `<p class="dica">Só você vê esta anotação (não aparece para os pastores nem no documento).</p>
        <label>Anotação de ${store.ano.ano}<textarea name="texto" rows="4" maxlength="500">${h(al.observacao || '')}</textarea></label>` });
    if (!r) return;
    try { store.acao({ tipo: 'update', tabela: 'alocacoes', id: al.id, patch: { observacao: limparNome(r.texto) || null } }); toast(limparNome(r.texto) ? 'Anotação salva.' : 'Anotação apagada.'); }
    catch (e) { toast(e.message, { erro: true }); }
  },
  'imprimir-historico': t => {
    const a = porId(store.db.anos, Number(t.dataset.id));
    return escolherImpressao(a);
  },
  'recomecar-ano': async () => {
    const ano = store.ano;
    const r = resumo(store.db, ano.id);
    const decididas = r.total - r.aguardando.length;
    const res = await dialogo({ titulo: `Recomeçar ${ano.ano} do zero?`, ok: 'Sim, recomeçar', perigo: true,
      corpo: `<p>Isto desfaz <b>todas</b> as decisões de ${ano.ano}: as <b>${decididas}</b> congregação(ões) já decididas voltam a “aguardando decisão”${promocoesDoAno(store.db, ano.id).length ? ` e as <b>${promocoesDoAno(store.db, ano.id).length}</b> promoção(ões) são desfeitas` : ''}.</p>
        <label class="check"><input type="checkbox" name="lideres" checked><span>Também voltar os <b>líderes dos departamentos</b> para os de ${anoAnterior(store.db, ano.id)?.ano ?? 'antes'}</span></label>
        <p class="dica">Os obreiros cadastrados continuam. Um backup é feito antes, em Mais → Backups.</p>
        <label>Para confirmar, digite <b>RECOMEÇAR</b><input name="conf" autocomplete="off" autocapitalize="characters" spellcheck="false" required></label>` });
    if (!res) return;
    if (normalizar(res.conf) !== 'recomecar') { toast('Nada foi alterado: a palavra de confirmação não confere.', { erro: true }); return; }
    try { await store.acaoOnline({ tipo: 'rpc', fn: 'recomecar_ano', args: { p_ano_id: ano.id, p_lideres: !!res.lideres } }); }
    catch (e) { toast(e.message, { erro: true }); return; }
    ui.backups = null; render();
    toast(`${ano.ano} recomeçado: todas as congregações estão aguardando decisão. Backup guardado.`, { tempo: 9000 });
  },
  'fechar-ano': async () => {
    const ano = store.ano;
    const r = resumo(store.db, ano.id);
    const pend = r.vagas.length + r.aguardando.length;
    if (!await confirmar(`Fechar o ano ${ano.ano}`, `A lista final será guardada no histórico${pend ? ` (atenção: ${pend} congregação(ões) sem dirigente)` : ''}. Depois disso, o ano fica só para consulta (pode ser reaberto).`, 'Fechar ano')) return;
    await store.acaoOnline({ tipo: 'rpc', fn: 'fechar_ano', args: { p_ano_id: ano.id } });
    toast(`Ano ${ano.ano} fechado e guardado no histórico.`);
  },
  'reabrir-ano': async () => {
    if (!await confirmar(`Reabrir ${store.ano.ano}`, 'O ano volta a aceitar alterações.', 'Reabrir')) return;
    await store.acaoOnline({ tipo: 'rpc', fn: 'reabrir_ano', args: { p_ano_id: store.anoId } });
  },
  'salvar-data': () => {
    const v = $('#data-culto').value;
    store.acao({ tipo: 'update', tabela: 'anos', id: store.anoId, patch: { data_culto: v || null } });
    toast('Data do culto salva.');
  },
  'carregar-historico': async () => { ui.historico = await backend.historico(); render(); },
  desfazer: async t => {
    if (!await confirmar('Desfazer alteração', 'Voltar este registro para como estava antes desta alteração?', 'Desfazer')) return;
    await store.acaoOnline({ tipo: 'rpc', fn: 'reverter_alteracao', args: { p_auditoria_id: Number(t.dataset.id) } });
    ui.historico = await backend.historico(); render(); toast('Alteração desfeita.');
  },
  'fazer-backup': async () => {
    await store.acaoOnline({ tipo: 'rpc', fn: 'fazer_backup', args: { p_motivo: 'manual' } });
    ui.backups = await backend.backups(); render(); toast('Backup feito.');
  },
  'restaurar-backup': async t => {
    if (!await confirmar('Restaurar backup', `Todos os dados voltarão a ser como estavam em ${t.dataset.quando}. Antes disso, o sistema faz um backup do estado atual.`, 'Restaurar', true)) return;
    await store.acaoOnline({ tipo: 'rpc', fn: 'restaurar_backup', args: { p_backup_id: Number(t.dataset.id) } });
    ui.backups = await backend.backups(); render(); toast('Backup restaurado.');
  },
  'exportar-backup': async () => {
    const dados = await backend.dadosCompletos();
    const d = new Date(), z = n => String(n).padStart(2, '0');
    baixar(`backup-culto-administrativo-${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}.json`, JSON.stringify(dados, null, 1));
    localStorage.setItem(CHAVE_ARQUIVO, new Date().toISOString());
    if (aba === 'resumo') render();
  },
  'importar-backup': () => $('#arquivo-backup').click(),
  'remover-logo': () => store.acao({ tipo: 'update', tabela: 'configuracoes', patch: { logo: null } }),
  // ---- acessos dos pastores
  'acesso-novo': async () => {
    const r = await dialogo({ titulo: 'Novo acesso de leitura', ok: 'Gerar código',
      corpo: '<p class="dica">O pastor vai ver tudo ao vivo, mas não pode alterar nada.</p><label>Nome do pastor <input name="nome" required placeholder="Ex.: Pr. João"></label>' });
    if (!r || !limparNome(r.nome)) return;
    const a = await backend.criarAcesso(limparNome(r.nome));
    ui.acessos = await backend.acessos(); render();
    await mostrarCodigo(a);
  },
  'acesso-ver': async t => mostrarCodigo(ui.acessos.find(a => a.id === t.dataset.id)),
  'acesso-ativo': async t => {
    const a = ui.acessos.find(x => x.id === t.dataset.id);
    if (a.ativo && !await confirmar('Cancelar acesso', `${a.nome} deixa de ver o sistema na hora. Você pode reativar depois.`, 'Cancelar acesso', true)) return;
    await backend.alterarAcesso(a.id, { ativo: !a.ativo });
    ui.acessos = await backend.acessos(); render();
    toast(a.ativo ? `Acesso de ${a.nome} cancelado.` : `Acesso de ${a.nome} reativado.`);
  },
  'acesso-remover': async t => {
    const a = ui.acessos.find(x => x.id === t.dataset.id);
    if (!await confirmar('Apagar acesso', `Apagar o acesso de ${a.nome}? O código deixa de funcionar.`, 'Apagar', true)) return;
    await backend.removerAcesso(a.id);
    ui.acessos = await backend.acessos(); render();
  },
  'trocar-senha': async () => {
    const r = await dialogo({ titulo: 'Trocar senha', corpo: '<label>Nova senha (mínimo 8 caracteres) <input type="password" name="senha" minlength="8" required autocomplete="new-password"></label>' });
    if (r) { await backend.trocarSenha(r.senha); toast('Senha alterada.'); }
  },
  sair: async () => {
    if (store.fila.length && !await confirmar('Sair', `Há ${store.fila.length} alteração(ões) ainda não enviadas. Se sair agora, elas serão perdidas.`, 'Sair mesmo assim', true)) return;
    await backend.sair(); store.limparAparelho(); location.reload();
  },
};

function mostrarCodigo(a) {
  const link = location.href.split('#')[0];
  return dialogo({ titulo: `Código de ${a.nome}`, ok: null, cancelar: 'Fechar', corpo: `
    <div class="codigo-grande">${h(fmtCodigo(a.codigo))}</div>
    <p>Envie para o pastor:</p>
    <ol class="dica"><li>Abrir <b>${h(link)}</b> no celular ou tablet.</li>
    <li>Tocar em <b>“Sou pastor: entrar com código de acesso”</b>.</li>
    <li>Digitar o código acima. O aparelho fica conectado.</li></ol>` });
}

// ======================================================== MAIS
function telaMais() {
  const db = store.db, ano = store.ano, cfg = db.configuracoes || {};
  if (leitura()) return telaMaisLeitura();
  if (!db.anos.length) return telaConfiguracaoInicial();
  const fechados = anosOrdenados(db).filter(a => a.status === 'fechado' && a.snapshot);
  const proximo = Math.max(...db.anos.map(a => a.ano)) + 1;
  const congs = congregacoesAtivas(db);
  const inativas = db.congregacoes.filter(c => c.ativa === false);
  const areas = [...new Set(db.congregacoes.map(c => c.area).filter(Boolean))];
  return `
  <h2 class="titulo">Mais</h2>
  <div class="colunas colunas-mais">
  <div>
    ${cartaoImprimir()}

    <div class="cartao"><h3 class="subtitulo" style="margin-top:0">🔑 Acessos dos pastores (só leitura)</h3>
      <p class="dica">Cada pastor recebe um código. Com ele, acompanha tudo ao vivo no celular ou tablet, sem poder alterar nada. Cancele quando quiser.</p>
      <div id="area-acessos">${telaAcessos()}</div>
      <div class="grupo-btn" style="margin-top:.6rem"><button class="btn btn-primario" data-acao="acesso-novo">＋ Novo acesso</button>
      ${ui.acessos?.length ? '<button class="btn btn-perigo" data-acao="acessos-apagar-todos">Apagar todos os códigos</button>' : ''}</div>
    </div>

    <div class="cartao"><h3 class="subtitulo" style="margin-top:0">📅 Ano ${ano.ano} · ${ano.status === 'aberto' ? 'aberto' : 'fechado'}</h3>
      <label>Data do culto administrativo
        <div class="cong-linha"><input type="date" id="data-culto" value="${h(ano.data_culto || '')}" ${anoFechado() ? 'disabled' : ''}>
        ${anoFechado() ? '' : '<button class="btn" data-acao="salvar-data">Salvar</button>'}</div></label>
      <div class="grupo-btn">
        ${ano.status === 'aberto' ? '<button class="btn" data-acao="fechar-ano">Fechar este ano (guardar lista final)</button>' : '<button class="btn" data-acao="reabrir-ano">Reabrir este ano</button>'}
      </div>
      ${ano.status === 'aberto' ? `<div class="zona-perigo">
        <b>Recomeçar as decisões de ${ano.ano}</b>
        <p class="dica" style="margin:.2rem 0">Apaga todas as escolhas feitas em ${ano.ano}: as congregações voltam a “aguardando decisão”. Antes, o sistema guarda um backup (dá para voltar em Backups).</p>
        <button class="btn btn-perigo" data-acao="recomecar-ano">↺ Recomeçar ${ano.ano}…</button>
      </div>` : ''}
      <form id="form-novo-ano" style="margin-top:.8rem;border-top:1px solid var(--linha);padding-top:.6rem">
        <b>Começar novo ano</b>
        <p class="dica" style="margin:.2rem 0">Todas as congregações começam “aguardando decisão”, com o dirigente do ano anterior ao lado. Feche o ano atual antes.</p>
        <div class="cong-linha"><input name="ano" type="number" value="${proximo}" min="2000" max="2100" style="max-width:110px" aria-label="Ano">
          <input name="data" type="date" value="${proximo}-01-02" aria-label="Data do culto">
          <button class="btn">Abrir</button></div>
      </form>
      ${fechados.length ? `<h3 class="subtitulo">Histórico por ano</h3><ul class="lista-nomes">${fechados.map(a => `<li><span><b>${a.ano}</b> <small class="dica">fechado em ${dataHora(a.fechado_em)}</small></span>
        <button class="btn btn-peq" data-acao="imprimir-historico" data-id="${a.id}">Ver / imprimir</button></li>`).join('')}</ul>` : ''}
    </div>

    <form class="cartao" id="form-config"><h3 class="subtitulo" style="margin-top:0">⛪ Cabeçalho e assinatura</h3>
      <label>Nome da igreja <input name="nome_igreja" value="${h(cfg.nome_igreja)}"></label>
      <label>Subtítulo (opcional) <input name="subtitulo" value="${h(cfg.subtitulo)}"></label>
      <label>Cidade <input name="cidade" value="${h(cfg.cidade)}"></label>
      <label>Título do documento <input name="titulo_documento" value="${h(cfg.titulo_documento)}"></label>
      <label>Pastor presidente (assinatura) <input name="pastor_presidente" value="${h(cfg.pastor_presidente)}"></label>
      <label>Cargo na assinatura <input name="cargo_assinatura" value="${h(cfg.cargo_assinatura)}"></label>
      <label>Trocar logo (PNG ou JPG, opcional) <input type="file" name="logo" accept="image/*"></label>
      ${cfg.logo ? `<div style="display:flex;align-items:center;gap:.6rem;margin-top:.4rem"><img src="${h(cfg.logo)}" alt="Logo atual" style="height:60px"><button type="button" class="btn btn-peq" data-acao="remover-logo">Voltar ao logo padrão</button></div>` : '<p class="dica">Usando o logo padrão da igreja.</p>'}
      <button class="btn btn-primario" style="margin-top:.8rem">Salvar</button>
    </form>
  </div>
  <div>
    <div class="cartao"><h3 class="subtitulo" style="margin-top:0">📋 Cadastro de congregações (${congs.length})</h3>
      <p class="dica">Área é opcional: se preenchida, o documento sai agrupado por área; se vazia, sai em lista única nesta ordem.</p>
      <datalist id="areas">${areas.map(a => `<option value="${h(a)}">`).join('')}</datalist>
      <table class="tabela tabela-congs"><tbody>${congs.map((c, i) => `<tr>
        <td style="width:1.8rem;color:var(--suave)">${i + 1}.</td>
        <td><input data-campo="cong-nome" data-id="${c.id}" value="${h(c.nome)}" aria-label="Nome"><input data-campo="cong-area" data-id="${c.id}" value="${h(c.area || '')}" list="areas" placeholder="Área (opcional)" style="margin-top:.25rem;min-height:36px;font-size:.88rem" aria-label="Área"></td>
        <td style="white-space:nowrap"><button class="btn btn-icone btn-peq" data-acao="cong-mover" data-id="${c.id}" data-d="-1" ${i === 0 ? 'disabled' : ''}>↑</button><button class="btn btn-icone btn-peq" data-acao="cong-mover" data-id="${c.id}" data-d="1" ${i === congs.length - 1 ? 'disabled' : ''}>↓</button><button class="btn btn-icone btn-peq btn-perigo" data-acao="cong-remover" data-id="${c.id}" title="Remover">🗑</button></td>
      </tr>`).join('')}</tbody></table>
      <button class="btn" data-acao="cong-adicionar" style="margin-top:.6rem">＋ Nova congregação</button>
      ${inativas.length ? `<details style="margin-top:.6rem"><summary>Removidas (${inativas.length})</summary><ul class="lista-nomes">${inativas.map(c => `<li>${h(c.nome)}<button class="btn btn-peq" data-acao="cong-reativar" data-id="${c.id}">Restaurar</button></li>`).join('')}</ul></details>` : ''}
    </div>

    <form class="cartao" id="form-importar"><h3 class="subtitulo" style="margin-top:0">⬆️ Importar lista de congregações</h3>
      <p class="dica">Uma linha por congregação: <code>Congregação ; Dirigente ; Área ; Cargo</code> (área e cargo opcionais). Também aceita colar do Excel.
      Congregações novas são criadas; as existentes recebem o dirigente informado neste ano.</p>
      <textarea name="texto" placeholder="Congregação Bela Vista; João da Silva; Área 1; Presbítero"></textarea>
      <label>Ou escolha um arquivo .csv / .txt <input type="file" name="arquivo" accept=".csv,.txt,text/plain"></label>
      <button class="btn" style="margin-top:.6rem" ${anoFechado() ? 'disabled' : ''}>Importar no ano ${ano.ano}</button>
    </form>

    <div class="cartao"><h3 class="subtitulo" style="margin-top:0">🕓 Histórico de alterações</h3>
      <p class="dica">Quem alterou, o quê e quando. Use “Desfazer” para voltar uma alteração feita por engano.</p>
      <div id="area-historico">${telaHistorico()}</div>
    </div>

    <div class="cartao"><h3 class="subtitulo" style="margin-top:0">💾 Backups</h3>
      <p class="dica">O banco faz backup automático a cada hora (quando há alterações), ao abrir e ao fechar cada ano.</p>
      <div class="grupo-btn">
        <button class="btn" data-acao="fazer-backup">Fazer backup agora</button>
        <button class="btn" data-acao="exportar-backup">Baixar arquivo de backup</button>
        <button class="btn" data-acao="importar-backup">Restaurar de arquivo…</button>
        <input type="file" id="arquivo-backup" accept=".json,application/json" hidden>
      </div>
      <div id="area-backups" style="margin-top:.6rem">${telaBackups()}</div>
    </div>

    ${cartaoAplicativo()}

    <div class="cartao"><h3 class="subtitulo" style="margin-top:0">👤 Conta</h3>
      <p>Conectado como <b>${h(usuario?.email)}</b>${backend.nome === 'demonstração' ? ' (modo demonstração)' : ''}</p>
      <div class="grupo-btn"><button class="btn" data-acao="trocar-senha">Trocar senha</button><button class="btn btn-perigo" data-acao="sair">Sair</button></div>
    </div>
  </div>
  </div>`;
}

function cartaoImprimir() {
  return `<div class="cartao"><h3 class="subtitulo" style="margin-top:0">🖨️ Imprimir / PDF</h3>
      <div class="grupo-btn">
        <button class="btn btn-primario" data-acao="pulpito">📖 Modo púlpito (ler no tablet)</button>
        <button class="btn btn-primario" data-acao="imprimir-final">Imprimir / Salvar PDF</button>
        ${store.db.anos.some(a => a.ano === 2027) ? '<button class="btn" data-acao="organograma-2027">Organograma de 2027</button>' : ''}
        <button class="btn" data-acao="certificados-2026">Certificados dos dirigentes de 2026</button>
        <button class="btn" data-acao="certificados-departamentos">Certificados dos departamentos de 2026</button>
        <button class="btn" data-acao="baixar-dirigentes">⬇️ Arquivo dos dirigentes (Word)</button>
        <button class="btn" data-acao="baixar-departamentos">⬇️ Arquivo dos departamentos (Word)</button>
        <button class="btn" data-acao="baixar-templo">⬇️ Arquivo do Templo Central (Word)</button>
      </div>
      <p class="dica">Para gerar PDF, na janela de impressão escolha “Salvar como PDF”. No celular: Compartilhar → Imprimir.</p>
    </div>`;
}

function telaMaisLeitura() {
  return `<h2 class="titulo">Mais</h2>
  ${cartaoImprimir()}
  ${cartaoAplicativo()}
  <div class="cartao"><h3 class="subtitulo" style="margin-top:0">👤 Acesso de leitura</h3>
    <p>Você está acompanhando como <b>${h(usuario?.nome || 'pastor')}</b>. As alterações feitas pelo editor aparecem sozinhas nesta tela.</p>
    <button class="btn btn-perigo" data-acao="sair">Sair deste aparelho</button>
  </div>`;
}

function telaAcessos() {
  if (!ui.acessos) return '<p class="dica">Carregando…</p>';
  if (!ui.acessos.length) return '<p class="vazio">Nenhum acesso criado ainda.</p>';
  return `<ul class="lista-nomes">${ui.acessos.map(a => `<li class="${a.ativo ? '' : 'revertido'}">
    <span><b>${h(a.nome)}</b><br><small class="dica">${a.ativo ? 'ativo' : 'cancelado'} · ${a.ultimo_acesso ? 'último acesso ' + dataHora(a.ultimo_acesso) : 'ainda não entrou'}</small></span>
    <span class="grupo-btn" style="margin:0;flex-wrap:nowrap">
      <button class="btn btn-peq" data-acao="acesso-ver" data-id="${a.id}">Ver código</button>
      <button class="btn btn-peq" data-acao="acesso-ativo" data-id="${a.id}">${a.ativo ? 'Cancelar' : 'Reativar'}</button>
      <button class="btn btn-peq btn-icone btn-perigo" data-acao="acesso-remover" data-id="${a.id}" title="Apagar">🗑</button>
    </span></li>`).join('')}</ul>`;
}

function telaConfiguracaoInicial() {
  const hoje = new Date();
  const proximo = hoje.getMonth() >= 6 ? hoje.getFullYear() + 1 : hoje.getFullYear();
  return `<h2 class="titulo">Configuração inicial</h2>
  <form class="cartao" id="form-inicial">
    <p>Cole a lista atual das congregações com os dirigentes. Uma linha por congregação, no formato
    <code>Congregação ; Dirigente ; Área ; Cargo</code> (área e cargo opcionais). A ordem das linhas é a ordem de leitura.</p>
    <label>Lista <textarea name="texto" required placeholder="Congregação Bela Vista; João da Silva"></textarea></label>
    <label>Ou arquivo .csv / .txt <input type="file" name="arquivo" accept=".csv,.txt,text/plain"></label>
    <div class="colunas">
      <label>Ano dos dirigentes atuais <input type="number" name="ano_base" value="${proximo - 1}" required></label>
      <label>Ano do próximo culto <input type="number" name="ano_novo" value="${proximo}" required></label>
    </div>
    <label>Data do próximo culto administrativo <input type="date" name="data" value="${proximo}-01-02" required></label>
    <button class="btn btn-primario btn-grande">Cadastrar e preparar o culto</button>
  </form>
  <div class="cartao"><p>Conectado como <b>${h(usuario?.email)}</b></p><button class="btn btn-perigo" data-acao="sair">Sair</button></div>`;
}

async function lerTextoForm(f) {
  const arq = f.arquivo?.files?.[0];
  return arq ? await arq.text() : f.texto.value;
}

async function configuracaoInicial(f) {
  const linhas = lerListaTexto(await lerTextoForm(f));
  if (!linhas.length) return toast('Nenhuma linha válida encontrada.', { erro: true });
  if (!await confirmar('Confirmar importação', `${linhas.length} congregações e ${linhas.filter(l => l.dirigente).length} dirigentes serão cadastrados.`, 'Cadastrar')) return;
  try {
    await store.acaoOnline({ tipo: 'rpc', fn: 'configuracao_inicial', args: {
      p_ano_base: Number(f.ano_base.value), p_linhas: linhas, p_ano_novo: Number(f.ano_novo.value), p_data: f.data.value } });
    store.mudarAno(anosOrdenados(store.db)[0].id);
    toast('Tudo pronto! As congregações e os dirigentes atuais foram cadastrados.');
    aba = 'congregacoes'; history.replaceState(null, '', '#congregacoes'); render();
  } catch (e) { toast(e.message, { erro: true }); }
}

async function importarLista(f) {
  const linhas = lerListaTexto(await lerTextoForm(f));
  if (!linhas.length) return toast('Nenhuma linha válida encontrada.', { erro: true });
  if (!await confirmar('Importar lista', `${linhas.length} linha(s) serão importadas no ano ${store.ano.ano}.`, 'Importar')) return;
  try { await store.acaoOnline({ tipo: 'rpc', fn: 'importar_lista', args: { p_ano_id: store.anoId, p_linhas: linhas } }); toast('Lista importada.'); }
  catch (e) { toast(e.message, { erro: true }); }
}

async function novoAno(f) {
  const n = Number(f.ano.value);
  if (store.db.anos.some(a => a.status === 'aberto') && !await confirmar('Ainda há ano aberto', 'Recomenda-se fechar o ano atual antes de abrir o próximo. Continuar mesmo assim?', 'Continuar')) return;
  try {
    await store.acaoOnline({ tipo: 'rpc', fn: 'abrir_ano', args: { p_ano: n, p_data: f.data.value || null } });
    const a = store.db.anos.find(x => x.ano === n); if (a) store.mudarAno(a.id);
    toast(`Ano ${n} aberto: todas as congregações aguardando decisão.`);
  } catch (e) { toast(e.message, { erro: true }); }
}

async function salvarConfig(f) {
  const d = Object.fromEntries(new FormData(f));
  const patch = {};
  for (const k of ['nome_igreja', 'subtitulo', 'cidade', 'titulo_documento', 'pastor_presidente', 'cargo_assinatura']) patch[k] = (d[k] || '').trim();
  const arq = f.logo.files[0];
  if (arq) patch.logo = await reduzirImagem(arq);
  store.acao({ tipo: 'update', tabela: 'configuracoes', patch });
  toast('Configurações salvas.');
}

function reduzirImagem(arq, max = 600) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const cv = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      res(cv.toDataURL('image/png'));
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => rej(new Error('Não foi possível ler a imagem.'));
    img.src = URL.createObjectURL(arq);
  });
}

document.addEventListener('change', async e => {
  if (e.target.id !== 'arquivo-backup') return;
  const arq = e.target.files[0]; e.target.value = '';
  if (!arq) return;
  try {
    const dados = JSON.parse(await arq.text());
    if (!await confirmar('Restaurar de arquivo', `Todos os dados serão substituídos pelo conteúdo de “${arq.name}”. O estado atual será guardado num backup antes.`, 'Restaurar', true)) return;
    await store.acaoOnline({ tipo: 'rpc', fn: 'restaurar_dados', args: { p_dados: dados } });
    toast('Dados restaurados do arquivo.');
  } catch (err) { toast(err.message.includes('JSON') ? 'Arquivo inválido.' : err.message, { erro: true }); }
});

function telaHistorico() {
  if (!ui.historico) return '<button class="btn btn-peq" data-acao="carregar-historico">Ver últimas alterações</button>';
  if (!ui.historico.length) return '<p class="vazio">Nenhuma alteração registrada.</p>';
  return `<table class="tabela"><thead><tr><th>Quando / quem</th><th>O quê</th><th></th></tr></thead><tbody>${ui.historico.map(a => `
    <tr class="${a.revertido ? 'revertido' : ''}"><td><small>${dataHora(a.quando)}<br>${h((a.usuario || '').split('@')[0])}</small></td>
    <td>${h(descrever(a))}</td>
    <td>${a.revertido || ['sistema', 'eventos_campo'].includes(a.tabela) ? '' : a.tabela === 'promocoes'
      ? '<small class="dica">desfaça no Resumo, em Promoções</small>'
      : `<button class="btn btn-peq" data-acao="desfazer" data-id="${a.id}">Desfazer</button>`}</td></tr>`).join('')}</tbody></table>`;
}

function telaBackups() {
  if (!ui.backups) return '';
  if (!ui.backups.length) return '<p class="vazio">Nenhum backup ainda.</p>';
  return `<table class="tabela"><tbody>${ui.backups.slice(0, 60).map(b => `<tr><td><small>${dataHora(b.criado_em)}</small></td><td><small>${h(b.motivo)}</small></td>
    <td><button class="btn btn-peq" data-acao="restaurar-backup" data-id="${b.id}" data-quando="${h(dataHora(b.criado_em))}">Restaurar</button></td></tr>`).join('')}</tbody></table>`;
}

let carregandoListas = false;
async function carregarListasMais() {
  if (carregandoListas || !navigator.onLine || (ui.backups && ui.acessos)) return;
  carregandoListas = true;
  try {
    if (!ui.acessos) { ui.acessos = await backend.acessos(); const el = $('#area-acessos'); if (el) el.innerHTML = telaAcessos(); }
    if (!ui.backups) { ui.backups = await backend.backups(); const el = $('#area-backups'); if (el) el.innerHTML = telaBackups(); }
  } catch { /* sem conexão */ } finally { carregandoListas = false; }
}

// Texto legível de cada registro do histórico
function descrever(a) {
  const db = store.db;
  const x = a.depois || a.antes || {};
  const nomeP = id => id ? (porId(db.pessoas, id)?.nome || '(cadastro removido)') : 'ninguém';
  const nomeC = id => porId(db.congregacoes, id)?.nome || 'congregação';
  const nomeD = id => porId(db.departamentos, id)?.nome || 'departamento';
  switch (a.tabela) {
    case 'eventos_campo': return 'Agenda · ' + x.titulo + ' (' + a.acao + ')';
    case 'alocacoes': {
      const ano = porId(db.anos, x.ano_id)?.ano || '';
      if (a.acao === 'alterou') {
        const partes = [];
        if (a.antes.pessoa_id !== a.depois.pessoa_id) partes.push(`${nomeP(a.antes.pessoa_id)} → ${nomeP(a.depois.pessoa_id)}`);
        if (a.antes.situacao !== a.depois.situacao) partes.push(`${SITUACOES[a.antes.situacao] || a.antes.situacao} → ${SITUACOES[a.depois.situacao] || a.depois.situacao}`);
        if ((a.antes.vice_dirigente ?? null) !== (a.depois.vice_dirigente ?? null)) partes.push(a.depois.vice_dirigente ? 'vice-dirigente: ' + a.depois.vice_dirigente : 'vice-dirigente atualizado');
        if (!partes.length && (a.antes.observacao || null) !== (a.depois.observacao || null))
          return `${nomeC(x.congregacao_id)} (${ano}): ${a.depois.observacao ? 'anotação salva' : 'anotação apagada'}`;
        return `${nomeC(x.congregacao_id)} (${ano}): ${partes.join('; ')}`;
      }
      return `${nomeC(x.congregacao_id)} (${ano}): ${a.acao === 'incluiu' ? 'dirigente ' + nomeP(x.pessoa_id) : 'registro excluído'}`;
    }
    case 'pessoas':
      if (a.acao === 'incluiu') return `Novo cadastro: ${x.nome}`;
      if (a.acao === 'alterou' && a.antes.nome !== a.depois.nome) return `Nome corrigido: ${a.antes.nome} → ${a.depois.nome}`;
      if (a.acao === 'alterou' && a.antes.cargo !== a.depois.cargo) return `${x.nome}: cargo ${a.antes.cargo || '—'} → ${a.depois.cargo || '—'}`;
      if (a.acao === 'alterou' && a.antes.ativo !== a.depois.ativo) return `${x.nome}: ${a.depois.ativo ? 'voltou para a lista' : 'retirado da lista'}`;
      return `Cadastro de ${x.nome} ${a.acao}`;
    case 'lideres':
      if (a.acao === 'alterou') return `${nomeD(x.departamento_id)}: ${a.antes.nome} → ${a.depois.nome}`;
      return `${nomeD(x.departamento_id)}: ${a.acao === 'incluiu' ? 'líder ' + x.nome : 'removido ' + x.nome}`;
    case 'departamentos': return `Departamento ${x.nome}: ${a.acao}`;
    case 'congregacoes': return `Congregação ${x.nome}: ${a.acao}`;
    case 'anos': return `Ano ${x.ano}: ${a.acao === 'alterou' && a.antes.status !== a.depois.status ? (a.depois.status === 'fechado' ? 'fechado' : 'reaberto') : a.acao}`;
    case 'promocoes': {
      const quem = nomeP(x.pessoa_id), ano = porId(db.anos, x.ano_id)?.ano || '';
      if (a.acao === 'incluiu') return `Promoção (${ano}): ${quem}, ${descreverCargo(x.cargo_anterior)} → ${x.cargo_novo}`;
      if (a.acao === 'alterou') return `Promoção (${ano}): ${quem} agora → ${x.cargo_novo}`;
      return `Promoção desfeita (${ano}): ${quem}`;
    }
    case 'configuracoes': return 'Cabeçalho do documento alterado';
    case 'sistema': return a.acao;
    default: return `${a.tabela}: ${a.acao}`;
  }
}

window.addEventListener('keydown', e => {
  if (!$('#pulpito').hidden) {
    if (pulpito.paisagem && !['ArrowRight', 'ArrowLeft', 'Escape'].includes(e.key)) return;
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); moverPulpito(1); }
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) { e.preventDefault(); moverPulpito(-1); }
    else if (e.key === 'Escape') fecharPulpito();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p' && aba !== 'calendario' && store?.ano) { e.preventDefault(); escolherImpressao(); }
});

// ======================================================== MODO PÚLPITO
// Leitura no tablet em letra bem grande, um item por vez, na mesma ordem do documento.
const pulpito = { itens: [], i: 0, paisagem: false };
function itensPulpitoPaisagem() {
  const modelo = document.createElement('template');
  modelo.innerHTML = montarDepartamentosPaisagem(store.db, store.ano, { omitirCoral: true });
  return $$('.secao-departamentos-paisagem', modelo.content).map(secao => ({
    secao: $('h2', secao).textContent,
    html: secao.outerHTML,
  }));
}

function itensPulpito(somenteDepartamentos = false) {
  const ano = store.ano;
  const lista = ano.status === 'fechado' && ano.snapshot ? ano.snapshot : listaFinal(store.db, ano.id);
  const itens = somenteDepartamentos ? [] : [{ secao: '', titulo: store.db.configuracoes?.titulo_documento || 'Culto Administrativo', nomes: [dataPorExtenso(lista.data_culto) || String(ano.ano)], capa: true }];
  const deps = (tipo, secao) => lista.departamentos
    .filter(d => grupoDepartamento(d) === tipo && normalizar(d.nome) !== 'coral kadosh')
    .forEach(d => {
      const departamento = ['geral', 'local', 'apoio-estatuto'].includes(tipo);
      const nomes = d.lideres.filter(nome => String(nome || '').trim());
      const temFuncao = nome => nome.includes(' · ');
      const todosSemFuncao = departamento && nomes.length > 0 && nomes.every(nome => !temFuncao(nome));
      itens.push({
        secao, titulo: d.nome, observacao: d.observacao,
        rotuloNomes: todosSemFuncao ? 'Liderança' : '',
        nomes: nomes.length
          ? nomes.map(nome => departamento && !todosSemFuncao && !temFuncao(nome) ? nome + ' · Liderança' : nome)
          : [d.pendente ? 'a definir' : '—'],
      });
    });
  deps('diretoria', 'Diretoria Geral');
  SECOES_APOS_DIRETORIA.forEach(([tipo, titulo]) => deps(tipo, titulo));
  deps('administrativa', 'Área Administrativa');
  if (!somenteDepartamentos) lista.congregacoes.forEach((c, i) => itens.push({ secao: 'Dirigentes das Congregações' + (c.area ? ' · ' + c.area : ''), titulo: `${i + 1}. ${c.nome}`, nomes: [c.dirigente || '—'], observacao: c.observacao_pulpito }));
  deps('geral', 'Departamentos Gerais');
  deps('local', 'Templo Central — Departamentos Locais');
  if (!somenteDepartamentos) (lista.promocoes || []).forEach(x => itens.push({ secao: 'Promoções', titulo: x.nome, nomes: [`${x.cargo_anterior || 'Irmão'} → ${x.cargo_novo}`] }));
  return itens;
}
// contador dentro da seção ("3 de 12"), não do documento inteiro
function contaSecao(itens, i) {
  const grupo = x => x.secao.split(' · ')[0];
  const mesmos = itens.filter(x => grupo(x) === grupo(itens[i]));
  return mesmos.length > 1 ? `${mesmos.indexOf(itens[i]) + 1} de ${mesmos.length}` : '';
}
function desenharPulpito() {
  const { itens, i } = pulpito, it = itens[i];
  $('#pulpito').innerHTML = `
    <div class="pulpito-topo"><span>${h(it.secao)}</span><span class="pulpito-conta">${pulpito.paisagem ? (i + 1) + ' de ' + itens.length : contaSecao(itens, i)}</span>
      <button class="pulpito-fechar" data-pulpito="fechar" aria-label="Fechar modo púlpito">✕</button></div>
    ${pulpito.paisagem ? `<div class="pulpito-paisagem-corpo" tabindex="0" aria-label="Departamentos em paisagem"><article class="departamentos-paisagem">${it.html}</article></div>` : `<div class="pulpito-corpo ${it.capa ? 'capa' : ''} ${it.nomes.length > 4 ? 'muitos' : it.nomes.length > 2 ? 'varios' : ''}">
      <div class="pulpito-titulo">${h(it.titulo)}</div>
      ${it.rotuloNomes ? `<div class="pulpito-observacao">${h(it.rotuloNomes)}</div>` : ''}
      ${it.nomes.map(n => `<div class="pulpito-nome">${h(n)}</div>`).join('')}
      ${it.observacao?.trim() ? `<div class="pulpito-observacao">${h(it.observacao.trim())}</div>` : ''}
    </div>`}
    <div class="pulpito-nav">
      <button data-pulpito="-1" ${i === 0 ? 'disabled' : ''}>◀ Anterior</button>
      <button data-pulpito="1" ${i === itens.length - 1 ? 'disabled' : ''}>Próximo ▶</button>
    </div>`;
}
function abrirPulpito(inicio) {
  if (!store?.ano) return;
  const paisagem = inicio === 'paisagem';
  const itens = paisagem ? itensPulpitoPaisagem() : itensPulpito(inicio === 'departamentos');
  if (!itens.length) return;
  pulpito.itens = itens; pulpito.i = 0; pulpito.paisagem = paisagem;
  // aberto pela aba Dirigentes: começa na 1ª congregação (dá para voltar à Diretoria com "Anterior")
  if (inicio === 'congregacoes') pulpito.i = Math.max(0, pulpito.itens.findIndex(x => x.secao.startsWith('Dirigentes das Congregações')));
  const el = $('#pulpito'); if (el.hidden) marcarHistorico(); el.hidden = false; document.body.classList.add('com-pulpito');
  desenharPulpito();
  el.requestFullscreen?.().catch(() => {});
}
function fecharPulpito() {
  $('#pulpito').hidden = true; document.body.classList.remove('com-pulpito');
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
}
function moverPulpito(d) {
  const n = Math.min(Math.max(pulpito.i + d, 0), pulpito.itens.length - 1);
  if (n !== pulpito.i) { pulpito.i = n; desenharPulpito(); }
}
$('#pulpito').addEventListener('click', e => {
  const b = e.target.closest('[data-pulpito]');
  if (b) { b.dataset.pulpito === 'fechar' ? fecharPulpito() : moverPulpito(Number(b.dataset.pulpito)); return; }
  if (pulpito.paisagem) return;
  // tocar na metade direita avança; na esquerda volta
  moverPulpito(e.clientX > window.innerWidth / 2 ? 1 : -1);
});
let toquePulpito = null;
$('#pulpito').addEventListener('touchstart', e => { toquePulpito = e.touches[0].clientX; }, { passive: true });
$('#pulpito').addEventListener('touchend', e => {
  if (pulpito.paisagem || toquePulpito == null) return;
  const dx = e.changedTouches[0].clientX - toquePulpito; toquePulpito = null;
  if (Math.abs(dx) > 60) { e.preventDefault(); moverPulpito(dx < 0 ? 1 : -1); }
});

iniciar();
