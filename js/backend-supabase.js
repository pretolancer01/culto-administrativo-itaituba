// Conexão com o banco online (Supabase). As chaves vêm de config.js,
// que é gerado na publicação a partir dos segredos do GitHub (nunca fica no repositório).
//
// Dois jeitos de entrar:
//  * editor: e-mail e senha (Supabase Auth) — pode alterar
//  * leitura: código de acesso do pastor — só vê, ao vivo (consulta a cada poucos segundos)
const TABELAS = ['anos', 'congregacoes', 'pessoas', 'alocacoes', 'departamentos', 'lideres', 'promocoes', 'eventos_campo'];
const CHAVE_CODIGO = 'culto-adm-codigo';
const INTERVALO_LEITURA = 4000;

export function criarBackendSupabase(cfg) {
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: 'culto-adm-auth' },
    realtime: { params: { eventsPerSecond: 5 } },
  });

  const erro = (e) => {
    if (!e) return;
    const msg = e.message || String(e);
    const rede = /fetch|network|Failed|timeout|ERR_|Load failed/i.test(msg) || (!e.code && !navigator.onLine);
    const err = new Error(traduzir(msg)); err.rede = rede; err.code = e.code; throw err;
  };

  async function todas(tabela) {
    const linhas = [];
    for (let de = 0; ; de += 1000) {
      const { data, error } = await sb.from(tabela).select('*').range(de, de + 999);
      erro(error); linhas.push(...data);
      if (data.length < 1000) return linhas;
    }
  }

  // ---- modo leitura (código)
  let codigo = localStorage.getItem(CHAVE_CODIGO) || null;
  let leitura = null;            // { versao, nome, db }
  async function lerComCodigo(cod, versao = null) {
    const { data, error } = await sb.rpc('leitura_dados', { p_codigo: cod, p_versao: versao });
    erro(error);
    if (data?.erro) { const e = new Error(data.erro); e.revogado = !!data.invalido; throw e; }
    return data;
  }

  return {
    nome: 'online',
    get papel() { return codigo ? 'leitura' : 'editor'; },

    async sessao() {
      if (codigo) return { papel: 'leitura', nome: localStorage.getItem(CHAVE_CODIGO + '-nome') || '' };
      const { data } = await sb.auth.getSession();
      return data.session ? { papel: 'editor', email: data.session.user.email } : null;
    },
    async entrar(email, senha) {
      const { data, error } = await sb.auth.signInWithPassword({ email, password: senha });
      erro(error); return { papel: 'editor', email: data.user.email };
    },
    async entrarCodigo(cod) {
      const r = await lerComCodigo(cod);
      codigo = cod; leitura = r;
      localStorage.setItem(CHAVE_CODIGO, cod);
      localStorage.setItem(CHAVE_CODIGO + '-nome', r.nome || '');
      return { papel: 'leitura', nome: r.nome };
    },
    async sair() {
      if (codigo) { codigo = null; leitura = null; localStorage.removeItem(CHAVE_CODIGO); localStorage.removeItem(CHAVE_CODIGO + '-nome'); return; }
      await sb.auth.signOut();
    },
    async trocarSenha(nova) { const { error } = await sb.auth.updateUser({ password: nova }); erro(error); },
    async recuperarSenha(email) {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split('#')[0] });
      erro(error);
    },
    onAuth(cb) { sb.auth.onAuthStateChange((ev, s) => cb(ev, s)); },

    async autorizado() {
      if (codigo) return true;
      const { data, error } = await sb.from('usuarios_autorizados').select('email');
      erro(error); return data.length > 0;
    },

    async carregar() {
      if (codigo) {
        if (!leitura?.db) leitura = await lerComCodigo(codigo);
        return JSON.parse(JSON.stringify(leitura.db));
      }
      const [cfgRes, ...listas] = await Promise.all([
        sb.from('configuracoes').select('*').eq('id', 1).maybeSingle(),
        ...TABELAS.map(todas),
      ]);
      erro(cfgRes.error);
      const db = { configuracoes: cfgRes.data || {} };
      TABELAS.forEach((t, i) => { db[t] = listas[i]; });
      return db;
    },

    async executar(op) {
      if (codigo) throw new Error('Modo leitura: este acesso não pode alterar nada.');
      if (op.tipo === 'evento') {
        const tabela = sb.from('eventos_campo');
        const { anterior, novo } = op;
        if (!anterior) {
          const { error } = await tabela.insert(novo);
          erro(error);
          return;
        }
        const acao = novo ? tabela.update({ ...novo, revisao: crypto.randomUUID() }) : tabela.delete();
        const { data, error } = await acao.eq('id', anterior.id).eq('revisao', anterior.revisao).select('id');
        erro(error);
        if (!data.length) throw new Error('O evento mudou em outro aparelho. Atualize a agenda.');
        return;
      }
      let r;
      if (op.tipo === 'rpc') r = await sb.rpc(op.fn, op.args);
      else if (op.tabela === 'configuracoes') r = await sb.from('configuracoes').update(op.patch).eq('id', 1);
      else if (op.tipo === 'upsert') r = await sb.from(op.tabela).upsert(op.linha);
      else if (op.tipo === 'update') r = await sb.from(op.tabela).update(op.patch).eq('id', op.id);
      else if (op.tipo === 'delete') r = await sb.from(op.tabela).delete().eq('id', op.id);
      erro(r.error); return r.data;
    },

    // avisa quando algo muda no banco (editor: tempo real; leitura: consulta periódica)
    aoMudar(cb, aoErro) {
      if (codigo) {
        let ocupado = false;
        const t = setInterval(async () => {
          if (ocupado || document.hidden || !navigator.onLine) return;
          ocupado = true;
          try {
            const r = await lerComCodigo(codigo, leitura?.versao ?? null);
            if (!r.sem_mudanca) { leitura = r; cb(); }
          } catch (e) { aoErro?.(e); } finally { ocupado = false; }
        }, INTERVALO_LEITURA);
        return () => clearInterval(t);
      }
      const canal = sb.channel('mudancas');
      for (const t of [...TABELAS, 'configuracoes'])
        canal.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => cb());
      canal.subscribe();
      return () => sb.removeChannel(canal);
    },

    async historico(limite = 200) {
      const { data, error } = await sb.from('auditoria').select('*').order('id', { ascending: false }).limit(limite);
      erro(error); return data;
    },
    async backups() {
      const { data, error } = await sb.from('backups').select('id, criado_em, motivo, usuario')
        .order('id', { ascending: false }).limit(300);
      erro(error); return data;
    },
    async dadosCompletos() { const { data, error } = await sb.rpc('dados_completos'); erro(error); return data; },

    // ---- acessos dos pastores (só o editor)
    async acessos() {
      const { data, error } = await sb.from('acessos_leitura').select('*').order('criado_em');
      erro(error); return data;
    },
    async criarAcesso(nome) { const { data, error } = await sb.rpc('criar_acesso', { p_nome: nome }); erro(error); return data; },
    async alterarAcesso(id, patch) { const { error } = await sb.from('acessos_leitura').update(patch).eq('id', id); erro(error); },
    async removerTodosAcessos() { const { error } = await sb.from('acessos_leitura').delete().not('id', 'is', null); erro(error); },
    async removerAcesso(id) { const { error } = await sb.from('acessos_leitura').delete().eq('id', id); erro(error); },
  };
}

function traduzir(msg) {
  if (/Invalid login credentials/i.test(msg)) return 'E-mail ou senha incorretos.';
  if (/Email not confirmed/i.test(msg)) return 'E-mail ainda não confirmado.';
  if (/pessoas_nome_unico/.test(msg)) return 'Já existe um cadastro com esse nome.';
  if (/alocacao_pessoa_unica/.test(msg)) return 'Esse nome já está em outra congregação neste ano.';
  if (/row-level security|permission denied/i.test(msg)) return 'Acesso negado: usuário não autorizado.';
  if (/Password should be/i.test(msg)) return 'A senha precisa ter pelo menos 8 caracteres.';
  return msg;
}
