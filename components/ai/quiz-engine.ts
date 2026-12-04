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
stemSepNorm: string;
optNorms: string[];
optSepNorms: string[];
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
.replace(/−/g, '-')
.replace(/≥/g, '大于等于')
.replace(/≤/g, '小于等于')
.replace(/</g, '小于')
.replace(/>/g, '大于')
.replace(/=/g, '等于')
.replace(/-(\d)/g, '负$1')
.replace(/\*/g, '乘')
.replace(/\+/g, '加')
.replace(/\//g, '除')
.replace(/-/g, '减')
.replace(/[\s]+/g, '')
.replace(/[，。；：、？！,.!?;:"'“”‘’·…—_()[\]{}《》\\|@#￥$%^&~`]+/g, '');
}

/**
* 带分隔符的归一化：空白与标点折叠为 |，保留选项之间的边界，
* 避免「1 3 5 13」粘连成 13513 后数字选项定位错乱。
*/
export function sepNormalize(s: string): string {
return toHalfWidth(s)
.toLowerCase()
.replace(/−/g, '-')
.replace(/≥/g, '大于等于')
.replace(/≤/g, '小于等于')
.replace(/</g, '小于')
.replace(/>/g, '大于')
.replace(/=/g, '等于')
.replace(/-(\d)/g, '负$1')
.replace(/\*/g, '乘')
.replace(/\+/g, '加')
.replace(/\//g, '除')
.replace(/-/g, '减')
.replace(/[\s，。；：、？！,.!?;:"'“”‘’·…—_()[\]{}《》\\|@#￥$%^&~`]+/g, '|')
.replace(/^\|+|\|+$/g, '');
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
for (const w of ['不含', '不包括', '不得', '不能', '不应', '不允许', '禁止', '无需', '没有', '不是', '错误', '不正确', '不属于', '不准确', '含', '包括']) {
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
.replace(/(?<![A-Ja-j.、\d])\d{6,}(?!\d)/g, ' ')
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
.replace(/^\s*\d{1,4}(?![年月日])\s+/, '');
}

const OPTION_MARKER = /(?:^|[\s\n（(，。；：、？！,!?;:]|[^\x00-\xff])([A-J])\s*[.、)）:：]/g;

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

function parseOne(raw: string, ignoreMarkers = false): ParsedPaste {
const cleaned = cleanPaste(raw);
// 制表符字段格式优先：题干里有 A/B/C/D 分项时也不能按字母标记解析
if (cleaned.includes('\t')) {
const segs = cleaned.split('\t').map((s) => s.trim()).filter(Boolean);
while (segs.length > 0 && (/^\d{1,4}$/.test(segs[0]) || /^(单选题|多选题|判断题|单选|多选|判断)$/.test(segs[0]))) {
segs.shift();
}
if (segs.length >= 3) {
let stemSeg = segs[0];
let used = 1;
const openCount = (s: string) => (s.match(/[（(]/g) ?? []).length - (s.match(/[）)]/g) ?? []).length;
while (used < segs.length && (openCount(stemSeg) > 0 || /^[\s（()）。.，,；;：:？?！!]+$/.test(segs[used]))) {
stemSeg += segs[used];
used++;
}
const optSegs = segs.slice(used);
const optHasMarkers = optSegs.some((s) => /(?:^|[\s\n])[A-J]\s*[.、)）:：]/.test(s));
if (optSegs.length >= 2 && !optHasMarkers) {
const noSerial = stripSerial(cleaned.replace(/^\s*\n+/, '')).trim();
return { stem: stripSerial(stemSeg).trim(), options: optSegs, fullText: noSerial, lettered: false};
}
}
}
const markers: { letter: string; index: number; end: number}[] = [];
let m: RegExpExecArray | null;
OPTION_MARKER.lastIndex = 0;
while ((m = OPTION_MARKER.exec(cleaned))) {
markers.push({ letter: m[1].toUpperCase(), index: m.index, end: m.index + m[0].length});
}
// 只接受从 A 开始、字母递增的标记序列，避免把题干里的字母误判为选项。
// 题干里可能先出现 A/B/C/D 分项（如组合选项题、SNOWTAM 报文），
// 真正的选项在最后：取最后一个长度 2–6 的递增序列。
const seqs: (typeof markers)[] = [];
for (let sIdx = 0; sIdx < markers.length; sIdx++) {
if (markers[sIdx].letter !== 'A') continue;
const seq = [markers[sIdx]];
let expect = 'B';
for (let j = sIdx + 1; j < markers.length; j++) {
if (markers[j].letter === expect) {
seq.push(markers[j]);
expect = String.fromCharCode(expect.charCodeAt(0) + 1);
}
}
if (seq.length >= 2) seqs.push(seq);
}
const plausible = seqs.filter((s) => s.length <= 6);
const seq = ignoreMarkers
? []
: plausible.length > 0
? plausible[plausible.length - 1]
: seqs.reduce((a, b) => (b.length > a.length ? b : a), [] as typeof markers);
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
// 制表符分隔格式（st_ 题库导出）：字段依次为题号/编号/题型/题干/选项…
// 题干里可能有 A/B/C/D 分项，制表符字段优先于字母标记解析。
if (noSerial.includes('\t')) {
const segs = noSerial.split('\t').map((s) => s.trim()).filter(Boolean);
while (segs.length > 0 && (/^\d{1,4}$/.test(segs[0]) || /^(单选题|多选题|判断题|单选|多选|判断)$/.test(segs[0]))) {
segs.shift();
}
if (segs.length >= 2) {
// 题干的空里可能含制表符（如「（\t）」）：括号未闭合时继续合并字段
let stemSeg = segs[0];
let used = 1;
const openCount = (s: string) => (s.match(/[（(]/g) ?? []).length - (s.match(/[）)]/g) ?? []).length;
while (used < segs.length && (openCount(stemSeg) > 0 || /^[\s（()）。.，,；;：:？?！!]+$/.test(segs[used]))) {
stemSeg += segs[used];
used++;
}
const stem = stripSerial(stemSeg).trim();
return { stem, options: segs.slice(used), fullText: noSerial, lettered: false};
}
}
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
const boundaryRe = /(?:^|\n)\s*(?:[（(]\s*(?:单选题|多选题|判断题|单选|多选|判断)\s*[）)]\s*[1-9]\d{0,2}\s+|[1-9]\d{0,2}\s+(?:st_[A-Za-z0-9]+\s+)?(?=[^\d\s]))/g;
const starts: number[] = [];
const typeStarts: number[] = [];
let m: RegExpExecArray | null;
while ((m = boundaryRe.exec(text))) {
const at = m.index + (text[m.index] === '\n'? 1: 0);
starts.push(at);
if (/[（(]/.test(m[0])) typeStarts.push(at);
}
// st_ 编号本身也是可靠的切分锚点（题号可能缺失）
const codeRe = /st_[A-Za-z0-9]+/g;
const codeStarts: number[] = [];
while ((m = codeRe.exec(text))) {
const lineStart = text.lastIndexOf('\n', m.index) + 1;
codeStarts.push(lineStart);
}
const allStarts = typeStarts.length >= 2
? [...new Set(typeStarts)].sort((a, b) => a - b)
: [...new Set([...starts,...codeStarts])].sort((a, b) => a - b);
if (allStarts.length >= 2) {
const parts: string[] = [];
for (let i = 0; i < allStarts.length; i++) {
const from = allStarts[i];
const to = i + 1 < allStarts.length ? allStarts[i + 1] : text.length;
const part = text.slice(from, to).trim();
if (part && (/[（(]\s*[）)]/.test(part) || /[A-J]\s*[.、)）]/.test(part) || /[。？?]/.test(part) || /\(\s*\d+\s*分\s*\)/.test(part) || part.length >= 12)) parts.push(part);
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
stemSepNorm: sepNormalize(cleanPaste(q.s)),
optNorms: q.o.map((o) => normalizeText(cleanPaste(o))),
optSepNorms: q.o.map((o) => sepNormalize(cleanPaste(o))),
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
const pg = grams(normalizeText(p));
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
private optionPositions(fullSep: string, item: IndexedQuestion): number[] {
const positions = new Array<number>(item.optSepNorms.length).fill(-1);
// 选项只在题干之后找，避免题干里的数字/词语被误占为选项位置
const stemPos = item.stemSepNorm ? fullSep.indexOf(item.stemSepNorm) : -1;
const startAt = stemPos >= 0 ? stemPos + item.stemSepNorm.length : 0;
// 先尝试把选项区精确切分成题库选项的一个排列（回溯搜索），
// 解决选项互为子串/排列组合（如「应急医疗箱 急救箱」与「急救箱 应急医疗箱」）时的定位。
const optIdx = item.optSepNorms.map((o, i) => i).filter((i) => item.optSepNorms[i]);
if (optIdx.length >= 2) {
const seg = new Array<number>(item.optSepNorms.length).fill(-1);
const dfs = (cursor: number, usedMask: number): boolean => {
let c = cursor;
while (c < fullSep.length && fullSep[c] === '|') c++;
if (usedMask === (1 << optIdx.length) - 1) return true;
if (c >= fullSep.length) return false;
for (let k = 0; k < optIdx.length; k++) {
if (usedMask & (1 << k)) continue;
const i = optIdx[k];
const opt = item.optSepNorms[i];
if (fullSep.startsWith(opt, c)) {
seg[i] = c;
if (dfs(c + opt.length, usedMask | (1 << k))) return true;
seg[i] = -1;
}
}
return false;
};
if (dfs(startAt, 0)) return seg;
}
const claimed: { from: number; to: number }[] = [];
const overlaps = (from: number, to: number) => claimed.some((c) => from < c.to && to > c.from);
const digitBoundaryOk = (idx: number, len: number, optNorm: string) => {
if (/^\d/.test(optNorm) && idx > 0 && /\d/.test(fullSep[idx - 1])) return false;
if (/\d$/.test(optNorm) && idx + len < fullSep.length && /\d/.test(fullSep[idx + len])) return false;
return true;
};
// 长选项优先占位，避免短选项（如「巡航」「20」）误占长选项内部位置
const order = item.optSepNorms
.map((optNorm, i) => ({ optNorm, i }))
.filter((x) => x.optNorm)
.sort((a, b) => b.optNorm.length - a.optNorm.length);
for (const { optNorm, i } of order) {
let from = startAt;
let found = -1;
// 第一遍要求数字边界，第二遍放宽（选项粘连时边界会误杀）
for (const strict of [true, false]) {
from = startAt;
while (from <= fullSep.length - optNorm.length) {
const idx = fullSep.indexOf(optNorm, from);
if (idx < 0) break;
if (!overlaps(idx, idx + optNorm.length) && (!strict || digitBoundaryOk(idx, optNorm.length, optNorm))) {
found = idx;
break;
}
from = idx + 1;
}
if (found >= 0) break;
}
if (found >= 0) {
positions[i] = found;
claimed.push({ from: found, to: found + optNorm.length });
continue;
}
// 粘贴可能有错字/截断：用 bigram 覆盖率兜底
const og = item.optGrams[i];
if (og.size === 0) continue;
const fullNorm = fullSep.replace(/\|/g, '');
let hit = 0;
for (const g of og) if (fullNorm.includes(g)) hit++;
if (hit / og.size >= 0.8) positions[i] = fullSep.length;
}
return positions;
}

private optionScore(parsed: ParsedPaste, item: IndexedQuestion): number {
if (item.optGrams.length === 0) return 0;
if (parsed.options.length > 0) return this.letteredOptionScore(parsed.options, item);
const fullSep = sepNormalize(parsed.fullText);
const positions = this.optionPositions(fullSep, item);
const found = positions.filter((p) => p >= 0).length;
const foundRatio = found / item.optGrams.length;
// 覆盖率：找到的选项总长占选项区长度的比例，区分「25」与「0.25」这类变体
const stemPos = item.stemSepNorm ? fullSep.indexOf(item.stemSepNorm) : -1;
const regionLen = Math.max(1, fullSep.length - (stemPos >= 0 ? stemPos + item.stemSepNorm.length : 0));
let claimedLen = 0;
positions.forEach((p, i) => {
if (p >= 0 && p < fullSep.length) claimedLen += item.optSepNorms[i].length;
});
const coverage = Math.min(1, claimedLen / regionLen);
return foundRatio * 0.5 + coverage * 0.5;
}

private scoreStem(
stemGrams: Set<string>,
numbers: string[],
negations: string[],
item: IndexedQuestion,
recallMode = false,
): number {
let score = dice(stemGrams, item.stemGrams);
if (recallMode && item.stemGrams.size > 0) {
// 无字母空格格式题干边界不可靠：用题库题干被粘贴覆盖的比例兜底
let hit = 0;
for (const g of item.stemGrams) if (stemGrams.has(g)) hit++;
score = Math.max(score, (hit / item.stemGrams.size) * 0.9);
}
// 数字多重集不一致：重罚（只差一个数字的题不能混淆）
if (recallMode) {
if (item.numbers.some((n) => !numbers.includes(n))) score *= 0.55;
} else {
const a = [...numbers].sort().join('|');
const b = [...item.numbers].sort().join('|');
if (a!== b) score *= 0.55;
}
// 否定词不一致：重罚
const na = new Set(negations);
const nb = new Set(item.negations);
let negDiff = false;
for (const w of na) if (!nb.has(w)) negDiff = true;
for (const w of nb) if (!na.has(w)) negDiff = true;
if (negDiff) score *= 0.7;
return score;
}

/** 多变体消歧：按选项分选最佳；答案不同且选项分接近时标记不确定。 */
private pickByOptions(items: IndexedQuestion[], parsed: ParsedPaste): { best: IndexedQuestion; uncertain: boolean } {
let best = items[0];
let bestOpt = -1;
let secondOpt = -1;
for (const item of items) {
const os = this.optionScore(parsed, item);
if (os > bestOpt) {
secondOpt = bestOpt;
bestOpt = os;
best = item;
} else if (os > secondOpt) {
secondOpt = os;
}
}
const answersDiffer = new Set(items.map((e) => e.q.a)).size > 1;
const uncertain = answersDiffer && (bestOpt < 0.5 || bestOpt - secondOpt < 0.05);
return { best, uncertain };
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

if (parsed.options.length >= 2) {
// 按选项文字把答案换算到粘贴文本的选项顺序（带字母或制表符字段）
const mapped: string[] = [];
let mapOk = true;
for (const text of correctTexts) {
let bestIdx = -1;
let bestScore = 0;
parsed.options.forEach((opt, i) => {
const s = optionMatchScore(opt, text);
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
const positions = this.optionPositions(sepNormalize(parsed.fullText), item);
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
/**
* 无字母粘贴以题库题干开头时，题干前缀是最强信号：
* 返回题干为粘贴前缀且最长的题库题（变体消歧靠选项分）。
*/
private prefixExactItems(fullNorm: string): IndexedQuestion[] {
let bestLen = 0;
const out: IndexedQuestion[] = [];
for (const item of this.indexed) {
if (!item.stemNorm || item.stemNorm.length < 4) continue;
if (fullNorm.startsWith(item.stemNorm)) {
if (item.stemNorm.length > bestLen) {
bestLen = item.stemNorm.length;
out.length = 0;
out.push(item);
} else if (item.stemNorm.length === bestLen) {
out.push(item);
}
}
}
return out;
}

candidates(raw: string, n = 5): QuizCandidate[] {
const parsed = parseOne(raw);
const main = this.candidatesParsed(parsed, n);
if (!parsed.lettered) return main;
// 带字母解析可能把题干里的分项当选项（组合选项题）：合并无字母解析的候选
const alt = this.candidatesParsed(parseOne(raw, true), n);
const merged = new Map<BankQuestion, number>();
for (const c of [...main, ...alt]) {
merged.set(c.question, Math.max(merged.get(c.question) ?? 0, c.score));
}
return [...merged.entries()]
.map(([question, score]) => ({ question, score }))
.sort((a, b) => b.score - a.score)
.slice(0, n);
}

private candidatesParsed(parsed: ParsedPaste, n: number): QuizCandidate[] {
const stemNorm = normalizeText(parsed.stem);
if (!stemNorm) return [];
const stemGrams = grams(stemNorm);
const numbers = extractNumbers(parsed.stem);
const negations = extractNegations(parsed.stem);
const recallMode = !parsed.lettered && parsed.options.length === 0;
const scored: { item: IndexedQuestion; score: number}[] = [];
for (const item of this.indexed) {
const ss = this.scoreStem(stemGrams, numbers, negations, item, recallMode);
if (ss < 0.15) continue;
const os = this.optionScore(parsed, item);
const hasOptions = parsed.options.length > 0 || item.optGrams.length > 0;
const combined = hasOptions? ss * 0.65 + os * 0.35: ss;
scored.push({ item, score: combined});
}
scored.sort((a, b) => b.score - a.score);
const result = scored.slice(0, n).map((s) => ({ question: s.item.q, score: s.score}));
if (!parsed.lettered) {
const pre = this.prefixExactItems(normalizeText(parsed.fullText));
if (pre.length > 0) {
const preQs = pre
.map((item) => ({ question: item.q, score: 1 }))
.sort((a, b) => this.optionScore(parsed, pre.find((p) => p.q === b.question)!) - this.optionScore(parsed, pre.find((p) => p.q === a.question)!));
const rest = result.filter((r) => !pre.some((p) => p.q === r.question));
return [...preQs, ...rest].slice(0, n);
}
}
return result;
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
const r = this.buildAnswer(item, parsed, 1, false);
if (parsed.lettered) {
const alt = parseOne(raw, true);
const lastOpt = parsed.options[parsed.options.length - 1] ?? '';
const trailingSuspect = /(?:^|\s)[A-Ja-j]{2,}(?:\s+[A-Ja-j]{2,})+\s*$/.test(lastOpt) && normalizeText(lastOpt).length > 12;
if (r.uncertain || trailingSuspect) {
const r2 = this.buildAnswer(item, alt, 1, false);
if (!r2.uncertain) return r2;
}
}
return r;
}

answerOne(raw: string): QuizAnswer {
const parsed = parseOne(raw);
const r = this.answerParsed(parsed);
if (parsed.lettered) {
const alt = parseOne(raw, true);
const pre = this.prefixExactItems(normalizeText(alt.fullText));
const stemTruncated = pre.length > 0 && pre[0].stemNorm.length > normalizeText(parsed.stem).length;
// 组合选项题的组合串会被吸进最后一个分项选项里，这是带字母解析不可信的信号
const lastOpt = parsed.options[parsed.options.length - 1] ?? '';
const trailingSuspect = /(?:^|\s)[A-Ja-j]{2,}(?:\s+[A-Ja-j]{2,})+\s*$/.test(lastOpt) && normalizeText(lastOpt).length > 12;
if (!r.found || r.uncertain || trailingSuspect || (stemTruncated && r.score < 1)) {
const r2 = this.answerParsed(alt);
if (r2.found && (!r.found || !r2.uncertain || trailingSuspect || (stemTruncated && r.score < 1))) return r2;
}
}
return r;
}

private answerParsed(parsed: ParsedPaste): QuizAnswer {
const stemNorm = normalizeText(parsed.stem);
if (!stemNorm) {
return { found: false, answer: '', answerText: '', uncertain: true, matched: null, score: 0};
}
const stemGrams = grams(stemNorm);
const numbers = extractNumbers(parsed.stem);
const negations = extractNegations(parsed.stem);
const recallMode = !parsed.lettered && parsed.options.length === 0;

// 0) 无字母粘贴：题干前缀比提取的题干更长时优先（题干在空处被截断的情形）
if (!parsed.lettered) {
const pre = this.prefixExactItems(normalizeText(parsed.fullText));
if (pre.length > 0 && pre[0].stemNorm.length > stemNorm.length) {
const { best, uncertain } = this.pickByOptions(pre, parsed);
return this.buildAnswer(best, parsed, 1, uncertain);
}
}

// 1) 精确匹配（多变体时用选项消歧）
const exact = this.exactMap.get(stemNorm);
if (exact && exact.length > 0) {
if (exact.length === 1) {
return this.buildAnswer(exact[0], parsed, 1, false);
}
const { best, uncertain } = this.pickByOptions(exact, parsed);
return this.buildAnswer(best, parsed, 1, uncertain);
}

// 1.5) 无字母粘贴以题库题干开头：前缀精确匹配（最长题干优先）
if (!parsed.lettered) {
const pre = this.prefixExactItems(normalizeText(parsed.fullText));
if (pre.length > 0) {
const { best, uncertain } = this.pickByOptions(pre, parsed);
return this.buildAnswer(best, parsed, 1, uncertain);
}
}

// 2) 模糊匹配全库扫描
let best: IndexedQuestion | null = null;
let bestScore = 0;
let secondScore = 0;
for (const item of this.indexed) {
const ss = this.scoreStem(stemGrams, numbers, negations, item, recallMode);
if (ss < 0.3) continue;
const os = this.optionScore(parsed, item);
const hasOptions = parsed.options.length > 0 || item.optGrams.length > 0;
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
