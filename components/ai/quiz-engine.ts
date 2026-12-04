/**
* 题库速查匹配引擎（纯本地运行）。
*
* 用户粘贴的题目可能带序号、水印文字、员工号、姓名、分数/题型标记，
* 选项顺序也可能被打乱。流程：清洗 -> 解析题干/选项 -> 精确匹配 ->
* 模糊匹配（数字与否定词差异重罚）-> 变体用选项消歧 -> 答案字母按
* 粘贴选项顺序换算。只输出答案，不做任何生成式猜测。
*/

export interface BankQuestion {
s: string; // 题干
t: string; // 题型：单选/多选/判断
o: string[]; // 选项
a: string; // 答案：字母（可多字母）或 正确/错误
c: string; // 分类
}

export interface QuizAnswer {
found: boolean;
/** 展示用答案：字母（已换算）或 正确/错误；未找到时为空 */
answer: string;
/** 正确选项文字（判断题为空） */
answerText: string;
/** 是否不确定（带? 标记） */
uncertain: boolean;
/** 命中的题库原题（供「原题核对」展开） */
matched: BankQuestion | null;
/** 匹配分数 0-1 */
score: number;
}

interface IndexedQuestion {
q: BankQuestion;
stemNorm: string;
stemGrams: Set<string>;
optNorms: string[];
optGrams: Set<string>[];
numbers: string[];
negations: string[];
}

const WATERMARK_PHRASES = [
'内部资料',
'严禁外传',
'禁止外传',
'仅供内部',
'内部使用',
'重庆航空有限责任公司',
'重庆航空',
'运行指挥部',
'保密资料',
'注意保密',
];

function toHalfWidth(s: string): string {
return s
.replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
.replace(/　/g, ' ');
}

/** 归一化：去空白与标点、转小写。题库与粘贴文本用同一套规则。 */
export function normalizeText(s: string): string {
return toHalfWidth(s)
.toLowerCase()
.replace(/[\s]+/g, '')
.replace(/[，。；：、？！,.!?;:"'“”‘’·…—\-_()[\]{}<>《》/\\|@#￥$%^&*+=~`]+/g, '');
}

function grams(s: string): Set<string> {
const set = new Set<string>();
if (s.length === 1) {
set.add(s);
return set;
}
for (let i = 0; i + 1 < s.length; i++) set.add(s.slice(i, i + 2));
return set;
}

function dice(a: Set<string>, b: Set<string>): number {
if (a.size === 0 || b.size === 0) return 0;
let hit = 0;
for (const g of a) if (b.has(g)) hit++;
return (2 * hit) / (a.size + b.size);
}

/** 提取带单位/小数/百分比的数字串，用于数字差异重罚。 */
function extractNumbers(s: string): string[] {
const out: string[] = [];
const re = /\d+(?:\.\d+)?\s*(?:%|ft|米|公里|千米|小时|分钟|秒|度|℃|kg|吨|节|nm|海里|英尺)?/gi;
let m: RegExpExecArray | null;
const text = toHalfWidth(s).toLowerCase();
while ((m = re.exec(text))) {
const v = m[0].replace(/\s+/g, '');
// 6 位以上纯数字多为员工号/日期，不计入题目数字
if (/^\d{6,}$/.test(v)) continue;
out.push(v);
}
return out;
}

function extractNegations(s: string): string[] {
const out: string[] = [];
const text = toHalfWidth(s);
for (const w of ['不含', '不包括', '不得', '不能', '不应', '不允许', '禁止', '无需', '没有', '不是', '含', '包括']) {
if (text.includes(w)) out.push(w);
}
return out;
}

/**
* 清洗粘贴文本中的干扰：序号、水印短语、员工号类长数字串、分数/题型标记。
* 数字清洗只动 6 位以上纯数字串与日期样式，避免误删题干里的数值。
*/
export function cleanPaste(raw: string): string {
let s = toHalfWidth(raw);
for (const p of WATERMARK_PHRASES) {
s = s.split(p).join(' ');
}
s = s
.replace(/20\d{2}[-/年]\d{1,2}[-/月]\d{1,2}日?/g, ' ')
.replace(/(?<!\d)\d{6,}(?!\d)/g, ' ')
.replace(/[\]]/g, ' ')
.replace(/[（(]\s*\d+(?:\.\d+)?\s*分\s*[）)]/g, ' ')
.replace(/共\s*\d+\s*题/g, ' ')
.replace(/第\s*\d+\s*页/g, ' ');
return s;
}

function stripSerial(line: string): string {
return line
.replace(/^\s*第\s*\d+\s*题\s*[.、:：]?\s*/, '')
.replace(/^\s*[\]]\s*/, '')
.replace(/^\s*\(\s*\d+\s*\)\s*/, '')
.replace(/^\s*(?:Q|No\.?)\s*\d+\s*[.、:：]?\s*/i, '')
.replace(/^\s*\d+\s*[.、:：]\s*/, '');
}

