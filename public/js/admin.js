import { h, icon } from './dom.js';
import { store } from './api.js';
import { SECTORS } from '/shared/catalog.js';

const root = document.getElementById('admin');
const sectorName = Object.fromEntries(SECTORS.map((s) => [s.id, s.name]));

const TXT = {
  kk: {
    subtitle: 'Әкімші панелі', logout: 'Шығу', loginTitle: 'Әкімші панеліне кіру', password: 'Құпиясөз', login: 'Кіру',
    wrong: 'Құпиясөз қате.', disabled: 'Әкімші панелі өшірулі: серверде ADMIN_PASSWORD орнатылмаған.', tooMany: 'Тым көп әрекет. 15 минуттан кейін қайталаңыз.',
    total: 'Барлығы', completed: 'Аяқталған', inProgress: 'Аяқталмаған', feedback: 'Орташа баға (1–5)',
    search: 'Аты-жөні немесе мектеп бойынша іздеу', allStatus: 'Барлық күй', allGrades: 'Барлық сынып', export: 'Excel (CSV) жүктеу',
    name: 'Аты-жөні', grade: 'Сынып', school: 'Мектеп', status: 'Күйі', code: 'Код', top: 'Ең сәйкес сала', date: 'Күні', rating: 'Баға',
    st: { completed: 'Аяқталған', in_progress: 'Аяқталмаған', invalid: 'Жарамсыз' },
    open: 'Есеп', del: 'Өшіру', confirmDel: (n) => `«${n}» оқушысының деректерін біржола өшіру керек пе?`, cancel: 'Бас тарту', yes: 'Иә, өшіру',
    empty: 'Әзірге нәтиже жоқ.', prev: 'Алдыңғы', next: 'Келесі', page: (p, n) => `${p} / ${n} бет`, err: 'Қате орын алды.',
  },
  ru: {
    subtitle: 'Панель администратора', logout: 'Выйти', loginTitle: 'Вход в панель администратора', password: 'Пароль', login: 'Войти',
    wrong: 'Неверный пароль.', disabled: 'Панель отключена: на сервере не задан ADMIN_PASSWORD.', tooMany: 'Слишком много попыток. Повторите через 15 минут.',
    total: 'Всего', completed: 'Завершено', inProgress: 'Не завершено', feedback: 'Средняя оценка (1–5)',
    search: 'Поиск по имени или школе', allStatus: 'Все статусы', allGrades: 'Все классы', export: 'Скачать Excel (CSV)',
    name: 'Имя', grade: 'Класс', school: 'Школа', status: 'Статус', code: 'Код', top: 'Лучшая сфера', date: 'Дата', rating: 'Оценка',
    st: { completed: 'Завершён', in_progress: 'Не завершён', invalid: 'Недействителен' },
    open: 'Отчёт', del: 'Удалить', confirmDel: (n) => `Удалить данные ученика «${n}» без возможности восстановления?`, cancel: 'Отмена', yes: 'Да, удалить',
    empty: 'Пока нет результатов.', prev: 'Назад', next: 'Далее', page: (p, n) => `Стр. ${p} / ${n}`, err: 'Произошла ошибка.',
  },
};

let lang = store.get('pt_lang', 'kk') === 'ru' ? 'ru' : 'kk';
const T = () => TXT[lang];
const filters = { q: '', status: '', grade: '', page: 1 };

