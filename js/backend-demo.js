// Modo de demonstração/teste: simula o banco online dentro do navegador.
// Só é usado quando config.js tem { demo: true } (nunca na publicação oficial).
// Os dados são fictícios e ficam apenas neste navegador.
import { aplicar, vazio, uuid, listaFinal } from './logic.js';

const CHAVE = 'demo-servidor';
const canal = 'BroadcastChannel' in window ? new BroadcastChannel('demo-servidor') : null;

function ler() { try { return JSON.parse(localStorage.getItem(CHAVE)); } catch { return null; } }
function gravar(s) { localStorage.setItem(CHAVE, JSON.stringify(s)); canal?.postMessage('mudou'); }

function semente() {
  const db = vazio();
  db.configuracoes = { id: 1, nome_igreja: 'Igreja de Demonstração', subtitulo: '', logo: null,
    cidade: 'Itaituba – PA', titulo_documento: 'Culto Administrativo',
    pastor_presidente: 'Leonay Ribeiro', cargo_assinatura: 'Pastor Presidente' };
  const nomesC = ['Bela Vista', 'Boa Esperança', 'Jardim das Flores', 'Monte Sião', 'Nova Canaã',
    'Vila Nova', 'Betel', 'Esperança', 'Getsêmani', 'Maranata', 'Peniel', 'Shalom'];
  const nomesP = ['Antônio Pereira', 'Benedito Alves', 'Carlos Moraes', 'Davi Nunes', 'Elton Rocha',
    'Fábio Santos', 'Gilson Prado', 'Hélio Matos', 'Ivan Ferreira', 'Jonas Barbosa', 'Lucas Teles'];
  db.congregacoes = nomesC.map((n, i) => ({ id: uuid(), nome: 'Congregação ' + n, area: null, ordem: i + 1, ativa: true }));
  db.pessoas = nomesP.map(n => ({ id: uuid(), nome: n, ativo: true, novo_em_ano: null, observacao: null }));
  db.anos = [{ id: 1, ano: 2026, data_culto: '2026-01-02', status: 'fechado', snapshot: null }];
  db.congregacoes.forEach((c, i) => db.alocacoes.push({ id: uuid(), ano_id: 1, congregacao_id: c.id,
    pessoa_id: db.pessoas[i]?.id || null, situacao: 'confirmado' }));
  const gerais = ['Primeiro Vice-Presidente', 'Segundo Vice-Presidente', 'Secretária', 'Tesoureira',
    'Conselho Fiscal', 'Círculo de Oração', 'Adolescentes', 'Jovens', 'Crianças', 'Missões', 'Discipulado',
    'Ação Social', 'Cruzadas Evangelísticas', 'Escola Bíblica Dominical', 'Som Geral', 'Orquestra Geral',
    'Diretor da Rádio', 'Zelador'];
  const locais = ['Dirigente do Templo Central', 'Jovens', 'Adolescentes', 'Círculo de Oração', 'Crianças'];
  gerais.forEach((n, i) => db.departamentos.push({ id: uuid(), nome: n, tipo: 'geral', ordem: i + 1, ativo: true,
    pendente: n === 'Conselho Fiscal', observacao: n === 'Conselho Fiscal' ? 'Composição a confirmar com documento.' : null }));
  locais.forEach((n, i) => db.departamentos.push({ id: uuid(), nome: n, tipo: 'local', ordem: i + 1, ativo: true, pendente: false }));
  db.anos[0].snapshot = listaFinal(db, 1);
  aplicar(db, { tipo: 'rpc', fn: 'abrir_ano', args: { p_ano: 2027, p_data: '2027-01-02' } });
  return { db, auditoria: [], backups: [], usuario: null };
}

export function criarBackendDemo() {
  let s = ler(); if (!s) { s = semente(); gravar(s); }
  const atual = () => ler() || s;
  const espera = (ms = 60) => new Promise(r => setTimeout(r, ms));
  const semRede = () => { if (!navigator.onLine) { const e = new Error('Sem conexão (simulado)'); e.rede = true; throw e; } };

  function backup(srv, motivo) {
    srv.backups.unshift({ id: (srv.backups[0]?.id || 0) + 1, criado_em: new Date().toISOString(), motivo,
      usuario: srv.usuario, dados: JSON.parse(JSON.stringify(srv.db)) });
  }

  return {
    nome: 'demonstração',
    async sessao() { const u = localStorage.getItem('demo-sessao'); return u ? { email: u } : null; },
    async entrar(email, senha) {
      await espera();
      if (!email || senha !== 'demo1234') throw new Error('E-mail ou senha incorretos.');
      localStorage.setItem('demo-sessao', email); return { email };
    },
    async sair() { localStorage.removeItem('demo-sessao'); },
    async trocarSenha() {}, async recuperarSenha() {},
    onAuth() {},
    async autorizado() { return true; },
    async carregar() { semRede(); await espera(); return JSON.parse(JSON.stringify(atual().db)); },
    async executar(op) {
      semRede(); await espera();
      const srv = atual();
      srv.usuario = localStorage.getItem('demo-sessao');
      if (op.tipo === 'rpc' && op.fn === 'restaurar_backup') {
        const b = srv.backups.find(x => x.id === op.args.p_backup_id);
        backup(srv, 'antes de restaurar'); srv.db = JSON.parse(JSON.stringify(b.dados));
      } else if (op.tipo === 'rpc' && op.fn === 'restaurar_dados') {
        backup(srv, 'antes de restaurar'); srv.db = op.args.p_dados.db || op.args.p_dados;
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
        gravar(srv); return r;
      }
      gravar(srv);
    },
    aoMudar(cb) {
      const f = () => cb();
      canal?.addEventListener('message', f);
      window.addEventListener('storage', e => { if (e.key === CHAVE) f(); });
      return () => canal?.removeEventListener('message', f);
    },
    async historico() { semRede(); return atual().auditoria.slice(0, 200).map(({ db_antes, ...r }) => r); },
    async backups() { semRede(); return atual().backups.map(({ dados, ...r }) => r); },
    async dadosCompletos() { semRede(); return { versao: 1, gerado_em: new Date().toISOString(), demo: true, db: atual().db }; },
  };
}