const OPTION_MARKER = /(?:^|[\s\n])([A-J])\s*[.、)）:：]/g;

interface ParsedPaste {
stem: string;
options: string[];
}

function parseOne(raw: string): ParsedPaste {
const cleaned = cleanPaste(raw);
const markers: { letter: string; index: number; end: number}[] = [];
let m: RegExpExecArray | null;
OPTION_MARKER.lastIndex = 0;
while ((m = OPTION_MARKER.exec(cleaned))) {
markers.push({ letter: m[1].toUpperCase(), index: m.index, end: m.index + m[0].length});
}
// 只接受从 A 开始、字母递增的标记序列，避免把题干里的字母误判为选项
const seq: typeof markers = [];
let expect = 'A';
for (const mk of markers) {
if (mk.letter === expect) {
seq.push(mk);
expect = String.fromCharCode(expect.charCodeAt(0) + 1);
}
}
if (seq.length < 2) {
return { stem: stripSerial(cleaned).trim(), options: []};
}
const stem = stripSerial(cleaned.slice(0, seq[0].index)).trim();
const options = seq.map((mk, i) => {
const from = mk.end;
const to = i + 1 < seq.length? seq[i + 1].index: cleaned.length;
return cleaned.slice(from, to).trim();
});
return { stem, options};
}

/** 把一次粘贴拆成多道题：按行首序号切分，无序号时按空行+选项块切分。 */
export function splitPastes(raw: string): string[] {
const text = raw.replace(/\r\n/g, '\n').trim();
if (!text) return [];
const serialRe = /^\s*(?:第\s*\d+\s*题|\d+\s*[.、:：]|[\]]|\(\s*\d+\s*\))/;
const lines = text.split('\n');
const starts: number[] = [];
lines.forEach((line, i) => {
if (serialRe.test(line)) starts.push(i);
});
if (starts.length >= 2) {
const parts: string[] = [];
for (let i = 0; i < starts.length; i++) {
const from = starts[i];
const to = i + 1 < starts.length? starts[i + 1]: lines.length;
const part = lines.slice(from, to).join('\n').trim();
if (part) parts.push(part);
}
return parts;
}
const blocks = text.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
if (blocks.length >= 2 && blocks.every((b) => /[A-D]\s*[.、)）]/.test(b) || b.length > 8)) {
const withOptions = blocks.filter((b) => /[A-D]\s*[.、)）]/.test(b));
if (withOptions.length >= 2) return blocks;
}
return [text];
}

