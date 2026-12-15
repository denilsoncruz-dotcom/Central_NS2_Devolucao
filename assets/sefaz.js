(function () {
  var URL_JSON = 'data/sefaz-mg.json';
  var STALE_MS = 45 * 60 * 1000;      // leitura mais velha que isso = "sem leitura recente"
  var REFRESH_MS = 2 * 60 * 1000;
  var NOMES = { verde: 'Disponível', amarelo: 'Instabilidade', vermelho: 'Indisponível' };
  var chip = document.getElementById('sefazChip');
  var hero = document.getElementById('sefazHero');

  var ICONS = {
    verde: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    amarelo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6v8M12 18h.01"/></svg>',
    vermelho: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    nd: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01"/></svg>'
  };

  // Regra do indicador geral: vermelho se algum vermelho; senão amarelo se algum amarelo; senão verde.
  function geral(servicos) {
    var amarelo = false;
    for (var i = 0; i < servicos.length; i++) {
      if (servicos[i].status === 'vermelho') return 'vermelho';
      if (servicos[i].status === 'amarelo') amarelo = true;
    }
    return amarelo ? 'amarelo' : 'verde';
  }

  function quando(iso) {
    var d = new Date(iso), min = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
    var hora = d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    var rel = min < 1 ? 'agora há pouco' : (min < 60 ? 'há ' + min + ' min' : 'há ' + Math.floor(min / 60) + ' h');
    return { hora: hora, rel: rel, min: min };
  }

  function estado(data) {
    if (!data || !data.atualizado_em || !data.servicos || !data.servicos.length) {
      return { state: 'nd', chip: 'Sem leitura', title: 'Sem leitura disponível', detail: 'Aguardando a primeira leitura automática do portal.' };
    }
    var q = quando(data.atualizado_em);
    if (Date.now() - new Date(data.atualizado_em).getTime() > STALE_MS) {
      return { state: 'nd', chip: 'Sem leitura recente', title: 'Sem leitura recente',
        detail: 'A última leitura foi ' + q.rel + ' (' + q.hora + '). Consulte o Portal Nacional da NF-e.', data: data, q: q };
    }
    var g = geral(data.servicos);
    var afetados = data.servicos.filter(function (s) { return s.status !== 'verde'; }).map(function (s) { return s.nome; });
    var t = {
      verde: ['Operando', 'Todos os serviços disponíveis', 'Todos os serviços de NF-e da SEFAZ-MG estão respondendo normalmente.'],
      amarelo: ['Instabilidade', 'Instabilidade em pelo menos um serviço', 'Em atenção: ' + afetados.join(', ') + '.'],
      vermelho: ['Indisponível', 'Pelo menos um serviço indisponível', 'Fora do ar ou em atenção: ' + afetados.join(', ') + '.']
    }[g];
    return { state: g, chip: t[0], title: t[1], detail: t[2], data: data, q: q };
  }

  function render(e) {
    if (chip) {
      chip.setAttribute('data-state', e.state);
      chip.querySelector('.chip-state').textContent = e.chip;
      chip.setAttribute('aria-label', 'Status da SEFAZ-MG: ' + e.title);
      chip.title = e.title + (e.q ? ' (atualizado ' + e.q.rel + ')' : '');
    }
    if (!hero) return;
    hero.setAttribute('data-state', e.state);
    document.getElementById('heroIcon').innerHTML = ICONS[e.state];
    document.getElementById('heroTitle').textContent = e.title;
    document.getElementById('heroDetail').textContent = e.detail;
    document.getElementById('heroTime').textContent = e.q ? 'Atualizado em ' + e.q.hora + ' (' + e.q.rel + ')' : '';
    var body = document.getElementById('svcBody'), note = document.getElementById('srcNote');
    body.textContent = '';
    var lista = (e.data && e.data.servicos) || [];
    lista.forEach(function (s) {
      var tr = document.createElement('tr'), td1 = document.createElement('td'), td2 = document.createElement('td'), b = document.createElement('span');
      td1.textContent = s.nome; td1.className = 'nfcell';
      b.className = 'badge ' + (s.status === 'verde' ? 'ok' : s.status === 'amarelo' ? 'warn' : 'miss');
      b.textContent = NOMES[s.status] || s.status;
      td2.appendChild(b); tr.append(td1, td2); body.appendChild(tr);
    });
    if (!lista.length) { var tr0 = document.createElement('tr'), td = document.createElement('td'); td.colSpan = 2; td.textContent = 'Nenhuma leitura disponível ainda.'; tr0.appendChild(td); body.appendChild(tr0); }
    var d = e.data;
    note.textContent = d ? 'Fonte: ' + d.fonte + (d.portal_ultima_verificacao ? ' (última verificação do portal: ' + d.portal_ultima_verificacao + ')' : '') + '.' : '';
  }

  function carregar() {
    var btn = document.getElementById('refresh');
    if (btn) btn.disabled = true;
    return fetch(URL_JSON + '?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) { render(estado(d)); })
      .catch(function () {
        render({ state: 'nd', chip: 'Sem leitura', title: 'Não foi possível carregar o status', detail: 'Tente atualizar em instantes ou consulte o Portal Nacional da NF-e.' });
      })
      .then(function () { if (btn) btn.disabled = false; });
  }

  var btn = document.getElementById('refresh');
  if (btn) btn.addEventListener('click', carregar);
  carregar();
  setInterval(carregar, REFRESH_MS);
})();
