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

// Planilha para baixar (arquivo .doc, abre no Word/LibreOffice): a folha em branco da reunião,
// no mesmo timbrado, com a ordem dos documentos oficiais (áreas numeradas, Diretoria, departamentos).
// Usa tabelas e estilos embutidos para o Word respeitar o layout. Sem telefones nem endereços.
export const PARTES_PLANILHA = {
  dirigentes: 'Dirigentes das Congregações',
  departamentos: 'Departamentos',
  templo: 'Templo Central — Departamentos Locais',
};

export function montarPlanilhaWord(db, anoId, { parte = 'dirigentes', mostrarAtual = true, logo = '' } = {}) {
  const cfg = db.configuracoes || {};
  const lista = listaFinal(db, anoId);
  const prev = anoId != null ? anoAnterior(db, anoId) : null;
  const congAtuais = new Map(congregacoesAtivas(db).map(c => {
    const d = dirigenteAnterior(db, anoId, c.id);
    return [c.nome, (prev ? nomeNoAno(db, d, prev.id) : nomeComCargo(d)) || ''];
  }));
  const depAtuais = prev ? new Map(departamentosAtivos(db).map(d => [d.nome, lideresDe(db, prev.id, d.id).map(l => nomeLider(db, l))])) : new Map();
  const atual = t => mostrarAtual && t ? `<br><span style="font-size:8pt;color:#777">atual: ${esc(t)}</span>` : '';

  // uma linha em branco para escrever (a borda de baixo da célula é a linha)
  const linhaDep = (nome, ant) => `<tr><td class="num">&nbsp;</td><td class="rot">${esc(nome)}</td><td class="vaga">${atual(ant)}&nbsp;</td></tr>`;
  const secaoDep = (titulo, deps) => !deps.length ? '' : `
    <tr><td colspan="3" class="sec">${esc(titulo)}</td></tr>
    ${deps.map(d => linhaDep(d.nome, (depAtuais.get(d.nome) || []).join(' e '))).join('')}`;

  // congregações agrupadas por área, numeradas em sequência (01, 02, …) como no documento oficial
  let n = 0, corpoCongs = '';
  const congs = lista.congregacoes;
  const grupos = new Map();
  for (const c of congs) { const k = c.area || 'Sem área definida'; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(c); }
  const chaves = [...grupos.keys()].sort((a, b) =>
    (a === 'Sem área definida') - (b === 'Sem área definida') || a.localeCompare(b, 'pt-BR', { numeric: true }));
  for (const k of chaves) {
    corpoCongs += `<tr><td colspan="3" class="area">${esc(k.toUpperCase())}</td></tr>`;
    for (const c of grupos.get(k)) {
      n++;
      corpoCongs += `<tr><td class="num">${String(n).padStart(2, '0')}</td><td class="rot">${esc(c.nome)}</td>
        <td class="vaga">${atual(congAtuais.get(c.nome))}&nbsp;</td></tr>`;
    }
  }

  const tabela = (miolo, colunas) => miolo ? `<table class="tab">${colunas}${miolo}</table>` : '';
  const cols = `<col style="width:9%"><col style="width:41%"><col style="width:50%">`;
  const agora = new Date();
  const titulo = esc(cfg.titulo_documento || 'Culto Administrativo');

  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>${titulo} — folha em branco</title>
<style>
  @page WordSection1 { size: 21cm 29.7cm; margin: 1.6cm 1.6cm 1.6cm 1.6cm; }
  div.WordSection1 { page: WordSection1; }
  body { font-family: Georgia, "Times New Roman", serif; color: #111; font-size: 12pt; }
  table.tab { width: 100%; border-collapse: collapse; }
  table.tab td { padding: 3pt 4pt 1pt; border-bottom: 1px solid #777; vertical-align: bottom; }
  td.num { text-align: right; color: #555; width: 9%; }
  td.rot { font-weight: bold; }
  td.vaga { height: 22pt; color: #111; }
  td.sec { background: #784301; color: #ffffff; font-weight: bold; text-transform: uppercase; letter-spacing: .06em; padding: 4pt 8pt; border: none; }
  td.area { background: #f3e6cc; color: #784301; font-weight: bold; text-transform: uppercase; padding: 4pt 8pt; border: none; }
  h1 { font-size: 22pt; color: #784301; text-align: center; letter-spacing: .08em; text-transform: uppercase; margin: 10pt 0 2pt; }
  .sub { text-align: center; font-size: 13pt; color: #5a3a10; margin: 0; }
  .rodape { text-align: center; font-family: Arial, sans-serif; font-size: 8pt; color: #888; margin-top: 14pt; }
</style></head>
<body><div class="WordSection1">
<table style="width:100%"><tr>
  <td style="border:none;width:30%">${logo ? `<img src="${esc(logo)}" width="80" alt="${esc(cfg.nome_igreja || '')}">` : ''}</td>
  <td style="border:none;text-align:right;font-style:italic;color:#784301;font-size:11pt">${esc(cfg.subtitulo || '')}</td>
</tr></table>
<table style="width:100%;border-collapse:collapse"><tr><td style="height:6pt;background:#a66c14;border:none">&nbsp;</td></tr></table>
<h1>${titulo}</h1>
<p class="sub">${esc(dataPorExtenso(lista.data_culto))} · ${esc(PARTES_PLANILHA[parte] || 'Folha de anotações')}</p>
${parte === 'dirigentes' ? tabela(`<tr><td colspan="3" class="sec">Dirigentes das Congregações</td></tr>${corpoCongs}`, cols) : ''}
${parte === 'departamentos' ? tabela(secaoDep('Diretoria Geral', lista.departamentos.filter(d => d.tipo === 'diretoria')), cols) : ''}
${parte === 'departamentos' ? tabela(secaoDep('Área Administrativa', lista.departamentos.filter(d => d.tipo === 'administrativa')), cols) : ''}
${parte === 'departamentos' ? tabela(secaoDep('Departamentos Gerais', lista.departamentos.filter(d => d.tipo === 'geral')), cols) : ''}
${parte === 'templo' ? tabela(secaoDep('Templo Central — Departamentos Locais', lista.departamentos.filter(d => d.tipo === 'local')), cols) : ''}
<p class="rodape">Folha de anotações — uso interno · gerada em ${agora.toLocaleDateString('pt-BR')} às ${agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</p>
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
