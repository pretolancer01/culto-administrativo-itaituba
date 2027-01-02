// Regras do sistema em JavaScript puro.
// Espelham as funções do banco (supabase/schema.sql) para que a tela responda
// na hora, mesmo sem internet. O banco continua sendo a autoridade final.

// Situação da congregação no ano novo (modelo Fica / Vaga)
export const SITUACOES = {
  aguardando: 'Aguardando decisão',
  vago: 'Vago',
  permanece: 'Fica',
  remanejado: 'Remanejado',
  novo: 'Novo dirigente',
};

// Cargos dos obreiros (sigla usada no documento do púlpito)
export const CARGOS = [
  { nome: 'Pastor', sigla: 'Pr.' },
  { nome: 'Evangelista', sigla: 'Ev.' },
  { nome: 'Presbítero', sigla: 'Pb.' },
  { nome: 'Diácono', sigla: 'Dc.' },
  { nome: 'Auxiliar', sigla: 'Aux.' },
];
export const sigla = cargo => CARGOS.find(c => normalizar(c.nome) === normalizar(cargo))?.sigla || '';
export const nomeComCargo = p => p ? [sigla(p.cargo), p.nome].filter(Boolean).join(' ') : '';
const ordemPromocao = x => { const i = CARGOS.findIndex(c => normalizar(c.nome) === normalizar(x.cargo_novo)); return i < 0 ? 99 : i; };
const ordemCargo = cargo => { const i = CARGOS.findIndex(c => normalizar(c.nome) === normalizar(cargo)); return i < 0 ? 99 : i; };

export function normalizar(t) {
  return String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().trim().replace(/\s+/g, ' ');
}
export function limparNome(t) { return String(t ?? '').trim().replace(/\s+/g, ' ').slice(0, 150).trim(); }

export function uuid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

export function vazio() {
  return { configuracoes: {}, anos: [], congregacoes: [], pessoas: [], alocacoes: [],
           departamentos: [], lideres: [], promocoes: [] };
}

// ---------------------------------------------------------------- consultas
export const porId = (lista, id) => lista.find(x => x.id === id);
export const congregacoesAtivas = db =>
  db.congregacoes.filter(c => c.ativa !== false)
    .sort((a, b) => (a.ordem - b.ordem) || a.nome.localeCompare(b.nome, 'pt-BR'));
const ORGAOS_APOIO_ESTATUTO = new Set([
  'comissao de conselho e doutrina',
  'departamento de patrimonio',
  'departamento pessoal',
  'departamento de obras',
]);

export function grupoDepartamento(departamento) {
  const nome = normalizar(departamento.nome);
  if (departamento.tipo === 'diretoria' && (nome === 'conselho fiscal' || nome.startsWith('conselho fiscal '))) {
    return 'conselho-fiscal';
  }
  if (departamento.tipo === 'geral') {
    if (ORGAOS_APOIO_ESTATUTO.has(nome)) return 'apoio-estatuto';
    if (nome === 'conselho juridico') return 'conselho-juridico';
  }
  return departamento.tipo;
}

export const departamentosAtivos = (db, tipo) =>
  db.departamentos.filter(d => d.ativo !== false && (!tipo || d.tipo === tipo))
    .sort((a, b) => (a.ordem - b.ordem) || a.nome.localeCompare(b.nome, 'pt-BR'));
export const anosOrdenados = db => [...db.anos].sort((a, b) => b.ano - a.ano);
export function anoAnterior(db, anoId) {
  const a = porId(db.anos, anoId); if (!a) return null;
  return db.anos.filter(x => x.ano < a.ano).sort((x, y) => y.ano - x.ano)[0] || null;
}
export const alocacao = (db, anoId, congId) =>
  db.alocacoes.find(a => a.ano_id === anoId && a.congregacao_id === congId);
export const alocacaoDaPessoa = (db, anoId, pessoaId) =>
  db.alocacoes.find(a => a.ano_id === anoId && a.pessoa_id === pessoaId);
export const pessoaPorNome = (db, nome) =>
  db.pessoas.find(p => normalizar(p.nome) === normalizar(nome));
export const lideresDe = (db, anoId, depId) =>
  db.lideres.filter(l => l.ano_id === anoId && l.departamento_id === depId)
    .sort((a, b) => (a.ordem - b.ordem) || String(a.criado_em).localeCompare(String(b.criado_em)));
