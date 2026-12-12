import { UI } from './i18n.js';
import { api, store, AnswerSync, ApiError } from './api.js';
import { h, bar, ring, icon } from './dom.js';
import { QUESTIONS, BLOCKS, SCALE } from '/shared/questions.js';
import {
  TYPES, TYPE_ORDER, ABILITIES, ABILITY_ORDER, STYLES, STYLE_ORDER, VALUES, VALUE_ORDER,
} from '/shared/catalog.js';
import { buildReport, LEVEL_LABELS } from '/shared/report.js';
import { REPORT_LABELS } from '/shared/labels.js';

const app = document.getElementById('app');
const qById = Object.fromEntries(QUESTIONS.map((q) => [q.id, q]));
const valueQuestion = Object.fromEntries(QUESTIONS.filter((q) => q.block === 4).map((q) => [q.key, q.id]));

const state = {
  lang: store.get('pt_lang', null) || (navigator.language?.startsWith('ru') ? 'ru' : 'kk'),
  token: store.get('pt_token', null),
  session: null,
  sync: null,
  index: 0,
  saveStatus: 'saved',
  cleanup: null,
};

const t = (key, ...args) => {
  const v = UI[state.lang][key];
  return typeof v === 'function' ? v(...args) : v;
};
const R = () => REPORT_LABELS[state.lang];

// ---------------- Тіл ауыстыру
function applyLang() {
  document.documentElement.lang = state.lang === 'ru' ? 'ru' : 'kk';
  document.querySelectorAll('[data-lang]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.lang === state.lang));
  });
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.title = `Pro Tandau · ${t('tagline')}`;
}

document.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', () => {
  if (state.lang === b.dataset.lang) return;
  state.lang = b.dataset.lang;
  store.set('pt_lang', state.lang);
  applyLang();
  route();
}));

// ---------------- Көмекшілер
function toast(text, kind = 'info') {
  const el = h('div', { class: `toast toast-${kind}`, role: 'status' }, text);
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, 3200);
}

function errorText(e) {
  if (e instanceof ApiError && e.status === 0) return t('errNetwork');
  if (e instanceof ApiError && e.status === 404) return t('errNotFound');
  return t('errGeneric');
}

