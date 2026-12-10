// Modo de demonstração/teste: simula o banco online dentro do navegador.
// Só é usado quando config.js tem { demo: true } (nunca na publicação oficial).
// Os dados são fictícios e ficam apenas neste navegador.
import { aplicar, vazio, uuid, listaFinal, normalizar } from './logic.js';

const CHAVE = 'demo-servidor';
const canal = 'BroadcastChannel' in window ? new BroadcastChannel('demo-servidor') : null;

function ler() { try { return JSON.parse(localStorage.getItem(CHAVE)); } catch { return null; } }
function gravar(s) { localStorage.setItem(CHAVE, JSON.stringify(s)); canal?.postMessage('mudou'); }

function semente() {
  const db = vazio();
  db.configuracoes = { id: 1, nome_igreja: 'Igreja de Demonstração', subtitulo: '', logo: null,
    cidade: 'Itaituba – PA', titulo_documento: 'Culto Administrativo',
    pastor_presidente: 'Pr. Fulano de Tal', cargo_assinatura: 'Pastor Presidente' };
  const nomesC = ['Bela Vista', 'Boa Esperança', 'Jardim das Flores', 'Monte Sião', 'Nova Canaã',
    'Vila Nova', 'Betel', 'Esperança', 'Getsêmani', 'Maranata', 'Peniel', 'Shalom'];
  const dirigentes = [['Antônio Pereira', 'Presbítero'], ['Benedito Alves', 'Presbítero'], ['Carlos Moraes', 'Pastor'],
    ['Davi Nunes', 'Diácono'], ['Elton Rocha', 'Presbítero'], ['Fábio Santos', 'Evangelista'], ['Gilson Prado', 'Presbítero'],
    ['Hélio Matos', 'Diácono'], ['Ivan Ferreira', 'Presbítero'], ['Jonas Barbosa', 'Presbítero'], ['Lucas Teles', 'Auxiliar']];
  const outros = [['Marcos Viana', 'Diácono'], ['Nilton Reis', 'Auxiliar'], ['Otávio Lima', 'Presbítero'], ['Paulo Rangel', 'Auxiliar']];
  db.congregacoes = nomesC.map((n, i) => ({ id: uuid(), nome: 'Congregação ' + n, area: i < 6 ? 'Área 01' : 'Área 02', ordem: i + 1, ativa: true }));
  db.pessoas = [...dirigentes, ...outros].map(([n, cargo], i) => ({ id: uuid(), nome: n, nome_completo: n + ' da Silva', cargo,
    congregacao_id: db.congregacoes[i % 12].id, ativo: true, novo_em_ano: null, observacao: null }));
  db.anos = [{ id: 1, ano: 2026, data_culto: '2026-01-02', status: 'fechado', snapshot: null }];
  db.congregacoes.forEach((c, i) => db.alocacoes.push({ id: uuid(), ano_id: 1, congregacao_id: c.id,
    pessoa_id: i < dirigentes.length ? db.pessoas[i].id : null, situacao: i < dirigentes.length ? 'permanece' : 'aguardando' }));
  const diretoria = ['1º Vice-Presidente', '2º Vice-Presidente', 'Secretaria Geral', 'Tesouraria Geral', 'Conselho Fiscal'];
  const administrativa = ['Diretor Financeiro', 'Secretária Administrativa', 'Secretário de Expediente', '1ª Tesoureira', '2ª Tesoureira', 'Assistente de Tesouraria', 'Zelador'];
  const gerais = ['Círculo de Oração', 'Jovens', 'Adolescentes', 'Crianças', 'Missões', 'Escola Bíblica Dominical', 'Som Geral'];
  const locais = ['Jovens', 'Adolescentes', 'Círculo de Oração', 'Crianças'];
  diretoria.forEach((n, i) => db.departamentos.push({ id: uuid(), nome: n, tipo: 'diretoria', ordem: i + 1, ativo: true, pendente: false }));
  administrativa.forEach((n, i) => db.departamentos.push({ id: uuid(), nome: n, tipo: 'administrativa', ordem: i + 1, ativo: true, pendente: false }));
  gerais.forEach((n, i) => db.departamentos.push({ id: uuid(), nome: n, tipo: 'geral', ordem: i + 1, ativo: true, pendente: false }));
  locais.forEach((n, i) => db.departamentos.push({ id: uuid(), nome: n, tipo: 'local', ordem: i + 1, ativo: true, pendente: false }));
  db.anos[0].snapshot = listaFinal(db, 1);
  aplicar(db, { tipo: 'rpc', fn: 'abrir_ano', args: { p_ano: 2027, p_data: '2027-01-02' } });
  return { db, auditoria: [], backups: [], acessos: [], usuario: null };
}