// nome do líder como sai na tela e no documento (com a sigla do cargo, se vier do banco de obreiros)
export function nomeLider(db, l) {
  const p = l.pessoa_id ? porId(db.pessoas, l.pessoa_id) : null;
  const nome = p ? nomeComCargo(p) : l.nome;
  return l.funcao ? nome + ' · ' + l.funcao : nome;
}

// ---------------------------------------------------------------- promoções
// Próximo cargo sugerido ao promover (Auxiliar → Diácono → Presbítero → Evangelista → Pastor)
export function proximoCargo(cargo) {
  const i = CARGOS.findIndex(c => normalizar(c.nome) === normalizar(cargo));
  if (i < 0) return 'Auxiliar';
  return i > 0 ? CARGOS[i - 1].nome : null;
}
export const promocoesDoAno = (db, anoId) => (db.promocoes || []).filter(x => x.ano_id === anoId);
export const promocaoDe = (db, anoId, pessoaId) => (db.promocoes || []).find(x => x.ano_id === anoId && x.pessoa_id === pessoaId);
// Cargo que a pessoa tinha num ano (antes das promoções dos anos seguintes)
export function cargoNoAno(db, p, anoId) {
  if (!p) return null;
  const a = porId(db.anos, anoId); if (!a) return p.cargo;
  const depois = (db.promocoes || []).filter(x => x.pessoa_id === p.id)
    .map(x => ({ x, ano: porId(db.anos, x.ano_id)?.ano })).filter(o => o.ano > a.ano).sort((m, n) => m.ano - n.ano);
  return depois.length ? depois[0].x.cargo_anterior : p.cargo;
}
export const nomeNoAno = (db, p, anoId) => p ? [sigla(cargoNoAno(db, p, anoId)), p.nome].filter(Boolean).join(' ') : '';
export const descreverCargo = c => c || 'Irmão (sem cargo)';

// Dirigente da congregação no ano anterior (o "atual", na reunião)
export function dirigenteAnterior(db, anoId, congId) {
  const prev = anoAnterior(db, anoId); if (!prev) return null;
  const al = alocacao(db, prev.id, congId);
  return al?.pessoa_id ? porId(db.pessoas, al.pessoa_id) : null;
}

// Onde a pessoa está no ano (dirigente, aguardando decisão, líder de departamento)
export function situacaoObreiro(db, anoId, p) {
  const r = { dirigente: null, aguardaEm: null, lider: [] };
  const al = alocacaoDaPessoa(db, anoId, p.id);
  if (al) r.dirigente = porId(db.congregacoes, al.congregacao_id);
  const prev = anoAnterior(db, anoId);
  if (!al && prev) {
    const ap = alocacaoDaPessoa(db, prev.id, p.id);
    const agora = ap ? alocacao(db, anoId, ap.congregacao_id) : null;
    if (ap && (!agora || (!agora.pessoa_id && agora.situacao === 'aguardando'))) r.aguardaEm = porId(db.congregacoes, ap.congregacao_id);
  }
  const n = normalizar(p.nome);
  r.lider = db.lideres.filter(l => l.ano_id === anoId && (l.pessoa_id === p.id || (!l.pessoa_id && normalizar(l.nome) === n)))
    .map(l => porId(db.departamentos, l.departamento_id)).filter(d => d && d.ativo !== false);
  return r;
}

const casa = (p, partes) => {
  const n = normalizar(p.nome + ' ' + (p.nome_completo || ''));
  return partes.every(x => n.includes(x));
};

// Sugestões do autocomplete: só quem ainda não é dirigente no ano (busca sem acento,
// por qualquer parte do nome curto ou completo). Mostra o cargo ao lado.
export function sugestoes(db, anoId, texto, limite = 8) {
  const t = normalizar(texto);
  if (!t) return [];
  const partes = t.split(' ');
  // quem já foi escolhido neste ano aparece no fim, avisando onde está (escolher move para cá)
  const alocados = new Map(db.alocacoes.filter(a => a.ano_id === anoId && a.pessoa_id).map(a => [a.pessoa_id, a.congregacao_id]));
  return db.pessoas
    .filter(p => casa(p, partes))
    .map(p => ({ pessoa: p, aguardaEm: situacaoObreiro(db, anoId, p).aguardaEm,
                 jaEm: alocados.has(p.id) ? porId(db.congregacoes, alocados.get(p.id)) : null,
                 score: (normalizar(p.nome).startsWith(t) ? 0 : 1) + (p.ativo === false ? 2 : 0) + (alocados.has(p.id) ? 4 : 0) }))
    .sort((a, b) => a.score - b.score || a.pessoa.nome.localeCompare(b.pessoa.nome, 'pt-BR'))
    .slice(0, limite);
}

