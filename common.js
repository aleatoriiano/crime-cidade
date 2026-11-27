import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export async function login() {
  const { data: { session } } = await sb.auth.getSession();
  if (session) return session.user;
  const { data, error } = await sb.auth.signInAnonymously();
  if (error) throw new Error('Não consegui entrar: ' + error.message);
  return data.user;
}

export async function rpc(fn, args = {}) {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw new Error(error.message || 'Erro');
  return data;
}

export const PHASES = {
  lobby:   { e: '🕵️', t: 'Sala de espera' },
  night:   { e: '🌙', t: 'Noite' },
  day:     { e: '☀️', t: 'Dia — discussão' },
  vote:    { e: '🗳️', t: 'Votação' },
  trial:   { e: '⚖️', t: 'Julgamento' },
  verdict: { e: '🔨', t: 'Veredito' },
  ended:   { e: '🏁', t: 'Fim de jogo' },
};

export const ROLE_EMOJI = {
  assassino: '🔪', cumplice: '🎭', detetive: '🕵️', policial: '👮',
  medico: '🩺', jornalista: '🗞️', louco: '🃏', cidadao: '😇',
};

export const WINNER = {
  cidade: '🏆 A CIDADE VENCEU!', assassino: '🔪 O ASSASSINO VENCEU!', louco: '🃏 O LOUCO VENCEU!',
};

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const param = (n) => new URLSearchParams(location.search).get(n);

// relógio sincronizado com o servidor (o timer fica igual em todo celular)
let offset = 0;
export function syncClock(serverNow) {
  if (serverNow) offset = new Date(serverNow).getTime() - Date.now();
}
export function secondsLeft(endsAt) {
  if (!endsAt) return null;
  return Math.max(0, Math.ceil((new Date(endsAt).getTime() - (Date.now() + offset)) / 1000));
}
export const fmt = (s) => (s == null ? '' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);

let toastTimer;
export function toast(msg, bad = false) {
  let el = document.querySelector('.toast');
  if (!el) { el = document.createElement('div'); document.body.appendChild(el); }
  el.className = 'toast' + (bad ? ' bad' : '');
  el.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 3200);
}

// avisa quando a fase muda (tempo real)
export function watchGame(code, cb) {
  return sb.channel('game-' + code)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'games', filter: 'code=eq.' + code }, cb)
    .subscribe();
}

export function feedHtml(events, limit = 25) {
  return (events || []).slice(0, limit)
    .map((e) => `<li class="${esc(e.kind)}">${esc(e.text)}</li>`).join('');
}
