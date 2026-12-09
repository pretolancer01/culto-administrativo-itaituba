// Regras do sistema em JavaScript puro.
// Espelham as funções do banco (supabase/schema.sql) para que a tela responda
// na hora, mesmo sem internet. O banco continua sendo a autoridade final.

export const SITUACOES = {
  a_definir: 'A definir',
  permanece: 'Permanece',
  remanejado: 'Remanejado',
  novo: 'Novo dirigente',
  aguardando_ligacao: 'Aguardando ligação',
  confirmado: 'Confirmado',
};

export function normalizar(t) {
  return String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().trim().replace(/\s+/g, ' ');
}
export function limparNome(t) { return String(t ?? '').trim().replace(/\s+/g, ' '); }

export function uuid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

export function vazio() {
  return { configuracoes: {}, anos: [], congregacoes: [], pessoas: [], alocacoes: [],
           departamentos: [], lideres: [] };
}

// ---------------------------------------------------------------- consultas
export const porId = (lista, id) => lista.find(x => x.id === id);
export const congregacoesAtivas = db =>
  db.congregacoes.filter(c => c.ativa !== false)
    .sort((a, b) => (a.ordem - b.ordem) || a.nome.localeCompare(b.nome, 'pt-BR'));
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

// Sugestões do autocomplete: busca por qualquer parte do nome, sem acento.
export function sugestoes(db, anoId, texto, limite = 8) {
  const t = normalizar(texto);
  if (!t) return [];
  const partes = t.split(' ');
  return db.pessoas
    .filter(p => { const n = normalizar(p.nome); return partes.every(x => n.includes(x)); })
    .map(p => {
      const al = alocacaoDaPessoa(db, anoId, p.id);
      const cong = al ? porId(db.congregacoes, al.congregacao_id) : null;
      const n = normalizar(p.nome);
      return { pessoa: p, congregacao: cong, score: (n.startsWith(t) ? 0 : 1) + (p.ativo === false ? 2 : 0) };
    })
    .sort((a, b) => a.score - b.score || a.pessoa.nome.localeCompare(b.pessoa.nome, 'pt-BR'))
    .slice(0, limite);
}

// Resumo ao vivo da tela inicial
export function resumo(db, anoId) {
  const congs = congregacoesAtivas(db);
  const prev = anoAnterior(db, anoId);
  const dirigiuAntes = new Set(prev ? db.alocacoes.filter(a => a.ano_id === prev.id && a.pessoa_id).map(a => a.pessoa_id) : []);
  const linhas = congs.map(c => {
    const al = alocacao(db, anoId, c.id);
    const p = al?.pessoa_id ? porId(db.pessoas, al.pessoa_id) : null;
    return { congregacao: c, alocacao: al, pessoa: p };
  });
  const comDirigente = linhas.filter(l => l.pessoa);
  const vazias = linhas.filter(l => !l.pessoa);
  const alocados = new Set(comDirigente.map(l => l.pessoa.id));
  const standby = db.pessoas.filter(p => p.ativo !== false && !alocados.has(p.id))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const ficaramDeFora = standby.filter(p => dirigiuAntes.has(p.id));
  const listaEspera = standby.filter(p => !dirigiuAntes.has(p.id));
  const novos = comDirigente.filter(l => !dirigiuAntes.has(l.pessoa.id));
  const definidas = comDirigente.filter(l => l.alocacao.situacao !== 'a_definir');
  const porSituacao = {};
  for (const k of Object.keys(SITUACOES)) porSituacao[k] = [];
  for (const l of linhas) porSituacao[l.pessoa ? l.alocacao.situacao : 'a_definir'].push(l);

  // garantia extra: o mesmo nome em mais de um lugar
  const duplicados = [];
  const visto = new Map();
  for (const l of comDirigente) {
    const k = normalizar(l.pessoa.nome);
    if (visto.has(k)) duplicados.push({ nome: l.pessoa.nome, congregacoes: [visto.get(k), l.congregacao.nome] });
    else visto.set(k, l.congregacao.nome);
  }
  return { total: congs.length, linhas, comDirigente, vazias, standby, ficaramDeFora, listaEspera,
           novos, definidas, porSituacao, duplicados };
}