// Banco de obreiros com filtros (aba Obreiros)
export function obreiros(db, anoId, { busca = '', cargo = '', situacao = '' } = {}) {
  const partes = normalizar(busca).split(' ').filter(Boolean);
  return db.pessoas
    .filter(p => p.ativo !== false && (!partes.length || casa(p, partes)) && (!cargo || normalizar(p.cargo) === normalizar(cargo)))
    .map(p => ({ pessoa: p, ...situacaoObreiro(db, anoId, p), promocao: promocaoDe(db, anoId, p.id) || null }))
    .filter(o => {
      switch (situacao) {
        case 'disponivel': return !o.dirigente && !o.aguardaEm;
        case 'dirigente': return !!o.dirigente;
        case 'aguardando': return !!o.aguardaEm;
        case 'lider': return o.lider.length > 0;
        case 'promovido': return !!o.promocao;
        default: return true;
      }
    })
    .sort((a, b) => ordemCargo(a.pessoa.cargo) - ordemCargo(b.pessoa.cargo) || a.pessoa.nome.localeCompare(b.pessoa.nome, 'pt-BR'));
}

// Resumo ao vivo da tela inicial
export function resumo(db, anoId) {
  const congs = congregacoesAtivas(db);
  const prev = anoAnterior(db, anoId);
  const dirigiuAntes = new Set(prev ? db.alocacoes.filter(a => a.ano_id === prev.id && a.pessoa_id).map(a => a.pessoa_id) : []);
  const linhas = congs.map(c => {
    const al = alocacao(db, anoId, c.id);
    const p = al?.pessoa_id ? porId(db.pessoas, al.pessoa_id) : null;
    const sit = p ? al.situacao : (al?.situacao === 'vago' ? 'vago' : 'aguardando');
    return { congregacao: c, alocacao: al, pessoa: p, situacao: sit, anterior: dirigenteAnterior(db, anoId, c.id) };
  });
  const comDirigente = linhas.filter(l => l.pessoa);
  const destinoPorPessoa = new Map(comDirigente.map(l => [l.pessoa.id, l.congregacao]));
  for (const linha of linhas) {
    const destino = destinoPorPessoa.get(linha.anterior?.id);
    if (destino && destino.id !== linha.congregacao.id) linha.destinoAnterior = destino;
  }
  const vagas = linhas.filter(l => l.situacao === 'vago');
  const aguardando = linhas.filter(l => l.situacao === 'aguardando');
  const fica = linhas.filter(l => l.situacao === 'permanece');
  const novos = comDirigente.filter(l => l.situacao === 'novo');
  const remanejados = comDirigente.filter(l => l.situacao === 'remanejado');
  const disponiveis = db.pessoas.filter(p => p.ativo !== false && !destinoPorPessoa.has(p.id));
  // eram dirigentes no ano anterior, a congregação já foi decidida e eles não estão em nenhuma
  const sairam = linhas.filter(l => l.anterior && l.situacao !== 'aguardando' && !destinoPorPessoa.has(l.anterior.id))
    .map(l => ({ pessoa: l.anterior, congregacao: l.congregacao }));
  const porSituacao = {};
  for (const k of Object.keys(SITUACOES)) porSituacao[k] = linhas.filter(l => l.situacao === k);

  // garantia extra: o mesmo nome em mais de um lugar
  const duplicados = [];
  const visto = new Map();
  for (const l of comDirigente) {
    const k = normalizar(l.pessoa.nome);
    if (visto.has(k)) duplicados.push({ nome: l.pessoa.nome, congregacoes: [visto.get(k), l.congregacao.nome] });
    else visto.set(k, l.congregacao.nome);
  }
  return { total: congs.length, linhas, comDirigente, vagas, aguardando, fica, novos, remanejados,
           disponiveis, sairam, dirigiuAntes, porSituacao, duplicados };
}

