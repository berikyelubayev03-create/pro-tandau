// Есеп мәтінін құрастыру (сайттағы нәтиже беті мен PDF бірдей мәтінді қолданады).
import {
  TYPES, ABILITIES, STYLES, STYLE_LONG, VALUES, SECTORS, PROFESSIONS,
} from './catalog.js';

export const LEVEL_LABELS = {
  high: { kk: 'Жоғары', ru: 'Высокий' },
  medium: { kk: 'Орташа', ru: 'Средний' },
  low: { kk: 'Төмен', ru: 'Низкий' },
  strong: { kk: 'Күшті', ru: 'Сильный' },
  weak: { kk: 'Әлсіз', ru: 'Слабый' },
};

export const MATCH_LABELS = {
  high: { kk: 'Жоғары мүмкіндік', ru: 'Высокая возможность' },
  medium: { kk: 'Орташа', ru: 'Средняя' },
  low: { kk: 'Төмен', ru: 'Низкая' },
};

export const DISCLAIMER = {
  kk: 'Бұл тест өзін-өзі бағалауға негізделген, диагноз емес. Нақты шешім қабылдамас бұрын ата-анамен, мұғаліммен немесе маманмен ақылдасу керек. Жеке консультацияда қосымша сұрақтарды талдап, нақты жол картасын жасауға болады.',
  ru: 'Этот тест основан на самооценке и не является диагнозом. Прежде чем принимать окончательное решение, посоветуйтесь с родителями, учителем или специалистом. На индивидуальной консультации можно разобрать дополнительные вопросы и составить конкретную дорожную карту.',
};

const sectorById = Object.fromEntries(SECTORS.map((s) => [s.id, s]));
const professionById = Object.fromEntries(PROFESSIONS.map((p) => [p.id, p]));

export const getSector = (id) => sectorById[id];
export const getProfession = (id) => professionById[id];

// Бірінші әріпті кіші етеді, аббревиатураларды (IT, HR) сақтайды
const lower = (s, lang) => {
  if (!s) return s;
  if (/^\p{Lu}{2}/u.test(s)) return s;
  return s.charAt(0).toLocaleLowerCase(lang === 'ru' ? 'ru-RU' : 'kk-KZ') + s.slice(1);
};
const cap = (s) => (s ? s.charAt(0).toLocaleUpperCase() + s.slice(1) : s);

function joinList(items, lang) {
  if (items.length <= 1) return items.join('');
  const and = lang === 'ru' ? ' и ' : ' және ';
  return `${items.slice(0, -1).join(', ')}${and}${items[items.length - 1]}`;
}

function skillName(item, lang, { long = false } = {}) {
  if (item.group === 'ability') return ABILITIES[item.key][lang];
  return long ? STYLE_LONG[item.key][lang] : STYLES[item.key][lang];
}

function skillWithScore(item, lang, first) {
  const name = skillName(item, lang, { long: true });
  const shown = first ? cap(name) : lower(name, lang);
  return `${shown} (${item.score}/12)`;
}

export function riskText(risk, result, lang) {
  if (risk.type === 'abilityGap') {
    const list = risk.keys.map((k) => `${ABILITIES[k][lang]} (${result.abilities[k]}/12)`).join(', ');
    return lang === 'ru'
      ? `Тебе интересно, но этот навык нужно целенаправленно развивать: ${list}.`
      : `Қызығасың, бірақ бұл дағдыны әдейі дамыту керек: ${list}.`;
  }
  if (risk.type === 'styleMismatch') {
    const list = risk.keys.map((k) => `${STYLE_LONG[k][lang]} (${result.styles[k]}/12)`).join(', ');
    return lang === 'ru'
      ? `В этой сфере могут быть ежедневные трудности: слабое направление — ${list}.`
      : `Бұл салада күнделікті қиындық болуы мүмкін: ${list} бағытың әлсіз.`;
  }
  if (risk.type === 'valueConflict') {
    const list = risk.keys.map((k) => VALUES[k][lang]).join(', ');
    return lang === 'ru'
      ? `Реальность сферы может не совпасть с твоими ожиданиями: ${list}.`
      : `Саланың шындығы сенің күтуіңмен сәйкес келмеуі мүмкін: ${list}.`;
  }
  return '';
}

