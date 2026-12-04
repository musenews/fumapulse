/**
* 题库速查匹配引擎（纯本地运行）。
*
* 真实粘贴格式千奇百怪，引擎按以下顺序处理：
* 1. 清洗干扰：题号（带或不带标点）、st_ 题目编号、题型标记、水印短语、
* 员工号类长数字串、分数标记。
* 2. 切分多题：按行首题号 / st_ 编号切分。
* 3. 解析单题：支持带 A/B/C/D 字母的选项，也支持无字母选项（考试系统
* 常见：选项只是空格/换行分隔的文字，甚至粘连在一起、缺最后一个）。
* 4. 匹配：先归一化精确匹配题干，再模糊匹配（数字与否定词差异重罚）；
* 变体题用选项消歧。无字母时用「题库选项在粘贴文本中的出现位置」
* 判定选项顺序并换算答案字母。
* 5. 把握不大时返回候选列表，供上层交给 AI 做最后判定。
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
/** 是否经 AI 兜底判定 */
viaAI?: boolean;
}

export interface QuizCandidate {
question: BankQuestion;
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

/**
* 选项映射专用相似度：多重集二元组（II 与 III 可区分），
* 精确相等优先，其次按相似度、再按长度差决胜。
*/
export function optionMatchScore(pasted: string, correct: string): number {
const p = normalizeText(pasted);
const c = normalizeText(correct);
if (!p || !c) return 0;
if (p === c) return 2;
const count = (s: string) => {
const m = new Map<string, number>();
for (let i = 0; i + 2 <= s.length; i++) {
const g = s.slice(i, i + 2);
m.set(g, (m.get(g) ?? 0) + 1);
}
return m;
};
const pm = count(p);
const cm = count(c);
let inter = 0;
let total = 0;
for (const [g, n] of cm) {
inter += Math.min(n, pm.get(g) ?? 0);
total += n;
}
let pTotal = 0;
for (const n of pm.values()) pTotal += n;
const d = total + pTotal === 0 ? 0 : (2 * inter) / (total + pTotal);
return d - Math.abs(p.length - c.length) * 0.01;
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
* 清洗粘贴文本中的干扰。数字清洗只动 6 位以上纯数字串与日期样式，
* 避免误删题干里的数值；st_ 编号与题型标记一并去掉。
*/
export function cleanPaste(raw: string): string {
let s = toHalfWidth(raw);
for (const p of WATERMARK_PHRASES) {
s = s.split(p).join(' ');
}
s = s
.replace(/\bst_[A-Za-z0-9]+\b/gi, ' ')
.replace(/20\d{2}[-/年]\d{1,2}[-/月]\d{1,2}日?/g, ' ')
.replace(/(?<!\d)\d{6,}(?!\d)/g, ' ')
.replace(/[【\[]\s*(单选题|多选题|判断题|单选|多选|判断)\s*[】\]]/g, ' ')
.replace(/[（(]\s*(单选题|多选题|判断题|单选|多选|判断)\s*[）)]/g, ' ')
.replace(/待检查/g, ' ')
.replace(/(^|\s)(单选题|多选题|判断题|单选|多选)(?=\s|$)/g, ' ')
.replace(/[（(]\s*\d+(?:\.\d+)?\s*分\s*[）)]/g, ' ')
.replace(/共\s*\d+\s*题/g, ' ')
.replace(/第\s*\d+\s*页/g, ' ');
return s;
}

function stripSerial(line: string): string {
return line
.replace(/^\s*第\s*\d+\s*题\s*[.、:：]?\s*/, '')
.replace(/^\s*[【\[]\s*\d+\s*[】\]]\s*/, '')
.replace(/^\s*\(\s*\d+\s*\)\s*/, '')
.replace(/^\s*(?:Q|No\.?)\s*\d+\s*[.、:：]?\s*/i, '')
.replace(/^\s*\d+\s*[.、:：]\s*/, '')
.replace(/^\s*\d{1,3}\s+/, '');
}

const OPTION_MARKER = /(?:^|[\s\n])([A-J])\s*[.、)）:：]/g;

interface ParsedPaste {
stem: string;
/** 带字母标记时解析出的选项（按粘贴顺序）；无字母时为空 */
options: string[];
/** 清洗后的全文（无字母时用它定位题库选项出现位置） */
fullText: string;
lettered: boolean;
}

/** 无字母格式下定位题干结束位置：含空的句子结束处，或第一个句号/问号。 */
function findStemEnd(text: string): number {
const blank = /[（(]\s*[）)]/.exec(text);
if (blank) {
const after = text.slice(blank.index + blank[0].length);
const punct = /[。？?！!]/.exec(after);
if (punct && punct.index <= 20) {
return blank.index + blank[0].length + punct.index + 1;
}
// 题干以空开头时（如「（）不正常情况，不需要关联事件」），
// 空后面还有题干文字：延伸到下一个句读或制表/换行边界。
const boundary = /[。？?！!\t\n]/.exec(after);
if (boundary && boundary.index <= 80) {
const isPunct = /[。？?！!]/.test(boundary[0]);
return blank.index + blank[0].length + boundary.index + (isPunct ? 1 : 0);
}
return blank.index + blank[0].length;
}
const punct = /[。？?！!]/.exec(text);
if (punct) return punct.index + 1;
return text.length;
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
if (seq.length >= 2) {
const stem = stripSerial(cleaned.slice(0, seq[0].index)).trim();
const options = seq.map((mk, i) => {
const from = mk.end;
const to = i + 1 < seq.length? seq[i + 1].index: cleaned.length;
return cleaned.slice(from, to).trim();
});
return { stem, options, fullText: cleaned, lettered: true};
}
// 无字母选项：题干取到句末，选项靠题库选项在全文中的出现位置判定
const noSerial = stripSerial(cleaned.replace(/^\s*\n+/, '')).trim();
const stemEnd = findStemEnd(noSerial);
let stem = noSerial.slice(0, stemEnd).trim();
// 题干过短（多为以空开头被截断）时，退回取到第一个句读/制表/换行边界
if (normalizeText(stem).length < 4) {
const boundary = /[。？?！!\t\n]/.exec(noSerial);
stem = (boundary ? noSerial.slice(0, boundary.index + 1) : noSerial.slice(0, 80)).trim();
}
return { stem, options: [], fullText: noSerial, lettered: false};
}

/** 把一次粘贴拆成多道题：按行首题号（可带 st_ 编号）切分。 */
export function splitPastes(raw: string): string[] {
const text = raw.replace(/\r\n/g, '\n').trim();
if (!text) return [];
const boundaryRe = /(?:^|\n)\s*(?:[（(]\s*(?:单选题|多选题|判断题|单选|多选|判断)\s*[）)]\s*)?[1-9]\d{0,2}\s+(?:st_[A-Za-z0-9]+\s+)?(?=[^\d\s])/g;
const starts: number[] = [];
let m: RegExpExecArray | null;
while ((m = boundaryRe.exec(text))) {
starts.push(m.index + (text[m.index] === '\n'? 1: 0));
}
// st_ 编号本身也是可靠的切分锚点（题号可能缺失）
const codeRe = /st_[A-Za-z0-9]+/g;
const codeStarts: number[] = [];
while ((m = codeRe.exec(text))) {
const lineStart = text.lastIndexOf('\n', m.index) + 1;
codeStarts.push(lineStart);
}
const allStarts = [...new Set([...starts,...codeStarts])].sort((a, b) => a - b);
if (allStarts.length >= 2) {
const parts: string[] = [];
for (let i = 0; i < allStarts.length; i++) {
const from = allStarts[i];
const to = i + 1 < allStarts.length ? allStarts[i + 1] : text.length;
const part = text.slice(from, to).trim();
if (part && (/[（(]\s*[）)]/.test(part) || /[A-J]\s*[.、)）]/.test(part) || /[。？?]/.test(part))) parts.push(part);
}
if (parts.length >= 2) return parts;
}
const serialRe = /^\s*(?:第\s*\d+\s*题|\d+\s*[.、:：]|[\]]|\(\s*\d+\s*\))/;
const lines = text.split('\n');
const lineStarts: number[] = [];
lines.forEach((line, i) => {
if (serialRe.test(line)) lineStarts.push(i);
});
if (lineStarts.length >= 2) {
const parts: string[] = [];
for (let i = 0; i < lineStarts.length; i++) {
const from = lineStarts[i];
const to = i + 1 < lineStarts.length? lineStarts[i + 1]: lines.length;
const part = lines.slice(from, to).join('\n').trim();
if (part) parts.push(part);
}
return parts;
}
const blocks = text.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
if (blocks.length >= 2) {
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

/** 带字母粘贴：粘贴选项与题库选项的相似度。 */
private letteredOptionScore(pasted: string[], item: IndexedQuestion): number {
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

/**
* 无字母粘贴：题库每个选项在粘贴全文中的出现位置（归一化子串或高相似）。
* 返回每个题库选项的位置（-1 为未出现），用于选项分与字母换算。
*/
private optionPositions(fullNorm: string, item: IndexedQuestion): number[] {
return item.optNorms.map((optNorm, i) => {
if (!optNorm) return -1;
const idx = fullNorm.indexOf(optNorm);
if (idx >= 0) return idx;
// 粘贴可能有错字/截断：用 bigram 覆盖率兜底
const og = item.optGrams[i];
if (og.size === 0) return -1;
let hit = 0;
for (const g of og) if (fullNorm.includes(g)) hit++;
return hit / og.size >= 0.8? fullNorm.length: -1;
});
}

private optionScore(parsed: ParsedPaste, item: IndexedQuestion): number {
if (item.optGrams.length === 0) return 0;
if (parsed.lettered) return this.letteredOptionScore(parsed.options, item);
const positions = this.optionPositions(normalizeText(parsed.fullText), item);
const found = positions.filter((p) => p >= 0).length;
return found / item.optGrams.length;
}

private scoreStem(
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
parsed: ParsedPaste,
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

if (parsed.lettered && parsed.options.length >= 2) {
// 按选项文字把答案换算到粘贴文本的字母顺序
const mapped: string[] = [];
let mapOk = true;
for (const text of correctTexts) {
let bestIdx = -1;
let bestScore = 0;
parsed.options.forEach((opt, i) => {
const s = optionMatchScore(cleanPaste(opt), cleanPaste(text));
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

if (!parsed.lettered) {
// 无字母：按题库选项在粘贴中的出现顺序定字母
const positions = this.optionPositions(normalizeText(parsed.fullText), item);
const present = positions
.map((pos, i) => ({ pos, i}))
.filter((x) => x.pos >= 0)
.sort((x, y) => x.pos - y.pos);
if (present.length >= 2) {
const mapped: string[] = [];
let mapOk = true;
for (const ch of letters) {
const bankIdx = ch.charCodeAt(0) - 65;
const rank = present.findIndex((x) => x.i === bankIdx);
if (rank >= 0) mapped.push(String.fromCharCode(65 + rank));
else mapOk = false;
}
if (mapOk) {
return {
found: true,
answer: mapped.sort().join(''),
answerText: correctTexts.join('；'),
uncertain,
matched: q,
score,
};
}
// 正确选项没出现在粘贴里（可能被截断）：给题库字母并标记不确定
return {
found: true,
answer: q.a,
answerText: correctTexts.join('；'),
uncertain: true,
matched: q,
score,
};
}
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

/** 返回最接近的 n 道候选题（供 AI 兜底判定）。 */
candidates(raw: string, n = 5): QuizCandidate[] {
const parsed = parseOne(raw);
const stemNorm = normalizeText(parsed.stem);
if (!stemNorm) return [];
const stemGrams = grams(stemNorm);
const numbers = extractNumbers(parsed.stem);
const negations = extractNegations(parsed.stem);
const scored: { item: IndexedQuestion; score: number}[] = [];
for (const item of this.indexed) {
const ss = this.scoreStem(stemGrams, numbers, negations, item);
if (ss < 0.15) continue;
const os = this.optionScore(parsed, item);
const hasOptions = parsed.lettered
? parsed.options.length > 0
: item.optGrams.length > 0;
const combined = hasOptions? ss * 0.65 + os * 0.35: ss;
scored.push({ item, score: combined});
}
scored.sort((a, b) => b.score - a.score);
return scored.slice(0, n).map((s) => ({ question: s.item.q, score: s.score}));
}

/**
* 用指定候选题生成最终答案：字母由本地按粘贴选项顺序换算，
* 不依赖 AI 的字母判断（AI 只负责选出是哪道题）。
*/
answerWith(raw: string, question: BankQuestion): QuizAnswer {
const parsed = parseOne(raw);
const item =
this.indexed.find((i) => i.q === question) ??
this.indexed.find(
(i) => i.stemNorm === normalizeText(cleanPaste(question.s)) && i.q.a === question.a,
);
if (!item) {
return { found: false, answer: '', answerText: '', uncertain: true, matched: null, score: 0 };
}
return this.buildAnswer(item, parsed, 1, false);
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
return this.buildAnswer(exact[0], parsed, 1, false);
}
let best = exact[0];
let bestOpt = -1;
for (const item of exact) {
const os = this.optionScore(parsed, item);
if (os > bestOpt) {
bestOpt = os;
best = item;
}
}
const answersDiffer = new Set(exact.map((e) => e.q.a)).size > 1;
const uncertain = bestOpt < 0.5 && answersDiffer;
return this.buildAnswer(best, parsed, 1, uncertain);
}

// 2) 模糊匹配全库扫描
let best: IndexedQuestion | null = null;
let bestScore = 0;
let secondScore = 0;
for (const item of this.indexed) {
const ss = this.scoreStem(stemGrams, numbers, negations, item);
if (ss < 0.3) continue;
const os = this.optionScore(parsed, item);
const hasOptions = parsed.lettered
? parsed.options.length > 0
: item.optGrams.length > 0;
const combined = hasOptions? ss * 0.65 + os * 0.35: ss;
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
return this.buildAnswer(best, parsed, bestScore, uncertain);
}

answerPaste(raw: string): QuizAnswer[] {
return splitPastes(raw).map((part) => this.answerOne(part));
}
}