// ---------------------------------------------------------------- operações
// Cada operação muda o "db" local e devolve o mesmo resultado que o banco devolve.
function exigirAberto(db, anoId) {
  const a = porId(db.anos, anoId);
  if (!a) throw new Error('Ano não encontrado.');
  if (a.status !== 'aberto') throw new Error('Este ano está fechado. Reabra o ano para fazer alterações.');
  return a;
}
function gravarAlocacao(db, anoId, congId, pessoaId, situacao) {
  let al = alocacao(db, anoId, congId);
  if (!al) { al = { id: uuid(), ano_id: anoId, congregacao_id: congId, observacao: null }; db.alocacoes.push(al); }
  al.pessoa_id = pessoaId; al.situacao = situacao; al.atualizado_em = new Date().toISOString();
  return al;
}
const nomeCong = (db, id) => porId(db.congregacoes, id)?.nome ?? null;

export const rpc = {
  cadastrar_obreiro_lider(db, { p_ano_id, p_departamento_id, p_lider_id, p_obreiro_id, p_nome, p_funcao }) {
    const ano = exigirAberto(db, p_ano_id);
    const departamento = porId(db.departamentos, p_departamento_id);
    if (!departamento || departamento.ativo === false) throw new Error('Departamento indisponível.');
    const nome = limparNome(p_nome);
    if (nome.length < 3) throw new Error('Informe o nome do obreiro.');
    const pessoa = pessoaPorNome(db, nome);
    if (pessoa?.ativo === false) throw new Error('Este obreiro está inativo no cadastro.');
    const lider = porId(db.lideres, p_lider_id);
    if (lider && (lider.ano_id !== p_ano_id || lider.departamento_id !== p_departamento_id)) {
      throw new Error('Liderança de outro departamento ou ano.');
    }
    const lideres = lideresDe(db, p_ano_id, p_departamento_id);
    if (pessoa && lideres.some(l => l.pessoa_id === pessoa.id && l.id !== p_lider_id)) {
      throw new Error('Este obreiro já é líder neste departamento.');
    }
    if (!pessoa) db.pessoas.push({ id: p_obreiro_id, nome, ativo: true, novo_em_ano: ano.ano });
    aplicarTabela(db, { tipo: 'upsert', tabela: 'lideres', linha: {
      id: p_lider_id, ano_id: p_ano_id, departamento_id: p_departamento_id, nome: pessoa?.nome || nome,
      pessoa_id: pessoa?.id || p_obreiro_id, funcao: p_funcao || null,
      ordem: lider?.ordem ?? Math.max(0, ...lideres.map(l => l.ordem || 0)) + 1,
    } });
  },
  vincular_vice_dirigente(db, { p_ano_id, p_congregacao_id, p_ativo, p_pessoa_id }) {
    const pessoa = p_pessoa_id && porId(db.pessoas, p_pessoa_id);
    if (p_pessoa_id && (!pessoa || pessoa.ativo === false)) throw new Error('Selecione um obreiro ativo do cadastro.');
    rpc.definir_vice_dirigente(db, { p_ano_id, p_congregacao_id, p_nome: p_ativo ? pessoa?.nome || '' : null });
    const al = alocacao(db, p_ano_id, p_congregacao_id);
    if (al) al.vice_pessoa_id = p_ativo ? p_pessoa_id : null;
  },
  definir_vice_dirigente(db, { p_ano_id, p_congregacao_id, p_nome }) {
    exigirAberto(db, p_ano_id);
    const al = alocacao(db, p_ano_id, p_congregacao_id);
    if (al) al.vice_dirigente = p_nome;
    else if (p_nome !== null) gravarAlocacao(db, p_ano_id, p_congregacao_id, null, 'aguardando').vice_dirigente = p_nome;
  },
  definir_dirigente(db, { p_ano_id, p_congregacao_id, p_nome, p_pessoa_id }) {
    const ano = exigirAberto(db, p_ano_id);
    const nome = limparNome(p_nome);
    if (!p_pessoa_id && !nome) return rpc.limpar_congregacao(db, { p_ano_id, p_congregacao_id });
    let pessoa = (p_pessoa_id && porId(db.pessoas, p_pessoa_id)) || pessoaPorNome(db, nome);
    let novoCadastro = false;
    if (!pessoa) {
      pessoa = { id: uuid(), nome, nome_completo: null, cargo: null, congregacao_id: null, ativo: true,
                 novo_em_ano: ano.ano, observacao: null, criado_em: new Date().toISOString() };
      db.pessoas.push(pessoa); novoCadastro = true;
    } else pessoa.ativo = true;

    const anterior = alocacao(db, p_ano_id, p_congregacao_id)?.pessoa_id || null;
    if (anterior === pessoa.id) return { pessoa_id: pessoa.id, nome: pessoa.nome, sem_mudanca: true };

    let saiuDe = null, vagou = null;
    const origem = db.alocacoes.find(a => a.ano_id === p_ano_id && a.pessoa_id === pessoa.id && a.congregacao_id !== p_congregacao_id);
    if (origem) { origem.pessoa_id = null; origem.situacao = 'vago'; saiuDe = nomeCong(db, origem.congregacao_id); }

    const prev = anoAnterior(db, p_ano_id);
    const congPrev = prev ? alocacaoDaPessoa(db, prev.id, pessoa.id)?.congregacao_id : null;
    let situacao = 'novo';
    if (congPrev === p_congregacao_id) situacao = 'permanece';
    else if (congPrev) {
      situacao = 'remanejado';
      const al = alocacao(db, p_ano_id, congPrev);
      if (al && !al.pessoa_id && al.situacao === 'aguardando') { al.situacao = 'vago'; vagou = nomeCong(db, congPrev); }
    }
    gravarAlocacao(db, p_ano_id, p_congregacao_id, pessoa.id, situacao);
    return { pessoa_id: pessoa.id, nome: pessoa.nome, novo_cadastro: novoCadastro, situacao,
             saiu_de: saiuDe, vagou, anterior: anterior ? porId(db.pessoas, anterior)?.nome : null };
  },

  // botão "Vaga" e ✕ do dirigente escolhido
  limpar_congregacao(db, { p_ano_id, p_congregacao_id }) {
    exigirAberto(db, p_ano_id);
    const al = alocacao(db, p_ano_id, p_congregacao_id);
    const anterior = al?.pessoa_id ? porId(db.pessoas, al.pessoa_id)?.nome : null;
    gravarAlocacao(db, p_ano_id, p_congregacao_id, null, 'vago');
    return { anterior };
  },

  decidir_fica(db, { p_ano_id, p_congregacao_id }) {
    exigirAberto(db, p_ano_id);
    const p = dirigenteAnterior(db, p_ano_id, p_congregacao_id);
    if (!p) throw new Error('Esta congregação não tinha dirigente no ano anterior.');
    const outra = db.alocacoes.find(a => a.ano_id === p_ano_id && a.pessoa_id === p.id && a.congregacao_id !== p_congregacao_id);
    if (outra) throw new Error(`${p.nome} já foi escolhido para ${nomeCong(db, outra.congregacao_id)}. Desfaça lá primeiro.`);
    const antes = alocacao(db, p_ano_id, p_congregacao_id)?.pessoa_id;
    gravarAlocacao(db, p_ano_id, p_congregacao_id, p.id, 'permanece');
    return { nome: p.nome, anterior: antes && antes !== p.id ? porId(db.pessoas, antes)?.nome : null };
  },

  restaurar_alocacoes(db, { p_ano_id, p_estado }) {
    exigirAberto(db, p_ano_id);
    const ids = new Set(p_estado.map(x => x.congregacao_id));
    const ocupados = new Set(db.alocacoes.filter(a => a.ano_id === p_ano_id && a.pessoa_id && !ids.has(a.congregacao_id)).map(a => a.pessoa_id));
    if (p_estado.some(x => x.pessoa_id && ocupados.has(x.pessoa_id)))
      throw new Error('Não foi possível desfazer: um dos nomes já está em outra congregação neste ano.');
    for (const x of p_estado) gravarAlocacao(db, p_ano_id, x.congregacao_id, x.pessoa_id || null, x.situacao);
  },

  adicionar_espera(db, { p_nome, p_observacao }) {
    const nome = limparNome(p_nome);
    if (!nome) throw new Error('Informe um nome.');
    const p = pessoaPorNome(db, nome);
    if (p) { p.ativo = true; if (p_observacao) p.observacao = p_observacao; return { pessoa_id: p.id, nome: p.nome, ja_existia: true }; }
    const aberto = anosOrdenados(db).find(a => a.status === 'aberto');
    const n = { id: uuid(), nome, nome_completo: null, cargo: null, congregacao_id: null, ativo: true,
                observacao: p_observacao || null, novo_em_ano: aberto?.ano ?? null, criado_em: new Date().toISOString() };
    db.pessoas.push(n);
    return { pessoa_id: n.id, nome: n.nome, ja_existia: false };
  },

  abrir_ano(db, { p_ano, p_data }) {
    if (db.anos.some(a => a.ano === p_ano)) throw new Error(`O ano ${p_ano} já existe.`);
    const base = db.anos.filter(a => a.ano < p_ano).sort((x, y) => y.ano - x.ano)[0];
    const id = Math.max(0, ...db.anos.map(a => a.id)) + 1;
    db.anos.push({ id, ano: p_ano, data_culto: p_data, status: 'aberto', snapshot: null });
    for (const c of congregacoesAtivas(db))
      db.alocacoes.push({ id: uuid(), ano_id: id, congregacao_id: c.id, pessoa_id: null, situacao: 'aguardando' });
    if (base) for (const l of db.lideres.filter(l => l.ano_id === base.id))
      db.lideres.push({ ...l, id: uuid(), ano_id: id });
    return id;
  },

  fechar_ano(db, { p_ano_id }) {
    const a = porId(db.anos, p_ano_id);
    a.snapshot = listaFinal(db, p_ano_id); a.status = 'fechado'; a.fechado_em = new Date().toISOString();
  },
  // Recomeçar: todas as congregações voltam a "aguardando decisão";
  // com p_lideres, os líderes dos departamentos voltam a ser os do ano anterior
  recomecar_ano(db, { p_ano_id, p_lideres = true }) {
    exigirAberto(db, p_ano_id);
    for (const pr of promocoesDoAno(db, p_ano_id)) { const p = porId(db.pessoas, pr.pessoa_id); if (p) p.cargo = pr.cargo_anterior; }
    db.promocoes = (db.promocoes || []).filter(x => x.ano_id !== p_ano_id);
    for (const a of db.alocacoes) if (a.ano_id === p_ano_id) { a.pessoa_id = null; a.situacao = 'aguardando'; }
    if (p_lideres) {
      const base = anoAnterior(db, p_ano_id);
      const ativos = new Set(db.departamentos.filter(d => d.ativo !== false).map(d => d.id));
      db.lideres = db.lideres.filter(l => l.ano_id !== p_ano_id);
      if (base) for (const l of db.lideres.filter(l => l.ano_id === base.id && ativos.has(l.departamento_id)))
        db.lideres.push({ ...l, id: uuid(), ano_id: p_ano_id });
    }
  },
  promover_obreiro(db, { p_ano_id, p_pessoa_id, p_cargo_novo }) {
    exigirAberto(db, p_ano_id);
    const novo = limparNome(p_cargo_novo);
    if (!novo) throw new Error('Escolha o novo cargo.');
    const p = porId(db.pessoas, p_pessoa_id);
    if (!p) throw new Error('Obreiro não encontrado.');
    db.promocoes = db.promocoes || [];
    const pr = promocaoDe(db, p_ano_id, p.id);
    const anterior = pr ? pr.cargo_anterior : p.cargo;
    if (pr) {
      if (normalizar(novo) === normalizar(pr.cargo_anterior || '')) db.promocoes.splice(db.promocoes.indexOf(pr), 1);
      else pr.cargo_novo = novo;
    } else {
      if (normalizar(novo) === normalizar(p.cargo || '')) throw new Error(`${p.nome} já é ${novo}.`);
      db.promocoes.push({ id: uuid(), ano_id: p_ano_id, pessoa_id: p.id, cargo_anterior: p.cargo || null, cargo_novo: novo, criado_em: new Date().toISOString() });
    }
    p.cargo = novo;
    return { nome: p.nome, cargo_anterior: anterior, cargo_novo: novo };
  },
  desfazer_promocao(db, { p_ano_id, p_pessoa_id }) {
    exigirAberto(db, p_ano_id);
    const pr = promocaoDe(db, p_ano_id, p_pessoa_id); if (!pr) return;
    const p = porId(db.pessoas, p_pessoa_id); if (p) p.cargo = pr.cargo_anterior;
    db.promocoes.splice(db.promocoes.indexOf(pr), 1);
  },

  reabrir_ano(db, { p_ano_id }) { porId(db.anos, p_ano_id).status = 'aberto'; },

  configuracao_inicial(db, { p_ano_base, p_linhas, p_ano_novo, p_data }) {
    if (db.anos.length) throw new Error('A configuração inicial já foi feita.');
    db.anos.push({ id: 1, ano: p_ano_base, data_culto: null, status: 'aberto', snapshot: null });
    rpc.importar_lista(db, { p_ano_id: 1, p_linhas });
    rpc.fechar_ano(db, { p_ano_id: 1 });
    return rpc.abrir_ano(db, { p_ano: p_ano_novo, p_data });
  },

  importar_lista(db, { p_ano_id, p_linhas }) {
    let ordem = Math.max(0, ...db.congregacoes.map(c => c.ordem || 0));
    let n = 0;
    for (const r of p_linhas) {
      const nomeC = limparNome(r.congregacao); if (!nomeC) continue;
      let c = db.congregacoes.find(x => normalizar(x.nome) === normalizar(nomeC));
      if (!c) { c = { id: uuid(), nome: nomeC, area: limparNome(r.area) || null, ordem: ++ordem, ativa: true }; db.congregacoes.push(c); }
      else if (limparNome(r.area)) { c.area = limparNome(r.area); c.ativa = true; }
      const nomeD = limparNome(r.dirigente);
      let p = null;
      if (nomeD) {
        p = pessoaPorNome(db, nomeD);
        if (!p) { p = { id: uuid(), nome: nomeD, nome_completo: null, cargo: null, congregacao_id: null, ativo: true, criado_em: new Date().toISOString() }; db.pessoas.push(p); }
        if (limparNome(r.nome_completo)) p.nome_completo = limparNome(r.nome_completo);
        if (limparNome(r.cargo)) p.cargo = limparNome(r.cargo);
        for (const a of db.alocacoes) if (a.ano_id === p_ano_id && a.pessoa_id === p.id) a.pessoa_id = null;
      }
      gravarAlocacao(db, p_ano_id, c.id, p?.id || null, p ? 'permanece' : 'aguardando');
      n++;
    }
    return { linhas: n };
  },

  importar_obreiros(db, { p_linhas }) {
    let novos = 0, atualizados = 0;
    for (const r of p_linhas) {
      const nome = limparNome(r.nome); if (!nome) continue;
      const c = limparNome(r.congregacao) ? db.congregacoes.find(x => normalizar(x.nome) === normalizar(r.congregacao)) : null;
      const p = pessoaPorNome(db, nome);
      if (!p) {
        db.pessoas.push({ id: uuid(), nome, nome_completo: limparNome(r.nome_completo) || null, cargo: limparNome(r.cargo) || null,
          congregacao_id: c?.id || null, ativo: true, novo_em_ano: null, observacao: null, criado_em: new Date().toISOString() });
        novos++;
      } else {
        if (limparNome(r.nome_completo)) p.nome_completo = limparNome(r.nome_completo);
        if (limparNome(r.cargo)) p.cargo = limparNome(r.cargo);
        if (c) p.congregacao_id = c.id;
        p.ativo = true; atualizados++;
      }
    }
    return { novos, atualizados };
  },
};

