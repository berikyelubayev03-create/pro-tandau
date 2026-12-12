// Pro Tandau есептеу жүйесі (бастапқы файлдағы «Нәтижені есептеу жүйесі» бөлімі бойынша).
import { QUESTIONS } from './questions.js';
import {
  TYPE_ORDER, ABILITY_ORDER, STYLE_ORDER, VALUE_ORDER, SECTORS, PROFESSIONS,
} from './catalog.js';

export const TOTAL_QUESTIONS = QUESTIONS.length; // 76
export const RATED_BLOCKS_QUESTIONS = QUESTIONS.filter((q) => q.block <= 3).map((q) => q.id); // 66

const sum = (arr) => arr.reduce((a, b) => a + b, 0);

/** 1-блок деңгейі: 6–12 төмен, 13–18 орташа, 19–24 жоғары */
export function interestLevel(score) {
  if (score >= 19) return 'high';
  if (score >= 13) return 'medium';
  return 'low';
}

/** 2, 3-блок деңгейі: 3–6 әлсіз, 7–9 орташа, 10–12 күшті */
export function skillLevel(score) {
  if (score >= 10) return 'strong';
  if (score >= 7) return 'medium';
  return 'weak';
}

/** Сәйкестік деңгейі: 70%+ жоғары, 50–69% орташа, 50%-дан төмен төмен (дөңгелектенген пайыз бойынша) */
export function matchLevel(percent) {
  if (percent >= 70) return 'high';
  if (percent >= 50) return 'medium';
  return 'low';
}

/** Сәйкестік (%) = 100 × (0,6 × Қызығушылық ÷ 24 + 0,4 × Қабілет ÷ 12) */
export function matchPercent(interestAvg, abilityAvg) {
  return 100 * (0.6 * (interestAvg / 24) + 0.4 * (abilityAvg / 12));
}

export function isValidRating(v) {
  return Number.isInteger(v) && v >= 1 && v <= 4;
}

/** Жауаптардың толықтығын тексереді. answers: { [questionId]: 1..4 } */
export function missingQuestions(answers) {
  return QUESTIONS.filter((q) => !isValidRating(answers?.[q.id])).map((q) => q.id);
}

export function validateTopValues(top) {
  return Array.isArray(top)
    && top.length === 3
    && new Set(top).size === 3
    && top.every((v) => VALUE_ORDER.includes(v));
}

/** 1–3 блоктағы 66 сұрақтың бәріне бірдей баға қойылса, есеп шығарылмайды */
export function isUniformAnswers(answers) {
  const vals = RATED_BLOCKS_QUESTIONS.map((id) => answers[id]);
  return vals.every((v) => v === vals[0]);
}

function scoresBy(block, order, answers) {
  const out = {};
  for (const key of order) {
    out[key] = sum(QUESTIONS.filter((q) => q.block === block && q.key === key).map((q) => answers[q.id]));
  }
  return out;
}

/**
 * Толық нәтижені есептейді.
 * @returns {{status:'completed'|'invalid', ...}}
 */
