// Monta o documento de leitura no púlpito e a folha em branco para a reunião.
import { imprimirNoApp } from './nativo.js';
import { normalizar, listaFinal, dirigenteAnterior, nomeNoAno, sigla, congregacoesAtivas, anoAnterior, departamentosAtivos, grupoDepartamento, lideresDe, nomeLider } from './logic.js';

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

function cargoOrganograma2027(ano, d) {
  return ano === 2027 && (['diretoria', 'administrativa'].includes(d.tipo) ||
    ['Departamento de Obras', 'Departamento Pessoal', 'Comissão de Conselho e Doutrina', 'Departamento de Patrimônio'].includes(d.nome));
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
    if (d.lideres.length || d.pendente || cargoOrganograma2027(ano.ano, d)) return;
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
    const blocos = itens.map((c, i) => {
      const nome = c.dirigente || (c.situacao === 'vago' ? 'Vaga' : 'A definir');
      const destaque = inicio === 0 && i === 0;
      return `<div class="registro-area${destaque ? ' sede' : ''}">
        <div class="nome"><b class="numero-area">${numero(c)}</b> <h2>${esc(c.nome)}</h2>
          ${destaque ? '<em>SEDE</em>' : ''}</div>
        <div class="linha">Dirigente <span>${branco ? '' : esc(nome)}</span></div>
        ${!branco && c.vice_dirigente ? `<div class="linha">Vice <span>${esc(c.vice_dirigente)}</span></div>` : ''}
        <div class="obs pauta-obs">Observações <span></span></div>
        ${linhas <= 5 ? '<div class="obs"><span></span></div>' : ''}
      </div>`;
    });
    return folhaFichas(cfg, lista, branco, word, {
      titulo: area, secao: 'Dirigentes das Congregações', cor, blocos,
      detalhe: grupo.length + (grupo.length === 1 ? ' congregação' : ' congregações') + ' · Sede em ' + grupo[0].nome,
      identificacao: area + ' / ' + grupo[0].nome,
      pagina: pagina + 1 + ' de ' + folhas.length,
    });
  }).join('');
}