// Operações genéricas de tabela (cadastros simples)
export function aplicarTabela(db, op) {
  if (op.tabela === 'configuracoes') { Object.assign(db.configuracoes, op.patch || op.linha); return; }
  const lista = db[op.tabela];
  if (!lista) return;                       // tabela que não fica no aparelho (ex.: acessos)
  if (op.tipo === 'upsert') {
    const atual = porId(lista, op.linha.id);
    if (op.tabela === 'pessoas') {
      if (!limparNome(op.linha.nome)) throw new Error('O nome não pode ficar vazio.');
      const outro = pessoaPorNome(db, op.linha.nome);
      if (outro && outro.id !== op.linha.id) throw new Error(`Já existe um cadastro com o nome "${outro.nome}".`);
    }
    if (atual) Object.assign(atual, op.linha); else lista.push({ ...op.linha });
  } else if (op.tipo === 'update') {
    if (op.tabela === 'pessoas' && op.patch.nome != null) {
      if (!limparNome(op.patch.nome)) throw new Error('O nome não pode ficar vazio.');
      const outro = pessoaPorNome(db, op.patch.nome);
      if (outro && outro.id !== op.id) throw new Error(`Já existe um cadastro com o nome "${outro.nome}".`);
    }
    const atual = porId(lista, op.id);
    const cargoAntes = atual?.cargo ?? null;
    if (atual) Object.assign(atual, op.patch);
    if (op.tabela === 'pessoas' && atual && 'cargo' in op.patch && (op.patch.cargo ?? null) !== cargoAntes) ajustarPromocao(db, atual);
  } else if (op.tipo === 'delete') {
    const i = lista.findIndex(x => x.id === op.id); if (i >= 0) lista.splice(i, 1);
    if (op.tabela === 'departamentos') db.lideres = db.lideres.filter(l => l.departamento_id !== op.id);
  }
}

