// Monta o documento de leitura no púlpito e a folha em branco para a reunião.
import { imprimirNoApp } from './nativo.js';
import { listaFinal, dirigenteAnterior, nomeNoAno, sigla, congregacoesAtivas, anoAnterior, departamentosAtivos, lideresDe, nomeLider } from './logic.js';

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

function linha(numero, rotulo, valores, { branco = false } = {}) {
  const lista = (Array.isArray(valores) ? valores : [valores]).filter(Boolean);
  const valor = lista.length ? lista.map(v => `<span>${esc(v)}</span>`).join('') : '<span class="a-definir">—</span>';
  return `<div class="item${branco ? ' item-branco' : ''}">
    ${numero != null ? `<span class="item-num">${numero}.</span>` : ''}
    <span class="item-rotulo">${esc(rotulo)}</span>
    <span class="item-pontos"></span>
    ${branco ? '' : `<span class="item-valor">${valor}</span>`}
  </div>`;
}

// A ordem vem da lista oficial e deve sobreviver a filtros e mudanças de área.
function numerosCongregacoes(congregacoes) {
  const numeros = new Map();
  const usados = new Set();
  for (const c of congregacoes) {
    const numero = Number(c.ordem);
    if (Number.isInteger(numero) && numero > 0 && !usados.has(numero)) {
      numeros.set(c, numero);
      usados.add(numero);
    }
  }
  let proximo = 1;
  for (const c of congregacoes) {
    if (numeros.has(c)) continue;
    while (usados.has(proximo)) proximo++;
    numeros.set(c, proximo++);
  }
  return c => String(numeros.get(c)).padStart(2, '0');
}

function listaParaImprimir(db, anoId, lista) {
  const ano = db.anos.find(a => a.id === anoId);
  if (lista || ano?.snapshot) return lista || ano.snapshot;
  const atual = listaFinal(db, anoId);
  const anterior = anoAnterior(db, anoId);
  if (!anterior || ano?.status !== 'aberto') return atual;
  const congregacoes = congregacoesAtivas(db);
  const departamentos = departamentosAtivos(db);
  atual.congregacoes.forEach((c, indice) => {
    if (c.dirigente || c.situacao !== 'aguardando') return;
    const pessoa = dirigenteAnterior(db, anoId, congregacoes[indice].id);
    if (pessoa) c.dirigente = nomeNoAno(db, pessoa, anterior.id) + ' (' + anterior.ano + ')';
  });
  atual.departamentos.forEach((d, indice) => {
    if (d.lideres.length || d.pendente) return;
    d.lideres = lideresDe(db, anterior.id, departamentos[indice].id)
      .map(l => nomeLider(db, l)).filter(Boolean).map(nome => nome + ' (' + anterior.ano + ')');
  });
  return atual;
}

const CORES_AREAS = ['#126253', '#975b12', '#28538b', '#933d44', '#a24e27', '#634979'];

