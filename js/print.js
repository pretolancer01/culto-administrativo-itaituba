// Monta o documento de leitura no púlpito e a folha em branco para a reunião.
import { imprimirNoApp } from './nativo.js';
import { listaFinal, dirigenteAnterior, nomeComCargo, nomeNoAno, sigla, congregacoesAtivas, anoAnterior, departamentosAtivos, lideresDe, nomeLider } from './logic.js';

const LOGO_PADRAO = 'img/logo.png';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function dataPorExtenso(iso) {
  if (!iso) return '';
  const [a, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  const meses = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto',
    'setembro', 'outubro', 'novembro', 'dezembro'];
  return `${d === 1 ? '1º' : d} de ${meses[m - 1]} de ${a}`;
}

function cabecalho(cfg, lista, subtitulo) {
  return `
  <header class="timbre">
    <img class="timbre-logo" src="${esc(cfg.logo || LOGO_PADRAO)}" alt="${esc(cfg.nome_igreja)}">
    <div class="timbre-texto">
      ${cfg.subtitulo ? `<div class="timbre-sub">${esc(cfg.subtitulo)}</div>` : ''}
    </div>
  </header>
  <div class="timbre-faixa"></div>
  <div class="doc-titulo">
    <h1>${esc(cfg.titulo_documento || 'Culto Administrativo')}</h1>
    <p>${esc(dataPorExtenso(lista.data_culto))}${subtitulo ? ` · ${esc(subtitulo)}` : ''}</p>
  </div>`;
}

