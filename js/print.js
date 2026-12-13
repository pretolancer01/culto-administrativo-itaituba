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

// Planilha para baixar (arquivo .doc, abre no Word/LibreOffice) e para imprimir em PDF.
// Segue o layout dos documentos oficiais: Arial, grade preta, cada área com a sua cor
// (Área 01 verde, 02 amarela, 03 azul, 04 vermelha, 05 laranja, 06 roxa), sede da área
// em destaque. Com `preenchida`, a coluna do dirigente traz quem está em vigor (lista atual).
// Sem telefones nem endereços.
export const PARTES_PLANILHA = {
  dirigentes: 'Dirigentes das Congregações',
  departamentos: 'Diretoria e Departamentos',
  templo: 'Templo Central — Departamentos Locais',
};
const COR_AREA = { 'Área 01': '92D050', 'Área 02': 'FFFF00', 'Área 03': '00B0F0', 'Área 04': 'EE0000', 'Área 05': 'F79646', 'Área 06': '8064A2' };
const TITULO_PARTE = {
  dirigentes: 'DIRIGENTES DAS CONGREGAÇÕES E SUAS RESPECTIVAS ÁREAS',
  departamentos: 'DIRETORIA GERAL E DEPARTAMENTOS',
  templo: 'DEPARTAMENTOS LOCAIS DO TEMPLO CENTRAL',
};