function folhaFichas(cfg, lista, branco, word, { titulo, secao, cor, blocos, detalhe, identificacao, pagina, departamento }) {
  const linhas = Math.ceil(blocos.length / 2);
  const logo = cfg.logo || (word ? '' : LOGO_PADRAO);
  const subtitulo = branco ? 'Folha de anotações' : 'Lista preenchida';
  const cab = `<header>${logo ? `<img src="${esc(logo)}" alt="">` : ''}
    <div>${esc(cfg.titulo_documento || 'Culto Administrativo')} · ${esc(lista.ano)}<small>${subtitulo}</small></div></header>
    <div class="titulo-area"><h1>${esc(titulo)}</h1><div>${esc(secao)}<small>${esc(detalhe)}</small></div></div>`;
  const fim = `<footer><strong>${esc(identificacao)}</strong>
    <span>${esc(cfg.nome_igreja)}</span><span>${esc(pagina)}</span></footer>`;
  if (word) {
    // O Word interpreta tabelas no HTML exportado, mas ignora CSS Grid.
    const pares = blocos.slice(0, linhas).map((bloco, i) =>
      `<tr><td>${bloco}</td><td>${blocos[i + linhas] || ''}</td></tr>`).join('');
    return `<div class="area-word" style="color:${cor};">
      ${cab}<table style="width:100%;table-layout:fixed">${pares}</table>${fim}</div>`;
  }
  return `<section class="folha-area${departamento ? ' folha-departamentos' : ''}" style="--cor:${cor}">${cab}
    <div class="blocos" style="grid-template-rows:repeat(${linhas},1fr)">${blocos.join('')}</div>
    ${fim}</section>`;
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

const SECOES_DEPARTAMENTOS = {
  diretoria: { titulo: 'Diretoria Geral', cor: '#126253' },
  administrativa: { titulo: 'Área Administrativa', cor: '#975b12' },
  geral: { titulo: 'Departamentos Gerais', cor: '#28538b' },
  local: { titulo: 'Templo Central — Departamentos Locais', cor: '#634979' },
};

function blocoDepartamentos(lista, tipo, branco, cfg, word = false) {
  const departamentos = lista.departamentos.filter(d => d.tipo === tipo);
  const { titulo, cor } = SECOES_DEPARTAMENTOS[tipo];
  const grupos = [];
  let custo = 0;
  for (const dep of departamentos) {
    const peso = branco ? 1 : Math.max(1, Math.ceil((dep.lideres?.length || 0) / 2));
    if (!grupos.length || custo + peso > 8) { grupos.push([]); custo = 0; }
    grupos.at(-1).push(dep);
    custo += peso;
  }
  return grupos.map((grupo, indice) => folhaFichas(cfg, lista, branco, word, {
    titulo, secao: tipo === 'local' ? 'Templo Central' : 'Responsáveis',
    cor, departamento: true, detalhe: dataPorExtenso(lista.data_culto),
    identificacao: titulo, pagina: indice + 1 + ' de ' + grupos.length,
    blocos: grupo.map(d => {
      const vaga = cargoOrganograma2027(lista.ano, d);
      const lideres = d.lideres?.length ? d.lideres : [vaga ? '' : 'A definir'];
      return `<div class="registro-area">
        <div class="nome"><h2>${esc(d.nome)}</h2></div>
        <div class="linha">Responsáveis <span>${branco ? '' : lideres.map(esc).join('<br>')}</span></div>
        <div class="obs pauta-obs">Observações <span></span></div>
        <div class="obs"><span></span></div>
      </div>`;
    }),
  })).join('');
}

export function montarDocumento(db, anoId, { modo = 'final', lista = null } = {}) {
  const cfg = db.configuracoes || {};
  lista = listaParaImprimir(db, anoId, lista);
  const branco = modo === 'branco';
  const temDepartamentos = lista.departamentos.length > 0;
  return `
  <article class="documento ${branco ? 'documento-branco' : 'documento-final'}">
    ${temDepartamentos || lista.congregacoes.length ? '' : cabecalho(cfg, lista, branco ? 'Folha de anotações' : 'Lista preenchida')}
    ${blocoDepartamentos(lista, 'diretoria', branco, cfg)}
    ${blocoDepartamentos(lista, 'administrativa', branco, cfg)}
    ${blocoCongregacoes(lista, branco, cfg)}
    ${blocoDepartamentos(lista, 'geral', branco, cfg)}
    ${blocoDepartamentos(lista, 'local', branco, cfg)}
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
  const ano = lista.ano ?? '';
  const titulo = esc(TITULO_PARTE[parte] || '') + (ano ? ' – ' + ano : '');
  const subtitulo = preenchida ? 'Lista preenchida' : 'Folha de anotações';
  const configuracao = { ...cfg, logo: logo || cfg.logo };
  const secoes = parte === 'departamentos' ? ['diretoria', 'administrativa', 'geral'] : ['local'];
  const corpo = parte === 'dirigentes'
    ? blocoCongregacoes(lista, !preenchida, configuracao, true)
    : secoes.map(tipo => blocoDepartamentos(lista, tipo, !preenchida, configuracao, true)).join('');

  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>${titulo} — ${esc(subtitulo)}</title>
<style>
  @page WordSection1 { size: 21cm 29.7cm; margin: 1.5cm 1.5cm 1.5cm 1.5cm; }
  div.WordSection1 { page: WordSection1; }
  body { font-family: Arial, Helvetica, sans-serif; color: #000; font-size: 11pt; }
  .area-word { font: 11pt Arial; }
  .area-word + .area-word { page-break-before: always; }
  .area-word tr { page-break-inside: avoid; }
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
  ${corpo || '<p>Nenhum registro para imprimir.</p>'}
</div></body></html>`;
}

export function imprimir(html) {
  const alvo = document.getElementById('impressao');
  alvo.innerHTML = html;
  // O Android pode emitir afterprint e beforeprint várias vezes para o mesmo
  // trabalho ao mudar papel ou orientação. Só outra interação na página o encerra.
  document.body.classList.add('imprimindo');
  const encerrar = () => {
    document.body.classList.remove('imprimindo');
    window.removeEventListener('pointerdown', encerrar, true);
    window.removeEventListener('keydown', encerrar, true);
  };
  const titulo = alvo.querySelector('.organograma') ? 'Organograma 2027' : 'Culto Administrativo';
  const imgs = [...alvo.querySelectorAll('img')].map(i => i.complete ? null : new Promise(r => { i.onload = i.onerror = r; }));
  Promise.all(imgs).then(() => setTimeout(() => {
    window.addEventListener('pointerdown', encerrar, true);
    window.addEventListener('keydown', encerrar, true);
    if (!imprimirNoApp(titulo)) window.print();
  }, 50));
}

// A homenagem acompanha a lista histórica, mesmo com outro ano em edição.
export function dirigentes2026(db) {
  const ano = db.anos.find(a => Number(a.ano) === 2026);
  if (!ano) return [];
  const lista = ano.snapshot || listaFinal(db, ano.id);
  return lista.congregacoes.filter(c => c.nome?.trim() && c.dirigente?.trim() && c.situacao !== 'vago');
}


// Em 2026 a diretoria foi cadastrada por cargo. Nos demais departamentos
// os nomes históricos podem trazer a função depois do separador de nomeLider.
export function liderancas2026(db) {
  const ano = db.anos.find(a => Number(a.ano) === 2026);
  if (!ano) return [];
  const lista = ano.snapshot || listaFinal(db, ano.id);
  return (lista.departamentos || []).flatMap(d => {
    const nome = d.nome?.trim();
    if (!nome) return [];
    const conselho = /^conselho\b/i.test(nome);
    const cargo = ['diretoria', 'administrativa'].includes(d.tipo) && !conselho;
    const setor = cargo ? SECOES_DEPARTAMENTOS[d.tipo].titulo : nome;
    const departamento = d.tipo === 'local' ? nome + ' — Templo Central' : setor;
    return (d.lideres || []).flatMap(l => {
      const [pessoa, ...partes] = String(l || '').split(' · ');
      const dirigente = pessoa.trim();
      if (!dirigente || /^(vag[oa]|pendente|a definir|[-–—]+)$/i.test(dirigente)) return [];
      const funcao = partes.join(' · ').trim() || (cargo ? nome : conselho ? 'Membro do conselho' : 'Equipe de liderança');
      return [{ dirigente, nome: departamento, funcao, setor: nome, tipo: d.tipo }];
    });
  });
}

function homenagem2026(c) {
  if (c.tipo === 'diretoria') {
    return [
      'Damos graças a Deus por sua vida e por sua dedicação à obra do Senhor em 2026.',
      'Seu trabalho junto à diretoria foi uma expressão de amor e serviço à igreja.',
    ];
  }
  if (c.setor) {
    return [
      'Agradecemos a Deus por sua vida e por sua dedicação a este departamento em 2026.',
      'Seu compromisso com a equipe e sua disposição para servir fortaleceram a obra de Deus.',
    ];
  }
  return [
    'Agradecemos a Deus por sua vida e pela maneira como conduziu a igreja.',
    'Seu cuidado em servir os irmãos fez desta congregação um lugar de acolhimento.',
  ];
}

// O cargo original continua disponível para busca e seleção.
function funcaoImpressa(c) {
  if (c.tipo === 'diretoria' && /presiden/i.test(c.funcao)) return 'Membro da diretoria';
  return c.funcao || 'dirigente da';
}

const cantosCertificado = ['','translate(842 0) scale(-1 1)','translate(0 595) scale(1 -1)','translate(842 595) scale(-1 -1)']
  .map(transform => `<g transform="${transform}">
    <g fill="none" stroke="#b2cada" stroke-width=".34">${Array.from({ length: 38 }, (_, j) =>
      `<path d="M0 ${245-j*3} C${120-j*2} ${122+j*2} ${68+j*4} ${60-j} ${285-j*3} 0"/>`).join('')}</g>
    <rect x="23" y="23" width="13" height="13"/>
    <path fill="#94712f" d="M29.5 25.3l4.2 4.2-4.2 4.2-4.2-4.2z"/>
  </g>`).join('');

const cantosVerdes = cantosCertificado.replaceAll('#b2cada', '#aecbbb');

export function montarCertificados(registros, cfg) {
  const departamentos = !!registros[0]?.setor;
  const tinta = departamentos ? '#154d40' : '#183450';
  const fonte = 'Georgia, "Times New Roman", serif';
  const ctx = document.createElement('canvas').getContext('2d');
  function texto(valor, y, tamanho, estilo = '', largura = 684, cor = tinta) {
    ctx.font = `${estilo} ${tamanho}px ${fonte}`;
    const escala = Math.min(1, largura / ctx.measureText(valor).width);
    return `<text x="421" y="${y}" fill="${cor}" font-size="${tamanho * escala}" font-weight="${estilo === 'bold' ? 'bold' : 'normal'}" font-style="${estilo === 'italic' ? 'italic' : 'normal'}">${esc(valor)}</text>`;
  }
  return registros.map(c => `<section class="certificado">
    <svg viewBox="0 0 842 595" fill="${tinta}" text-anchor="middle" style="font-family:${fonte.replaceAll('"', "'")}">
      <rect width="842" height="595" fill="${departamentos ? '#f4f9f3' : '#f5f9fc'}"/>
      <rect x="26" y="26" width="790" height="543" fill="none" stroke="${tinta}"/>
      <rect x="33" y="33" width="776" height="529" fill="none" stroke="#b39054" stroke-width=".58"/>
      ${departamentos ? cantosVerdes : cantosCertificado}
      <text x="421" y="153" font-size="21" font-weight="bold" letter-spacing="2.1">CERTIFICADO DE GRATIDÃO</text>
      <path d="M293 179h86 M463 179h86" stroke="#94712f" stroke-width=".6"/>
      <text x="421" y="185" font-size="17" letter-spacing="3" fill="#765322">2026</text>
      ${texto('Em homenagem a', 228, 15, 'italic')}
      ${texto(c.dirigente.trim(), 276, 41, 'bold', 654)}
      ${texto(funcaoImpressa(c), 307, departamentos ? 19 : 15, 'italic', 640)}
      ${texto(departamentos ? c.nome : 'Congregação ' + c.nome.trim().replace(/^congregação\s+/i, ''), 345, 29, '', 660, '#765322')}
      ${homenagem2026(c).map((linha, i) => texto(linha, 390 + i * 23, 14.5)).join('')}
      <path d="M295 497h252" stroke="${tinta}" stroke-width=".55"/>
      ${texto(cfg.pastor_presidente || 'Pr. Elienai Correa Ribeiro', 518, 14, 'bold', 400)}
      ${c.tipo === 'diretoria' ? '' : '<text x="421" y="536" font-family="Calibri, sans-serif" font-size="12">Pastor Presidente</text>'}
    </svg>
    <img alt="Assembleia de Deus em Itaituba" src="${esc(cfg.logo || LOGO_PADRAO)}">
  </section>`).join('');
}

// A lista de impressão comum pode sugerir nomes do ano anterior. No organograma
// só entram os vínculos do próprio ano, inclusive quando ele já estiver fechado.
export function montarOrganograma2027(db) {
  const ano = db.anos.find(a => Number(a.ano) === 2027);
  if (!ano) return '';
  const lista = ano.snapshot || listaFinal(db, ano.id);
  const chave = s => normalizar(s).replace(/[ºª°]/g, '').replace(/[-–—]/g, ' ').replace(/\s+/g, ' ');
  const cargos = new Map();
  const fiscais = [];
  for (const d of lista.departamentos) {
    const pessoas = (d.lideres || []).map(l => {
      const [nome, funcao = ''] = String(l || '').split(' · ');
      return { nome: nome.trim(), funcao: chave(funcao) };
    }).filter(p => p.nome && !/^(vag[oa]|a definir|pendente|[-–—]+)$/i.test(p.nome));
    const nome = chave(d.nome);
    cargos.set(d.tipo + '/' + nome, pessoas);
    if (d.tipo === 'diretoria' && nome.startsWith('conselho fiscal ')) fiscais.push(...pessoas);
  }
  const juntar = pessoas => {
    const nomes = pessoas.map(p => p.nome);
    return nomes.length > 1 ? nomes.slice(0, -1).join(', ') + ' e ' + nomes.at(-1) : nomes[0] || '';
  };
  const nomes = (tipo, cargo) => juntar(cargos.get(tipo + '/' + chave(cargo)) || []);
  const verde = '#14443f', cinza = '#425c61', tinta = '#213b40';
  const fonte = 'Calibri, Arial, sans-serif';
  const ctx = document.createElement('canvas').getContext('2d');
  const itens = [];
  function texto(x, y, valor, tam, cor = tinta, negrito = false, largura = 750, familia = fonte) {
    if (!valor) return;
    const peso = negrito ? 700 : 400;
    ctx.font = `${peso} ${tam}px ${familia}`;
    const tamanho = tam * Math.min(1, largura / ctx.measureText(valor).width);
    itens.push(`<text x="${x}" y="${y}" fill="${cor}" font-family="${familia}" font-size="${tamanho}" font-weight="${peso}">${esc(valor)}</text>`);
  }
  function caixa(x, y, w, h, cor, r = 8) {
    itens.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${cor}"/>`);
  }
  function linha(caminho) {
    itens.push(`<path d="${caminho}" stroke="#9bafa8" fill="none"/>`);
  }
  function painel(x, y, w, h, titulo, subtitulo, fundo = '#edf5f1') {
    caixa(x, y, w, h, fundo);
    texto(x+13, y+21, titulo, 17, verde, true, w-26);
    texto(x+13, y+37, subtitulo, 11, cinza, false, w-26);
  }
  function campo(x, y, w, recuo, rotulo, valor, compacto = false) {
    texto(x, y, rotulo, 12.5, tinta, true, recuo-4);
    caixa(x+recuo, y-(compacto ? 8 : 15), w-recuo, compacto ? 11 : 18, '#fff', 0);
    linha(`M${x+recuo} ${y+3}H${x+w}`);
    texto(x+recuo+3, y-(compacto ? 0 : 2), valor, 11.5, tinta, false, w-recuo-6, 'Arial, sans-serif');
  }
  texto(14, 24, 'ASSEMBLEIA DE DEUS EM ITAITUBA   /   PA', 11, '#855719', true);
  texto(14, 53, 'Organograma da igreja', 26, verde, false, 268, 'Georgia, serif');
  texto(643, 42, 'PLANEJAMENTO', 11, cinza, true, 89);
  texto(740, 49, '2027', 31, verde, false, 87, 'Georgia, serif');
  caixa(295, 16, 252, 41, verde);
  itens.push('<text x="421" y="43" text-anchor="middle" fill="white" font-size="19" font-weight="700">Assembleia Geral</text>');
  linha('M421 57V66 M214 76V66H628V76 M214 336V352 M214 344H628V352 M14 562H828');
  const diretoria = ['Pastor Presidente', '1º Vice-Presidente', '2º Vice-Presidente', '3º Vice-Presidente', '4º Vice-Presidente', '5º Vice-Presidente',
    '1º Secretário', '2º Secretário', '1º Tesoureiro', '2º Tesoureiro'];
  painel(14, 76, 400, 260, 'Diretoria Geral', diretoria.length + ' cargos na composição proposta para 2027');
  diretoria.forEach((cargo, i) => campo(26, 139+i*20, 376, 110, cargo, nomes('diretoria', cargo)));
  painel(428, 76, 400, 260, 'Conselho Fiscal', '3 efetivos e 3 suplentes  •  arts. 34, 35 e 47, I');
  ['1º Efetivo', '2º Efetivo', '3º Efetivo', '1º Suplente', '2º Suplente', '3º Suplente'].forEach((cargo, i) =>
    campo(440, 140+i*25, 376, 85, cargo, nomes('diretoria', 'Conselho Fiscal — ' + cargo)));
  texto(440, 290, 'Funções designadas entre os eleitos, sem vagas adicionais', 11.5, cinza, false, 376);
  campo(440, 315, 185, 61, 'Presidente', juntar(fiscais.filter(p => /^president[ea]\b/.test(p.funcao))));
  campo(636, 315, 180, 44, 'Relator', juntar(fiscais.filter(p => /^relatora?\b/.test(p.funcao))));
  painel(14, 352, 400, 165, 'Demais órgãos de apoio à Diretoria', '', '#fcf3e3');
  texto(27, 386, 'Responsáveis  •  art. 47, incisos II a V', 10.5, cinza);
  const comissao = cargos.get('geral/comissao de conselho e doutrina') || [];
  texto(26, 399, 'Comissão de Conselho e Doutrina', 12.5, tinta, true, 376);
  caixa(26, 403, 376, 44, '#fff', 0);
  linha('M26 447H402');
  const colunasComissao = Math.max(1, Math.ceil(comissao.length / 3));
  const larguraComissao = 370 / colunasComissao;
  comissao.forEach(({ nome }, i) => {
    ctx.font = '12.5px Arial, sans-serif';
    if (ctx.measureText(nome).width > larguraComissao - 8) {
      const partes = nome.split(/\s+/);
      if (partes.length > 2) {
        const primeiro = /^(Pr|Pb|Ev|Dc|Aux|Ir)\.$/i.test(partes[0]) ? 2 : 1;
        nome = [...partes.slice(0, primeiro),
          ...partes.slice(primeiro, -1).filter(p => !/^(da|das|de|do|dos)$/i.test(p)).map(p => p[0] + '.'),
          partes.at(-1)].join(' ');
      }
    }
    texto(30 + Math.floor(i / 3) * larguraComissao, 413 + (i % 3) * 14,
      nome, 12.5, tinta, false, larguraComissao - 8, 'Arial, sans-serif');
  });
  ['Departamento de Patrimônio', 'Departamento Pessoal', 'Departamento de Obras']
    .forEach((cargo, i) => campo(26, 464+i*22, 376, 178, cargo, nomes('geral', cargo)));
  painel(428, 352, 400, 169, 'Equipe administrativa', 'Apoio operacional  •  2027', '#f0f3f6');
  const cemini = cargos.get('administrativa/administrativo do cemini') || [];
  const linhas = [
    ['Secretaria'],
    ['Financeiro'],
    ['Assistente do Financeiro'],
    ['1º Apoio Financeiro à Tesouraria'],
    ['2º Apoio Financeiro à Tesouraria'],
    ['3º Apoio Financeiro à Tesouraria'],
    ['4º Apoio Financeiro à Tesouraria'],
    ['Serviços gerais'],
  ].map(([cargo, rotulo = cargo]) => [rotulo, nomes('administrativa', cargo)]);
  if (cemini.length) linhas.push(['CEMINI', cemini[0].nome]);
  if (cemini.length > 1) linhas.push(['CEMINI', juntar(cemini.slice(1))]);
  const passo = Math.min(13.5, 116 / Math.max(1, linhas.length - 1));
  linhas.forEach(([cargo, nome], i) => campo(440, 402+i*passo, 376, 166, cargo, nome, true));
  // O Conselho Jurídico tem espaço próprio, fora dos órgãos enumerados no art. 47.
  caixa(14, 525, 814, 31, '#edf5f1');
  campo(26, 546, 790, 120, 'Conselho Jurídico', nomes('geral', 'Conselho Jurídico'));
  texto(14, 579, 'Proposta de organização para 2027. O art. 25 do Estatuto de 2009 lista um vice-presidente. O art. 29 usa o plural sem fixar o número de vagas.', 11.5, cinza, false, 814);
  return `<section class="organograma"><svg viewBox="0 0 842 595" font-family="${fonte}" aria-label="Organograma de 2027">${itens.join('')}</svg></section>`;
}

function agruparSequencias(setores) {
  const grupos = [];
  const porCargo = new Map();
  for (const setor of setores) {
    const ordinal = /\b(\d+)\s*[ºª°]/u.exec(setor.nome);
    if (!ordinal) {
      grupos.push([{ setor, numero: 0 }]);
      continue;
    }
    const cargo = normalizar(setor.nome.replace(ordinal[0], ''));
    if (!porCargo.has(cargo)) {
      const grupo = [];
      porCargo.set(cargo, grupo);
      grupos.push(grupo);
    }
    porCargo.get(cargo).push({ setor, numero: Number(ordinal[1]) });
  }
  return grupos.map(grupo => grupo.sort((a, b) => a.numero - b.numero).map(({ setor }) => setor));
}

function dividirColunas(grupos, total) {
  if (grupos.length < 2) return [grupos.flat(), []];
  let corte = 1;
  let acumulado = 0;
  let distancia = Infinity;
  for (let i = 0; i < grupos.length - 1; i++) {
    acumulado += grupos[i].length;
    const diferenca = Math.abs(acumulado - total / 2);
    if (diferenca <= distancia) {
      distancia = diferenca;
      corte = i + 1;
    }
  }
  return [grupos.slice(0, corte).flat(), grupos.slice(corte).flat()];
}

function montarFichasPaisagem(cfg, ano, secoes, ficha) {
  const igreja = cfg.nome_igreja || 'Assembleia de Deus em Itaituba';
  const paginas = secoes.map(({ tipo, titulo, itens: setores }) => {
    if (!setores.length) return '';
    const linhas = [];
    const grupos = tipo === 'congregacoes' ? setores.map(c => [c]) : agruparSequencias(setores);
    if (tipo === 'congregacoes' || tipo === 'diretoria' || grupos.some(grupo => grupo.length > 1)) {
      const [esquerda, direita] = dividirColunas(grupos, setores.length);
      linhas.push(`<tr class="fichas-em-colunas"><td>${esquerda.map(ficha).join('')}</td><td>${direita.map(ficha).join('')}</td></tr>`);
    } else {
      for (let i = 0; i < setores.length; i += 2) {
        linhas.push(`<tr><td>${ficha(setores[i])}</td><td>${setores[i + 1] ? ficha(setores[i + 1]) : ''}</td></tr>`);
      }
    }
    return `<section class="secao-departamentos-paisagem secao-${tipo}">
      <table>
        <thead><tr><th colspan="2"><div class="cab-departamentos-paisagem">
          <img src="${esc(cfg.logo || LOGO_PADRAO)}" alt="">
          <div><p>${esc(igreja)} · ${esc(ano.ano)}</p><h2>${esc(titulo)}</h2></div>
        </div></th></tr></thead>
        <tbody>${linhas.join('')}</tbody>
      </table>
    </section>`;
  }).join('');
  return paginas ? `<article class="departamentos-paisagem">${paginas}</article>` : '';
}

export function montarDepartamentosPaisagem(db, ano, { omitirCoral = false } = {}) {
  if (!ano) return '';
  const lista = ano.status === 'fechado' && ano.snapshot ? ano.snapshot : listaFinal(db, ano.id);
  const departamentos = lista.departamentos || [];
  const cfg = db.configuracoes || {};
  const secoes = [
    ['diretoria', 'Diretoria Geral'],
    ['conselho-fiscal', 'Conselho Fiscal'],
    ['apoio-estatuto', 'Demais Órgãos de Apoio à Diretoria'],
    ['conselho-juridico', 'Conselho Jurídico'],
    ['administrativa', 'Equipe Administrativa'],
    ['geral', 'Departamentos Gerais'],
    ['local', 'Templo Central'],
  ];
  function ficha(d) {
    const responsaveis = (d.lideres || []).filter(nome => String(nome || '').trim());
    return `<div class="setor-paisagem">
      <h3>${esc(d.nome)}${d.pendente ? '<small>A confirmar</small>' : ''}</h3>
      ${responsaveis.length ? `<ul>${responsaveis.map(nome => {
        const [pessoa, ...funcao] = String(nome).split(' · ');
        return `<li><b>${esc(pessoa)}</b>${funcao.length ? `<span> · ${esc(funcao.join(' · '))}</span>` : ''}</li>`;
      }).join('')}</ul>` : '<p class="setor-vaga">Sem responsável definido</p>'}
      ${d.observacao?.trim() ? `<p class="setor-nota"><b>Observação</b> · ${esc(d.observacao.trim())}</p>` : ''}
    </div>`;
  }
  const grupos = secoes.map(([tipo, titulo]) => ({ tipo, titulo,
    itens: departamentos.filter(d => grupoDepartamento(d) === tipo &&
      (!omitirCoral || normalizar(d.nome) !== 'coral kadosh')),
  }));
  return montarFichasPaisagem(cfg, ano, grupos, ficha);
}

export function montarDirigentesPaisagem(db, ano) {
  if (!ano) return '';
  const lista = ano.status === 'fechado' && ano.snapshot ? ano.snapshot : listaFinal(db, ano.id);
  const congregacoes = lista.congregacoes || [];
  const numero = numerosCongregacoes(congregacoes);
  const areas = new Map();
  for (const congregacao of congregacoes) {
    const area = congregacao.area || 'Sem área definida';
    if (!areas.has(area)) areas.set(area, []);
    areas.get(area).push(congregacao);
  }
  const secoes = [...areas.entries()].sort(([a], [b]) => a.localeCompare(b, 'pt-BR', { numeric: true }))
    .map(([area, itens]) => ({ tipo: 'congregacoes', titulo: 'Dirigentes · ' + area, itens }));
  return montarFichasPaisagem(db.configuracoes || {}, ano, secoes, c => `<div class="setor-paisagem">
    <h3>${numero(c)}. ${esc(c.nome)}</h3>
    <ul>
      <li>${c.dirigente ? `<b>${esc(c.dirigente)}</b>` :
        `<span class="setor-vaga">${c.situacao === 'vago' ? 'Vaga' : 'Dirigente a definir'}</span>`}</li>
      ${c.vice_dirigente ? `<li><span>Vice-dirigente · </span><b>${esc(c.vice_dirigente)}</b></li>` : ''}
    </ul>
    ${c.observacao_pulpito?.trim() ? `<p class="setor-nota"><b>Observação</b> · ${esc(c.observacao_pulpito.trim())}</p>` : ''}
  </div>`);
}
