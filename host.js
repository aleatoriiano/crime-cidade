import { rpc, PHASES, ROLE_EMOJI, WINNER, esc, syncClock, secondsLeft, fmt, toast } from './common.js';

const $ = (id) => document.getElementById(id);
let H = JSON.parse(localStorage.getItem('crime_host') || 'null');
let S = null, busy = false;
$('auto').checked = localStorage.getItem('crime_auto') === '1';
$('auto').onchange = () => localStorage.setItem('crime_auto', $('auto').checked ? '1' : '0');

const base = location.origin + location.pathname.replace(/host\.html$/, '');

$('btnCreate').onclick = async () => {
  const key = $('newKey').value;
  try { const r = await rpc('create_game', { p_host_key: key }); open(r.code, key); }
  catch (e) { toast(e.message, true); }
};
$('btnOpen').onclick = async () => {
  const c = $('oCode').value.trim(), k = $('oKey').value;
  try { await rpc('host_state', { p_code: c, p_key: k }); open(c, k); }
  catch (e) { toast(e.message, true); }
};
$('btnLogout').onclick = () => { localStorage.removeItem('crime_host'); location.reload(); };

function open(code, key) {
  H = { code, key }; localStorage.setItem('crime_host', JSON.stringify(H));
  $('login').classList.add('hide'); $('panel').classList.remove('hide');
  $('code').textContent = code;
  const play = base + '?jogo=' + code, live = base + 'live.html?jogo=' + code;
  $('lnkPlay').href = play; $('lnkPlay').textContent = play.replace(/^https?:\/\//, '');
  $('lnkLive').href = live; $('lnkLive').textContent = 'live.html?jogo=' + code;
  $('lnkVoz').href = live + '&voz=1'; $('lnkVoz').textContent = 'live.html?jogo=' + code + '&voz=1';
  refresh();
}

async function call(fn, args = {}, ok) {
  if (busy) return; busy = true;
  try { const r = await rpc(fn, { p_code: H.code, p_key: H.key, ...args }); if (ok) toast(ok); await refresh(); return r; }
  catch (e) { toast(e.message, true); }
  finally { busy = false; }
}

const NEXT = {
  lobby: '▶️ COMEÇAR PARTIDA (sortear papéis)', night: '☀️ Amanhecer (resolver a noite)',
  day: '🗳️ Abrir votação', vote: '⚖️ Fechar votação → julgamento', trial: '🔨 Anunciar veredito',
  verdict: '🌙 Próxima noite', ended: '🔄 Nova partida',
};

$('btnMain').onclick = () => {
  const ph = S?.game.phase;
  if (ph === 'lobby') return call('host_start', {}, 'Partida começou!');
  if (ph === 'ended') return call('host_reset', {}, 'Nova partida aberta');
  call('host_advance', { p_expected: ph });
};
$('btnEnd').onclick = () => confirm('Encerrar a partida e revelar todos os papéis?') && call('host_end', {}, 'Encerrada');
$('btnReset').onclick = () => confirm('Apagar tudo e abrir nova partida com o mesmo código?') && call('host_reset', {}, 'Nova partida aberta');
$('reqVerify').onchange = () => call('host_set_verify', { p_value: $('reqVerify').checked });

async function refresh() {
  if (!H) return;
  try { S = await rpc('host_state', { p_code: H.code, p_key: H.key }); syncClock(S.game.now); render(); }
  catch (e) { toast(e.message, true); }
}

function render() {
  const g = S.game, ph = g.phase;
  $('phase').textContent = `${PHASES[ph]?.e} ${PHASES[ph]?.t}${g.round ? ' · R' + g.round : ''}`;
  $('btnMain').textContent = NEXT[ph];
  $('reqVerify').checked = g.require_verify;
  const alive = S.players.filter((p) => p.alive).length;
  const conf = S.players.filter((p) => p.verified).length;
  $('info').innerHTML = {
    lobby: `${S.players.length} na sala · ${conf} confirmados · mínimo 5`,
    night: `${S.actions_done} ação(ões) feitas · ${alive} vivos`,
    vote: `${S.votes_done} de ${alive} votaram`,
    trial: `Júri: 🔨 ${S.jury?.culpado ?? 0} x ${S.jury?.inocente ?? 0} 🕊️ · réu @${esc(g.accused_nick || '')}`,
    ended: WINNER[g.winner] || 'Encerrada',
  }[ph] || `${alive} vivos`;

  $('pc').textContent = S.players.length;
  $('plist').innerHTML = S.players.map((p) => `
    <div class="prow">
      <div class="n">${p.alive ? '' : '💀 '}@${esc(p.nick)} ${p.role ? `<span class="tag">${ROLE_EMOJI[p.role_key] || ''} ${esc(p.role)}</span>` : ''}</div>
      ${ph === 'lobby' ? `<button class="mini" data-v="${p.id}" data-val="${!p.verified}">${p.verified ? '✅' : '⏳ confirmar'}</button>
                          <button class="mini" data-k="${p.id}">✖</button>` : ''}
    </div>`).join('') || '<p class="mut">Ninguém ainda.</p>';
  document.querySelectorAll('[data-v]').forEach((b) => b.onclick = () =>
    call('host_verify', { p_player: b.dataset.v, p_value: b.dataset.val === 'true' }));
  document.querySelectorAll('[data-k]').forEach((b) => b.onclick = () =>
    confirm('Remover esse jogador?') && call('host_kick', { p_player: b.dataset.k }));

  $('evs').innerHTML = S.all_events.slice(0, 25).map((e) => `
    <div class="ev ${e.hidden ? 'off' : ''}"><div class="x">${esc(e.text)}</div>
    <button class="mini" data-e="${e.id}" data-h="${!e.hidden}">${e.hidden ? '👁️' : '🙈'}</button></div>`).join('');
  document.querySelectorAll('[data-e]').forEach((b) => b.onclick = () =>
    call('host_hide_event', { p_event: Number(b.dataset.e), p_hidden: b.dataset.h === 'true' }));
}

// timer + modo automático
let autoLock = false;
setInterval(async () => {
  if (!S) return;
  const s = secondsLeft(S.game.phase_ends_at);
  $('clock').textContent = fmt(s);
  const ph = S.game.phase;
  if ($('auto').checked && s === 0 && !autoLock && ['night', 'day', 'vote', 'trial', 'verdict'].includes(ph)) {
    autoLock = true;
    await call('host_advance', { p_expected: ph });
    setTimeout(() => (autoLock = false), 1500);
  }
}, 500);
setInterval(refresh, 2000);

if (H) open(H.code, H.key);
