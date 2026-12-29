const meses = Array.from({ length: 12 }, (_, i) =>
  new Date(2027, i, 1).toLocaleDateString('pt-BR', { month: 'long' }));
const tipos = ['Culto', 'Reunião', 'Congresso', 'Formação', 'Outro'];
const chave = 'culto-demo-calendario-2027';
const exemplos = [
  ['2027-01-09', '19:00', 'Culto de abertura do ano', 'Templo Central', 0],
  ['2027-01-23', '09:00', 'Reunião de dirigentes', 'Auditório', 1],
  ['2027-02-20', '14:30', 'Encontro de professores', 'Templo Central', 3],
  ['2027-04-17', '19:00', 'Congresso de jovens', 'Templo Central', 2],
  ['2027-07-10', '08:00', 'Formação de lideranças', 'Auditório', 3],
  ['2027-12-31', '22:00', 'Culto de encerramento', 'Templo Central', 0],
].map(([data, hora, titulo, local, tipo], i) =>
  ({ id: 'exemplo-' + i, data, hora, titulo, local, tipo, exemplo: true }));

const dois = valor => String(valor).padStart(2, '0');
const dataISO = (mes, dia) => '2027-' + dois(mes + 1) + '-' + dois(dia);
const mesDe = evento => Number(evento.data.slice(5, 7)) - 1;
const diaDe = evento => Number(evento.data.slice(-2));

function ordenar(eventos) {
  return eventos.slice().sort((a, b) =>
    (a.data + a.hora).localeCompare(b.data + b.hora) || a.titulo.localeCompare(b.titulo, 'pt-BR'));
}

