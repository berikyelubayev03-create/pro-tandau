import {
  TYPE_ORDER, ABILITY_ORDER, ABILITIES, STYLE_ORDER, STYLES, VALUES, SECTORS, PROFESSIONS,
} from '../shared/catalog.js';

const sectorName = Object.fromEntries(SECTORS.map((s) => [s.id, s.name]));
const profName = Object.fromEntries(PROFESSIONS.map((p) => [p.id, p.name]));

const STATUS = {
  kk: { in_progress: 'Аяқталмаған', completed: 'Аяқталған', invalid: 'Жарамсыз (бірдей жауаптар)' },
  ru: { in_progress: 'Не завершён', completed: 'Завершён', invalid: 'Недействителен (одинаковые ответы)' },
};

/** Excel-ге қауіпсіз ұяшық: формула инъекциясынан қорғау және тырнақшалау */
function cell(v) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[";\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(rows, lang = 'kk') {
  const L = lang === 'ru' ? 'ru' : 'kk';
  const head = L === 'ru'
    ? ['ID', 'Имя', 'Класс', 'Школа', 'Язык', 'Статус', 'Начат', 'Завершён', 'Код Голланда']
    : ['ID', 'Аты-жөні', 'Сынып', 'Мектеп', 'Тіл', 'Күйі', 'Басталды', 'Аяқталды', 'Голланд коды'];
  head.push(...TYPE_ORDER);
  head.push(...ABILITY_ORDER.map((k) => ABILITIES[k][L]));
  head.push(...STYLE_ORDER.map((k) => STYLES[k][L]));
  head.push(L === 'ru' ? 'Главная мотивация' : 'Басты мотивация');
  for (let i = 1; i <= 3; i++) head.push(L === 'ru' ? `Сфера ${i}` : `${i}-сала`, `%${i}`);
  head.push(L === 'ru' ? 'ТОП-5 профессий' : 'ТОП-5 мамандық', L === 'ru' ? 'Оценка отчёта (1–5)' : 'Есеп бағасы (1–5)');

  const lines = [head.map(cell).join(';')];
  for (const r of rows) {
    const res = r.result && r.result.status === 'completed' ? r.result : null;
    const line = [
      r.id, r.name, r.grade, r.school, r.lang, STATUS[L][r.status], r.created_at, r.completed_at || '',
      res ? res.hollandCode.join('-') : '',
      ...TYPE_ORDER.map((k) => (res ? res.types[k] : '')),
      ...ABILITY_ORDER.map((k) => (res ? res.abilities[k] : '')),
      ...STYLE_ORDER.map((k) => (res ? res.styles[k] : '')),
      res ? res.topValues.map((v) => VALUES[v][L]).join(', ') : '',
    ];
    for (let i = 0; i < 3; i++) {
      const id = res?.topSectors[i];
      line.push(id ? sectorName[id][L] : '', id ? res.sectors.find((s) => s.id === id).percent : '');
    }
    line.push(res ? res.topProfessions.map((p) => profName[p.id][L]).join(', ') : '', r.feedback ?? '');
    lines.push(line.map(cell).join(';'));
  }
  // BOM — Excel кириллицаны дұрыс ашуы үшін
  return `﻿${lines.join('\r\n')}\r\n`;
}
