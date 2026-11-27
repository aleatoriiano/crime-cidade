import { login, rpc, PHASES, ROLE_EMOJI, WINNER, esc, param, syncClock, secondsLeft, fmt, toast, watchGame, feedHtml } from './common.js';

const $ = (id) => document.getElementById(id);
let code = param('jogo') || localStorage.getItem('crime_code') || '';
let S = null;          // último estado
let panelKey = '';     // evita redesenhar o painel enquanto a pessoa digita
let busy = false;

$('inCode').value = code;
$('inNick').value = localStorage.getItem('crime_nick') || '';

async function go(asPlayer) {
  const c = $('inCode').value.trim();
  if (!/^\d{4}$/.test(c)) return toast('Digite o código de 4 números da live', true);
  try {
    await login();
    if (asPlayer) {
      const nick = $('inNick').value.trim();
      localStorage.setItem('crime_nick', nick);
      await rpc('join_game', { p_code: c, p_nick: nick });
    }
    code = c; localStorage.setItem('crime_code', c);
    history.replaceState(null, '', '?jogo=' + c);
    startGame();
  } catch (e) {
    toast(e.message, true);
    if (asPlayer && /começou/.test(e.message)) { code = c; localStorage.setItem('crime_code', c); startGame(); }
  }
}
$('btnJogar').onclick = () => go(true);
$('btnJuri').onclick = () => go(false);
$('btnSair').onclick = () => { localStorage.removeItem('crime_code'); location.href = location.pathname; };
$('roleCard').onclick = () => $('roleCard').classList.toggle('hidden');

let started = false;
async function startGame() {
  $('entrar').classList.add('hide'); $('jogo').classList.remove('hide');
  if (started) return refresh();
  started = true;
  watchGame(code, () => refresh());
  setInterval(refresh, 3500);
  setInterval(tick, 250);
  refresh();
}

async function refresh() {
  try {
    S = await rpc('my_state', { p_code: code });
    syncClock(S.game.now);
    render();
  } catch (e) {
    if (/não encontrado/.test(e.message)) { toast('Partida não encontrada', true); localStorage.removeItem('crime_code'); }
  }
}

function tick() {
  if (!S) return;
  const s = secondsLeft(S.game.phase_ends_at);
  $('clock').textContent = fmt(s);
}

async function act(fn, args, okMsg) {
  if (busy) return; busy = true;
  try { await rpc(fn, { p_code: code, ...args }); if (okMsg) toast(okMsg); panelKey = ''; await refresh(); }
  catch (e) { toast(e.message, true); }
  finally { busy = false; }
}

function picks(list, selected, label) {
  if (!list.length) return '<p class="mut">Ninguém disponível.</p>';
  return `<div class="grid">${list.map((p) =>
    `<button class="pick ${p.id === selected ? 'sel' : ''}" data-id="${p.id}">@${esc(p.nick)}${p.id === selected ? '<br><small>✔ ' + label + '</small>' : ''}</button>`
  ).join('')}</div>`;
}

const NIGHT = { assassino: 'Eliminar', detetive: 'Investigar', policial: 'Algemar', medico: 'Proteger' };

function render() {
  const g = S.game, me = S.me, ph = g.phase;
  $('phaseT').textContent = `${PHASES[ph]?.e || ''} ${PHASES[ph]?.t || ph}${g.round ? ' · Rodada ' + g.round : ''}`;

  // papel
  const hasRole = me && S.role;
  $('roleCard').classList.toggle('hide', !hasRole);
  if (hasRole) {
    $('roleEmoji').textContent = ROLE_EMOJI[S.role] || '❔';
    $('roleName').textContent = S.role_name;
    $('roleDesc').textContent = S.role_desc;
    $('team').innerHTML = S.team?.length
      ? '🤝 Seu time: ' + S.team.map((t) => `@${esc(t.nick)} (${esc(t.role)})${t.alive ? '' : ' 💀'}`).join(', ') : '';
  }

  // mensagens secretas
  $('msgsCard').classList.toggle('hide', !(S.messages?.length));
  $('msgs').innerHTML = (S.messages || []).map((m) => `<li>${esc(m.text)}</li>`).join('');
  $('feed').innerHTML = feedHtml(S.events);

  // painel de ação (só redesenha quando algo relevante muda)
  const key = JSON.stringify([ph, g.round, me, S.my_action, S.my_vote, S.jury_vote, S.defended, g.accused_id,
    S.players.map((p) => p.id + p.alive + p.verified)]);
  if (key === panelKey) return;
  panelKey = key;
  $('panel').innerHTML = panelHtml();
  bindPanel();
}

