(function () {
  // >>> ENDEREÇO DO SEU status.json (GitHub Pages do projeto do semáforo) <<<
  // Exemplo: 'https://meu-usuario.github.io/sefaz-mg/status.json'
  var STATUS_URL = 'https://SEU-USUARIO.github.io/SEU-REPOSITORIO/status.json';

  var STALE_MS = 60 * 60 * 1000;   // leitura mais antiga que isso = "sem leitura recente" (o robô roda a cada 15 min)
  var REFRESH_MS = 2 * 60 * 1000;  // reconsulta o arquivo a cada 2 min com a página aberta

  var chip = document.getElementById('sefazChip');
  var card = document.getElementById('sefaz');
  var lights = document.getElementById('sefazLights');
  var statusEl = document.getElementById('sefazStatus');
  var metaEl = document.getElementById('sefazMeta');

  var NOMES = {
    verde: { chip: 'Operando', titulo: 'Operando normalmente' },
    amarelo: { chip: 'Instabilidade', titulo: 'Instabilidade' },
    vermelho: { chip: 'Indisponível', titulo: 'Indisponível' },
    nd: { chip: 'Sem leitura', titulo: 'Sem leitura' }
  };

  function quando(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return null;
    var ms = Date.now() - d.getTime(), min = Math.max(0, Math.round(ms / 60000));
    var hora = d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    var rel = min < 1 ? 'agora há pouco' : (min < 60 ? 'há ' + min + ' min' : 'há ' + Math.floor(min / 60) + ' h');
    return { hora: hora, rel: rel, ms: ms };
  }

  function estado(d) {
    if (/SEU-USUARIO|SEU-REPOSITORIO/.test(STATUS_URL)) {
      return { state: 'nd', titulo: 'Sem leitura', meta: 'Falta informar o endereço do status.json no arquivo sefaz.js.' };
    }
    if (!d || ['verde', 'amarelo', 'vermelho'].indexOf(d.semaforo) < 0) {
      return { state: 'nd', titulo: 'Sem leitura', meta: 'Não foi possível ler o status agora. Consulte o Portal Nacional da NF-e.' };
    }
    var q = d.atualizado_em ? quando(d.atualizado_em) : null;
    if (!q || q.ms > STALE_MS) {
      return { state: 'nd', titulo: 'Sem leitura recente',
        meta: q ? 'Última leitura: ' + q.hora + ' (' + q.rel + '). Consulte o Portal Nacional da NF-e.' : 'Consulte o Portal Nacional da NF-e.' };
    }
    var tempo = d.tempo_medio && String(d.tempo_medio).trim() ? d.tempo_medio : '-';
    return { state: d.semaforo, titulo: NOMES[d.semaforo].titulo,
      meta: 'Tempo médio: ' + tempo + '\nAtualizado em ' + q.hora + ' (' + q.rel + ')' };
  }

  function render(e) {
    var nome = NOMES[e.state];
    if (chip) {
      chip.setAttribute('data-state', e.state);
      chip.querySelector('.chip-state').textContent = nome.chip;
      chip.setAttribute('aria-label', 'Status da SEFAZ-MG: ' + e.titulo);
      chip.title = e.titulo;
    }
    if (card) {
      card.setAttribute('data-state', e.state);
      if (lights) lights.setAttribute('aria-label', 'Semáforo: ' + e.titulo);
      statusEl.textContent = e.titulo;
      metaEl.textContent = e.meta;
    }
  }

  function carregar() {
    if (/SEU-USUARIO|SEU-REPOSITORIO/.test(STATUS_URL)) { render(estado(null)); return; }
    var sep = STATUS_URL.indexOf('?') < 0 ? '?' : '&';
    fetch(STATUS_URL + sep + 't=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) { render(estado(d)); })
      .catch(function () { render(estado(null)); });
  }

  carregar();
  setInterval(carregar, REFRESH_MS);
})();