function rodape(rascunho) {
  const agora = new Date();
  const txt = `${rascunho ? 'Folha de anotações — uso interno · ' : ''}Documento gerado em ${agora.toLocaleDateString('pt-BR')} às ${agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  return `<footer class="doc-rodape">${esc(txt)}</footer>`;
}

function linha(numero, rotulo, valores, { branco = false, dica = '' } = {}) {
  const lista = (Array.isArray(valores) ? valores : [valores]).filter(Boolean);
  const valor = lista.length ? lista.map(v => `<span>${esc(v)}</span>`).join('') : '<span class="a-definir">—</span>';
  return `<div class="item${branco ? ' item-branco' : ''}">
    ${numero != null ? `<span class="item-num">${numero}.</span>` : ''}
    <span class="item-rotulo">${esc(rotulo)}</span>
    <span class="item-pontos">${branco && dica ? `<small>atual: ${esc(dica)}</small>` : ''}</span>
    ${branco ? '' : `<span class="item-valor">${valor}</span>`}
  </div>`;
}

function blocoCongregacoes(lista, branco, mostrarAtual, atuais) {
  const congs = lista.congregacoes;
  const temArea = congs.some(c => c.area);
  let n = 0;
  const item = c => linha(++n, c.nome, c.dirigente, { branco, dica: mostrarAtual ? (atuais?.get(c.nome) ?? c.dirigente) : '' });
  let html = `<section class="secao"><h2>Dirigentes das Congregações</h2>`;
  if (temArea) {
    const grupos = new Map();
    for (const c of congs) { const k = c.area || 'Sem área definida'; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(c); }
    const chaves = [...grupos.keys()].sort((a, b) =>
      (a === 'Sem área definida') - (b === 'Sem área definida') || a.localeCompare(b, 'pt-BR', { numeric: true }));
    for (const k of chaves) html += `<div class="grupo"><h3>${esc(k)}</h3>${grupos.get(k).map(item).join('')}</div>`;
  } else html += congs.map(item).join('');
  return html + '</section>';
}

// Promoções do ano: "Dc. Fulano — Diácono → Presbítero"
function blocoPromocoes(promocoes) {
  if (!promocoes?.length) return '';
  const itens = promocoes.map(x => `<div class="item item-promo">
    <span class="item-rotulo">${esc([sigla(x.cargo_anterior), x.nome].filter(Boolean).join(' '))}</span>
    <span class="item-pontos"></span>
    <span class="item-valor"><span>${esc(x.cargo_anterior || 'Irmão')} → ${esc(x.cargo_novo)}</span></span></div>`).join('');
  return `<section class="secao"><h2>Promoções</h2>${itens}</section>`;
}

function blocoDepartamentos(titulo, deps, branco, mostrarAtual, atuais) {
  if (!deps.length) return '';
  const itens = deps.map(d => branco
    ? linha(null, d.nome, null, { branco: true, dica: mostrarAtual ? (atuais?.get(d.nome) ?? d.lideres).join(' e ') : '' })
    : linha(null, d.nome, d.lideres.length ? d.lideres : (d.pendente ? ['a definir'] : []))).join('');
  return `<section class="secao"><h2>${esc(titulo)}</h2>${itens}</section>`;
}

export function montarDocumento(db, anoId, { modo = 'final', mostrarAtual = true, lista = null } = {}) {
  const cfg = db.configuracoes || {};
  lista = lista || listaFinal(db, anoId);
  const branco = modo === 'branco';
  const diretoria = lista.departamentos.filter(d => d.tipo === 'diretoria');
  const administrativa = lista.departamentos.filter(d => d.tipo === 'administrativa');
  const gerais = lista.departamentos.filter(d => d.tipo === 'geral');
  const locais = lista.departamentos.filter(d => d.tipo === 'local');
  // na folha em branco, "atual" é quem estava no ano anterior
  let congAtuais = null, depAtuais = null;
  if (branco && anoId != null) {
    const prev = anoAnterior(db, anoId);
    congAtuais = new Map(congregacoesAtivas(db).map(c => { const d = dirigenteAnterior(db, anoId, c.id); return [c.nome, (prev ? nomeNoAno(db, d, prev.id) : nomeComCargo(d)) || '']; }));
    if (prev) depAtuais = new Map(departamentosAtivos(db).map(d => [d.nome, lideresDe(db, prev.id, d.id).map(l => nomeLider(db, l))]));
  }
  return `
  <article class="documento ${branco ? 'documento-branco' : 'documento-final'}">
    ${cabecalho(cfg, lista, branco ? 'Folha de anotações' : '')}
    ${blocoDepartamentos('Diretoria Geral', diretoria, branco, mostrarAtual, depAtuais)}
    ${blocoDepartamentos('Área Administrativa', administrativa, branco, mostrarAtual, depAtuais)}
    ${blocoCongregacoes(lista, branco, mostrarAtual, congAtuais)}
    ${blocoDepartamentos('Departamentos Gerais', gerais, branco, mostrarAtual, depAtuais)}
    ${blocoDepartamentos('Templo Central — Departamentos Locais', locais, branco, mostrarAtual, depAtuais)}
    ${branco ? '' : blocoPromocoes(lista.promocoes)}
    ${branco ? '' : `
    <div class="assinatura">
      <div class="assinatura-linha"></div>
      <div class="assinatura-nome">${esc(cfg.pastor_presidente)}</div>
      <div class="assinatura-cargo">${esc(cfg.cargo_assinatura)}</div>
    </div>`}
    ${rodape(branco)}
  </article>`;
}

export function imprimir(html) {
  const alvo = document.getElementById('impressao');
  alvo.innerHTML = html;
  document.body.classList.add('imprimindo');
  const fim = () => { document.body.classList.remove('imprimindo'); window.removeEventListener('afterprint', fim); };
  window.addEventListener('afterprint', fim);
  // espera a logo carregar antes de abrir a janela de impressão
  const imgs = [...alvo.querySelectorAll('img')].map(i => i.complete ? null : new Promise(r => { i.onload = i.onerror = r; }));
  Promise.all(imgs).then(() => setTimeout(() => {
    // No app Android a impressão é do próprio Android (não há afterprint): libera ao tocar de novo na tela
    if (imprimirNoApp('Culto Administrativo')) window.addEventListener('pointerdown', fim, { once: true });
    else window.print();
  }, 50));
}