function panelHtml() {
  const g = S.game, me = S.me, ph = g.phase;
  const alive = S.players.filter((p) => p.alive);
  const others = alive.filter((p) => !me || p.id !== me.id);
  const chat = `<label>💬 Falar na live (aparece na tela)</label>
    <div class="row"><input id="sayIn" maxlength="100" placeholder="Eu acho que foi o..."><button class="btn red" id="sayBtn" style="flex:0 0 90px;margin:0">Enviar</button></div>`;

  if (ph === 'lobby') {
    if (!me) return `<div class="card center"><h3>A partida ainda não começou</h3>
      <p class="mut">Quer jogar? Volte e clique em JOGAR com seu @.</p>
      <button class="btn red" id="backJoin">🎮 Quero jogar</button></div>`;
    const verify = !me.verified
      ? `<p>Para confirmar que você é <b>@${esc(me.nick)}</b>, comente na live:</p><div class="code">#${esc(S.verify_code)}</div>
         <p class="mut small">Assim que o comentário chegar, você fica ✅ confirmado.</p>`
      : `<h3>✅ Você está confirmado!</h3><p class="mut">Aguarde o host começar a partida.</p>`;
    return `<div class="card center">${verify}</div>
      <div class="card"><h3>👥 Jogadores (${S.players.length})</h3>
        ${S.players.map((p) => `<div>@${esc(p.nick)}${p.verified ? '<span class="tag ok">✅</span>' : '<span class="tag">aguardando</span>'}</div>`).join('')}
      </div>
      <div class="card">${chat}<button class="btn ghost" id="leaveBtn">Sair da partida</button></div>`;
  }

  if (ph === 'ended') {
    return `<div class="card center"><h2>${WINNER[g.winner] || '🏁 Partida encerrada'}</h2>
      ${S.players.map((p) => `<div>${ROLE_EMOJI[p.role_key] || ''} @${esc(p.nick)} — <b>${esc(p.role || '?')}</b>${p.alive ? '' : ' 💀'}</div>`).join('')}
      <p class="mut small">Aguarde o host abrir uma nova partida.</p></div>`;
  }

  let html = '';
  const dead = me && !me.alive;
  if (dead) html += `<div class="card center"><h3>💀 Você saiu do jogo</h3><p class="mut">Você ainda pode votar como júri. Não revele nada!</p></div>`;

  if (ph === 'night') {
    if (me && me.alive && NIGHT[S.role]) {
      const team = new Set((S.team || []).map((t) => t.id));
      let list = others.filter((p) => !(S.role === 'assassino' && team.has(p.id)));
      if (S.role === 'medico') list = [S.players.find((p) => p.id === me.id), ...list];
      html += `<div class="card"><h3>${ROLE_EMOJI[S.role]} Quem você quer ${NIGHT[S.role].toLowerCase()}?</h3>
        <p class="mut small">Pode trocar até a noite acabar.</p>${picks(list, S.my_action?.target_id, NIGHT[S.role])}</div>`;
    } else if (me && me.alive && S.role === 'jornalista') {
      html += `<div class="card"><h3>🗞️ Escreva um boato anônimo</h3>
        <textarea id="boatoIn" maxlength="120" placeholder="Vi alguém saindo da cozinha às 3h...">${esc(S.my_action?.payload || '')}</textarea>
        <button class="btn red" id="boatoBtn">${S.my_action ? '✔ Atualizar boato' : 'Publicar ao amanhecer'}</button></div>`;
    } else if (!dead) {
      html += `<div class="card center"><h2>😴</h2><p>A cidade dorme... espere o amanhecer.</p></div>`;
    }
  }

  if (ph === 'day' && me && me.alive) html += `<div class="card"><h3>☀️ Discussão</h3><p class="mut small">Acuse, defenda, minta... Tudo pelo site, sem precisar escrever no chat da live.</p>${chat}</div>`;
  if (ph === 'day' && !me) html += `<div class="card center"><p>☀️ Os jogadores estão discutindo. Logo começa a votação e depois o <b>julgamento</b> — aí é a vez do júri!</p></div>`;

  if (ph === 'vote') {
    if (me && me.alive) {
      html += `<div class="card"><h3>🗳️ Quem vai a julgamento?</h3>${picks(others, S.my_vote, 'seu voto')}</div><div class="card">${chat}</div>`;
    } else if (!dead) html += `<div class="card center"><p>🗳️ Os jogadores estão votando em quem vai a julgamento...</p></div>`;
  }

  if (ph === 'trial') {
    const accused = S.players.find((p) => p.id === g.accused_id);
    const isAccused = me && me.id === g.accused_id;
    if (isAccused) {
      html += S.defended
        ? `<div class="card center"><h3>🗣️ Sua defesa foi enviada</h3><p class="mut">Agora é com o júri...</p></div>`
        : `<div class="card"><h3>⚖️ Você é o RÉU! Defenda-se</h3><p class="mut small">Só pode mandar uma vez. Aparece na live.</p>
            <textarea id="defIn" maxlength="200" placeholder="Eu estava na piscina na hora do crime..."></textarea>
            <button class="btn gold" id="defBtn">Enviar defesa</button></div>`;
    } else {
      html += `<div class="card center"><h3>⚖️ Júri: @${esc(accused?.nick || '?')} é...</h3>
        <div class="row">
          <button class="btn red" id="jG">${S.jury_vote === true ? '✔ ' : ''}🔨 CULPADO</button>
          <button class="btn green" id="jI">${S.jury_vote === false ? '✔ ' : ''}🕊️ INOCENTE</button>
        </div><p class="mut small">Pode mudar seu voto até o tempo acabar.</p></div>`;
    }
    if (me && me.alive && !isAccused) html += `<div class="card">${chat}</div>`;
  }

  if (ph === 'verdict') html += `<div class="card center"><p>🔨 Veredito anunciado! A próxima noite já vai começar...</p></div>`;
  return html;
}