export function montarPlanilhaWord(db, anoId, { parte = 'dirigentes', mostrarAtual = true, preenchida = false, logo = '', lista = null } = {}) {
  const cfg = db.configuracoes || {};
  lista = lista || listaFinal(db, anoId);
  const prev = anoId != null ? anoAnterior(db, anoId) : null;
  const congAtuais = new Map(congregacoesAtivas(db).map(c => {
    const d = dirigenteAnterior(db, anoId, c.id);
    return [c.nome, (prev ? nomeNoAno(db, d, prev.id) : nomeComCargo(d)) || ''];
  }));
  const depAtuais = prev ? new Map(departamentosAtivos(db).map(d => [d.nome, lideresDe(db, prev.id, d.id).map(l => nomeLider(db, l))])) : new Map();
  // folha em branco: o dirigente do ano anterior aparece em letra pequena (se marcado)
  const anterior = t => (!preenchida && mostrarAtual && t) ? `<br><span class="ant">atual: ${esc(t)}</span>` : '';
  const valorCongreg = c => preenchida ? esc(c.dirigente || '') : anterior(congAtuais.get(c.nome));
  const valorDep = d => preenchida ? (d.lideres || []).map(esc).join('<br>') : anterior((depAtuais.get(d.nome) || []).join(' e '));

  const dep = (d) => `<tr><td class="rot">${esc(d.nome)}</td><td class="vaga">${valorDep(d)}&nbsp;</td></tr>`;
  const secaoDep = (titulo, deps) => !deps.length ? '' : `
    <tr><td colspan="2" class="faixa">${esc(titulo)}</td></tr>
    ${deps.map(dep).join('')}`;
  const tabelaDep = (titulo, deps) => deps.length ? `<table class="tab">
    <colgroup><col style="width:44%"><col style="width:56%"></colgroup>
    <tr class="cab"><td>DEPARTAMENTO</td><td>${preenchida ? 'EM VIGOR' : 'ANOTAÇÃO'}</td></tr>
    ${secaoDep(titulo, deps)}</table>` : '';

  const agora = new Date();
  const ano = lista.ano ?? '';
  const data = dataPorExtenso(lista.data_culto);
  const titulo = esc(TITULO_PARTE[parte] || '') + (ano ? ` – ${ano}` : '');
  const subtitulo = preenchida ? 'Lista atual (em vigor)' : 'Folha de anotações';

  let corpo = '';
  if (parte === 'dirigentes') {
    // congregações por área: faixa colorida com a sede (primeira congregação da área)
    const grupos = new Map();
    for (const c of lista.congregacoes) { const k = c.area || 'Sem área definida'; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(c); }
    const chaves = [...grupos.keys()].sort((x, y) => (x === 'Sem área definida') - (y === 'Sem área definida') || x.localeCompare(y, 'pt-BR', { numeric: true }));
    let n = 0, linhas = '';
    for (const k of chaves) {
      const cor = COR_AREA[k] || 'D9D9D9';
      const sede = grupos.get(k)[0]?.nome || '';
      linhas += `<tr><td colspan="3" class="area" style="background:#${cor}">${esc(k.toUpperCase())}${sede ? ` &nbsp;·&nbsp; SEDE DA ÁREA: ${esc(sede)}` : ''}</td></tr>`;
      for (const c of grupos.get(k)) {
        n++;
        linhas += `<tr><td class="num">${String(n).padStart(2, '0')}</td><td class="rot">${esc(c.nome)}</td><td class="vaga">${valorCongreg(c)}&nbsp;</td></tr>`;
      }
    }
    corpo = `<table class="tab"><colgroup><col style="width:9%"><col style="width:41%"><col style="width:50%"></colgroup>
      <tr class="cab"><td>Nº</td><td>CONGREGAÇÃO</td><td>${preenchida ? 'DIRIGENTE' : 'DIRIGENTE (anotar)'}</td></tr>${linhas}</table>`;
  } else if (parte === 'departamentos') {
    corpo = tabelaDep('Diretoria Geral', lista.departamentos.filter(d => d.tipo === 'diretoria'))
      + tabelaDep('Área Administrativa', lista.departamentos.filter(d => d.tipo === 'administrativa'))
      + tabelaDep('Departamentos Gerais', lista.departamentos.filter(d => d.tipo === 'geral'));
  } else {
    corpo = tabelaDep('Templo Central — Departamentos Locais', lista.departamentos.filter(d => d.tipo === 'local'));
  }

  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>${titulo} — ${esc(subtitulo)}</title>
<style>
  @page WordSection1 { size: 21cm 29.7cm; margin: 1.5cm 1.5cm 1.5cm 1.5cm; }
  div.WordSection1 { page: WordSection1; }
  body { font-family: Arial, Helvetica, sans-serif; color: #000; font-size: 11pt; }
  table.tab { width: 100%; border-collapse: collapse; margin-bottom: 8pt; }
  table.tab td { border: 1px solid #000; padding: 3pt 5pt; vertical-align: middle; font-size: 11pt; }
  table.tab tr.cab td { background: #D9D9D9; font-weight: bold; font-size: 10pt; }
  td.num { text-align: center; width: 9%; }
  td.rot { font-weight: bold; }
  td.vaga { height: 20pt; }
  td.area { font-weight: bold; color: #000; padding: 4pt 6pt; font-size: 11pt; }
  td.faixa { background: #784301; color: #fff; font-weight: bold; text-transform: uppercase; letter-spacing: .04em; padding: 4pt 6pt; }
  span.ant { font-size: 7.5pt; color: #666; }
  .timbre { width: 100%; border-collapse: collapse; }
  .timbre td { border: none; padding: 0; }
  .titulo { text-align: center; font-weight: bold; font-size: 14pt; margin: 10pt 0 2pt; }
  .sub { text-align: center; font-size: 11pt; margin: 0 0 8pt; color: #333; }
  .rodape { text-align: center; font-size: 7.5pt; color: #777; margin-top: 10pt; }
</style></head>
<body><div class="WordSection1">
<table class="timbre"><tr>
  <td style="width:30%">${logo ? `<img src="${esc(logo)}" width="90" alt="${esc(cfg.nome_igreja || '')}">` : ''}</td>
  <td style="text-align:right;font-weight:bold;color:#784301;font-size:12pt">${esc(cfg.nome_igreja || '')}${cfg.subtitulo ? `<br><span style="font-weight:normal;font-style:italic;font-size:10pt">${esc(cfg.subtitulo)}</span>` : ''}</td>
</tr></table>
<table style="width:100%;border-collapse:collapse;margin-top:4pt"><tr><td style="height:5pt;background:#a66c14;border:none">&nbsp;</td></tr></table>
<p class="titulo">${titulo}</p>
<p class="sub">${esc(data)}${data ? ' · ' : ''}${esc(subtitulo)}</p>
${corpo}
<p class="rodape">${esc(subtitulo)} — uso interno · gerada em ${agora.toLocaleDateString('pt-BR')} às ${agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</p>
</div></body></html>`;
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