/** Нәтижеден толық есеп мәтінін құрастырады */
export function buildReport(result, { name, grade }, lang = 'kk') {
  const L = lang === 'ru' ? 'ru' : 'kk';
  const codeLetters = result.hollandCode.join('-');
  const codeNames = result.hollandCode.map((t) => lower(TYPES[t][L], L));
  const likes = result.hollandCode.map((t) => TYPES[t].like[L]);

  const summary = {
    code: codeLetters,
    codeNames,
    text: L === 'ru'
      ? `Код Голланда: ${codeLetters} (${codeNames.join(', ')}). ${name} любит ${joinList(likes, L)}.`
      : `Голланд коды: ${codeLetters} (${codeNames.join(', ')}). ${name} ${joinList(likes, L)} ұнатады.`,
  };

  const strengthsText = result.strengths.length
    ? `${result.strengths.map((s, i) => skillWithScore(s, L, i === 0)).join(', ')}.`
    : (L === 'ru'
      ? 'Ни один показатель пока не достиг уровня «сильный» (10–12). Это нормально: навыки развиваются с опытом.'
      : 'Әзірге «күшті» (10–12) деңгейге жеткен көрсеткіш жоқ. Бұл қалыпты жағдай: дағдылар тәжірибемен дамиды.');

  const weaknessesText = result.weaknesses.length
    ? `${joinList(result.weaknesses.map((s, i) => skillWithScore(s, L, i === 0)), L)}. ${L === 'ru'
      ? 'Это не недостаток, но в некоторых сферах может создавать ежедневные трудности.'
      : 'Бұл кемшілік емес, бірақ белгілі салаларда күнделікті қиындық тудыруы мүмкін.'}`
    : (L === 'ru'
      ? 'Слабых показателей (3–6) нет.'
      : 'Әлсіз (3–6) көрсеткіш жоқ.');

  const resultSectorById = Object.fromEntries(result.sectors.map((s) => [s.id, s]));
  const topSectors = result.topSectors.map((id) => {
    const s = sectorById[id];
    const r = resultSectorById[id];
    return {
      id,
      name: s.name[L],
      percent: r.percent,
      level: r.level,
      levelLabel: MATCH_LABELS[r.level][L],
      opportunity: s.opportunity[L],
      risk: s.risk[L],
      warnings: r.risks.map((rk) => riskText(rk, result, L)),
    };
  });

  const allSectors = result.sectors.map((r) => ({
    id: r.id, name: sectorById[r.id].name[L], percent: r.percent, level: r.level,
  }));

  const professions = result.topProfessions.map((tp) => {
    const p = professionById[tp.id];
    return {
      id: p.id,
      name: p.name[L],
      sector: sectorById[p.sector].name[L],
      percent: resultSectorById[p.sector].percent,
      desc: p.desc[L],
      skills: p.skills[L],
      future: p.future[L],
      keyAbilities: p.abilities.map((a) => ({ name: ABILITIES[a][L], score: result.abilities[a] })),
    };
  });

  const valueNames = result.topValues.map((v) => VALUES[v][L]);
  const fitSectors = result.topSectors
    .map((id) => resultSectorById[id])
    .filter((r) => r.valueFit.length && !r.risks.some((rk) => rk.type === 'valueConflict'))
    .map((r) => lower(sectorById[r.id].name[L], L));
  let motivationNote;
  if (fitSectors.length) {
    motivationNote = L === 'ru'
      ? `Эти ценности хорошо сочетаются со сферами: ${joinList(fitSectors, L)}.`
      : `Бұл құндылықтар ${joinList(fitSectors, L)} салаларымен жақсы үйлеседі.`;
  } else {
    motivationNote = L === 'ru'
      ? 'Эти ценности не полностью совпадают с самыми подходящими сферами, поэтому учитывай их при выборе.'
      : 'Бұл құндылықтар ең сәйкес салалармен толық үйлеспейді, сондықтан таңдау кезінде оларды ескер.';
  }
  const motivation = { values: valueNames, text: `${valueNames.join(', ')}.`, note: motivationNote };

  const topNames = topSectors.map((s) => s.name);
  const first = sectorById[result.topSectors[0]];
  const weakNames = result.weaknesses.slice(0, 2).map((w) => lower(skillName(w, L, { long: true }), L));
  const nextSteps = [
    L === 'ru'
      ? `Сравнить 2–3 программы вузов по трём сферам (${topNames.join(', ')}) и проверить на сайте вуза, какие профильные предметы ЕНТ нужны.`
      : `Үш саладан (${topNames.join(', ')}) 2–3 ЖОО бағдарламасын салыстыру және ҰБТ-ның қай профильдік пәндері керек екенін ЖОО сайтынан тексеру.`,
    L === 'ru'
      ? `В следующем месяце попробовать себя в сфере «${first.name[L]}»: ${first.tryIt[L]}.`
      : `Келесі айда «${first.name[L]}» саласын байқап көру: ${first.tryIt[L]}.`,
    weakNames.length
      ? (L === 'ru'
        ? `Развивать слабые стороны (${joinList(weakNames, L)}): самостоятельно начать небольшой проект и довести его до конца.`
        : `${cap(joinList(weakNames, L))} бағытын әлсіз жақ ретінде дамыту: шағын жобаны өзің бастап, соңына дейін жеткіз.`)
      : (L === 'ru'
        ? 'Укреплять сильные стороны: самостоятельно начать небольшой проект в выбранной сфере и довести его до конца.'
        : 'Күшті жақтарыңды бекіту: таңдаған салаңда шағын жобаны өзің бастап, соңына дейін жеткіз.'),
  ];

  // Жеке қорытынды
  const best = topSectors[0];
  const topStrength = result.strengths[0];
  const profNames = professions.map((p) => lower(p.name, L));
  const warningsCount = topSectors.reduce((n, s) => n + s.warnings.length, 0);
  const parts = [];
  if (L === 'ru') {
    parts.push(`${name}, по результатам теста наибольшее совпадение у тебя со сферой «${best.name}» (${best.percent}%).`);
    parts.push(`Твои ведущие интересы: ${codeNames.join(', ')}${topStrength ? `, а сильная сторона — ${lower(skillName(topStrength, L, { long: true }), L)} (${topStrength.score}/12)` : ''}.`);
    parts.push(`Рекомендуемые профессии: ${joinList(profNames, L)}.`);
    parts.push(`Главная мотивация: ${valueNames.map((v) => lower(v, L)).join(', ')}.`);
    if (warningsCount) parts.push('Обрати внимание на отмеченные риски: их можно уменьшить, если заранее развивать нужные навыки.');
  } else {
    parts.push(`${name}, тест нәтижесі бойынша саған ең сәйкес сала — «${best.name}» (${best.percent}%).`);
    parts.push(`Негізгі қызығушылықтарың: ${codeNames.join(', ')}${topStrength ? `, ал күшті жағың — ${lower(skillName(topStrength, L, { long: true }), L)} (${topStrength.score}/12)` : ''}.`);
    parts.push(`Ұсынылатын мамандықтар: ${joinList(profNames, L)}.`);
    parts.push(`Басты мотивацияң: ${valueNames.map((v) => lower(v, L)).join(', ')}.`);
    if (warningsCount) parts.push('Белгіленген тәуекелдерге назар аудар: қажетті дағдыны алдын ала дамытсаң, оларды азайтуға болады.');
  }

  return {
    name,
    grade,
    summary,
    strengths: strengthsText,
    weaknesses: weaknessesText,
    topSectors,
    allSectors,
    professions,
    motivation,
    nextSteps,
    conclusion: parts.join(' '),
    disclaimer: DISCLAIMER[L],
  };
}
