import { hasFeature, staffCan } from './memberFeatures';
import { isEntrancePreparation, SENIOR_CLASSES } from './preparationScope';

export const EMPTY_REVISION = Object.freeze({ cards: [], flowcharts: [] });
export function canEditRevision(user) {
  return user?.role === 'admin' && staffCan(user, 'content.manage');
}
export function canReadRevision(user) {
  return Boolean(user) && (canEditRevision(user) || hasFeature(user, 'revision'));
}
export function revisionIdentity(value = {}) {
  return { subject: value.subject || '', classLevel: value.classLevel || '', exam: value.exam || '', chapter: value.chapter || '' };
}
export function revisionKey(value, scope = '') {
  return JSON.stringify([scope, ...Object.values(revisionIdentity(value))]);
}
export function revisionContent(value = EMPTY_REVISION) {
  return {
    cards: (value.cards || []).map(card => ({ front: card.front || '', back: card.back || '' })),
    flowcharts: (value.flowcharts || []).map(flow => ({ title: flow.title || '', steps: [...(flow.steps || [])] })),
  };
}
export function applyRevisionDraft(current, incoming, output = 'both') {
  const existing = revisionContent(current);
  const draft = revisionContent(incoming);
  return { cards: output === 'flowcharts' ? existing.cards : draft.cards, flowcharts: output === 'cards' ? existing.flowcharts : draft.flowcharts };
}
export function revisionFingerprint(value) {
  return JSON.stringify(revisionContent(value));
}
export function revisionValidation(value, published = false) {
  const { cards, flowcharts } = revisionContent(value);
  if (cards.length > 100 || flowcharts.length > 15) return 'Use up to 100 flashcards and 15 flowcharts per chapter.';
  if (published && !cards.length && !flowcharts.length) return 'Add a flashcard or flowchart before publishing.';
  for (let index = 0; index < cards.length; index += 1) {
    if (!cards[index].front.trim() || !cards[index].back.trim()) return 'Complete the question and answer for card ' + (index + 1) + '.';
    if (cards[index].front.length > 2000 || cards[index].back.length > 6000) return 'Shorten card ' + (index + 1) + ' to 2,000 question characters and 6,000 answer characters.';
  }
  for (let index = 0; index < flowcharts.length; index += 1) {
    const flow = flowcharts[index];
    if (!flow.title.trim()) return 'Add a title for flowchart ' + (index + 1) + '.';
    if (flow.title.length > 200) return 'Keep flowchart titles under 200 characters.';
    if (flow.steps.length < 2 || flow.steps.length > 30) return 'Flowchart ' + (index + 1) + ' needs 2–30 steps.';
    if (flow.steps.some(step => !step.trim() || step.length > 2000)) return 'Complete each step in flowchart ' + (index + 1) + ', using up to 2,000 characters per step.';
  }
  return '';
}
export function moveRevisionItem(items, from, to) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= items.length || to >= items.length || from === to) return items;
  const result = [...items];
  result.splice(to, 0, result.splice(from, 1)[0]);
  return result;
}
export function revisionCardIndex(index, length) {
  return Math.max(0, Math.min(Number.isInteger(index) ? index : 0, Math.max(0, length - 1)));
}
export function revisionExams(subject, classLevel, exams = ['Boards', 'NEET', 'JEE']) {
  if (['science', 'social science', 'sst', 'social studies'].includes(String(subject).trim().toLowerCase())) return exams.filter(exam => exam === 'Boards');
  if (classLevel && !SENIOR_CLASSES.includes(classLevel)) return exams.filter(exam => exam === 'Boards');
  const subjectName = String(subject).toLowerCase();
  return exams.filter(exam => exam === 'Boards' || exam === 'NEET' && !/math/.test(subjectName) || exam === 'JEE' && subjectName !== 'biology');
}
export function revisionChapterOptions(config, identity, combinedEntrance = false) {
  const classes = combinedEntrance && isEntrancePreparation(identity.exam) ? SENIOR_CLASSES : [identity.classLevel];
  return classes.flatMap(classLevel => (config?.chapters?.[identity.subject]?.[classLevel] || []).map(chapter => ({ classLevel, chapter })));
}
export function revisionPdfError(file) {
  if (!file) return 'Choose a PDF from your device.';
  if (!/\.pdf$/i.test(file.name || '') || file.type && !['application/pdf', 'application/octet-stream'].includes(file.type)) return 'Choose a PDF file.';
  if (!file.size || file.size > 10 * 1024 * 1024) return 'Use a PDF between 1 byte and 10 MB.';
  return '';
}
export function revisionRangeError(range) {
  const values = [range.startPage, range.endPage].filter(value => String(value).trim() !== '');
  if (values.some(value => !/^[1-9]\d*$/.test(String(value)))) return 'Page numbers must be whole numbers starting from 1.';
  if (range.startPage && range.endPage && Number(range.endPage) < Number(range.startPage)) return 'The last page must be the same as or after the first page.';
  return '';
}

const MAX_RECOVERY_CHARS = 1800000;
const RECOVERY_AGE = 24 * 60 * 60 * 1000;
export function serializeRevisionRecovery(value) {
  const snapshot = {
    version: 1, savedAt: value.savedAt ?? Date.now(), revision: value.revision || 0,
    draft: revisionContent(value.draft), source: String(value.source || '').slice(0, 30000),
    mode: ['pdf', 'notes', 'manual'].includes(value.mode) ? value.mode : 'pdf',
    output: ['both', 'cards', 'flowcharts'].includes(value.output) ? value.output : 'both',
    range: { startPage: String(value.range?.startPage || ''), endPage: String(value.range?.endPage || '') },
    sourceDirty: Boolean(value.sourceDirty), fileName: String(value.fileName || '').slice(0, 255),
  };
  const raw = JSON.stringify(snapshot);
  return raw.length <= MAX_RECOVERY_CHARS ? raw : null;
}
export function parseRevisionRecovery(raw, now = Date.now()) {
  if (typeof raw !== 'string' || raw.length > MAX_RECOVERY_CHARS) return null;
  try {
    const value = JSON.parse(raw);
    if (value.version !== 1 || !Number.isFinite(value.savedAt) || value.savedAt > now + 300000 || now - value.savedAt > RECOVERY_AGE ||
      !Number.isSafeInteger(value.revision) || value.revision < 0 ||
      !Array.isArray(value.draft?.cards) || value.draft.cards.length > 100 ||
      !Array.isArray(value.draft?.flowcharts) || value.draft.flowcharts.length > 15 ||
      value.draft.cards.some(card => typeof card.front !== 'string' || card.front.length > 2000 || typeof card.back !== 'string' || card.back.length > 6000) ||
      value.draft.flowcharts.some(flow => typeof flow.title !== 'string' || flow.title.length > 200 || !Array.isArray(flow.steps) || flow.steps.length > 30 || flow.steps.some(step => typeof step !== 'string' || step.length > 2000))) return null;
    return JSON.parse(serializeRevisionRecovery(value) || 'null');
  } catch { return null; }
}