function bindPanel() {
  const ph = S.game.phase;
  document.querySelectorAll('#panel .pick').forEach((b) => b.onclick = () => {
    const id = b.dataset.id;
    if (ph === 'night') act('night_action', { p_target: id }, 'Ação registrada 🤫');
    if (ph === 'vote') act('day_vote', { p_target: id }, 'Voto registrado');
  });
  const on = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
  on('sayBtn', async () => {
    const t = $('sayIn').value.trim(); if (!t) return;
    await act('say', { p_text: t });
    const el = $('sayIn'); if (el) el.value = '';
  });
  const si = $('sayIn'); if (si) si.onkeydown = (e) => { if (e.key === 'Enter') $('sayBtn').click(); };
  on('boatoBtn', () => act('night_action', { p_text: $('boatoIn').value }, 'Boato guardado 🗞️'));
  on('defBtn', () => act('submit_defense', { p_text: $('defIn').value }, 'Defesa enviada!'));
  on('jG', () => act('jury_vote', { p_guilty: true }, 'Voto: CULPADO'));
  on('jI', () => act('jury_vote', { p_guilty: false }, 'Voto: INOCENTE'));
  on('leaveBtn', () => act('leave_game', {}, 'Você saiu da partida'));
  on('backJoin', () => { $('jogo').classList.add('hide'); $('entrar').classList.remove('hide'); });
}

// abre direto se já está na partida (ou se a partida já começou → júri).
// Se ainda está na sala de espera e a pessoa não entrou, mostra o campo do @.
if (code) login().then(async () => {
  try {
    const s = await rpc('my_state', { p_code: code });
    if (!s.me && s.game.phase === 'lobby') return;
  } catch { return; }
  startGame();
}).catch((e) => toast(e.message, true));