// ---------------------------------------------------------------- operações
// Cada operação muda o "db" local e devolve o mesmo resultado que o banco devolve.
function exigirAberto(db, anoId) {
  const a = porId(db.anos, anoId);
  if (!a) throw new Error('Ano não encontrado.');
  if (a.status !== 'aberto') throw new Error('Este ano está fechado. Reabra o ano para fazer alterações.');
  return a;
}

export const rpc = {
  definir_dirigente(db, { p_ano_id, p_congregacao_id, p_nome, p_pessoa_id }) {
    const ano = exigirAberto(db, p_ano_id);
    const nome = limparNome(p_nome);
    if (!p_pessoa_id && !nome) return rpc.limpar_congregacao(db, { p_ano_id, p_congregacao_id });
    let pessoa = (p_pessoa_id && porId(db.pessoas, p_pessoa_id)) || pessoaPorNome(db, nome);
    let novoCadastro = false;
    if (!pessoa) {
      pessoa = { id: uuid(), nome, ativo: true, novo_em_ano: ano.ano, observacao: null, criado_em: new Date().toISOString() };
      db.pessoas.push(pessoa); novoCadastro = true;
    } else pessoa.ativo = true;

    let destino = alocacao(db, p_ano_id, p_congregacao_id);
    const anterior = destino?.pessoa_id || null;
    if (anterior === pessoa.id) return { pessoa_id: pessoa.id, nome: pessoa.nome, sem_mudanca: true };

    let saiuDe = null;
    const origem = db.alocacoes.find(a => a.ano_id === p_ano_id && a.pessoa_id === pessoa.id && a.congregacao_id !== p_congregacao_id);
    if (origem) { origem.pessoa_id = null; origem.situacao = 'a_definir'; saiuDe = porId(db.congregacoes, origem.congregacao_id)?.nome; }

    const prev = anoAnterior(db, p_ano_id);
    let situacao = 'novo';
    if (prev && db.alocacoes.some(a => a.ano_id === prev.id && a.congregacao_id === p_congregacao_id && a.pessoa_id === pessoa.id)) situacao = 'permanece';
    else if (prev && db.alocacoes.some(a => a.ano_id === prev.id && a.pessoa_id === pessoa.id)) situacao = 'remanejado';

    if (!destino) {
      destino = { id: uuid(), ano_id: p_ano_id, congregacao_id: p_congregacao_id, observacao: null };
      db.alocacoes.push(destino);
    }
    destino.pessoa_id = pessoa.id; destino.situacao = situacao;
    destino.atualizado_em = new Date().toISOString();
    return { pessoa_id: pessoa.id, nome: pessoa.nome, novo_cadastro: novoCadastro, situacao,
             saiu_de: saiuDe, anterior: anterior ? porId(db.pessoas, anterior)?.nome : null };
  },

  limpar_congregacao(db, { p_ano_id, p_congregacao_id }) {
    exigirAberto(db, p_ano_id);
    const al = alocacao(db, p_ano_id, p_congregacao_id);
    const anterior = al?.pessoa_id ? porId(db.pessoas, al.pessoa_id)?.nome : null;
    if (al) { al.pessoa_id = null; al.situacao = 'a_definir'; }
    return { anterior };
  },

  adicionar_espera(db, { p_nome, p_observacao }) {
    const nome = limparNome(p_nome);
    if (!nome) throw new Error('Informe um nome.');
    const p = pessoaPorNome(db, nome);
    if (p) { p.ativo = true; if (p_observacao) p.observacao = p_observacao; return { pessoa_id: p.id, nome: p.nome, ja_existia: true }; }
    const aberto = anosOrdenados(db).find(a => a.status === 'aberto');
    const n = { id: uuid(), nome, ativo: true, observacao: p_observacao || null, novo_em_ano: aberto?.ano ?? null, criado_em: new Date().toISOString() };
    db.pessoas.push(n);
    return { pessoa_id: n.id, nome: n.nome, ja_existia: false };
  },

  abrir_ano(db, { p_ano, p_data }) {
    if (db.anos.some(a => a.ano === p_ano)) throw new Error(`O ano ${p_ano} já existe.`);
    const base = db.anos.filter(a => a.ano < p_ano).sort((x, y) => y.ano - x.ano)[0];
    const id = Math.max(0, ...db.anos.map(a => a.id)) + 1;
    db.anos.push({ id, ano: p_ano, data_culto: p_data, status: 'aberto', snapshot: null });
    for (const c of congregacoesAtivas(db)) {
      const al = base ? alocacao(db, base.id, c.id) : null;
      db.alocacoes.push({ id: uuid(), ano_id: id, congregacao_id: c.id, pessoa_id: al?.pessoa_id || null, situacao: 'a_definir' });
    }
    if (base) for (const l of db.lideres.filter(l => l.ano_id === base.id))
      db.lideres.push({ ...l, id: uuid(), ano_id: id });
    return id;
  },

  fechar_ano(db, { p_ano_id }) {
    const a = porId(db.anos, p_ano_id);
    a.snapshot = listaFinal(db, p_ano_id); a.status = 'fechado'; a.fechado_em = new Date().toISOString();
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
        if (!p) { p = { id: uuid(), nome: nomeD, ativo: true, criado_em: new Date().toISOString() }; db.pessoas.push(p); }
        for (const a of db.alocacoes) if (a.ano_id === p_ano_id && a.pessoa_id === p.id) a.pessoa_id = null;
      }
      let al = alocacao(db, p_ano_id, c.id);
      if (!al) { al = { id: uuid(), ano_id: p_ano_id, congregacao_id: c.id }; db.alocacoes.push(al); }
      al.pessoa_id = p?.id || null; al.situacao = p ? 'confirmado' : 'a_definir';
      n++;
    }
    return { linhas: n };
  },
};