function novoCodigo() {
  const alfa = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const b = crypto.getRandomValues(new Uint8Array(8));
  return [...b].map(x => alfa[x % 31]).join('');
}
const limparCodigo = c => String(c || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();

export function criarBackendDemo() {
  let s = ler(); if (!s) { s = semente(); gravar(s); }
  const atual = () => ler() || s;
  const espera = (ms = 60) => new Promise(r => setTimeout(r, ms));
  const semRede = () => { if (!navigator.onLine) { const e = new Error('Sem conexão (simulado)'); e.rede = true; throw e; } };
  const codigo = () => sessionStorage.getItem('demo-codigo');
  const validarCodigo = cod => {
    const a = (atual().acessos || []).find(x => x.ativo && x.codigo === limparCodigo(cod));
    if (!a) { const e = new Error('Código inválido ou cancelado.'); e.revogado = true; throw e; }
    return a;
  };

  function backup(srv, motivo) {
    srv.backups.unshift({ id: (srv.backups[0]?.id || 0) + 1, criado_em: new Date().toISOString(), motivo,
      usuario: srv.usuario, dados: JSON.parse(JSON.stringify(srv.db)) });
  }
  function alterarAcessos(fn) { const srv = atual(); srv.acessos = srv.acessos || []; fn(srv.acessos); gravar(srv); }

  return {
    nome: 'demonstração',
    get papel() { return codigo() ? 'leitura' : 'editor'; },
    async sessao() {
      if (codigo()) return { papel: 'leitura', nome: sessionStorage.getItem('demo-codigo-nome') || '' };
      const u = sessionStorage.getItem('demo-sessao'); return u ? { papel: 'editor', email: u } : null;
    },
    async entrar(email, senha) {
      await espera();
      if (!email || senha !== 'demo1234') throw new Error('E-mail ou senha incorretos.');
      sessionStorage.setItem('demo-sessao', email); return { papel: 'editor', email };
    },
    async entrarCodigo(cod) {
      semRede(); await espera();
      const a = validarCodigo(cod);
      sessionStorage.setItem('demo-codigo', a.codigo); sessionStorage.setItem('demo-codigo-nome', a.nome);
      return { papel: 'leitura', nome: a.nome };
    },
    async sair() {
      if (codigo()) { sessionStorage.removeItem('demo-codigo'); sessionStorage.removeItem('demo-codigo-nome'); return; }
      sessionStorage.removeItem('demo-sessao');
    },
    async trocarSenha() {}, async recuperarSenha() {},
    onAuth() {},
    async autorizado() { return true; },
    async carregar() {
      semRede(); await espera();
      if (codigo()) validarCodigo(codigo());
      return JSON.parse(JSON.stringify(atual().db));
    },
    async executar(op) {
      semRede(); await espera();
      if (codigo()) throw new Error('Modo leitura: este acesso não pode alterar nada.');
      const srv = atual();
      srv.usuario = sessionStorage.getItem('demo-sessao');
      if (op.tipo === 'rpc' && op.fn === 'restaurar_backup') {
        const b = srv.backups.find(x => x.id === op.args.p_backup_id);
        backup(srv, 'antes de restaurar'); srv.db = JSON.parse(JSON.stringify(b.dados));
      } else if (op.tipo === 'rpc' && op.fn === 'restaurar_dados') {
        backup(srv, 'antes de restaurar'); srv.db = op.args.p_dados.db || op.args.p_dados;
      } else if (op.tipo === 'rpc' && op.fn === 'recomecar_ano') {
        backup(srv, 'antes de recomeçar'); aplicar(srv.db, op);
      } else if (op.tipo === 'rpc' && op.fn === 'fazer_backup') {
        backup(srv, op.args.p_motivo || 'manual');
      } else if (op.tipo === 'rpc' && op.fn === 'reverter_alteracao') {
        const a = srv.auditoria.find(x => x.id === op.args.p_auditoria_id);
        srv.db = JSON.parse(JSON.stringify(a.db_antes)); a.revertido = true;
      } else {
        const antes = JSON.parse(JSON.stringify(srv.db));
        const r = aplicar(srv.db, op);
        srv.auditoria.unshift({ id: (srv.auditoria[0]?.id || 0) + 1, quando: new Date().toISOString(),
          usuario: srv.usuario, tabela: op.tabela || op.fn, acao: op.tipo === 'rpc' ? op.fn : op.tipo,
          antes: null, depois: op.args || op.linha || op.patch || null, db_antes: antes, revertido: false });
        srv.auditoria.length = Math.min(srv.auditoria.length, 15); // o navegador tem pouco espaço
        gravar(srv); return r;
      }
      gravar(srv);
    },
    aoMudar(cb, aoErro) {
      const f = () => { if (codigo()) { try { validarCodigo(codigo()); } catch (e) { return aoErro?.(e); } } cb(); };
      canal?.addEventListener('message', f);
      window.addEventListener('storage', e => { if (e.key === CHAVE) f(); });
      return () => canal?.removeEventListener('message', f);
    },
    async historico() { semRede(); return atual().auditoria.slice(0, 200).map(({ db_antes, ...r }) => r); },
    async backups() { semRede(); return atual().backups.map(({ dados, ...r }) => r); },
    async dadosCompletos() { semRede(); return { versao: 1, gerado_em: new Date().toISOString(), demo: true, db: atual().db }; },

    async acessos() { semRede(); return (atual().acessos || []).slice(); },
    async criarAcesso(nome) {
      semRede();
      if (!normalizar(nome)) throw new Error('Informe o nome do pastor.');
      const a = { id: uuid(), nome: nome.trim(), codigo: novoCodigo(), ativo: true, criado_em: new Date().toISOString(), ultimo_acesso: null };
      alterarAcessos(l => l.push(a)); return a;
    },
    async alterarAcesso(id, patch) { semRede(); alterarAcessos(l => Object.assign(l.find(x => x.id === id), patch)); },
    async removerTodosAcessos() { semRede(); alterarAcessos(l => l.splice(0)); },
    async removerAcesso(id) { semRede(); alterarAcessos(l => l.splice(l.findIndex(x => x.id === id), 1)); },
  };
}