// Igual ao gatilho do banco: se o cargo de um promovido muda por fora do "Promover",
// a promoção do ano aberto acompanha (some se voltou ao cargo de antes).
function ajustarPromocao(db, p) {
  const abertos = new Set(db.anos.filter(a => a.status === 'aberto').map(a => a.id));
  db.promocoes = (db.promocoes || []).filter(pr => {
    if (pr.pessoa_id !== p.id || !abertos.has(pr.ano_id)) return true;
    if (!p.cargo || normalizar(p.cargo) === normalizar(pr.cargo_anterior || '')) return false;
    pr.cargo_novo = p.cargo; return true;
  });
}

export function aplicar(db, op) {
  if (op.tipo === 'rpc') {
    if (!rpc[op.fn]) return null;          // operações só do servidor
    return rpc[op.fn](db, op.args);
  }
  return aplicarTabela(db, op);
}

// Lista final (mesmo formato do snapshot gravado no banco ao fechar o ano).
// O dirigente e os líderes saem com a sigla do cargo: "Pb. Fulano".
export function listaFinal(db, anoId) {
  const a = porId(db.anos, anoId);
  return {
    ano: a?.ano, data_culto: a?.data_culto, gerado_em: new Date().toISOString(),
    congregacoes: congregacoesAtivas(db).map(c => {
      const al = alocacao(db, anoId, c.id);
      const p = al?.pessoa_id ? porId(db.pessoas, al.pessoa_id) : null;
      return { nome: c.nome, area: c.area || null, ordem: c.ordem,
               vice_dirigente: nomeNoAno(db, porId(db.pessoas, al?.vice_pessoa_id), anoId) || al?.vice_dirigente || null,
               dirigente: p ? nomeComCargo(p) : null,
               observacao_pulpito: al?.observacao_pulpito || null,
               situacao: al?.situacao || 'aguardando' };
    }),
    departamentos: departamentosAtivos(db).map(d => ({
      nome: [porId(db.departamentos, d.departamento_pai_id)?.nome, d.nome].filter(Boolean).join(' — '), tipo: d.tipo, ordem: d.ordem, pendente: !!d.pendente,
      observacao: d.observacao || null,
      lideres: lideresDe(db, anoId, d.id).map(l => nomeLider(db, l)),
    })),
    promocoes: promocoesDoAno(db, anoId).map(pr => {
      const p = porId(db.pessoas, pr.pessoa_id);
      return { nome: p?.nome || '', cargo_anterior: pr.cargo_anterior, cargo_novo: pr.cargo_novo,
               congregacao: p?.congregacao_id ? porId(db.congregacoes, p.congregacao_id)?.nome || null : null };
    }).sort((a, b) => ordemPromocao(a) - ordemPromocao(b) || a.nome.localeCompare(b.nome, 'pt-BR')),
  };
}

// Lê a lista colada/importada: "Congregação ; Dirigente ; Área ; Cargo" (também aceita tab ou " - ")
export function lerListaTexto(texto) {
  return String(texto).split(/\r?\n/).map(l => l.trim()).filter(Boolean)
    .map(l => {
      let partes = l.includes('\t') ? l.split('\t') : l.includes(';') ? l.split(';') : l.split(/\s+[–—-]\s+/);
      partes = partes.map(s => s.trim());
      return { congregacao: partes[0] || '', dirigente: partes[1] || '', area: partes[2] || '', cargo: partes[3] || '' };
    })
    .filter(r => r.congregacao && !/^congrega[cç][aã]o$/i.test(r.congregacao));
}
