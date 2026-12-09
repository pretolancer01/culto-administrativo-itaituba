import { Store } from './store.js';
import { criarBackendSupabase } from './backend-supabase.js';
import { criarBackendDemo } from './backend-demo.js';
import { montarDocumento, imprimir, dataPorExtenso } from './print.js';
import {
  SITUACOES, normalizar, limparNome, uuid, porId, congregacoesAtivas, departamentosAtivos,
  anosOrdenados, anoAnterior, alocacao, alocacaoDaPessoa, lideresDe, sugestoes, resumo, lerListaTexto,
} from './logic.js';

// ======================================================== utilidades
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dataHora = iso => iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';

function toast(msg, { erro = false, acao = null, tempo = 6000 } = {}) {
  const el = document.createElement('div');
  el.className = 'toast' + (erro ? ' erro' : '');
  el.innerHTML = `<span>${h(msg)}</span>`;
  if (acao) {
    const b = document.createElement('button'); b.textContent = acao.rotulo;
    b.onclick = () => { el.remove(); acao.fn(); }; el.append(b);
  }
  $('#toasts').append(el);
  while ($('#toasts').children.length > 3) $('#toasts').firstChild.remove();
  setTimeout(() => el.remove(), tempo);
}

// Diálogo simples que devolve os campos do formulário (ou null se cancelar)
function dialogo({ titulo, corpo = '', ok = 'Salvar', cancelar = 'Cancelar', perigo = false, aoAbrir }) {
  const d = $('#dialogo');
  d.innerHTML = `<form method="dialog"><h3>${h(titulo)}</h3>${corpo}
    <div class="rodape">${cancelar ? `<button value="cancelar" class="btn" formnovalidate>${h(cancelar)}</button>` : ''}
    ${ok ? `<button value="ok" class="btn ${perigo ? 'btn-perigo' : 'btn-primario'}">${h(ok)}</button>` : ''}</div></form>`;
  return new Promise(res => {
    const f = $('form', d);
    d.onclose = () => res(d.returnValue === 'ok' ? Object.fromEntries(new FormData(f)) : null);
    d.returnValue = '';
    d.showModal();
    aoAbrir?.(d, v => { d.returnValue = 'ok'; d.close(); res(v); });
    $('input:not([type=hidden]), textarea', d)?.focus();
  });
}
const confirmar = (titulo, texto, ok = 'Confirmar', perigo = false) =>
  dialogo({ titulo, corpo: `<p>${h(texto)}</p>`, ok, perigo }).then(r => r !== null);

