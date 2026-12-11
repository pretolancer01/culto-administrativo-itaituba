// Estado do sistema + fila de alterações para funcionar com internet oscilando.
// Toda alteração: 1) aparece na hora na tela; 2) entra na fila; 3) é enviada ao banco.
// Se a conexão cair, a fila fica guardada no aparelho e é enviada quando a internet voltar.
import { aplicar, vazio, anosOrdenados } from './logic.js';

const CACHE = 'culto-adm-cache';
const FILA = 'culto-adm-fila';

export class Store {
  constructor(backend) {
    this.backend = backend;
    this.db = vazio();
    this.fila = lerJSON(FILA) || [];
    this.status = 'carregando';    // online | sincronizando | offline | erro
    this.ouvintes = new Set();
    this.anoId = Number(localStorage.getItem('culto-adm-ano')) || null;
    this.enviando = false;
    this.recarregarDepois = false;
    window.addEventListener('online', () => this.sincronizar());
    window.addEventListener('offline', () => this.definirStatus('offline'));
    setInterval(() => { if (this.fila.length) this.sincronizar(); }, 15000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.sincronizar(); });
  }

  ouvir(fn) { this.ouvintes.add(fn); return () => this.ouvintes.delete(fn); }
  avisar(evento) { for (const fn of this.ouvintes) fn(evento); }
  definirStatus(s) { if (this.status !== s) { this.status = s; this.avisar({ tipo: 'status' }); } }

  async iniciar() {
    const cache = lerJSON(CACHE);
    if (cache) { this.db = cache; this.reaplicarFila(); this.escolherAno(); this.avisar({ tipo: 'dados' }); }
    this.backend.aoMudar(() => this.agendarRecarga(), e => this.tratarErroLeitura(e));
    await this.sincronizar();
  }

  escolherAno() {
    const anos = anosOrdenados(this.db);
    if (!anos.length) { this.anoId = null; return; }
    if (!anos.some(a => a.id === this.anoId))
      this.anoId = (anos.find(a => a.status === 'aberto') || anos[0]).id;
  }
  mudarAno(id) { this.anoId = id; localStorage.setItem('culto-adm-ano', id); this.avisar({ tipo: 'dados' }); }
  get ano() { return this.db.anos.find(a => a.id === this.anoId) || null; }

  // Executa uma alteração. Devolve o resultado calculado localmente (para mensagens na tela).
  get somenteLeitura() { return this.backend.papel === 'leitura'; }

  // acesso por código cancelado (ou erro no modo leitura)
  tratarErroLeitura(e) {
    if (e.revogado) this.avisar({ tipo: 'revogado', mensagem: e.message });
    else if (e.rede) this.definirStatus('offline');
  }

  acao(op) {
    if (this.somenteLeitura) throw new Error('Modo leitura: só o editor pode alterar.');
    op = { ...op, _id: Date.now() + Math.random() };
    const resultado = aplicar(this.db, op);   // lança erro se a regra não permitir
    this.fila.push(op);
    this.salvar();
    this.avisar({ tipo: 'dados' });
    this.sincronizar();
    return resultado;
  }

  // Operações que só fazem sentido com internet (fechar ano, restaurar backup...)
  async acaoOnline(op) {
    if (this.somenteLeitura) throw new Error('Modo leitura: só o editor pode alterar.');
    if (this.fila.length) await this.sincronizar();
    if (this.fila.length) throw new Error('Há alterações ainda não enviadas. Aguarde a internet voltar.');
    const r = await this.backend.executar(op);
    await this.recarregar();
    return r;
  }

  agendarRecarga() {
    clearTimeout(this._t);
    this._t = setTimeout(() => { if (this.enviando) this.recarregarDepois = true; else this.recarregar(); }, 300);
  }

  async sincronizar() {
    if (this.enviando) { this.recarregarDepois = true; return; }
    this.enviando = true;
    try {
      if (this.fila.length) this.definirStatus('sincronizando');
      while (this.fila.length) {
        const op = this.fila[0];
        try {
          await this.backend.executar(op);
        } catch (e) {
          if (e.rede) { this.definirStatus('offline'); return; }
          // erro de regra: descarta esta alteração e avisa
          this.avisar({ tipo: 'erro', mensagem: 'Uma alteração não foi aceita pelo banco: ' + e.message });
        }
        this.fila.shift(); this.salvar();
      }
      await this.recarregar();
    } finally {
      this.enviando = false;
      // alteração feita enquanto recarregava: envia já (antes ficava esperando até 15 s)
      if (this.fila.length && this.status !== 'offline') setTimeout(() => this.sincronizar(), 0);
      else if (this.recarregarDepois && !this.fila.length) { this.recarregarDepois = false; this.recarregar(); }
    }
  }

  async recarregar() {
    try {
      const db = await this.backend.carregar();
      this.db = db;
      this.reaplicarFila();
      this.escolherAno();
      this.salvar();
      this.definirStatus(this.fila.length ? 'sincronizando' : 'online');
      this.avisar({ tipo: 'dados' });
    } catch (e) {
      if (e.revogado) return this.avisar({ tipo: 'revogado', mensagem: e.message });
      this.definirStatus(e.rede ? 'offline' : 'erro');
      if (!e.rede) this.avisar({ tipo: 'erro', mensagem: e.message });
    }
  }

  // Alterações ainda não enviadas continuam visíveis por cima dos dados do servidor
  reaplicarFila() {
    for (const op of this.fila) { try { aplicar(this.db, op); } catch { /* será tratado no envio */ } }
  }

  salvar() {
    try {
      localStorage.setItem(CACHE, JSON.stringify(this.db));
      localStorage.setItem(FILA, JSON.stringify(this.fila));
    } catch { /* armazenamento cheio ou indisponível */ }
  }

  limparAparelho() { localStorage.removeItem(CACHE); localStorage.removeItem(FILA); this.fila = []; this.db = vazio(); }
}

function lerJSON(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