function blocoCongregacoes(lista, branco, cfg, word = false) {
  const grupos = new Map();
  const numero = numerosCongregacoes(lista.congregacoes);
  for (const c of lista.congregacoes) {
    const area = c.area || 'Sem área definida';
    if (!grupos.has(area)) grupos.set(area, []);
    grupos.get(area).push(c);
  }
  const folhas = [];
  const areas = [...grupos.keys()].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  for (const area of areas) {
    const grupo = grupos.get(area);
    for (let inicio = 0; inicio < grupo.length; inicio += 12) {
      folhas.push({ area, grupo, inicio, itens: grupo.slice(inicio, inicio + 12) });
    }
  }

  return folhas.map(({ area, grupo, inicio, itens }, pagina) => {
    const indice = Number(area.match(/\d+/)?.[0]) - 1;
    const cor = CORES_AREAS[indice] || '#28538b';
    const linhas = Math.ceil(itens.length / 2);
    const sede = esc(grupo[0].nome);
    const titulo = esc(cfg.titulo_documento || 'Culto Administrativo');
    const subtitulo = branco ? 'Folha de anotações' : 'Lista preenchida';
    const blocos = itens.map((c, i) => {
      const nome = c.dirigente || (c.situacao === 'vago' ? 'Vaga' : 'A definir');
      const destaque = inicio === 0 && i === 0;
      return `<div class="registro-area${destaque ? ' sede' : ''}">
        <div class="nome"><b class="numero-area">${numero(c)}</b> <h2>${esc(c.nome)}</h2>
          ${destaque ? '<em>SEDE</em>' : ''}</div>
        <div class="linha">Dirigente <span>${branco ? '' : esc(nome)}</span></div>
        ${!branco && c.vice_dirigente ? `<div class="linha">Vice <span>${esc(c.vice_dirigente)}</span></div>` : ''}
        <div class="linha">Contato <span></span></div>
        <div class="obs pauta-obs">Observações <span></span></div>
        ${linhas <= 5 ? '<div class="obs"><span></span></div>' : ''}
      </div>`;
    });
    const logo = cfg.logo || (word ? '' : LOGO_PADRAO);
    const cab = `<header>${logo ? `<img src="${esc(logo)}" alt="">` : ''}
      <div>${titulo} · ${esc(lista.ano)}<small>${subtitulo}</small></div></header>
      <div class="titulo-area"><h1>${esc(area)}</h1><div>Dirigentes das Congregações
      <small>${grupo.length} ${grupo.length === 1 ? 'congregação' : 'congregações'} · Sede em ${sede}</small></div></div>`;
    const fim = `<footer><strong>${esc(area)} / ${sede}</strong>
      <span>${esc(cfg.nome_igreja)}</span><span>${pagina + 1} de ${folhas.length}</span></footer>`;
    if (word) {
      // O Word interpreta tabelas no HTML exportado, mas ignora CSS Grid.
      const pares = blocos.slice(0, linhas).map((bloco, i) =>
        `<tr><td>${bloco}</td><td>${blocos[i + linhas] || ''}</td></tr>`).join('');
      return `<div class="area-word" style="color:${cor};${pagina ? 'page-break-before:always' : ''}">
        ${cab}<table style="width:100%;table-layout:fixed">${pares}</table>${fim}</div>`;
    }
    return `<section class="folha-area" style="--cor:${cor}">${cab}
      <div class="blocos" style="grid-template-rows:repeat(${linhas},1fr)">${blocos.join('')}</div>
      ${fim}</section>`;
  }).join('');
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

function blocoDepartamentos(titulo, deps, branco) {
  if (!deps.length) return '';
  const itens = deps.map(d => branco
    ? linha(null, d.nome, null, { branco: true })
    : linha(null, d.nome, d.lideres.length ? d.lideres : (d.pendente ? ['a definir'] : ['A definir']))).join('');
  return `<section class="secao"><h2>${esc(titulo)}</h2>${itens}</section>`;
}

export function montarDocumento(db, anoId, { modo = 'final', lista = null } = {}) {
  const cfg = db.configuracoes || {};
  lista = listaParaImprimir(db, anoId, lista);
  const branco = modo === 'branco';
  const diretoria = lista.departamentos.filter(d => d.tipo === 'diretoria');
  const administrativa = lista.departamentos.filter(d => d.tipo === 'administrativa');
  const gerais = lista.departamentos.filter(d => d.tipo === 'geral');
  const locais = lista.departamentos.filter(d => d.tipo === 'local');
  return `
  <article class="documento ${branco ? 'documento-branco' : 'documento-final'}">
    ${cabecalho(cfg, lista, branco ? 'Folha de anotações' : 'Lista preenchida')}
    ${blocoDepartamentos('Diretoria Geral', diretoria, branco)}
    ${blocoDepartamentos('Área Administrativa', administrativa, branco)}
    ${blocoCongregacoes(lista, branco, cfg)}
    ${blocoDepartamentos('Departamentos Gerais', gerais, branco)}
    ${blocoDepartamentos('Templo Central — Departamentos Locais', locais, branco)}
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
export const PARTES_PLANILHA = {
  dirigentes: 'Dirigentes das Congregações',
  departamentos: 'Diretoria e Departamentos',
  templo: 'Templo Central — Departamentos Locais',
};
const TITULO_PARTE = {
  dirigentes: 'DIRIGENTES DAS CONGREGAÇÕES E SUAS RESPECTIVAS ÁREAS',
  departamentos: 'DIRETORIA GERAL E DEPARTAMENTOS',
  templo: 'DEPARTAMENTOS LOCAIS DO TEMPLO CENTRAL',
};

export function montarPlanilhaWord(db, anoId, { parte = 'dirigentes', preenchida = false, logo = '', lista = null } = {}) {
  const cfg = db.configuracoes || {};
  lista = listaParaImprimir(db, anoId, lista);
  const valorDep = d => preenchida ? (d.lideres.map(esc).join('<br>') || 'A definir') : '';

  const dep = (d) => `<tr><td class="rot">${esc(d.nome)}</td><td class="vaga">${valorDep(d)}&nbsp;</td></tr>`;
  const secaoDep = (titulo, deps) => !deps.length ? '' : `
    <tr><td colspan="2" class="faixa">${esc(titulo)}</td></tr>
    ${deps.map(dep).join('')}`;
  const tabelaDep = (titulo, deps) => deps.length ? `<table class="tab">
    <colgroup><col style="width:44%"><col style="width:56%"></colgroup>
    <tr class="cab"><td>DEPARTAMENTO</td><td>${preenchida ? 'RESPONSÁVEL' : 'ANOTAÇÃO'}</td></tr>
    ${secaoDep(titulo, deps)}</table>` : '';

  const agora = new Date();
  const ano = lista.ano ?? '';
  const data = dataPorExtenso(lista.data_culto);
  const titulo = esc(TITULO_PARTE[parte] || '') + (ano ? ` – ${ano}` : '');
  const subtitulo = preenchida ? 'Lista preenchida' : 'Folha de anotações';

  let corpo = '';
  if (parte === 'dirigentes') {
    corpo = blocoCongregacoes(lista, !preenchida, { ...cfg, logo: logo || cfg.logo }, true);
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
  td.vaga { height: 32pt; }
  td.area { font-weight: bold; color: #000; padding: 4pt 6pt; font-size: 11pt; }
  td.faixa { background: #784301; color: #fff; font-weight: bold; text-transform: uppercase; letter-spacing: .04em; padding: 4pt 6pt; }
  span.ant { font-size: 7.5pt; color: #666; }
  .timbre { width: 100%; border-collapse: collapse; }
  .timbre td { border: none; padding: 0; }
  .titulo { text-align: center; font-weight: bold; font-size: 14pt; margin: 10pt 0 2pt; }
  .sub { text-align: center; font-size: 11pt; margin: 0 0 8pt; color: #333; }
  .rodape { text-align: center; font-size: 7.5pt; color: #777; margin-top: 10pt; }
  .area-word { font: 11pt Arial; }
  .area-word img { width: 42mm; }
  .area-word small, .area-word footer span { display: block; }
  .area-word .titulo-area { font: bold 14pt Georgia; margin-bottom: 4mm; }
  .area-word h1, .area-word h2 { display: inline; font: bold 13pt Georgia; margin: 0; }
  .area-word td { width: 50%; padding: 2mm 3mm; vertical-align: top; }
  .area-word .linha, .area-word .obs { color: #333; font: 9pt/18pt Arial; border-bottom: 1px solid #a2afb1; }
  .area-word .linha span { font-size: 11pt; }
  .area-word footer { font-size: 8pt; }
</style></head>
<body><div class="WordSection1">
${parte === 'dirigentes' ? '' : `<table class="timbre"><tr>
  <td style="width:30%">${logo ? `<img src="${esc(logo)}" width="90" alt="${esc(cfg.nome_igreja || '')}">` : ''}</td>
  <td style="text-align:right;font-weight:bold;color:#784301;font-size:12pt">${esc(cfg.nome_igreja || '')}${cfg.subtitulo ? `<br><span style="font-weight:normal;font-style:italic;font-size:10pt">${esc(cfg.subtitulo)}</span>` : ''}</td>
</tr></table>
<table style="width:100%;border-collapse:collapse;margin-top:4pt"><tr><td style="height:5pt;background:#a66c14;border:none">&nbsp;</td></tr></table>
<p class="titulo">${titulo}</p>
<p class="sub">${esc(data)}${data ? ' · ' : ''}${esc(subtitulo)}</p>`}
${corpo}
${parte === 'dirigentes' ? '' : `<p class="rodape">${esc(subtitulo)} — uso interno · gerada em ${agora.toLocaleDateString('pt-BR')} às ${agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</p>`}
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