export function criarCalendario({ h, leitura, render, dialogo, confirmar, toast, uuid, demo, obterStore }) {
  function lerEventos() {
    if (!demo) return ordenar(obterStore().db.eventos_campo || []);
    const dados = localStorage.getItem(chave);
    return ordenar(dados ? JSON.parse(dados) : exemplos);
  }

  async function salvar(evento, novo) {
    if (demo) {
      const lista = lerEventos().filter(e => e.id !== evento?.id);
      if (novo) lista.push(novo);
      localStorage.setItem(chave, JSON.stringify(lista));
      return;
    }
    await obterStore().acaoOnline({ tipo: 'evento', anterior: evento, novo });
  }

  const hoje = new Date();
  let mes = hoje.getFullYear() === 2027 ? hoje.getMonth() : 0;
  let dia = 0;
  let anual = !matchMedia('(max-width: 760px)').matches;
  let filtro = -1;

  window.addEventListener('storage', e => {
    if (demo && e.key === chave && document.querySelector('.calendario')) render();
  });

  function grade(indice, eventos) {
    const inicio = new Date(2027, indice, 1).getDay();
    const ultimo = new Date(2027, indice + 1, 0).getDate();
    const lista = eventos.filter(e => mesDe(e) === indice);
    let dias = '<span></span>'.repeat(inicio);
    for (let n = 1; n <= ultimo; n++) {
      const marcadores = [...new Set(lista.filter(e => diaDe(e) === n).map(e => e.tipo))];
      const pontos = marcadores.slice(0, 4).map(tipo => `<i class="cor-${tipo}"></i>`).join('');
      const rotulo = n + ' de ' + meses[indice] + (pontos ? ', com eventos' : '');
      dias += `<button data-acao="cal-dia" data-mes="${indice}" data-dia="${n}"
        aria-pressed="${!anual && dia === n}" aria-label="${rotulo}">${n}<span>${pontos}</span></button>`;
    }
    return `<div class="cal-mes">
      <button class="cal-nome" data-acao="cal-mes" data-mes="${indice}">${meses[indice]}
        <small>${lista.length ? lista.length + (lista.length === 1 ? ' evento' : ' eventos') : ''}</small></button>
      <div class="cal-grade">${[...'DSTQQSS'].map(d => '<b>' + d + '</b>').join('')}${dias}</div></div>`;
  }

  function agenda(lista) {
    return lista.map(e => {
      const semana = new Date(2027, mesDe(e), diaDe(e)).toLocaleDateString('pt-BR', { weekday: 'short' });
      return `<div class="cal-evento">
        <div class="cal-data">${dois(diaDe(e))}<small>${semana}</small></div>
        <div><small><i class="cor-${e.tipo}"></i> ${tipos[e.tipo]}${e.exemplo ? ' · Exemplo' : ''}</small>
          <strong>${h(e.titulo)}</strong><span>${h([e.hora || 'Dia inteiro', e.local].filter(Boolean).join(' · '))}</span>
          ${e.nota ? '<p>' + h(e.nota) + '</p>' : ''}
          ${leitura() ? '' : `<div class="cal-acoes">
            <button data-acao="cal-editar" data-id="${h(e.id)}">Editar</button>
            <button data-acao="cal-excluir" data-id="${h(e.id)}">Excluir</button></div>`}
        </div></div>`;
    }).join('') || '<p class="dica">Nenhum evento neste período com o filtro selecionado.</p>';
  }

  function tela() {
    const eventos = lerEventos().filter(e => filtro < 0 || e.tipo === filtro);
    const lista = eventos.filter(e => mesDe(e) === mes && (!dia || diaDe(e) === dia));
    return `<section class="calendario">
      <div class="cal-cab"><div><h2>Calendário 2027</h2><p>Eventos gerais do campo</p></div>
      ${leitura() ? '' : '<button class="btn btn-primario" data-acao="cal-novo">＋ Novo evento</button>'}</div>
      <div class="cal-barra">
        <div class="cal-modos"><button data-acao="cal-ano" aria-pressed="${anual}">Ano</button>
          <button data-acao="cal-mes" data-mes="${mes}" aria-pressed="${!anual}">Mês</button></div>
        <select id="cal-filtro" aria-label="Tipo de evento"><option value="-1">Todos os tipos</option>
        ${tipos.map((tipo, i) => `<option value="${i}" ${i === filtro ? 'selected' : ''}>${tipo}</option>`).join('')}</select>
      </div>
      <div class="cal-legenda">${tipos.map((t, i) => `<span><i class="cor-${i}"></i> ${t}</span>`).join('')}</div>
      ${anual ? `<div class="cal-ano">${meses.map((_, i) => grade(i, eventos)).join('')}</div>` :
        `<div class="cal-nav"><button data-acao="cal-mes" data-mes="${mes-1}" aria-label="Mês anterior" ${mes===0?'disabled':''}>‹</button>
        <select id="cal-seletor" aria-label="Mês">${meses.map((m, i) => `<option value="${i}" ${i===mes?'selected':''}>${m}</option>`).join('')}</select>
        <button data-acao="cal-mes" data-mes="${mes+1}" aria-label="Próximo mês" ${mes===11?'disabled':''}>›</button></div>
        <div class="cal-detalhe">${grade(mes, eventos)}
          <section class="cal-lista"><h3>${dia ? dia + ' de ' + meses[mes] : 'Agenda de ' + meses[mes]}</h3>
          ${dia ? `<button class="btn-link" data-acao="cal-mes" data-mes="${mes}">Ver mês inteiro</button>` : ''}
          ${agenda(lista)}</section></div>`}
      ${demo ? '<p class="dica">Demonstração · Eventos salvos somente neste navegador.</p>' : ''}
    </section>`;
  }

  function mudarMes(indice, novoDia = 0) {
    anual = false;
    mes = indice;
    dia = novoDia;
    render();
  }

  document.getElementById('conteudo').addEventListener('change', e => {
    if (e.target.id === 'cal-seletor') mudarMes(Number(e.target.value));
    if (e.target.id === 'cal-filtro') {
      filtro = Number(e.target.value);
      render();
    }
  });

  async function editar(id) {
    if (leitura()) return;
    const evento = lerEventos().find(e => e.id === id);
    if (id && !evento) return render();
    const dados = await dialogo({
      titulo: evento ? 'Editar evento' : 'Novo evento',
      corpo: `<label>Nome do evento<input name="titulo" required maxlength="90" pattern=".*[^ ]+.*" value="${h(evento?.titulo)}"></label>
        <label>Data<input type="date" name="data" required min="2027-01-01" max="2027-12-31" value="${evento?.data || dataISO(mes, dia || 1)}"></label>
        <label>Horário (opcional)<input type="time" name="hora" value="${h(evento?.hora)}"></label>
        <label>Tipo<select name="tipo">${tipos.map((t, i) => `<option value="${i}" ${i === evento?.tipo ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>Local<input name="local" maxlength="100" value="${h(evento?.local)}"></label>
        <label>Observações visíveis aos pastores<textarea name="nota" maxlength="400" rows="2">${h(evento?.nota)}</textarea></label>`,
    });
    if (!dados || leitura()) return;
    const lista = lerEventos();
    const novo = { ...dados, id: id || uuid(), tipo: Number(dados.tipo), titulo: dados.titulo.trim() };
    if (!novo.titulo) return toast('Informe o nome do evento.', { erro: true });
    if (evento && JSON.stringify(lista.find(e => e.id === id)) !== JSON.stringify(evento)) {
      return toast('O evento mudou em outra aba. Abra-o novamente.', { erro: true });
    }
    await salvar(evento, novo);
    filtro = -1;
    mudarMes(mesDe(novo));
    toast(demo ? 'Evento salvo na demonstração.' : 'Evento salvo.');
  }

  return { tela, acoes: {
    'cal-ano': () => { anual = true; dia = 0; render(); },
    'cal-mes': t => mudarMes(Number(t.dataset.mes)),
    'cal-dia': t => mudarMes(Number(t.dataset.mes), Number(t.dataset.dia)),
    'cal-novo': () => editar(),
    'cal-editar': t => editar(t.dataset.id),
    'cal-excluir': async t => {
      if (leitura()) return;
      const evento = lerEventos().find(e => e.id === t.dataset.id);
      if (!evento || !await confirmar('Excluir evento', evento.titulo, 'Excluir', true)) return;
      const lista = lerEventos();
      if (JSON.stringify(lista.find(e => e.id === evento.id)) !== JSON.stringify(evento)) {
        return toast('O evento mudou em outra aba. Confira a agenda.', { erro: true });
      }
      await salvar(evento, null);
      render();
    },
  } };
}