function baixar(nome, conteudo, tipo = 'application/json') {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  const a = Object.assign(document.createElement('a'), { href: url, download: nome });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ======================================================== inicialização
const CFG = window.CONFIG || {};
const backend = CFG.demo ? criarBackendDemo() : (CFG.supabaseUrl && CFG.supabaseKey ? criarBackendSupabase(CFG) : null);
let store = null;
let usuario = null;
let aba = (location.hash.slice(1) || 'resumo');
const ui = { busca: '', filtro: 'todas', editarDeps: false, novosLideres: new Set(), historico: null, backups: null };

async function iniciar() {
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  if (!backend) {
    mostrarLogin('O sistema ainda não foi configurado (falta o arquivo config.js). Veja o README.');
    $('#form-login button[type=submit]').disabled = true;
    return;
  }
  if (CFG.demo) $('#login-modo').textContent = 'Modo demonstração: dados fictícios, senha demo1234.';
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
$('#esqueci').addEventListener('click', async () => {
  const email = $('#form-login [name=email]').value.trim();
  if (!email) { $('#login-erro').textContent = 'Digite seu e-mail acima e clique de novo.'; return; }
  try { await backend.recuperarSenha(email); $('#login-erro').textContent = 'Se o e-mail estiver cadastrado, você vai receber um link para criar nova senha.'; }
  catch (err) { $('#login-erro').textContent = err.message; }
});

async function abrirSistema() {
  try {
    if (navigator.onLine && !(await backend.autorizado())) {
      await backend.sair();
      return mostrarLogin('Este usuário não está autorizado. Peça ao administrador para liberar o seu e-mail.');
    }
  } catch (e) { if (!e.rede) return mostrarLogin(e.message); }
  $('#tela-login').hidden = true; $('#tela-app').hidden = false;
  store = new Store(backend);
  store.ouvir(ev => {
    if (ev.tipo === 'erro') toast(ev.mensagem, { erro: true, tempo: 9000 });
    if (ev.tipo === 'status') renderStatus();
    if (ev.tipo === 'dados') agendarRender();
  });
  renderStatus(); render();
  await store.iniciar();
}

// ======================================================== estrutura geral
$('#abas').addEventListener('click', e => {
  const b = e.target.closest('button[data-aba]'); if (!b) return;
  aba = b.dataset.aba; history.replaceState(null, '', '#' + aba);
  ui.historico = null; ui.backups = null;
  render(); window.scrollTo(0, 0);
});
$('#seletor-ano').addEventListener('change', e => store.mudarAno(Number(e.target.value)));
$('#btn-imprimir').addEventListener('click', () => imprimirFinal());
window.addEventListener('beforeprint', () => {
  if (!document.body.classList.contains('imprimindo') && store?.ano) $('#impressao').innerHTML = montarDocumento(store.db, store.anoId);
});

function imprimirFinal() { if (store?.ano) imprimir(montarDocumento(store.db, store.anoId)); }
function imprimirBranco(mostrarAtual) { if (store?.ano) imprimir(montarDocumento(store.db, store.anoId, { modo: 'branco', mostrarAtual })); }

function renderStatus() {
  const el = $('#status'); if (!el || !store) return;
  const n = store.fila.length;
  const txt = { online: '● Sincronizado', sincronizando: `↻ Enviando${n ? ` (${n})` : ''}`,
    offline: `⚠ Sem internet${n ? ` · ${n} pendente${n > 1 ? 's' : ''}` : ''}`, erro: '⚠ Erro', carregando: '… Carregando' }[store.status];
  el.textContent = txt; el.className = 'status ' + store.status;
}

const anoFechado = () => store.ano?.status !== 'aberto';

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
  // seletor de ano
  const sel = $('#seletor-ano');
  sel.innerHTML = anosOrdenados(db).map(a => `<option value="${a.id}" ${a.id === store.anoId ? 'selected' : ''}>${a.ano}${a.status === 'fechado' ? ' (fechado)' : ''}</option>`).join('');
  sel.hidden = !db.anos.length;
  const aviso = $('#aviso-ano');
  aviso.hidden = !(store.ano && anoFechado());
  if (store.ano && anoFechado()) aviso.textContent = `O ano ${store.ano.ano} está fechado: somente consulta. Para alterar, reabra em Mais → Ano.`;
  $$('#abas button').forEach(b => b.classList.toggle('ativa', b.dataset.aba === aba));

  // guarda o campo em edição para não atrapalhar quem está digitando
  const ativo = document.activeElement;
  const foco = ativo?.closest?.('#conteudo') && ativo.dataset.foco
    ? { chave: ativo.dataset.foco, valor: ativo.value, ini: ativo.selectionStart, fim: ativo.selectionEnd, lista: !!ativo.parentElement.querySelector('.ac-lista') }
    : null;

  const c = $('#conteudo');
  if (!db.anos.length && aba !== 'mais') c.innerHTML = telaPrimeiroUso();
  else c.innerHTML = ({ resumo: telaResumo, congregacoes: telaCongregacoes, standby: telaStandby,
    departamentos: telaDepartamentos, mais: telaMais }[aba] || telaResumo)();

  if (foco) {
    const el = $(`[data-foco="${CSS.escape(foco.chave)}"]`, c);
    if (el) {
      el.value = foco.valor; el.focus();
      try { el.setSelectionRange(foco.ini, foco.fim); } catch {}
      if (foco.lista) abrirSugestoes(el);
    }
  }
  if (aba === 'mais') carregarListasMais();
}

function telaPrimeiroUso() {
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
  const pct = r.total ? Math.round(r.definidas.length / r.total * 100) : 0;
  const item = (l) => `<li><span><b>${h(l.congregacao.nome)}</b></span><span>${l.pessoa ? h(l.pessoa.nome) : '<span class="vazio">vazia</span>'}</span></li>`;
  const aguardando = r.porSituacao.aguardando_ligacao;
  return `
  <h2 class="titulo">Culto Administrativo ${ano.ano}${ano.data_culto ? ` · ${h(dataPorExtenso(ano.data_culto))}` : ''}</h2>
  ${r.duplicados.length ? `<div class="alerta-caixa">⚠ Atenção: o mesmo nome aparece em mais de um lugar:
     ${r.duplicados.map(d => `<br>• <b>${h(d.nome)}</b> em ${h(d.congregacoes.join(' e '))}`).join('')}</div>` : ''}
  <div class="numeros">
    <button class="numero" data-ir="congregacoes" data-filtro="com"><b>${r.comDirigente.length}<small style="font-size:1rem;color:var(--suave)">/${r.total}</small></b><span>com dirigente</span></button>
    <button class="numero ${r.vazias.length ? 'alerta' : ''}" data-ir="congregacoes" data-filtro="vazias"><b>${r.vazias.length}</b><span>vazias</span></button>
    <button class="numero" data-ir="standby"><b>${r.standby.length}</b><span>em stand-by</span></button>
    <button class="numero" data-ir="congregacoes" data-filtro="novos"><b>${r.novos.length}</b><span>novos dirigentes</span></button>
  </div>
  <div class="cartao">
    <div style="display:flex;justify-content:space-between"><b>Andamento</b><span>${r.definidas.length} de ${r.total} definidas (${pct}%)</span></div>
    <div class="barra"><div style="width:${pct}%"></div></div>
    <div style="display:flex;gap:.35rem;flex-wrap:wrap;margin-top:.5rem">
      ${Object.entries(SITUACOES).map(([k, v]) => `<span class="sit sit-${k}">${v}: ${r.porSituacao[k].length}</span>`).join('')}
    </div>
  </div>
  <div class="colunas">
    <div class="cartao"><h3 class="subtitulo" style="margin-top:0">Ficaram de fora ${prev ? `(eram dirigentes em ${prev.ano})` : ''} · ${r.ficaramDeFora.length}</h3>
      ${r.ficaramDeFora.length ? `<ul class="lista-nomes">${r.ficaramDeFora.map(p => {
        const al = prev ? alocacaoDaPessoa(db, prev.id, p.id) : null;
        return `<li><span>${h(p.nome)}</span><small class="dica">${h(porId(db.congregacoes, al?.congregacao_id)?.nome || '')}</small></li>`; }).join('')}</ul>` : '<p class="vazio">Ninguém.</p>'}
    </div>
    <div class="cartao"><h3 class="subtitulo" style="margin-top:0">Novos dirigentes · ${r.novos.length}</h3>
      ${r.novos.length ? `<ul class="lista-nomes">${r.novos.map(l => `<li><span>${h(l.pessoa.nome)}</span><small class="dica">${h(l.congregacao.nome)} · <span class="sit sit-${l.alocacao.situacao}">${SITUACOES[l.alocacao.situacao]}</span></small></li>`).join('')}</ul>` : '<p class="vazio">Nenhum ainda.</p>'}
    </div>
    <div class="cartao"><h3 class="subtitulo" style="margin-top:0">Congregações vazias · ${r.vazias.length}</h3>
      ${r.vazias.length ? `<ul class="lista-nomes">${r.vazias.map(item).join('')}</ul>` : '<p class="vazio">Nenhuma. 🎉</p>'}
    </div>
    <div class="cartao"><h3 class="subtitulo" style="margin-top:0">Aguardando ligação · ${aguardando.length}</h3>
      ${aguardando.length ? `<ul class="lista-nomes">${aguardando.map(item).join('')}</ul>` : '<p class="vazio">Ninguém.</p>'}
    </div>
  </div>`;
}

// ======================================================== CONGREGAÇÕES
function telaCongregacoes() {
  const db = store.db, ano = store.ano;
  if (!ano) return '';
  const r = resumo(db, ano.id);
  const prev = anoAnterior(db, ano.id);
  const dirigiuAntes = new Set(prev ? db.alocacoes.filter(a => a.ano_id === prev.id && a.pessoa_id).map(a => a.pessoa_id) : []);
  const busca = normalizar(ui.busca);
  const numero = new Map(r.linhas.map((l, i) => [l.congregacao.id, i + 1]));
  let linhas = r.linhas.filter(l => {
    if (busca && !normalizar(l.congregacao.nome + ' ' + (l.pessoa?.nome || '') + ' ' + (l.congregacao.area || '')).includes(busca)) return false;
    const sit = l.pessoa ? l.alocacao.situacao : 'a_definir';
    switch (ui.filtro) {
      case 'vazias': return !l.pessoa;
      case 'com': return !!l.pessoa;
      case 'a_definir': return sit === 'a_definir';
      case 'aguardando_ligacao': return l.pessoa && sit === 'aguardando_ligacao';
      case 'novos': return l.pessoa && !dirigiuAntes.has(l.pessoa.id);
      default: return true;
    }
  });
  const filtros = [['todas', 'Todas'], ['vazias', 'Vazias'], ['a_definir', 'A definir'], ['aguardando_ligacao', 'Aguardando ligação'], ['novos', 'Novos'], ['com', 'Com dirigente']];
  const card = l => {
    const c = l.congregacao, p = l.pessoa, al = l.alocacao;
    const sit = p ? al.situacao : 'a_definir';
    const prevAl = prev ? alocacao(db, prev.id, c.id) : null;
    const prevNome = prevAl?.pessoa_id ? porId(db.pessoas, prevAl.pessoa_id)?.nome : '';
    const mesmo = p && prevAl?.pessoa_id === p.id;
    const fechado = anoFechado();
    return `<div class="cong s-${sit} ${p ? '' : 'vazia'} ${ui.destaque === c.id ? 'destaque' : ''}" data-cong="${c.id}" id="cong-${c.id}">
      <div class="cong-cab"><span class="cong-num">${numero.get(c.id)}.</span><span class="cong-nome">${h(c.nome)}</span>${c.area ? `<span class="tag">${h(c.area)}</span>` : ''}</div>
      ${prev ? `<div class="cong-ant">Em ${prev.ano}: ${prevNome ? h(prevNome) : '<i>vazia</i>'}</div>` : ''}
      <div class="cong-linha">
        <div class="ac"><input class="in-dirigente" data-foco="cong-${c.id}" data-cong="${c.id}" value="${h(p?.nome || '')}"
          placeholder="Nome do dirigente" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="next" ${fechado ? 'disabled' : ''}
          aria-label="Dirigente de ${h(c.nome)}"></div>
        <button class="btn btn-icone" data-acao="limpar" data-cong="${c.id}" title="Limpar: o dirigente volta para o stand-by" ${!p || fechado ? 'disabled' : ''}>✕</button>
      </div>
      <div class="cong-rodape">
        <select data-acao="situacao" data-cong="${c.id}" ${!p || fechado ? 'disabled' : ''} aria-label="Situação">
          ${Object.entries(SITUACOES).map(([k, v]) => `<option value="${k}" ${k === sit ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
        ${mesmo && sit === 'a_definir' && !fechado ? `<button class="btn btn-peq" data-acao="permanece" data-cong="${c.id}">✓ Permanece</button>` : ''}
        ${p && !dirigiuAntes.has(p.id) ? '<span class="tag tag-novo">NOVO</span>' : ''}
      </div>
    </div>`;
  };
  let corpo;
  if (r.linhas.some(l => l.congregacao.area) && !busca) {
    const grupos = new Map();
    for (const l of linhas) { const k = l.congregacao.area || 'Sem área'; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(l); }
    corpo = [...grupos.entries()].sort((a, b) => (a[0] === 'Sem área') - (b[0] === 'Sem área') || a[0].localeCompare(b[0], 'pt-BR', { numeric: true }))
      .map(([k, ls]) => `<div class="area-titulo">${h(k)}</div><div class="congs">${ls.map(card).join('')}</div>`).join('');
  } else corpo = `<div class="congs">${linhas.map(card).join('')}</div>`;
  return `
  <h2 class="titulo">Congregações <small class="dica">${r.comDirigente.length}/${r.total} com dirigente · ${r.vazias.length} vazias</small></h2>
  <div class="filtros">
    <input type="search" id="busca" data-foco="busca" placeholder="Buscar congregação ou dirigente…" value="${h(ui.busca)}">
  </div>
  <div class="chips" style="margin-bottom:.8rem">${filtros.map(([k, v]) => `<button class="chip ${ui.filtro === k ? 'ativo' : ''}" data-filtro-chip="${k}">${v}</button>`).join('')}</div>
  ${linhas.length ? corpo : '<p class="vazio">Nenhuma congregação neste filtro.</p>'}
  <p class="dica" style="margin-top:1rem">Digite o nome e escolha na lista. Se o nome não existir, ele é cadastrado como <b>novo dirigente</b>.
  Quem estava na congregação vai para o <b>stand-by</b>. Escolher alguém que já está em outra congregação tira ele de lá.</p>`;
}

// --- autocomplete de dirigentes
let ac = null; // { input, itens, sel }
function abrirSugestoes(input) {
  fecharSugestoes();
  const texto = input.value;
  const congId = input.dataset.cong;
  const lista = sugestoes(store.db, store.anoId, texto);
  const exato = lista.find(s => normalizar(s.pessoa.nome) === normalizar(texto));
  const itens = lista.map(s => ({ tipo: 'pessoa', pessoa: s.pessoa, congregacao: s.congregacao }));
  if (limparNome(texto) && !exato) itens.push({ tipo: 'novo', nome: limparNome(texto) });
  if (!itens.length) return;
  // Enter escolhe o nome idêntico; senão a primeira sugestão; sem sugestões, cadastra novo
  const sel = exato ? itens.findIndex(i => i.pessoa === exato.pessoa) : 0;
  const ul = document.createElement('ul');
  ul.className = 'ac-lista'; ul.setAttribute('role', 'listbox');
  ul.innerHTML = itens.map((it, i) => it.tipo === 'novo'
    ? `<li class="novo ${i === sel ? 'sel' : ''}" data-i="${i}">＋ Novo dirigente: “${h(it.nome)}”</li>`
    : `<li class="${i === sel ? 'sel' : ''}" data-i="${i}"><span>${h(it.pessoa.nome)}</span><small>${
        it.congregacao ? (it.congregacao.id === congId ? 'nesta congregação' : 'em ' + h(it.congregacao.nome)) : (it.pessoa.ativo === false ? 'retirado da lista' : 'stand-by')}</small></li>`).join('');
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

function escolher(input, item) {
  const congId = input.dataset.cong;
  fecharSugestoes();
  if (!item) return;
  const pessoaId = item.tipo === 'pessoa' ? item.pessoa.id : null;
  const nome = item.tipo === 'pessoa' ? item.pessoa.nome : item.nome;
  const todos = $$('.in-dirigente');
  const prox = todos[todos.indexOf(input) + 1];
  input.value = nome;
  input.blur();
  definirDirigente(congId, nome, pessoaId);
  // passa para a próxima congregação (agiliza a digitação no computador)
  if (prox && matchMedia('(min-width: 820px)').matches) { prox.focus(); prox.select(); }
}

function definirDirigente(congId, nome, pessoaId) {
  const db = store.db, anoId = store.anoId;
  const antes = alocacao(db, anoId, congId)?.pessoa_id || null;
  const pessoaAntes = pessoaId || db.pessoas.find(p => normalizar(p.nome) === normalizar(nome))?.id;
  const origem = pessoaAntes ? alocacaoDaPessoa(db, anoId, pessoaAntes)?.congregacao_id : null;
  let r;
  try { r = store.acao({ tipo: 'rpc', fn: 'definir_dirigente', args: { p_ano_id: anoId, p_congregacao_id: congId, p_nome: nome, p_pessoa_id: pessoaId } }); }
  catch (e) { return toast(e.message, { erro: true }); }
  if (r?.sem_mudanca) return;
  const cong = porId(db.congregacoes, congId)?.nome;
  const partes = [`${r.nome} → ${cong}`];
  if (r.novo_cadastro) partes.push('cadastrado como NOVO dirigente');
  if (r.saiu_de) partes.push(`saiu de ${r.saiu_de} (ficou vazia)`);
  if (r.anterior) partes.push(`${r.anterior} foi para o stand-by`);
  toast(partes.join(' · '), { tempo: 8000, acao: { rotulo: 'Desfazer', fn: () => {
    const pid = alocacao(store.db, anoId, congId)?.pessoa_id;
    try {
      if (origem && origem !== congId && pid) store.acao({ tipo: 'rpc', fn: 'definir_dirigente', args: { p_ano_id: anoId, p_congregacao_id: origem, p_nome: r.nome, p_pessoa_id: pid } });
      if (antes) {
        const pa = porId(store.db.pessoas, antes);
        store.acao({ tipo: 'rpc', fn: 'definir_dirigente', args: { p_ano_id: anoId, p_congregacao_id: congId, p_nome: pa?.nome, p_pessoa_id: antes } });
      } else store.acao({ tipo: 'rpc', fn: 'limpar_congregacao', args: { p_ano_id: anoId, p_congregacao_id: congId } });
      toast('Alteração desfeita.' + (r.novo_cadastro ? ` “${r.nome}” continua no stand-by; remova lá se foi engano.` : ''));
    } catch (e) { toast(e.message, { erro: true }); }
  } } });
  ui.destaque = congId;
  setTimeout(() => { if (ui.destaque === congId) ui.destaque = null; }, 1500);
}

const conteudo = $('#conteudo');
conteudo.addEventListener('focusin', e => { if (e.target.matches('.in-dirigente')) { e.target.select(); } });
conteudo.addEventListener('input', e => {
  if (e.target.matches('.in-dirigente')) abrirSugestoes(e.target);
  if (e.target.id === 'busca') { ui.busca = e.target.value; render(); }
});
conteudo.addEventListener('keydown', e => {
  const t = e.target;
  if (!t.matches('.in-dirigente')) return;
  if (e.key === 'ArrowDown') { e.preventDefault(); ac ? moverSel(1) : abrirSugestoes(t); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); moverSel(-1); }
  else if (e.key === 'Escape') { fecharSugestoes(); restaurarCampo(t); }
  else if (e.key === 'Enter') {
    e.preventDefault();
    const atual = porId(store.db.pessoas, alocacao(store.db, store.anoId, t.dataset.cong)?.pessoa_id || '')?.nome || '';
    if (!limparNome(t.value)) { if (atual) acaoLimpar(t.dataset.cong); return; }
    if (!ac) abrirSugestoes(t);
    if (ac && ac.sel >= 0) escolher(t, ac.itens[ac.sel]);
  }
});
conteudo.addEventListener('focusout', e => {
  if (e.target.matches('.in-dirigente')) setTimeout(() => {
    if (!e.target.isConnected || document.activeElement === e.target) return;
    fecharSugestoes(); restaurarCampo(e.target);
  }, 150);
  if (e.target.matches('.in-lider')) salvarLider(e.target);
});
// sair do campo sem confirmar não altera nada: o campo volta ao valor gravado
function restaurarCampo(input) {
  const p = alocacao(store.db, store.anoId, input.dataset.cong)?.pessoa_id;
  const nome = p ? porId(store.db.pessoas, p)?.nome : '';
  if (input.value !== nome) {
    if (limparNome(input.value)) toast('Nome não confirmado. Para gravar, escolha na lista ou pressione Enter.', { tempo: 4000 });
    input.value = nome || '';
  }
}

function acaoLimpar(congId) {
  try {
    const r = store.acao({ tipo: 'rpc', fn: 'limpar_congregacao', args: { p_ano_id: store.anoId, p_congregacao_id: congId } });
    const anterior = r?.anterior;
    if (anterior) toast(`${anterior} voltou para o stand-by.`, { acao: { rotulo: 'Desfazer', fn: () => {
      const p = store.db.pessoas.find(x => x.nome === anterior);
      definirDirigente(congId, anterior, p?.id);
    } } });
  } catch (e) { toast(e.message, { erro: true }); }
}

conteudo.addEventListener('change', e => {
  const t = e.target;
  if (t.matches('select[data-acao=situacao]')) {
    const al = alocacao(store.db, store.anoId, t.dataset.cong);
    if (al) store.acao({ tipo: 'update', tabela: 'alocacoes', id: al.id, patch: { situacao: t.value } });
  }
  if (t.dataset.campo) salvarCampo(t);
});

conteudo.addEventListener('click', async e => {
  const t = e.target.closest('[data-acao], [data-ir], [data-filtro-chip]');
  if (!t) return;
  if (t.dataset.ir) {
    aba = t.dataset.ir; if (t.dataset.filtro) ui.filtro = t.dataset.filtro;
    history.replaceState(null, '', '#' + aba); render(); window.scrollTo(0, 0); return;
  }
  if (t.dataset.filtroChip) { ui.filtro = t.dataset.filtroChip; render(); return; }
  const fn = ACOES[t.dataset.acao];
  if (fn) { try { await fn(t); } catch (err) { toast(err.message, { erro: true }); } }
});

// ======================================================== STAND-BY
function telaStandby() {
  const db = store.db, ano = store.ano;
  if (!ano) return '';
  const r = resumo(db, ano.id);
  const prev = anoAnterior(db, ano.id);
  const retirados = db.pessoas.filter(p => p.ativo === false).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const fechado = anoFechado();
  const linha = (p, extra = '') => `<li><span>${h(p.nome)} ${p.novo_em_ano && p.novo_em_ano === ano.ano ? '<span class="tag tag-novo">novo cadastro</span>' : ''}
      ${p.observacao ? `<br><small class="dica">${h(p.observacao)}</small>` : ''}${extra}</span>
    <span class="grupo-btn" style="margin:0;flex-wrap:nowrap">
      ${fechado ? '' : `<button class="btn btn-peq" data-acao="alocar" data-pessoa="${p.id}">Colocar em…</button>`}
      <button class="btn btn-peq btn-icone" data-acao="editar-pessoa" data-pessoa="${p.id}" title="Corrigir nome / observação">✎</button>
    </span></li>`;
  return `
  <h2 class="titulo">Stand-by e lista de espera</h2>
  ${fechado ? '' : `<form class="cartao" id="form-espera">
    <b>Cadastrar na lista de espera</b>
    <p class="dica" style="margin:.2rem 0 .4rem">Obreiros observados pelo pastor presidente que ainda não foram alocados.</p>
    <div class="cong-linha"><input name="nome" placeholder="Nome do obreiro" required autocapitalize="words">
      <button class="btn btn-primario">Adicionar</button></div>
    <input name="obs" placeholder="Observação (opcional)" style="margin-top:.4rem">
  </form>`}
  <div class="colunas">
    <div class="cartao"><h3 class="subtitulo" style="margin-top:0">Ficaram de fora ${prev ? `(eram dirigentes em ${prev.ano})` : ''} · ${r.ficaramDeFora.length}</h3>
      ${r.ficaramDeFora.length ? `<ul class="lista-nomes">${r.ficaramDeFora.map(p => {
        const al = alocacaoDaPessoa(db, prev.id, p.id);
        return linha(p, `<br><small class="dica">estava em ${h(porId(db.congregacoes, al?.congregacao_id)?.nome || '')}</small>`); }).join('')}</ul>` : '<p class="vazio">Ninguém.</p>'}
    </div>
    <div class="cartao"><h3 class="subtitulo" style="margin-top:0">Lista de espera · ${r.listaEspera.length}</h3>
      ${r.listaEspera.length ? `<ul class="lista-nomes">${r.listaEspera.map(p => linha(p)).join('')}</ul>` : '<p class="vazio">Ninguém.</p>'}
    </div>
  </div>
  ${retirados.length ? `<details class="cartao"><summary>Retirados da lista (${retirados.length})</summary>
    <ul class="lista-nomes">${retirados.map(p => `<li><span>${h(p.nome)}</span><button class="btn btn-peq" data-acao="reativar" data-pessoa="${p.id}">Voltar para a espera</button></li>`).join('')}</ul></details>` : ''}`;
}

conteudo.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'form-espera') {
    const d = Object.fromEntries(new FormData(f));
    try {
      const r = store.acao({ tipo: 'rpc', fn: 'adicionar_espera', args: { p_nome: d.nome, p_observacao: d.obs || null } });
      toast(r?.ja_existia ? `${r.nome} já estava cadastrado.` : `${r?.nome} entrou na lista de espera.`);
    } catch (err) { toast(err.message, { erro: true }); }
  }
  if (f.id === 'form-inicial') configuracaoInicial(f);
  if (f.id === 'form-config') salvarConfig(f);
  if (f.id === 'form-importar') importarLista(f);
  if (f.id === 'form-novo-ano') novoAno(f);
});

// ======================================================== DEPARTAMENTOS
function telaDepartamentos() {
  const db = store.db, ano = store.ano;
  if (!ano) return '';
  const fechado = anoFechado();
  const bloco = (tipo, titulo) => {
    const deps = departamentosAtivos(db, tipo);
    return `<h3 class="subtitulo">${titulo}</h3>
    ${deps.map((d, i) => {
      const ls = lideresDe(db, ano.id, d.id);
      const extra = ui.novosLideres.has(d.id) || !ls.length;
      if (ui.editarDeps) return `<div class="dep">
        <div class="dep-edicao"><input data-campo="dep-nome" data-id="${d.id}" value="${h(d.nome)}" aria-label="Nome do departamento">
          <span style="display:flex;gap:.3rem">
            <button class="btn btn-icone btn-peq" data-acao="dep-mover" data-id="${d.id}" data-d="-1" ${i === 0 ? 'disabled' : ''} title="Subir">↑</button>
            <button class="btn btn-icone btn-peq" data-acao="dep-mover" data-id="${d.id}" data-d="1" ${i === deps.length - 1 ? 'disabled' : ''} title="Descer">↓</button>
            <button class="btn btn-icone btn-peq btn-perigo" data-acao="dep-remover" data-id="${d.id}" title="Remover">🗑</button>
          </span></div>
        <label style="display:flex;align-items:center;gap:.4rem;color:var(--tinta)"><input type="checkbox" style="width:auto;min-height:0" data-campo="dep-pendente" data-id="${d.id}" ${d.pendente ? 'checked' : ''}> Item pendente (a confirmar)</label>
        <input data-campo="dep-obs" data-id="${d.id}" value="${h(d.observacao || '')}" placeholder="Observação (ex.: composição a confirmar)">
      </div>`;
      return `<div class="dep">
        <div class="dep-cab"><span class="dep-nome">${h(d.nome)}</span>${d.pendente ? '<span class="sit sit-novo">pendente</span>' : ''}
          <small class="dica">${ls.length} líder${ls.length === 1 ? '' : 'es'}</small></div>
        ${d.pendente && d.observacao ? `<div class="dep-pend">${h(d.observacao)}</div>` : ''}
        ${ls.map(l => `<div class="dep-lider"><input class="in-lider" data-foco="lider-${l.id}" data-lider="${l.id}" data-dep="${d.id}" value="${h(l.nome)}" ${fechado ? 'disabled' : ''} autocapitalize="words" aria-label="Líder de ${h(d.nome)}">
           ${fechado ? '' : `<button class="btn btn-icone" data-acao="lider-remover" data-lider="${l.id}" title="Remover líder">✕</button>`}</div>`).join('')}
        ${extra && !fechado ? `<div class="dep-lider"><input class="in-lider" data-foco="novo-${d.id}" data-dep="${d.id}" placeholder="Nome do líder" autocapitalize="words" aria-label="Novo líder de ${h(d.nome)}"></div>` : ''}
        ${!extra && !fechado ? `<button class="btn btn-peq" data-acao="lider-mais" data-dep="${d.id}">＋ Adicionar líder</button>` : ''}
      </div>`;
    }).join('')}
    ${ui.editarDeps ? `<button class="btn" data-acao="dep-adicionar" data-tipo="${tipo}">＋ Novo departamento ${tipo === 'geral' ? 'geral' : 'local'}</button>` : ''}`;
  };
  return `
  <div style="display:flex;justify-content:space-between;align-items:center;gap:.5rem;flex-wrap:wrap">
    <h2 class="titulo" style="margin:0">Departamentos</h2>
    <button class="btn ${ui.editarDeps ? 'btn-primario' : ''}" data-acao="dep-editar">${ui.editarDeps ? '✓ Concluir edição' : '✎ Editar departamentos'}</button>
  </div>
  <p class="dica">Só o nome do líder (sem esposa, vice, secretário ou tesoureiro). Use “Adicionar líder” quando houver mais de um.</p>
  <div class="colunas">
    <div>${bloco('geral', 'Departamentos gerais')}</div>
    <div>${bloco('local', 'Departamentos locais do Templo Central')}</div>
  </div>`;
}

function salvarLider(input) {
  if (anoFechado()) return;
  const nome = limparNome(input.value);
  const id = input.dataset.lider, depId = input.dataset.dep;
  if (id) {
    const l = porId(store.db.lideres, id);
    if (!l || l.nome === nome) return;
    if (!nome) store.acao({ tipo: 'delete', tabela: 'lideres', id });
    else store.acao({ tipo: 'update', tabela: 'lideres', id, patch: { nome } });
  } else if (nome) {
    const ordem = Math.max(0, ...lideresDe(store.db, store.anoId, depId).map(l => l.ordem || 0)) + 1;
    ui.novosLideres.delete(depId);
    store.acao({ tipo: 'upsert', tabela: 'lideres', linha: { id: uuid(), ano_id: store.anoId, departamento_id: depId, nome, ordem } });
  }
}
conteudo.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.in-lider')) { e.preventDefault(); e.target.blur(); } });

function salvarCampo(t) {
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
  limpar: t => acaoLimpar(t.dataset.cong),
  permanece: t => {
    const al = alocacao(store.db, store.anoId, t.dataset.cong);
    if (al) store.acao({ tipo: 'update', tabela: 'alocacoes', id: al.id, patch: { situacao: 'permanece' } });
  },
  alocar: async t => {
    const p = porId(store.db.pessoas, t.dataset.pessoa);
    const congs = congregacoesAtivas(store.db);
    const r = await dialogo({ titulo: `Colocar ${p.nome} em…`, ok: null,
      corpo: `<input type="search" id="busca-cong" placeholder="Buscar congregação"><div class="lista-escolha">${congs.map(c => {
        const al = alocacao(store.db, store.anoId, c.id);
        const atual = al?.pessoa_id ? porId(store.db.pessoas, al.pessoa_id)?.nome : null;
        return `<button type="button" data-escolha="${c.id}" data-busca="${h(normalizar(c.nome + ' ' + (atual || '')))}"><b>${h(c.nome)}</b><small class="dica">${atual ? h(atual) : 'vazia'}</small></button>`;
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
  'editar-pessoa': async t => {
    const p = porId(store.db.pessoas, t.dataset.pessoa);
    const alocado = alocacaoDaPessoa(store.db, store.anoId, p.id);
    const r = await dialogo({ titulo: 'Cadastro do obreiro', corpo: `
      <label>Nome <input name="nome" value="${h(p.nome)}" required></label>
      <label>Observação <input name="obs" value="${h(p.observacao || '')}"></label>
      ${alocado ? '' : '<label style="display:flex;gap:.4rem;align-items:center;color:var(--tinta)"><input type="checkbox" name="retirar" style="width:auto;min-height:0"> Retirar da lista (não aparece mais no stand-by)</label>'}` });
    if (!r) return;
    const patch = {};
    if (limparNome(r.nome) !== p.nome) patch.nome = limparNome(r.nome);
    if ((r.obs || null) !== (p.observacao || null)) patch.observacao = r.obs || null;
    if (r.retirar) patch.ativo = false;
    if (Object.keys(patch).length) store.acao({ tipo: 'update', tabela: 'pessoas', id: p.id, patch });
  },
  reativar: t => store.acao({ tipo: 'update', tabela: 'pessoas', id: t.dataset.pessoa, patch: { ativo: true } }),
  'lider-mais': t => { ui.novosLideres.add(t.dataset.dep); render(); $(`[data-foco="novo-${t.dataset.dep}"]`)?.focus(); },
  'lider-remover': t => store.acao({ tipo: 'delete', tabela: 'lideres', id: t.dataset.lider }),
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
  'dep-adicionar': async t => {
    const r = await dialogo({ titulo: 'Novo departamento', corpo: '<label>Nome <input name="nome" required></label>' });
    if (!r || !limparNome(r.nome)) return;
    const ordem = Math.max(0, ...departamentosAtivos(store.db, t.dataset.tipo).map(d => d.ordem || 0)) + 1;
    store.acao({ tipo: 'upsert', tabela: 'departamentos', linha: { id: uuid(), nome: limparNome(r.nome), tipo: t.dataset.tipo, ordem, ativo: true, pendente: false } });
  },
  'cong-mover': t => reordenar(congregacoesAtivas(store.db), 'congregacoes', t.dataset.id, Number(t.dataset.d)),
  'cong-remover': async t => {
    const c = porId(store.db.congregacoes, t.dataset.id);
    if (await confirmar('Remover congregação', `Remover “${c.nome}” da lista? O dirigente atual vai para o stand-by. Anos fechados mantêm o histórico.`, 'Remover', true)) {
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
  'imprimir-final': () => imprimirFinal(),
  'imprimir-branco': () => imprimirBranco($('#mostrar-atual')?.checked),
  'imprimir-historico': t => {
    const a = porId(store.db.anos, Number(t.dataset.id));
    imprimir(montarDocumento(store.db, a.id, { lista: a.snapshot }));
  },
  'fechar-ano': async () => {
    const ano = store.ano;
    const r = resumo(store.db, ano.id);
    if (!await confirmar(`Fechar o ano ${ano.ano}`, `A lista final será guardada no histórico${r.vazias.length ? ` (atenção: ${r.vazias.length} congregação(ões) vazia(s))` : ''}. Depois disso, o ano fica só para consulta (pode ser reaberto).`, 'Fechar ano')) return;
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
  },
  'importar-backup': () => $('#arquivo-backup').click(),
  'remover-logo': () => store.acao({ tipo: 'update', tabela: 'configuracoes', patch: { logo: null } }),
  'trocar-senha': async () => {
    const r = await dialogo({ titulo: 'Trocar senha', corpo: '<label>Nova senha (mínimo 8 caracteres) <input type="password" name="senha" minlength="8" required autocomplete="new-password"></label>' });
    if (r) { await backend.trocarSenha(r.senha); toast('Senha alterada.'); }
  },
  sair: async () => {
    if (store.fila.length && !await confirmar('Sair', `Há ${store.fila.length} alteração(ões) ainda não enviadas. Se sair agora, elas serão perdidas.`, 'Sair mesmo assim', true)) return;
    await backend.sair(); store.limparAparelho(); location.reload();
  },
};

// ======================================================== MAIS
function telaMais() {
  const db = store.db, ano = store.ano, cfg = db.configuracoes || {};
  if (!db.anos.length) return telaConfiguracaoInicial();
  const fechados = anosOrdenados(db).filter(a => a.status === 'fechado' && a.snapshot);
  const proximo = Math.max(...db.anos.map(a => a.ano)) + 1;
  const congs = congregacoesAtivas(db);
  const inativas = db.congregacoes.filter(c => c.ativa === false);
  const areas = [...new Set(db.congregacoes.map(c => c.area).filter(Boolean))];
  return `
  <h2 class="titulo">Mais</h2>
  <div class="colunas">
  <div>
    <div class="cartao"><h3 class="subtitulo" style="margin-top:0">🖨️ Imprimir / PDF</h3>
      <div class="grupo-btn">
        <button class="btn btn-primario" data-acao="imprimir-final">Documento final (púlpito)</button>
        <button class="btn" data-acao="imprimir-branco">Folha em branco (reunião)</button>
      </div>
      <label style="display:flex;gap:.4rem;align-items:center;color:var(--tinta)"><input type="checkbox" id="mostrar-atual" checked style="width:auto;min-height:0"> Na folha em branco, mostrar o dirigente atual em letra pequena</label>
      <p class="dica">Para gerar PDF, na janela de impressão escolha “Salvar como PDF”. No celular: Compartilhar → Imprimir → pinçar a prévia para abrir o PDF.</p>
    </div>

    <div class="cartao"><h3 class="subtitulo" style="margin-top:0">📅 Ano ${ano.ano} · ${ano.status === 'aberto' ? 'aberto' : 'fechado'}</h3>
      <label>Data do culto administrativo
        <div class="cong-linha"><input type="date" id="data-culto" value="${h(ano.data_culto || '')}" ${anoFechado() ? 'disabled' : ''}>
        ${anoFechado() ? '' : '<button class="btn" data-acao="salvar-data">Salvar</button>'}</div></label>
      <div class="grupo-btn">
        ${ano.status === 'aberto' ? '<button class="btn" data-acao="fechar-ano">Fechar este ano (guardar lista final)</button>' : '<button class="btn" data-acao="reabrir-ano">Reabrir este ano</button>'}
      </div>
      <form id="form-novo-ano" style="margin-top:.8rem;border-top:1px solid var(--linha);padding-top:.6rem">
        <b>Começar novo ano</b>
        <p class="dica" style="margin:.2rem 0">Parte da lista final do ano anterior. Feche o ano atual antes.</p>
        <div class="cong-linha"><input name="ano" type="number" value="${proximo}" min="2000" max="2100" style="max-width:110px" aria-label="Ano">
          <input name="data" type="date" value="${proximo}-01-02" aria-label="Data do culto">
          <button class="btn">Abrir</button></div>
      </form>
      ${fechados.length ? `<h3 class="subtitulo">Histórico por ano</h3><ul class="lista-nomes">${fechados.map(a => `<li><span><b>${a.ano}</b> <small class="dica">fechado em ${dataHora(a.fechado_em)}</small></span>
        <button class="btn btn-peq" data-acao="imprimir-historico" data-id="${a.id}">Ver / imprimir</button></li>`).join('')}</ul>` : ''}
    </div>

    <form class="cartao" id="form-config"><h3 class="subtitulo" style="margin-top:0">⛪ Timbrado e assinatura</h3>
      <label>Nome oficial da igreja <input name="nome_igreja" value="${h(cfg.nome_igreja)}"></label>
      <label>Subtítulo (opcional) <input name="subtitulo" value="${h(cfg.subtitulo)}"></label>
      <label>Cidade <input name="cidade" value="${h(cfg.cidade)}"></label>
      <label>Título do documento <input name="titulo_documento" value="${h(cfg.titulo_documento)}"></label>
      <label>Pastor presidente (assinatura) <input name="pastor_presidente" value="${h(cfg.pastor_presidente)}"></label>
      <label>Cargo na assinatura <input name="cargo_assinatura" value="${h(cfg.cargo_assinatura)}"></label>
      <label>Logo (PNG ou JPG) <input type="file" name="logo" accept="image/*"></label>
      ${cfg.logo ? `<div style="display:flex;align-items:center;gap:.6rem;margin-top:.4rem"><img src="${h(cfg.logo)}" alt="Logo atual" style="height:60px"><button type="button" class="btn btn-peq" data-acao="remover-logo">Remover logo</button></div>` : ''}
      <button class="btn btn-primario" style="margin-top:.8rem">Salvar</button>
    </form>
  </div>
  <div>
    <div class="cartao"><h3 class="subtitulo" style="margin-top:0">📋 Cadastro de congregações (${congs.length})</h3>
      <p class="dica">Área é opcional: se preenchida, o documento sai agrupado por área; se vazia, sai em lista única nesta ordem.</p>
      <datalist id="areas">${areas.map(a => `<option value="${h(a)}">`).join('')}</datalist>
      <table class="tabela"><tbody>${congs.map((c, i) => `<tr>
        <td style="width:1.8rem;color:var(--suave)">${i + 1}.</td>
        <td><input data-campo="cong-nome" data-id="${c.id}" value="${h(c.nome)}" aria-label="Nome"><input data-campo="cong-area" data-id="${c.id}" value="${h(c.area || '')}" list="areas" placeholder="Área (opcional)" style="margin-top:.25rem;min-height:36px;font-size:.88rem" aria-label="Área"></td>
        <td style="white-space:nowrap"><button class="btn btn-icone btn-peq" data-acao="cong-mover" data-id="${c.id}" data-d="-1" ${i === 0 ? 'disabled' : ''}>↑</button><button class="btn btn-icone btn-peq" data-acao="cong-mover" data-id="${c.id}" data-d="1" ${i === congs.length - 1 ? 'disabled' : ''}>↓</button><button class="btn btn-icone btn-peq btn-perigo" data-acao="cong-remover" data-id="${c.id}" title="Remover">🗑</button></td>
      </tr>`).join('')}</tbody></table>
      <button class="btn" data-acao="cong-adicionar" style="margin-top:.6rem">＋ Nova congregação</button>
      ${inativas.length ? `<details style="margin-top:.6rem"><summary>Removidas (${inativas.length})</summary><ul class="lista-nomes">${inativas.map(c => `<li>${h(c.nome)}<button class="btn btn-peq" data-acao="cong-reativar" data-id="${c.id}">Restaurar</button></li>`).join('')}</ul></details>` : ''}
    </div>

    <form class="cartao" id="form-importar"><h3 class="subtitulo" style="margin-top:0">⬆️ Importar lista de congregações</h3>
      <p class="dica">Uma linha por congregação: <code>Congregação ; Dirigente ; Área</code> (área opcional). Também aceita colar do Excel.
      Congregações novas são criadas; as existentes recebem o dirigente informado neste ano.</p>
      <textarea name="texto" placeholder="Congregação Bela Vista; João da Silva; Área 1"></textarea>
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

    <div class="cartao"><h3 class="subtitulo" style="margin-top:0">👤 Conta</h3>
      <p>Conectado como <b>${h(usuario?.email)}</b>${backend.nome === 'demonstração' ? ' (modo demonstração)' : ''}</p>
      <div class="grupo-btn"><button class="btn" data-acao="trocar-senha">Trocar senha</button><button class="btn btn-perigo" data-acao="sair">Sair</button></div>
    </div>
  </div>
  </div>`;
}

function telaConfiguracaoInicial() {
  const hoje = new Date();
  const proximo = hoje.getMonth() >= 6 ? hoje.getFullYear() + 1 : hoje.getFullYear();
  return `<h2 class="titulo">Configuração inicial</h2>
  <form class="cartao" id="form-inicial">
    <p>Cole a lista atual das congregações com os dirigentes. Uma linha por congregação, no formato
    <code>Congregação ; Dirigente ; Área</code> (área opcional). A ordem das linhas é a ordem de leitura.</p>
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
    toast(`Ano ${n} aberto, partindo da lista final do ano anterior.`);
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
    <td>${a.revertido || a.tabela === 'sistema' ? '' : `<button class="btn btn-peq" data-acao="desfazer" data-id="${a.id}">Desfazer</button>`}</td></tr>`).join('')}</tbody></table>`;
}

function telaBackups() {
  if (!ui.backups) return '';
  if (!ui.backups.length) return '<p class="vazio">Nenhum backup ainda.</p>';
  return `<table class="tabela"><tbody>${ui.backups.slice(0, 60).map(b => `<tr><td><small>${dataHora(b.criado_em)}</small></td><td><small>${h(b.motivo)}</small></td>
    <td><button class="btn btn-peq" data-acao="restaurar-backup" data-id="${b.id}" data-quando="${h(dataHora(b.criado_em))}">Restaurar</button></td></tr>`).join('')}</tbody></table>`;
}

let carregandoListas = false;
async function carregarListasMais() {
  if (carregandoListas || ui.backups || !navigator.onLine) return;
  carregandoListas = true;
  try { ui.backups = await backend.backups(); const el = $('#area-backups'); if (el) el.innerHTML = telaBackups(); }
  catch { /* sem conexão */ } finally { carregandoListas = false; }
}

// Texto legível de cada registro do histórico
function descrever(a) {
  const db = store.db;
  const x = a.depois || a.antes || {};
  const nomeP = id => id ? (porId(db.pessoas, id)?.nome || '(cadastro removido)') : 'vazia';
  const nomeC = id => porId(db.congregacoes, id)?.nome || 'congregação';
  const nomeD = id => porId(db.departamentos, id)?.nome || 'departamento';
  switch (a.tabela) {
    case 'alocacoes': {
      const ano = porId(db.anos, x.ano_id)?.ano || '';
      if (a.acao === 'alterou') {
        const partes = [];
        if (a.antes.pessoa_id !== a.depois.pessoa_id) partes.push(`${nomeP(a.antes.pessoa_id)} → ${nomeP(a.depois.pessoa_id)}`);
        if (a.antes.situacao !== a.depois.situacao) partes.push(`situação: ${SITUACOES[a.antes.situacao]} → ${SITUACOES[a.depois.situacao]}`);
        return `${nomeC(x.congregacao_id)} (${ano}): ${partes.join('; ')}`;
      }
      return `${nomeC(x.congregacao_id)} (${ano}): ${a.acao === 'incluiu' ? 'dirigente ' + nomeP(x.pessoa_id) : 'registro excluído'}`;
    }
    case 'pessoas':
      if (a.acao === 'incluiu') return `Novo cadastro: ${x.nome}`;
      if (a.acao === 'alterou' && a.antes.nome !== a.depois.nome) return `Nome corrigido: ${a.antes.nome} → ${a.depois.nome}`;
      if (a.acao === 'alterou' && a.antes.ativo !== a.depois.ativo) return `${x.nome}: ${a.depois.ativo ? 'voltou para a lista' : 'retirado da lista'}`;
      return `Cadastro de ${x.nome} ${a.acao}`;
    case 'lideres':
      if (a.acao === 'alterou') return `${nomeD(x.departamento_id)}: ${a.antes.nome} → ${a.depois.nome}`;
      return `${nomeD(x.departamento_id)}: ${a.acao === 'incluiu' ? 'líder ' + x.nome : 'removido ' + x.nome}`;
    case 'departamentos': return `Departamento ${x.nome}: ${a.acao}`;
    case 'congregacoes': return `Congregação ${x.nome}: ${a.acao}`;
    case 'anos': return `Ano ${x.ano}: ${a.acao === 'alterou' && a.antes.status !== a.depois.status ? (a.depois.status === 'fechado' ? 'fechado' : 'reaberto') : a.acao}`;
    case 'configuracoes': return 'Configurações do timbrado alteradas';
    case 'sistema': return a.acao;
    default: return `${a.tabela}: ${a.acao}`;
  }
}

window.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p' && store?.ano) { e.preventDefault(); imprimirFinal(); }
});

iniciar();
