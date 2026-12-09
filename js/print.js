// Monta o documento de leitura no púlpito e a folha em branco para a reunião.
import { listaFinal } from './logic.js';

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
    ${cfg.logo ? `<img class="timbre-logo" src="${esc(cfg.logo)}" alt="">` : ''}
    <div class="timbre-texto">
      <div class="timbre-igreja">${esc(cfg.nome_igreja)}</div>
      ${cfg.subtitulo ? `<div class="timbre-sub">${esc(cfg.subtitulo)}</div>` : ''}
      <div class="timbre-cidade">${esc(cfg.cidade)}</div>
    </div>
  </header>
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

function blocoCongregacoes(lista, branco, mostrarAtual) {
  const congs = lista.congregacoes;
  const temArea = congs.some(c => c.area);
  let n = 0;
  const item = c => linha(++n, c.nome, c.dirigente, { branco, dica: mostrarAtual ? c.dirigente : '' });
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

function blocoDepartamentos(titulo, deps, branco, mostrarAtual) {
  if (!deps.length) return '';
  const itens = deps.map(d => branco
    ? linha(null, d.nome, null, { branco: true, dica: mostrarAtual ? d.lideres.join(' e ') : '' })
    : linha(null, d.nome, d.lideres.length ? d.lideres : (d.pendente ? ['a definir'] : []))).join('');
  return `<section class="secao"><h2>${esc(titulo)}</h2>${itens}</section>`;
}

export function montarDocumento(db, anoId, { modo = 'final', mostrarAtual = true, lista = null } = {}) {
  const cfg = db.configuracoes || {};
  lista = lista || listaFinal(db, anoId);
  const branco = modo === 'branco';
  const gerais = lista.departamentos.filter(d => d.tipo === 'geral');
  const locais = lista.departamentos.filter(d => d.tipo === 'local');
  return `
  <article class="documento ${branco ? 'documento-branco' : 'documento-final'}">
    ${cabecalho(cfg, lista, branco ? 'Folha de anotações' : '')}
    ${blocoCongregacoes(lista, branco, mostrarAtual)}
    ${blocoDepartamentos('Departamentos Gerais', gerais, branco, mostrarAtual)}
    ${blocoDepartamentos('Departamentos Locais do Templo Central', locais, branco, mostrarAtual)}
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
  Promise.all(imgs).then(() => setTimeout(() => window.print(), 50));
}