async function call(method, url, body) {
  const res = await fetch(url, {
    method, credentials: 'same-origin',
    headers: body !== undefined ? { 'content-type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || res.status); e.status = res.status; e.data = data; throw e; }
  return data;
}

function applyLang() {
  document.documentElement.lang = lang;
  document.getElementById('subtitle').textContent = T().subtitle;
  document.getElementById('logout').textContent = T().logout;
  document.querySelectorAll('[data-lang]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
}
document.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', () => {
  lang = b.dataset.lang; store.set('pt_lang', lang); applyLang(); start();
}));
document.getElementById('logout').addEventListener('click', async () => {
  await call('POST', '/api/admin/logout', {}).catch(() => {});
  start();
});

function viewLogin(enabled) {
  document.getElementById('logout').hidden = true;
  const err = h('div', { class: 'form-error', hidden: true });
  const pw = h('input', { type: 'password', id: 'pw', autocomplete: 'current-password', required: true });
  const form = h('form', {
    class: 'card login',
    onsubmit: async (ev) => {
      ev.preventDefault();
      try {
        await call('POST', '/api/admin/login', { password: pw.value });
        start();
      } catch (e) {
        err.textContent = e.status === 429 ? T().tooMany : e.status === 503 ? T().disabled : T().wrong;
        err.hidden = false;
      }
    },
  }, h('h1', {}, T().loginTitle), h('label', { for: 'pw' }, T().password), pw, err,
  h('button', { class: 'btn btn-primary btn-block', type: 'submit', disabled: !enabled }, T().login));
  if (!enabled) { err.textContent = T().disabled; err.hidden = false; }
  root.replaceChildren(form);
  pw.focus();
}

function confirmModal(text) {
  return new Promise((resolve) => {
    const close = (v) => { bg.remove(); resolve(v); };
    const bg = h('div', { class: 'modal-bg', onclick: (e) => { if (e.target === bg) close(false); } },
      h('div', { class: 'card modal', role: 'dialog', 'aria-modal': 'true' },
        h('p', {}, text),
        h('div', { class: 'btns' },
          h('button', { class: 'btn btn-ghost', onclick: () => close(false) }, T().cancel),
          h('button', { class: 'btn btn-danger', onclick: () => close(true) }, T().yes))));
    document.body.append(bg);
  });
}

async function viewDashboard() {
  document.getElementById('logout').hidden = false;
  const params = new URLSearchParams({ page: filters.page });
  if (filters.q) params.set('q', filters.q);
  if (filters.status) params.set('status', filters.status);
  if (filters.grade) params.set('grade', filters.grade);

  let stats; let list;
  try {
    [stats, list] = await Promise.all([call('GET', '/api/admin/stats'), call('GET', `/api/admin/sessions?${params}`)]);
  } catch (e) {
    if (e.status === 401) return start();
    root.replaceChildren(h('p', { class: 'card' }, T().err));
    return;
  }
  const c = stats.counts;
  const totalAll = (c.completed || 0) + (c.in_progress || 0) + (c.invalid || 0);

  const statCards = h('div', { class: 'stats' },
    h('div', { class: 'card stat' }, h('b', {}, String(totalAll)), h('span', {}, T().total)),
    h('div', { class: 'card stat' }, h('b', {}, String(c.completed || 0)), h('span', {}, T().completed)),
    h('div', { class: 'card stat' }, h('b', {}, String(c.in_progress || 0)), h('span', {}, T().inProgress)),
    h('div', { class: 'card stat' }, h('b', {}, stats.feedback.avg === null ? '—' : String(stats.feedback.avg)), h('span', {}, `${T().feedback} · ${stats.feedback.n}`)));

  const q = h('input', { type: 'search', placeholder: T().search, value: filters.q });
  let qTimer;
  q.addEventListener('input', () => { clearTimeout(qTimer); qTimer = setTimeout(() => { filters.q = q.value.trim(); filters.page = 1; viewDashboard(); }, 350); });
  const sel = (opts, key) => {
    const s = h('select', { onchange: (e) => { filters[key] = e.target.value; filters.page = 1; viewDashboard(); } },
      ...opts.map(([v, label]) => h('option', { value: v }, label)));
    s.value = filters[key];
    return s;
  };
  const exportParams = new URLSearchParams(params); exportParams.delete('page'); exportParams.set('lang', lang);
  const filterBar = h('div', { class: 'card filters' },
    q,
    sel([['', T().allStatus], ['completed', T().st.completed], ['in_progress', T().st.in_progress], ['invalid', T().st.invalid]], 'status'),
    sel([['', T().allGrades], ['9', '9'], ['10', '10'], ['11', '11']], 'grade'),
    h('span', { class: 'spacer' }),
    h('a', { class: 'btn btn-secondary', href: `/api/admin/export.csv?${exportParams}` }, icon('download'), T().export));

  const rows = list.items.map((it) => {
    const top = it.topSectors[0];
    return h('tr', {},
      h('td', {}, h('b', {}, it.name)),
      h('td', {}, String(it.grade)),
      h('td', { class: 'hide-sm' }, it.school || '—'),
      h('td', {}, h('span', { class: `st st-${it.status}` }, T().st[it.status]), it.status === 'in_progress' ? h('div', { class: 'small muted' }, `${it.answered}/76`) : null),
      h('td', { class: 'nowrap' }, it.hollandCode || '—'),
      h('td', { class: 'hide-sm' }, top ? `${sectorName[top.id][lang]} · ${top.percent}%` : '—'),
      h('td', { class: 'hide-sm' }, it.feedback ? `${it.feedback}/5` : '—'),
      h('td', { class: 'hide-sm small muted' }, new Date(it.completedAt || it.createdAt).toLocaleString(lang === 'ru' ? 'ru-RU' : 'kk-KZ')),
      h('td', {}, h('div', { class: 'row-actions' },
        it.status === 'completed' ? h('button', {
          class: 'btn btn-secondary',
          onclick: async () => {
            const d = await call('GET', `/api/admin/sessions/${it.id}`);
            window.open(`/#/r/${d.token}`, '_blank', 'noopener');
          },
        }, T().open) : null,
        h('button', {
          class: 'btn btn-danger',
          onclick: async () => {
            if (!(await confirmModal(T().confirmDel(it.name)))) return;
            await call('DELETE', `/api/admin/sessions/${it.id}`).catch(() => alert(T().err));
            viewDashboard();
          },
        }, T().del))));
  });

  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
  const table = h('div', { class: 'card' },
    list.items.length
      ? h('div', { class: 'table-wrap' }, h('table', {},
        h('thead', {}, h('tr', {}, ...[T().name, T().grade, [T().school, 'hide-sm'], T().status, T().code, [T().top, 'hide-sm'], [T().rating, 'hide-sm'], [T().date, 'hide-sm'], ''].map((x) => (Array.isArray(x) ? h('th', { class: x[1] }, x[0]) : h('th', {}, x))))),
        h('tbody', {}, ...rows)))
      : h('p', { class: 'empty' }, T().empty),
    h('div', { class: 'pager' },
      h('button', { class: 'btn btn-ghost', disabled: filters.page <= 1, onclick: () => { filters.page--; viewDashboard(); } }, T().prev),
      h('span', { class: 'small muted' }, `${T().page(filters.page, pages)} · ${list.total}`),
      h('button', { class: 'btn btn-ghost', disabled: filters.page >= pages, onclick: () => { filters.page++; viewDashboard(); } }, T().next)));

  const focused = document.activeElement?.type === 'search';
  root.replaceChildren(h('div', { class: 'admin-wrap' }, statCards, filterBar, table));
  if (focused) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
}

async function start() {
  applyLang();
  try {
    const me = await call('GET', '/api/admin/me');
    if (me.authed) viewDashboard(); else viewLogin(me.enabled);
  } catch {
    root.replaceChildren(h('p', { class: 'card' }, T().err));
  }
}
start();
