// Conexão com o banco online (Supabase). As chaves vêm de config.js,
// que é gerado na publicação a partir dos segredos do GitHub (nunca fica no repositório).
const TABELAS = ['anos', 'congregacoes', 'pessoas', 'alocacoes', 'departamentos', 'lideres'];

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

  return {
    nome: 'online',
    async sessao() {
      const { data } = await sb.auth.getSession();
      return data.session ? { email: data.session.user.email } : null;
    },
    async entrar(email, senha) {
      const { data, error } = await sb.auth.signInWithPassword({ email, password: senha });
      erro(error); return { email: data.user.email };
    },
    async sair() { await sb.auth.signOut(); },
    async trocarSenha(nova) { const { error } = await sb.auth.updateUser({ password: nova }); erro(error); },
    async recuperarSenha(email) {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split('#')[0] });
      erro(error);
    },
    onAuth(cb) { sb.auth.onAuthStateChange((ev, s) => cb(ev, s)); },

    async autorizado() {
      const { data, error } = await sb.from('usuarios_autorizados').select('email');
      erro(error); return data.length > 0;
    },

    async carregar() {
      const [cfg, ...listas] = await Promise.all([
        sb.from('configuracoes').select('*').eq('id', 1).maybeSingle(),
        ...TABELAS.map(todas),
      ]);
      erro(cfg.error);
      const db = { configuracoes: cfg.data || {} };
      TABELAS.forEach((t, i) => { db[t] = listas[i]; });
      return db;
    },

    async executar(op) {
      let r;
      if (op.tipo === 'rpc') r = await sb.rpc(op.fn, op.args);
      else if (op.tabela === 'configuracoes') r = await sb.from('configuracoes').update(op.patch).eq('id', 1);
      else if (op.tipo === 'upsert') r = await sb.from(op.tabela).upsert(op.linha);
      else if (op.tipo === 'update') r = await sb.from(op.tabela).update(op.patch).eq('id', op.id);
      else if (op.tipo === 'delete') r = await sb.from(op.tabela).delete().eq('id', op.id);
      erro(r.error); return r.data;
    },

    aoMudar(cb) {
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