// Operações genéricas de tabela (cadastros simples)
export function aplicarTabela(db, op) {
  const lista = op.tabela === 'configuracoes' ? null : db[op.tabela];
  if (op.tabela === 'configuracoes') { Object.assign(db.configuracoes, op.patch || op.linha); return; }
  if (op.tipo === 'upsert') {
    const atual = porId(lista, op.linha.id);
    if (op.tabela === 'pessoas') {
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
    const atual = porId(lista, op.id); if (atual) Object.assign(atual, op.patch);
  } else if (op.tipo === 'delete') {
    const i = lista.findIndex(x => x.id === op.id); if (i >= 0) lista.splice(i, 1);
    if (op.tabela === 'departamentos') db.lideres = db.lideres.filter(l => l.departamento_id !== op.id);
  }
}

export function aplicar(db, op) {
  if (op.tipo === 'rpc') {
    if (!rpc[op.fn]) return null;          // operações só do servidor
    return rpc[op.fn](db, op.args);
  }
  return aplicarTabela(db, op);
}

// Lista final (mesmo formato do snapshot gravado no banco ao fechar o ano)
export function listaFinal(db, anoId) {
  const a = porId(db.anos, anoId);
  return {
    ano: a?.ano, data_culto: a?.data_culto, gerado_em: new Date().toISOString(),
    congregacoes: congregacoesAtivas(db).map(c => {
      const al = alocacao(db, anoId, c.id);
      return { nome: c.nome, area: c.area || null, ordem: c.ordem,
               dirigente: al?.pessoa_id ? porId(db.pessoas, al.pessoa_id)?.nome : null,
               situacao: al?.situacao || 'a_definir' };
    }),
    departamentos: departamentosAtivos(db).map(d => ({
      nome: d.nome, tipo: d.tipo, ordem: d.ordem, pendente: !!d.pendente,
      lideres: lideresDe(db, anoId, d.id).map(l => l.nome),
    })),
  };
}

// Lê a lista colada/importada: "Congregação ; Dirigente ; Área" (também aceita tab ou " - ")
export function lerListaTexto(texto) {
  return String(texto).split(/\r?\n/).map(l => l.trim()).filter(Boolean)
    .map(l => {
      let partes = l.includes('\t') ? l.split('\t') : l.includes(';') ? l.split(';') : l.split(/\s+[–—-]\s+/);
      partes = partes.map(s => s.trim());
      return { congregacao: partes[0] || '', dirigente: partes[1] || '', area: partes[2] || '' };
    })
    .filter(r => r.congregacao && !/^congrega[cç][aã]o$/i.test(r.congregacao));
}