function go(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

function setToken(token) {
  state.token = token;
  if (token) store.set('pt_token', token); else store.remove('pt_token');
}

function localKey(token) { return `pt_session_${token}`; }

/** Серверден сессияны алады, құрылғыдағы жіберілмеген жауаптармен біріктіреді */
async function loadSession(token) {
  const pending = store.get(`pt_pending_${token}`, {});
  try {
    const { session } = await api.getSession(token);
    session.answers = { ...session.answers, ...pending };
    const local = store.get(localKey(token), null);
    if (local?.topValues && !session.topValues.length) session.topValues = local.topValues;
    store.set(localKey(token), session);
    return session;
  } catch (e) {
    if (e.status === 0) {
      const local = store.get(localKey(token), null);
      if (local) { local.answers = { ...local.answers, ...pending }; return local; }
    }
    throw e;
  }
}

function persistLocal() {
  if (state.session && state.token) store.set(localKey(state.token), state.session);
}

function teardown() {
  if (state.cleanup) { state.cleanup(); state.cleanup = null; }
}

// ---------------- Басты бет
async function viewHome() {
  const card = h('section', { class: 'hero' },
    h('div', { class: 'hero-text' },
      h('span', { class: 'eyebrow' }, t('tagline')),
      h('h1', {}, t('heroTitle')),
      h('p', { class: 'lead' }, t('heroText')),
      h('div', { class: 'hero-actions', id: 'hero-actions' },
        h('button', { class: 'btn btn-primary btn-lg', onclick: () => go('#/start') }, t('start'), icon('arrow'))),
      h('p', { class: 'muted small' }, t('note'))),
    h('div', { class: 'hero-art', 'aria-hidden': 'true' }, heroArt()));

  const feats = h('section', { class: 'features' },
    feature('list', t('feat1Title'), t('feat1Text')),
    feature('clock', t('feat2Title'), t('feat2Text')),
    feature('doc', t('feat3Title'), t('feat3Text')));

  const how = h('section', { class: 'card how' },
    h('h2', {}, t('howTitle')),
    h('ol', { class: 'steps' }, ...['how1', 'how2', 'how3', 'how4'].map((k, i) => h('li', {},
      h('span', { class: 'step-num' }, String(i + 1)), h('span', {}, t(k))))));

  app.replaceChildren(card, feats, how);

  // Аяқталмаған тест бар ма?
  if (state.token) {
    try {
      const s = await loadSession(state.token);
      const actions = document.getElementById('hero-actions');
      if (!actions) return;
      if (s.status === 'completed') {
        actions.replaceChildren(
          h('button', { class: 'btn btn-primary btn-lg', onclick: () => go(`#/r/${state.token}`) }, t('viewResult'), icon('arrow')),
          h('button', { class: 'btn btn-ghost btn-lg', onclick: () => { setToken(null); go('#/start'); } }, t('newTest')));
      } else if (s.status === 'in_progress') {
        const answered = Object.keys(s.answers).length;
        actions.replaceChildren(
          h('button', { class: 'btn btn-primary btn-lg', onclick: () => go('#/test') }, `${t('continueTest')} (${answered}/76)`, icon('arrow')),
          h('button', { class: 'btn btn-ghost btn-lg', onclick: () => { setToken(null); go('#/start'); } }, t('newTest')));
      }
    } catch (e) {
      if (e.status === 404) setToken(null);
    }
  }
}

function feature(ic, title, text) {
  return h('div', { class: 'feature card' }, h('div', { class: 'feature-icon' }, icon(ic)), h('h3', {}, title), h('p', {}, text));
}

function heroArt() {
  const wrap = h('div', { class: 'art' });
  const letters = TYPE_ORDER;
  letters.forEach((l, i) => {
    wrap.append(h('div', { class: `art-chip art-${i}` }, h('b', {}, l), h('span', {}, TYPES[l][state.lang])));
  });
  return wrap;
}

// ---------------- Тіркелу формасы
function viewStart() {
  const prev = store.get('pt_profile', {});
  const err = h('div', { class: 'form-error', role: 'alert', hidden: true });
  const name = h('input', {
    id: 'name', name: 'name', type: 'text', required: true, maxlength: 80, autocomplete: 'name', placeholder: t('namePlaceholder'), value: prev.name || '',
  });
  const school = h('input', {
    id: 'school', name: 'school', type: 'text', maxlength: 120, placeholder: t('schoolPlaceholder'), value: prev.school || '',
  });
  let grade = prev.grade || null;
  const gradeBtns = [9, 10, 11].map((g) => h('button', {
    type: 'button', class: 'seg-btn', 'aria-pressed': String(grade === g),
    onclick: (ev) => {
      grade = g;
      gradeBtns.forEach((b) => b.setAttribute('aria-pressed', 'false'));
      ev.currentTarget.setAttribute('aria-pressed', 'true');
    },
  }, `${g}`));
  const consent = h('input', { id: 'consent', type: 'checkbox' });
  const submit = h('button', { class: 'btn btn-primary btn-lg btn-block', type: 'submit' }, t('begin'), icon('arrow'));

  const form = h('form', {
    class: 'card form-card',
    novalidate: true,
    onsubmit: async (ev) => {
      ev.preventDefault();
      const nm = name.value.normalize('NFC').replace(/\s+/g, ' ').trim();
      const showErr = (m) => { err.textContent = m; err.hidden = false; };
      if (!/^[\p{L}\p{M}][\p{L}\p{M}\s'’.-]{1,79}$/u.test(nm)) return showErr(t('errName'));
      if (![9, 10, 11].includes(grade)) return showErr(t('errGrade'));
      if (!consent.checked) return showErr(t('errConsent'));
      err.hidden = true;
      submit.disabled = true;
      try {
        const profile = { name: nm, grade, school: school.value.trim() };
        const { token, session } = await api.createSession({ ...profile, lang: state.lang, consent: true });
        store.set('pt_profile', profile);
        setToken(token);
        store.set(localKey(token), session);
        go('#/test');
      } catch (e) {
        showErr(e.data?.error === 'invalid_name' ? t('errName') : errorText(e));
      } finally {
        submit.disabled = false;
      }
    },
  },
  h('h1', {}, t('formTitle')),
  h('p', { class: 'muted' }, t('formText')),
  h('label', { for: 'name' }, t('nameLabel')), name,
  h('span', { class: 'label' }, t('gradeLabel')),
  h('div', { class: 'seg', role: 'group', 'aria-label': t('gradeLabel') }, ...gradeBtns),
  h('label', { for: 'school' }, t('schoolLabel')), school,
  h('label', { class: 'check' }, consent, h('span', {}, t('consentLabel'))),
  err,
  submit,
  h('button', { type: 'button', class: 'btn btn-ghost btn-block', onclick: () => go('#/') }, t('back')));

  app.replaceChildren(h('div', { class: 'narrow' }, form));
  name.focus();
}

// ---------------- Тест
async function viewTest() {
  if (!state.token) return go('#/start');
  try {
    state.session = await loadSession(state.token);
  } catch (e) {
    if (e.status === 404) setToken(null);
    app.replaceChildren(errorCard(errorText(e)));
    return;
  }
  if (state.session.status === 'completed') return go(`#/r/${state.token}`);
  if (state.session.status === 'invalid') return viewInvalid();

  const order = state.session.order;
  const firstOpen = order.findIndex((id) => !state.session.answers[id]);
  const backFromValues = sessionStorage.getItem('pt_back') === '1';
  sessionStorage.removeItem('pt_back');
  if (firstOpen === -1 && !backFromValues) return go('#/values');
  state.index = firstOpen === -1 ? order.length - 1 : firstOpen;

  state.sync?.destroy();
  state.sync = new AnswerSync(state.token, () => state.lang, (st) => { state.saveStatus = st; renderSaveStatus(); });
  renderQuestion();

  const onKey = (ev) => {
    if (ev.target.closest('input, textarea')) return;
    // Блок кіріспесі көрсетіліп тұрғанда пернелер келесі (әлі көрінбеген) сұраққа жауап бермеуі керек
    if (app.querySelector('.block-intro')) return;
    if (['1', '2', '3', '4'].includes(ev.key)) answer(Number(ev.key));
    else if (ev.key === 'ArrowLeft') move(-1);
    else if (ev.key === 'ArrowRight' && state.session.answers[order[state.index]]) move(1);
  };
  document.addEventListener('keydown', onKey);
  const onUnload = (ev) => { if (state.sync?.hasPending()) { state.sync.flush(); ev.preventDefault(); } };
  window.addEventListener('beforeunload', onUnload);
  state.cleanup = () => {
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('beforeunload', onUnload);
  };
}

function renderSaveStatus() {
  const el = document.getElementById('save-status');
  if (!el) return;
  const map = { saved: t('saved'), saving: t('saving'), offline: t('offline'), error: t('errGeneric') };
  el.textContent = map[state.saveStatus] || '';
  el.dataset.state = state.saveStatus;
}

let advanceTimer = null;

function answer(value) {
  const order = state.session.order;
  const qid = order[state.index];
  state.session.answers[qid] = value;
  persistLocal();
  state.sync.put(qid, value);
  renderQuestion(value);
  clearTimeout(advanceTimer);
  advanceTimer = setTimeout(() => move(1), 280);
}

function move(delta) {
  clearTimeout(advanceTimer);
  const order = state.session.order;
  const nextIndex = state.index + delta;
  if (nextIndex < 0) return;
  if (nextIndex >= order.length) {
    if (order.every((id) => state.session.answers[id])) go('#/values');
    return;
  }
  const curBlock = qById[order[state.index]].block;
  const nextBlock = qById[order[nextIndex]].block;
  state.index = nextIndex;
  if (delta > 0 && nextBlock !== curBlock) return renderBlockIntro(nextBlock, curBlock);
  renderQuestion();
}

function renderBlockIntro(block, done) {
  const b = BLOCKS.find((x) => x.id === block);
  const btn = h('button', { class: 'btn btn-primary btn-lg', onclick: () => renderQuestion() }, t('blockNext'), icon('arrow'));
  app.replaceChildren(h('div', { class: 'narrow' },
    progressHeader(),
    h('div', { class: 'card block-intro' },
      h('div', { class: 'block-done' }, icon('check'), h('span', {}, `${t('blockDone')} (${done}/4)`)),
      h('span', { class: 'eyebrow' }, t('blockOf', block)),
      h('h2', {}, b.title[state.lang]),
      h('p', { class: 'lead' }, b.intro[state.lang]),
      btn)));
  btn.focus();
}

function progressHeader() {
  const answered = state.session.order.filter((id) => state.session.answers[id]).length;
  const pct = Math.round((answered / QUESTIONS.length) * 100);
  const q = qById[state.session.order[state.index]];
  return h('div', { class: 'progress-wrap' },
    h('div', { class: 'progress-top' },
      h('div', { class: 'blocks' }, ...BLOCKS.map((b) => h('span', {
        class: `block-pill ${b.id < q.block ? 'done' : ''} ${b.id === q.block ? 'current' : ''}`,
        title: b.title[state.lang],
      }, String(b.id)))),
      h('span', { class: 'save-status', id: 'save-status', 'aria-live': 'polite' })),
    h('div', {
      class: 'progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 76, 'aria-valuenow': answered, 'aria-label': t('progress'),
    }, h('div', { class: 'progress-fill', style: { width: `${pct}%` } })),
    h('div', { class: 'progress-meta' }, h('span', {}, `${answered} / 76`), h('span', {}, `${pct}%`)));
}

function renderQuestion(justPicked) {
  const order = state.session.order;
  const qid = order[state.index];
  const q = qById[qid];
  const block = BLOCKS.find((b) => b.id === q.block);
  const inBlock = order.filter((id) => qById[id].block === q.block);
  const posInBlock = inBlock.indexOf(qid) + 1;
  const current = state.session.answers[qid];
  const scale = q.block === 4 ? SCALE.importance : SCALE.agree;

  const options = h('div', { class: 'options', role: 'radiogroup', 'aria-label': q[state.lang] },
    ...scale.map((opt) => h('button', {
      type: 'button',
      class: `option ${current === opt.value ? 'selected' : ''} ${justPicked === opt.value ? 'pop' : ''}`,
      role: 'radio',
      'aria-checked': String(current === opt.value),
      onclick: () => answer(opt.value),
    }, h('span', { class: 'option-num' }, String(opt.value)), h('span', { class: 'option-label' }, opt[state.lang]))));

  const nav = h('div', { class: 'q-nav' },
    h('button', { class: 'btn btn-ghost', disabled: state.index === 0, onclick: () => move(-1) }, icon('back'), t('prev')),
    h('button', { class: 'btn btn-secondary', disabled: !current, onclick: () => move(1) }, t('next'), icon('arrow')));

  app.replaceChildren(h('div', { class: 'narrow' },
    progressHeader(),
    h('div', { class: 'card question-card' },
      h('div', { class: 'q-meta' },
        h('span', { class: 'eyebrow' }, `${t('blockOf', q.block)} · ${block.title[state.lang]}`),
        h('span', { class: 'q-count' }, t('questionOf', posInBlock, inBlock.length))),
      h('p', { class: 'q-stem' }, block.stem[state.lang]),
      h('h2', { class: 'q-text' }, q[state.lang]),
      options,
      nav),
    h('p', { class: 'muted small center hint' }, t('keyboardHint'))));
  renderSaveStatus();
}

// ---------------- Құндылықтарды таңдау
async function viewValues() {
  if (!state.token) return go('#/start');
  try {
    state.session = await loadSession(state.token);
  } catch (e) {
    app.replaceChildren(errorCard(errorText(e)));
    return;
  }
  if (state.session.status === 'completed') return go(`#/r/${state.token}`);
  const missing = state.session.order.filter((id) => !state.session.answers[id]);
  if (missing.length) return go('#/test');

  state.sync?.destroy();
  state.sync = new AnswerSync(state.token, () => state.lang, () => {});
  let picked = [...(state.session.topValues || [])].filter((v) => VALUE_ORDER.includes(v)).slice(0, 3);

  const counter = h('span', { class: 'pill' });
  const finish = h('button', { class: 'btn btn-primary btn-lg btn-block' }, t('finish'), icon('arrow'));
  const sorted = [...VALUE_ORDER].sort((a, b) => (state.session.answers[valueQuestion[b]] || 0) - (state.session.answers[valueQuestion[a]] || 0));
  const scaleLabel = (v) => SCALE.importance.find((s) => s.value === v)?.[state.lang] || '';

  const grid = h('div', { class: 'values-grid' });
  const saveTop = () => {
    state.session.topValues = picked;
    persistLocal();
    api.saveTopValues(state.token, picked).catch(() => {});
  };
  const paint = () => {
    counter.textContent = t('valuesPicked', picked.length);
    finish.disabled = picked.length !== 3;
    grid.querySelectorAll('.value-card').forEach((el) => {
      const on = picked.includes(el.dataset.key);
      el.classList.toggle('selected', on);
      el.setAttribute('aria-pressed', String(on));
      el.disabled = !on && picked.length >= 3;
      const badge = el.querySelector('.value-rank');
      badge.textContent = on ? String(picked.indexOf(el.dataset.key) + 1) : '';
    });
  };
  for (const key of sorted) {
    const rating = state.session.answers[valueQuestion[key]];
    grid.append(h('button', {
      type: 'button', class: 'value-card', 'data-key': key, 'aria-pressed': 'false',
      onclick: () => {
        picked = picked.includes(key) ? picked.filter((x) => x !== key) : [...picked, key].slice(0, 3);
        paint();
        saveTop();
      },
    },
    h('span', { class: 'value-rank', 'aria-hidden': 'true' }),
    h('span', { class: 'value-name' }, VALUES[key][state.lang]),
    h('span', { class: 'value-q' }, qById[valueQuestion[key]][state.lang]),
    h('span', { class: 'value-rating' }, `${t('yourRating')}: ${rating} · ${scaleLabel(rating)}`)));
  }

  finish.addEventListener('click', async () => {
    finish.disabled = true;
    finish.replaceChildren(h('span', { class: 'spinner' }), t('submitting'));
    try {
      await state.sync.flush();
      if (state.sync.hasPending()) throw new ApiError(0, { error: 'network' });
      await api.saveTopValues(state.token, picked);
      const { status } = await api.submit(state.token, state.lang);
      if (status === 'completed') go(`#/r/${state.token}`);
      else if (status === 'invalid') viewInvalid();
    } catch (e) {
      toast(errorText(e), 'error');
      finish.replaceChildren(t('finish'), icon('arrow'));
      paint();
    }
  });

  app.replaceChildren(h('div', { class: 'narrow wide' },
    h('div', { class: 'card' },
      h('span', { class: 'eyebrow' }, `${t('blockOf', 4)} · ${BLOCKS[3].title[state.lang]}`),
      h('h1', {}, t('valuesTitle')),
      h('p', { class: 'muted' }, t('valuesText')),
      h('div', { class: 'values-head' }, counter),
      grid,
      finish,
      h('button', {
        class: 'btn btn-ghost btn-block',
        onclick: () => { sessionStorage.setItem('pt_back', '1'); go('#/test'); },
      }, t('back')))));
  paint();
}

function viewInvalid() {
  const profile = store.get('pt_profile', {});
  app.replaceChildren(h('div', { class: 'narrow' },
    h('div', { class: 'card center' },
      h('div', { class: 'big-icon warn' }, icon('alert')),
      h('h1', {}, t('invalidTitle')),
      h('p', { class: 'lead' }, t('invalidText')),
      h('button', {
        class: 'btn btn-primary btn-lg',
        onclick: async () => {
          setToken(null);
          if (profile.name && profile.grade) {
            try {
              const { token, session } = await api.createSession({ ...profile, lang: state.lang, consent: true });
              setToken(token);
              store.set(localKey(token), session);
              return go('#/test');
            } catch { /* формаға өтеміз */ }
          }
          go('#/start');
        },
      }, t('retake')))));
}

function errorCard(text) {
  return h('div', { class: 'narrow' }, h('div', { class: 'card center' },
    h('div', { class: 'big-icon warn' }, icon('alert')),
    h('p', { class: 'lead' }, text),
    h('button', { class: 'btn btn-primary', onclick: () => go('#/') }, t('back'))));
}

// ---------------- Нәтиже беті
async function viewResult(token) {
  app.replaceChildren(h('div', { class: 'loading' }, h('span', { class: 'spinner' })));
  let data;
  try {
    data = await api.result(token);
  } catch (e) {
    if (e.status === 409 && token === state.token) return go('#/test');
    app.replaceChildren(errorCard(errorText(e)));
    return;
  }
  const { session, result } = data;
  const L = state.lang;
  const T = R();
  const rep = buildReport(result, { name: session.name, grade: session.grade }, L);
  const levelColor = (lvl) => ({ high: 'good', strong: 'good', medium: 'mid', low: 'bad', weak: 'bad' }[lvl]);
  const dateStr = new Date(session.completedAt || Date.now()).toLocaleDateString(L === 'ru' ? 'ru-RU' : 'kk-KZ');

  // --- Тақырып
  const pdfBtn = h('a', { class: 'btn btn-primary', href: api.pdfUrl(token, L), download: '' }, icon('download'), t('downloadPdf'));
  const header = h('section', { class: 'card result-hero' },
    h('div', { class: 'rh-main' },
      h('span', { class: 'eyebrow' }, `${t('resultFor')} · ${dateStr}`),
      h('h1', {}, session.name),
      h('p', { class: 'muted' }, [`${session.grade}${T.gradeSuffix}`, session.school].filter(Boolean).join(' · ')),
      h('p', { class: 'lead' }, rep.summary.text),
      h('div', { class: 'rh-actions no-print' },
        pdfBtn,
        h('button', { class: 'btn btn-secondary', onclick: () => window.print() }, icon('print'), t('print')),
        h('button', {
          class: 'btn btn-ghost',
          onclick: async () => {
            const url = `${location.origin}/#/r/${token}`;
            try { await navigator.clipboard.writeText(url); toast(t('linkCopied'), 'ok'); } catch { prompt(t('copyLink'), url); }
          },
        }, icon('link'), t('copyLink'))),
      h('p', { class: 'muted small no-print' }, t('linkNote'))),
    h('div', { class: 'rh-code' },
      h('span', { class: 'small muted' }, L === 'ru' ? 'Код Голланда' : 'Голланд коды'),
      h('div', { class: 'code-letters' }, ...result.hollandCode.map((c) => h('span', {}, c))),
      h('div', { class: 'code-names' }, ...result.hollandCode.map((c) => h('span', {}, TYPES[c][L])))));

  // --- Көрсеткіштер
  const barList = (order, names, scores, max, levels, labeler) => h('div', { class: 'bars' },
    ...order.map((k) => bar(labeler ? labeler(k) : names[k][L], scores[k], max, levelColor(levels[k]), LEVEL_LABELS[levels[k]][L])));
  const indicators = h('section', { class: 'section' },
    h('h2', {}, T.indicators),
    h('div', { class: 'grid-3' },
      h('div', { class: 'card' }, h('h3', {}, T.interests), barList(TYPE_ORDER, TYPES, result.types, 24, result.typeLevels, (k) => `${k} · ${TYPES[k][L]}`)),
      h('div', { class: 'card' }, h('h3', {}, T.abilities), barList(ABILITY_ORDER, ABILITIES, result.abilities, 12, result.abilityLevels), h('p', { class: 'muted small card-note' }, T.abilitiesNote)),
      h('div', { class: 'card' }, h('h3', {}, T.styles), barList(STYLE_ORDER, STYLES, result.styles, 12, result.styleLevels))));

  const sw = h('section', { class: 'grid-2 section' },
    h('div', { class: 'card accent-good' }, h('h3', {}, icon('up'), T.strengths), h('p', {}, rep.strengths)),
    h('div', { class: 'card accent-mid' }, h('h3', {}, icon('target'), T.weaknesses), h('p', {}, rep.weaknesses)));

  // --- Негізгі бағыттар
  const sectors = h('section', { class: 'section' },
    h('h2', {}, T.topSectors),
    h('div', { class: 'grid-3' }, ...rep.topSectors.map((s, i) => h('article', { class: 'card sector-card' },
      h('div', { class: 'sector-top' },
        h('div', {}, h('span', { class: 'rank' }, `#${i + 1}`), h('h3', {}, s.name), h('span', { class: `badge ${levelColor(s.level)}` }, s.levelLabel)),
        ring(s.percent, levelColor(s.level))),
      h('dl', {},
        h('dt', {}, T.opportunity), h('dd', {}, s.opportunity),
        h('dt', {}, T.risk), h('dd', {}, s.risk)),
      s.warnings.length ? h('div', { class: 'warn-box' }, h('strong', {}, `${T.attention}:`), ...s.warnings.map((w) => h('p', {}, w))) : null))),
    h('details', { class: 'card all-sectors' },
      h('summary', {}, T.allSectors),
      h('div', { class: 'bars' }, ...rep.allSectors.map((s) => bar(s.name, s.percent, 100, levelColor(s.level), `${s.percent}%`, true)))));

  // --- ТОП-5 мамандық
  const profs = h('section', { class: 'section' },
    h('h2', {}, T.professions),
    h('div', { class: 'prof-list' }, ...rep.professions.map((p, i) => h('article', { class: 'card prof-card' },
      h('div', { class: 'prof-head' },
        h('span', { class: 'prof-rank' }, String(i + 1)),
        h('div', {}, h('h3', {}, p.name), h('span', { class: 'muted small' }, `${T.sector}: ${p.sector} · ${p.percent}%`))),
      h('p', {}, p.desc),
      h('div', { class: 'prof-grid' },
        h('div', {}, h('h4', {}, T.profSkills), h('p', {}, p.skills)),
        h('div', {}, h('h4', {}, T.profFuture), h('p', {}, p.future))),
      h('div', { class: 'chips' }, h('span', { class: 'small muted' }, `${T.yourAbilities}:`),
        ...p.keyAbilities.map((a) => h('span', { class: 'chip' }, `${a.name} ${a.score}/12`)))))));

  // --- Мотивация, қорытынды, қадамдар
  const motivation = h('section', { class: 'grid-2 section' },
    h('div', { class: 'card' }, h('h3', {}, icon('star'), T.motivation),
      h('div', { class: 'chips' }, ...rep.motivation.values.map((v) => h('span', { class: 'chip chip-strong' }, v))),
      h('p', {}, rep.motivation.note)),
    h('div', { class: 'card conclusion' }, h('h3', {}, icon('user'), T.conclusion), h('p', {}, rep.conclusion)));

  const steps = h('section', { class: 'card section' },
    h('h2', {}, T.nextSteps),
    h('ol', { class: 'steps' }, ...rep.nextSteps.map((s, i) => h('li', {}, h('span', { class: 'step-num' }, String(i + 1)), h('span', {}, s)))));

  const disclaimer = h('section', { class: 'card disclaimer section' }, h('h3', {}, icon('alert'), T.disclaimerTitle), h('p', {}, rep.disclaimer));

  // --- Кері байланыс
  const fbWrap = h('div', { class: 'stars', role: 'group', 'aria-label': t('feedbackTitle') });
  const fbNote = h('p', { class: 'muted small' }, t('feedbackScale'));
  const paintStars = (n) => fbWrap.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', i < n));
  for (let n = 1; n <= 5; n++) {
    fbWrap.append(h('button', {
      type: 'button', 'aria-label': String(n),
      onclick: async () => {
        paintStars(n);
        try { await api.feedback(token, n); fbNote.textContent = t('feedbackThanks'); } catch (e) { toast(errorText(e), 'error'); }
      },
    }, icon('star')));
  }
  const feedback = h('section', { class: 'card center section no-print' }, h('h3', {}, t('feedbackTitle')), fbWrap, fbNote);

  app.replaceChildren(h('div', { class: 'result' }, header, indicators, sw, sectors, profs, motivation, steps, disclaimer, feedback,
    h('div', { class: 'center no-print' }, h('button', { class: 'btn btn-ghost', onclick: () => { setToken(null); go('#/start'); } }, t('newTest')))));
  if (session.feedback) { paintStars(session.feedback); fbNote.textContent = t('feedbackThanks'); }
  window.scrollTo(0, 0);
}

// ---------------- Маршрутизатор
function route() {
  teardown();
  const hash = location.hash || '#/';
  const m = hash.match(/^#\/r\/([A-Za-z0-9_-]{32})$/);
  if (m) {
    if (!state.token) setToken(m[1]);
    return viewResult(m[1]);
  }
  switch (hash) {
    case '#/start': return viewStart();
    case '#/test': return viewTest();
    case '#/values': return viewValues();
    default: return viewHome();
  }
}

window.addEventListener('hashchange', () => { route(); window.scrollTo(0, 0); });
applyLang();
route();