export function computeResult(answers, topValues) {
  const missing = missingQuestions(answers);
  if (missing.length) throw new Error(`Missing answers: ${missing.join(',')}`);
  if (!validateTopValues(topValues)) throw new Error('Exactly 3 distinct values must be selected');

  if (isUniformAnswers(answers)) {
    return { status: 'invalid', reason: 'uniform' };
  }

  const types = scoresBy(1, TYPE_ORDER, answers);
  const abilities = scoresBy(2, ABILITY_ORDER, answers);
  const styles = scoresBy(3, STYLE_ORDER, answers);
  const valueRatings = scoresBy(4, VALUE_ORDER, answers);

  // Голланд коды: ең жоғары 3 тип; тең болса R-I-A-S-E-C реті
  const hollandCode = [...TYPE_ORDER]
    .sort((a, b) => types[b] - types[a] || TYPE_ORDER.indexOf(a) - TYPE_ORDER.indexOf(b))
    .slice(0, 3);

  const sectors = SECTORS.map((s, index) => {
    const interest = (types[s.types[0]] + types[s.types[1]]) / 2;
    const ability = (abilities[s.abilities[0]] + abilities[s.abilities[1]]) / 2;
    const exact = matchPercent(interest, ability);
    const percent = Math.round(exact);

    const risks = [];
    // 1. Қабілет тапшылығы: қызығушылық (екі типтің орташасы) 19+, екі қабілеттің кез келгені 6 және төмен
    const weakAbilities = s.abilities.filter((a) => abilities[a] <= 6);
    if (interest >= 19 && weakAbilities.length) {
      risks.push({ type: 'abilityGap', keys: weakAbilities, scores: weakAbilities.map((a) => abilities[a]) });
    }
    // 2. Жұмыс стилі сәйкессіздігі: сала талап ететін әр стиль бөлек тексеріледі
    const weakStyles = s.styles.filter((st) => styles[st] <= 6);
    if (weakStyles.length) {
      risks.push({ type: 'styleMismatch', keys: weakStyles, scores: weakStyles.map((st) => styles[st]) });
    }
    // 3. Құндылық қайшылығы
    const conflicts = topValues.filter((v) => s.valuesConflict.includes(v));
    if (conflicts.length) {
      risks.push({ type: 'valueConflict', keys: conflicts });
    }

    const valueFit = topValues.filter((v) => s.valuesFit.includes(v));
    // Пайыз бен қызығушылық тең болғанда қолданылатын қосымша көрсеткіштер (мысалы, IT мен Агро бірдей тип пен қабілетке сүйенеді):
    // таңдалған құндылықтардың сәйкестігі, содан кейін қажетті жұмыс стилі.
    const valueScore = valueFit.length - conflicts.length;
    const styleScore = s.styles.reduce((acc, st) => acc + styles[st], 0) / s.styles.length;

    return {
      id: s.id, index, interest, ability, exact, percent, level: matchLevel(percent), risks,
      valueFit, valueScore, styleScore,
    };
  }).sort((a, b) => b.exact - a.exact
    || b.interest - a.interest
    || b.valueScore - a.valueScore
    || b.styleScore - a.styleScore
    || a.index - b.index);

  const topSectors = sectors.slice(0, 3).map((s) => s.id);

  // ТОП-5 мамандық: 1-саладан 2, 2-саладан 2, 3-саладан 1.
  // Сала ішінде мамандық оқушының сол мамандыққа қажет екі қабілетінің қосындысымен реттеледі.
  const quota = [2, 2, 1];
  const topProfessions = [];
  topSectors.forEach((sectorId, i) => {
    const list = PROFESSIONS
      .map((p, idx) => ({ p, idx }))
      .filter(({ p }) => p.sector === sectorId)
      .sort((a, b) => (abilities[b.p.abilities[0]] + abilities[b.p.abilities[1]])
        - (abilities[a.p.abilities[0]] + abilities[a.p.abilities[1]]) || a.idx - b.idx)
      .slice(0, quota[i]);
    for (const { p } of list) topProfessions.push({ id: p.id, sector: sectorId, sectorRank: i + 1 });
  });

  // Күшті / дамытуға болатын жақтар (2 және 3-блок)
  const skillItems = [
    ...ABILITY_ORDER.map((k) => ({ group: 'ability', key: k, score: abilities[k] })),
    ...STYLE_ORDER.map((k) => ({ group: 'style', key: k, score: styles[k] })),
  ];
  const strengths = skillItems.filter((x) => x.score >= 10).sort((a, b) => b.score - a.score);
  const weaknesses = skillItems.filter((x) => x.score <= 6).sort((a, b) => a.score - b.score);

  return {
    status: 'completed',
    version: 1,
    types,
    typeLevels: Object.fromEntries(TYPE_ORDER.map((k) => [k, interestLevel(types[k])])),
    hollandCode,
    abilities,
    abilityLevels: Object.fromEntries(ABILITY_ORDER.map((k) => [k, skillLevel(abilities[k])])),
    styles,
    styleLevels: Object.fromEntries(STYLE_ORDER.map((k) => [k, skillLevel(styles[k])])),
    valueRatings,
    topValues: [...topValues],
    sectors,
    topSectors,
    topProfessions,
    strengths,
    weaknesses,
  };
}