export class QuizEngine {
private indexed: IndexedQuestion[] = [];
private exactMap = new Map<string, IndexedQuestion[]>();

constructor(bank: BankQuestion[]) {
for (const q of bank) {
const stemNorm = normalizeText(cleanPaste(q.s));
const item: IndexedQuestion = {
q,
stemNorm,
stemGrams: grams(stemNorm),
optNorms: q.o.map((o) => normalizeText(cleanPaste(o))),
optGrams: q.o.map((o) => grams(normalizeText(cleanPaste(o)))),
numbers: extractNumbers(q.s),
negations: extractNegations(q.s),
};
this.indexed.push(item);
const list = this.exactMap.get(stemNorm);
if (list) list.push(item);
else this.exactMap.set(stemNorm, [item]);
}
}

get size(): number {
return this.indexed.length;
}

private optionScore(pasted: string[], item: IndexedQuestion): number {
if (pasted.length === 0 || item.optGrams.length === 0) return 0;
let sum = 0;
for (const p of pasted) {
const pg = grams(normalizeText(cleanPaste(p)));
let best = 0;
for (const og of item.optGrams) best = Math.max(best, dice(pg, og));
sum += best;
}
return sum / pasted.length;
}

private scoreStem(
stemNorm: string,
stemGrams: Set<string>,
numbers: string[],
negations: string[],
item: IndexedQuestion,
): number {
let score = dice(stemGrams, item.stemGrams);
// 数字多重集不一致：重罚（只差一个数字的题不能混淆）
const a = [...numbers].sort().join('|');
const b = [...item.numbers].sort().join('|');
if (a!== b) score *= 0.55;
// 否定词不一致：重罚
const na = new Set(negations);
const nb = new Set(item.negations);
let negDiff = false;
for (const w of na) if (!nb.has(w)) negDiff = true;
for (const w of nb) if (!na.has(w)) negDiff = true;
if (negDiff) score *= 0.7;
return score;
}

private buildAnswer(
item: IndexedQuestion,
pastedOptions: string[],
score: number,
uncertain: boolean,
): QuizAnswer {
const q = item.q;
if (q.a === '正确' || q.a === '错误') {
return { found: true, answer: q.a, answerText: '', uncertain, matched: q, score};
}
const letters = q.a.replace(/[^A-J]/g, '').split('');
const correctTexts = letters
.map((ch) => q.o[ch.charCodeAt(0) - 65]?? '')
.filter(Boolean);
if (pastedOptions.length >= 2) {
// 按选项文字把答案换算到粘贴文本的字母顺序
const pastedGrams = pastedOptions.map((o) => grams(normalizeText(cleanPaste(o))));
const mapped: string[] = [];
let mapOk = true;
for (const text of correctTexts) {
const tg = grams(normalizeText(cleanPaste(text)));
let bestIdx = -1;
let bestScore = 0;
pastedGrams.forEach((pg, i) => {
const s = dice(tg, pg);
if (s > bestScore) {
bestScore = s;
bestIdx = i;
}
});
if (bestIdx >= 0 && bestScore >= 0.45) {
mapped.push(String.fromCharCode(65 + bestIdx));
} else {
mapOk = false;
}
}
if (mapOk && mapped.length === correctTexts.length) {
return {
found: true,
answer: mapped.sort().join(''),
answerText: correctTexts.join('；'),
uncertain,
matched: q,
score,
};
}
return {
found: true,
answer: q.a,
answerText: correctTexts.join('；'),
uncertain: true,
matched: q,
score,
};
}
return {
found: true,
answer: q.a,
answerText: correctTexts.join('；'),
uncertain,
matched: q,
score,
};
}

answerOne(raw: string): QuizAnswer {
const parsed = parseOne(raw);
const stemNorm = normalizeText(parsed.stem);
if (!stemNorm) {
return { found: false, answer: '', answerText: '', uncertain: true, matched: null, score: 0};
}
const stemGrams = grams(stemNorm);
const numbers = extractNumbers(parsed.stem);
const negations = extractNegations(parsed.stem);

// 1) 精确匹配（多变体时用选项消歧）
const exact = this.exactMap.get(stemNorm);
if (exact && exact.length > 0) {
if (exact.length === 1) {
return this.buildAnswer(exact[0], parsed.options, 1, false);
}
let best = exact[0];
let bestOpt = -1;
for (const item of exact) {
const os = this.optionScore(parsed.options, item);
if (os > bestOpt) {
bestOpt = os;
best = item;
}
}
const answersDiffer = new Set(exact.map((e) => e.q.a)).size > 1;
const uncertain = parsed.options.length === 0 && answersDiffer;
return this.buildAnswer(best, parsed.options, 1, uncertain);
}

// 2) 模糊匹配全库扫描
let best: IndexedQuestion | null = null;
let bestScore = 0;
let secondScore = 0;
for (const item of this.indexed) {
const ss = this.scoreStem(stemNorm, stemGrams, numbers, negations, item);
if (ss < 0.3) continue;
const os = parsed.options.length > 0? this.optionScore(parsed.options, item): 0;
const combined = parsed.options.length > 0? ss * 0.72 + os * 0.28: ss;
if (combined > bestScore) {
secondScore = bestScore;
bestScore = combined;
best = item;
} else if (combined > secondScore) {
secondScore = combined;
}
}
if (!best || bestScore < 0.3) {
return { found: false, answer: '', answerText: '', uncertain: true, matched: null, score: bestScore};
}
const uncertain = bestScore < 0.62 || bestScore - secondScore < 0.04;
return this.buildAnswer(best, parsed.options, bestScore, uncertain);
}

answerPaste(raw: string): QuizAnswer[] {
return splitPastes(raw).map((part) => this.answerOne(part));
}
}
