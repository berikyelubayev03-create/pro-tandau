import path from 'node:path';
import PDFDocument from 'pdfkit';
import { ROOT } from './config.js';
import { buildReport } from '../shared/report.js';
import { REPORT_LABELS } from '../shared/labels.js';
import {
  TYPES, TYPE_ORDER, ABILITIES, ABILITY_ORDER, STYLES, STYLE_ORDER,
} from '../shared/catalog.js';

const FONT = path.join(ROOT, 'fonts', 'DejaVuSans.ttf');
const FONT_BOLD = path.join(ROOT, 'fonts', 'DejaVuSans-Bold.ttf');

const C = {
  brand: '#4F46E5',
  brandDark: '#312E81',
  ink: '#111827',
  muted: '#6B7280',
  line: '#E5E7EB',
  soft: '#EEF2FF',
  high: '#059669',
  medium: '#D97706',
  low: '#DC2626',
  warnBg: '#FFF7ED',
  warnInk: '#9A3412',
};

const levelColor = (lvl) => ({ high: C.high, strong: C.high, medium: C.medium, low: C.low, weak: C.low }[lvl] || C.brand);

/** Есепті PDF ретінде жазады (stream-ге) */
export function renderReportPdf(session, lang, out) {
  const L = lang === 'ru' ? 'ru' : 'kk';
  const T = REPORT_LABELS[L];
  const r = session.result;
  const rep = buildReport(r, { name: session.name, grade: session.grade }, L);

  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 40, bottom: 46, left: 42, right: 42 },
    info: { Title: `Pro Tandau — ${session.name}`, Author: 'Pro Tandau' },
    bufferPages: true,
  });
  doc.registerFont('R', FONT);
  doc.registerFont('B', FONT_BOLD);
  doc.pipe(out);

  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const bottomLimit = () => doc.page.height - doc.page.margins.bottom;

  const ensure = (h) => {
    if (doc.y + h > bottomLimit()) doc.addPage();
  };

  const heading = (text, need = 60) => {
    ensure(need);
    doc.moveDown(0.5);
    const y = doc.y;
    doc.rect(left, y + 2, 3, 12).fill(C.brand);
    doc.font('B').fontSize(11.5).fillColor(C.ink).text(text, left + 10, y, { width: width - 10 });
    doc.moveDown(0.3);
    doc.x = left;
  };

  const para = (text, opts = {}) => {
    doc.font(opts.bold ? 'B' : 'R').fontSize(opts.size || 9.5).fillColor(opts.color || C.ink)
      .text(text, opts.x ?? left, opts.y ?? doc.y, { width: opts.width || width, lineGap: 1.5, ...opts.text });
  };

  // ---- Тақырып
  doc.rect(0, 0, doc.page.width, 78).fill(C.brandDark);
  doc.font('B').fontSize(20).fillColor('#FFFFFF').text('Pro Tandau', left, 20);
  doc.font('R').fontSize(10.5).fillColor('#C7D2FE').text(T.reportTitle, left, 46);
  const date = new Date(session.completed_at || Date.now());
  const dateStr = date.toLocaleDateString(L === 'ru' ? 'ru-RU' : 'kk-KZ', { timeZone: 'Asia/Almaty' });
  doc.font('R').fontSize(9).fillColor('#C7D2FE')
    .text(`${T.date}: ${dateStr}`, left, 50, { width, align: 'right' });

  // ---- Оқушы туралы
  doc.y = 92;
  doc.font('B').fontSize(15).fillColor(C.ink).text(session.name, left, doc.y);
  const meta = [`${session.grade}${T.gradeSuffix}`];
  if (session.school) meta.push(session.school);
  doc.font('R').fontSize(9.5).fillColor(C.muted).text(meta.join(' · '));

  // Голланд коды белгісі
  const badgeY = 92;
  doc.roundedRect(left + width - 120, badgeY, 120, 36, 8).fill(C.soft);
  doc.font('R').fontSize(7.5).fillColor(C.muted).text(L === 'ru' ? 'Код Голланда' : 'Голланд коды', left + width - 120, badgeY + 5, { width: 120, align: 'center' });
  doc.font('B').fontSize(14).fillColor(C.brand).text(rep.summary.code, left + width - 120, badgeY + 16, { width: 120, align: 'center' });
  doc.y = Math.max(doc.y, badgeY + 40);
  doc.x = left;

  // ---- Қысқаша түйін
  heading(T.summary);
  para(rep.summary.text);

  // ---- Көрсеткіштер: үш баған
  heading(T.indicators);
  const colGap = 14;
  const colW = (width - colGap * 2) / 3;
  const startY = doc.y + 2;
  const bars = (x, title, order, names, scores, max, levels) => {
    let y = startY;
    doc.font('B').fontSize(8.5).fillColor(C.muted).text(title, x, y, { width: colW });
    y += 14;
    for (const k of order) {
      const label = names[k][L];
      doc.font('R').fontSize(8).fillColor(C.ink).text(label, x, y, { width: colW - 40, lineBreak: false, ellipsis: true });
      doc.font('B').fontSize(8).fillColor(C.ink).text(`${scores[k]}/${max}`, x + colW - 38, y, { width: 38, align: 'right' });
      y += 11;
      doc.roundedRect(x, y, colW, 5, 2.5).fill(C.line);
      doc.roundedRect(x, y, Math.max(5, colW * (scores[k] / max)), 5, 2.5).fill(levelColor(levels[k]));
      y += 11;
    }
    return y;
  };
  const typeNames = Object.fromEntries(TYPE_ORDER.map((k) => [k, { [L]: `${k} · ${TYPES[k][L]}` }]));
  const y1 = bars(left, T.interests, TYPE_ORDER, typeNames, r.types, 24, r.typeLevels);
  const y2 = bars(left + colW + colGap, T.abilities, ABILITY_ORDER, ABILITIES, r.abilities, 12, r.abilityLevels);
  const y3 = bars(left + (colW + colGap) * 2, T.styles, STYLE_ORDER, STYLES, r.styles, 12, r.styleLevels);
  doc.y = Math.max(y1, y2, y3) + 2;
  // аңыз
  const legend = L === 'ru'
    ? 'Цвет: зелёный — высокий/сильный, жёлтый — средний, красный — низкий/слабый.'
    : 'Түс: жасыл — жоғары/күшті, сары — орташа, қызыл — төмен/әлсіз.';
  para(legend, { size: 7.5, color: C.muted });
  doc.x = left;

  // ---- Күшті / әлсіз
  heading(T.strengths);
  para(rep.strengths);
  heading(T.weaknesses);
  para(rep.weaknesses);

  // ---- Ең сәйкес 3 сала
  heading(T.topSectors, 110);
  rep.topSectors.forEach((s, i) => {
    const text = `${T.opportunity}: ${s.opportunity}\n${T.risk}: ${s.risk}`;
    doc.font('R').fontSize(8.5);
    const innerW = width - 90;
    let h = 22 + doc.heightOfString(text, { width: innerW, lineGap: 1.5 });
    const warn = s.warnings.join(' ');
    if (warn) h += 6 + doc.heightOfString(`${T.attention}: ${warn}`, { width: innerW, lineGap: 1.5 });
    ensure(h + 10);
    const y = doc.y;
    doc.roundedRect(left, y, width, h + 6, 8).lineWidth(0.8).strokeColor(C.line).stroke();
    doc.font('B').fontSize(10).fillColor(C.ink).text(`${i + 1}. ${s.name}`, left + 12, y + 8, { width: innerW });
    doc.font('B').fontSize(16).fillColor(levelColor(s.level)).text(`${s.percent}%`, left + width - 80, y + 8, { width: 68, align: 'right' });
    doc.font('R').fontSize(7.5).fillColor(C.muted).text(s.levelLabel, left + width - 100, y + 28, { width: 88, align: 'right' });
    doc.font('R').fontSize(8.5).fillColor(C.ink).text(text, left + 12, y + 24, { width: innerW, lineGap: 1.5 });
    if (warn) {
      doc.font('B').fontSize(8.5).fillColor(C.warnInk).text(`${T.attention}: `, left + 12, doc.y + 4, { continued: true, width: innerW, lineGap: 1.5 })
        .font('R').text(warn);
    }
    doc.y = y + h + 12;
    doc.x = left;
  });

  // ---- ТОП-5 мамандық
  heading(T.professions, 110);
  rep.professions.forEach((p, i) => {
    const body = `${p.desc}\n${T.profSkills}: ${p.skills}\n${T.profFuture}: ${p.future}`;
    doc.font('R').fontSize(8.5);
    const h = 16 + doc.heightOfString(body, { width: width - 24, lineGap: 1.2 });
    ensure(h + 8);
    const y = doc.y;
    doc.roundedRect(left, y, width, h + 4, 6).fill('#F9FAFB');
    doc.font('B').fontSize(9.5).fillColor(C.brandDark).text(`${i + 1}. ${p.name}`, left + 12, y + 6, { continued: true })
      .font('R').fontSize(8).fillColor(C.muted).text(`   ${p.sector} · ${p.percent}%`);
    doc.font('R').fontSize(8.5).fillColor(C.ink).text(body, left + 12, doc.y + 2, { width: width - 24, lineGap: 1.2 });
    doc.y = y + h + 10;
    doc.x = left;
  });

  // ---- Мотивация
  heading(T.motivation);
  para(`${rep.motivation.text} ${rep.motivation.note}`);

  // ---- Жеке қорытынды
  heading(T.conclusion);
  para(rep.conclusion);

  // ---- Келесі қадамдар
  heading(T.nextSteps);
  rep.nextSteps.forEach((s, i) => {
    ensure(20);
    para(`${i + 1}. ${s}`);
    doc.moveDown(0.15);
  });

  // ---- Ескерту
  doc.font('R').fontSize(8);
  const dh = doc.heightOfString(rep.disclaimer, { width: width - 24 }) + 26;
  ensure(dh + 10);
  doc.moveDown(0.6);
  const dy = doc.y;
  doc.roundedRect(left, dy, width, dh, 8).fill(C.warnBg);
  doc.font('B').fontSize(8.5).fillColor(C.warnInk).text(T.disclaimerTitle, left + 12, dy + 8, { width: width - 24 });
  doc.font('R').fontSize(8).fillColor(C.warnInk).text(rep.disclaimer, left + 12, doc.y + 2, { width: width - 24, lineGap: 1.2 });

  // ---- Төменгі колонтитул
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const savedBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const fy = doc.page.height - 30;
    doc.font('R').fontSize(7).fillColor(C.muted)
      .text(`${T.footer} · ${session.name}`, left, fy, { width: width - 40, lineBreak: false, height: 10 })
      .text(`${i + 1}/${range.count}`, left + width - 40, fy, { width: 40, align: 'right', lineBreak: false, height: 10 });
    doc.page.margins.bottom = savedBottom;
  }

  doc.end();
}
