'use client';

export type AttachmentCategory = 'image' | 'pdf' | 'audio' | 'office' | 'text';

export interface AttachmentPayload {
  kind: 'inline' | 'text';
  name: string;
  mimeType: string;
  data?: string;
  text?: string;
}

export interface ParsedAttachment {
  id: string;
  name: string;
  size: number;
  category: AttachmentCategory;
  previewUrl?: string;
  summary: string;
  payload: AttachmentPayload;
}

export const FILE_INPUT_ACCEPT = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  '.pdf',
  '.docx',
  '.pptx',
  '.xlsx',
  '.txt',
  '.md',
  '.mdx',
  '.csv',
  '.tsv',
  '.json',
  '.yaml',
  '.yml',
  '.xml',
  '.html',
  '.css',
  '.js',
  '.jsx',
  '.ts',
  '.tsx',
  '.py',
  '.go',
  '.rs',
  '.java',
  '.c',
  '.cpp',
  '.h',
  '.sh',
  '.sql',
  '.log',
  '.toml',
  '.ini',
  '.conf',
  '.svg',
  'audio/*',
  '.mp3',
  '.wav',
  '.m4a',
  '.ogg',
  '.flac',
].join(',');

const MAX_BINARY_BYTES = 10 * 1024 * 1024; // 10 MB for PDF / Audio
const MAX_OFFICE_BYTES = 15 * 1024 * 1024; // 15 MB for Office zip
const MAX_TEXT_CHARS = 115_000;

const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'mdx', 'csv', 'tsv', 'json', 'yaml', 'yml', 'xml', 'html', 'htm',
  'css', 'scss', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'py', 'go', 'rs', 'java',
  'kt', 'swift', 'rb', 'php', 'c', 'cc', 'cpp', 'h', 'hpp', 'cs', 'sh', 'zsh', 'bash',
  'sql', 'log', 'toml', 'ini', 'conf', 'cfg', 'env', 'svg', 'dockerfile', 'makefile',
]);

const AUDIO_EXT_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  webm: 'audio/webm',
  flac: 'audio/flac',
};

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getExt(filename: string): string {
  const parts = filename.toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function compressImage(file: File): Promise<ParsedAttachment> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('图片读取失败'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('无法解析图片'));
    el.src = dataUrl;
  });

  const maxSide = 1280;
  let { width, height } = img;
  if (width > maxSide || height > maxSide) {
    const scale = maxSide / Math.max(width, height);
    width = Math.round(width * scale);
    height = Math.round(height * scale);
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器画布不可用');
  ctx.drawImage(img, 0, 0, width, height);

  const outMime = file.type === 'image/png' && file.size < 450_000 ? 'image/png' : 'image/jpeg';
  const outUrl = canvas.toDataURL(outMime, 0.85);
  const comma = outUrl.indexOf(',');
  return {
    id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: file.name || 'screenshot.png',
    size: file.size,
    category: 'image',
    previewUrl: outUrl,
    summary: `${width}×${height}`,
    payload: {
      kind: 'inline',
      name: file.name || 'screenshot.png',
      mimeType: outMime,
      data: outUrl.slice(comma + 1),
    },
  };
}

/**
 * Lightweight zero-dependency ZIP reader using browser DecompressionStream('deflate-raw')
 * to extract XML entries from .docx / .pptx / .xlsx files directly in the browser.
 */
async function unzipXmlEntries(
  buffer: ArrayBuffer,
  filter: (name: string) => boolean,
): Promise<Map<string, string>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('文件不是有效的 Office ZIP 压缩格式');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  let cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8');
  const out = new Map<string, string>();

  for (let i = 0; i < totalEntries; i++) {
    if (cdOffset + 46 > bytes.length || view.getUint32(cdOffset, true) !== 0x02014b50) break;
    const method = view.getUint16(cdOffset + 10, true);
    const compressedSize = view.getUint32(cdOffset + 20, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localHeaderOffset = view.getUint32(cdOffset + 42, true);
    const name = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (!filter(name)) continue;
    if (localHeaderOffset + 30 > bytes.length) continue;

    const lNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const slice = bytes.subarray(dataStart, dataStart + compressedSize);

    if (method === 0) {
      out.set(name, decoder.decode(slice));
    } else if (method === 8) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('当前浏览器不支持内置解压，请先将 Office 文件另存为 PDF 后上传');
      }
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      void writer.write(slice).then(() => writer.close());
      const inflated = await new Response(ds.readable).arrayBuffer();
      out.set(name, decoder.decode(inflated));
    }
  }
  return out;
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
}

function extractDocxText(xml: string): string {
  // Preserve paragraph breaks and table cell separators
  const withBreaks = xml
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/w:tc>/g, '\t')
    .replace(/<w:br[^>]*\/>/g, '\n');
  const stripped = withBreaks.replace(/<[^>]+>/g, '');
  return decodeXmlEntities(stripped)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractPptxText(entries: Map<string, string>): string {
  const slides = Array.from(entries.entries())
    .filter(([k]) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
    .sort((a, b) => {
      const na = Number(a[0].match(/slide(\d+)\.xml$/)?.[1] ?? 0);
      const nb = Number(b[0].match(/slide(\d+)\.xml$/)?.[1] ?? 0);
      return na - nb;
    });

  return slides
    .map(([name, xml]) => {
      const num = name.match(/slide(\d+)\.xml$/)?.[1] ?? '?';
      const txt = decodeXmlEntities(
        xml
          .replace(/<\/a:p>/g, '\n')
          .replace(/<[^>]+>/g, ''),
      )
        .replace(/\n{2,}/g, '\n')
        .trim();
      return txt ? `--- 第 ${num} 页 ---\n${txt}` : '';
    })
    .filter(Boolean)
    .join('\n\n');
}

function extractXlsxText(entries: Map<string, string>): string {
  const shared: string[] = [];
  const ssXml = entries.get('xl/sharedStrings.xml');
  if (ssXml) {
    const siMatches = ssXml.match(/<si\b[^>]*>[\s\S]*?<\/si>/g) ?? [];
    for (const si of siMatches) {
      const tMatches = si.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) ?? [];
      const joined = tMatches.map((t) => decodeXmlEntities(t.replace(/<[^>]+>/g, ''))).join('');
      shared.push(joined);
    }
  }

  const sheets = Array.from(entries.entries())
    .filter(([k]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
    .sort((a, b) => {
      const na = Number(a[0].match(/sheet(\d+)\.xml$/)?.[1] ?? 0);
      const nb = Number(b[0].match(/sheet(\d+)\.xml$/)?.[1] ?? 0);
      return na - nb;
    });

  const blocks: string[] = [];
  for (const [name, xml] of sheets) {
    const num = name.match(/sheet(\d+)\.xml$/)?.[1] ?? '?';
    const rows = xml.match(/<row\b[^>]*>[\s\S]*?<\/row>/g) ?? [];
    const lines: string[] = [];
    for (const row of rows.slice(0, 400)) {
      const cells = row.match(/<c\b[^>]*>[\s\S]*?<\/c>/g) ?? [];
      const vals: string[] = [];
      for (const cell of cells) {
        const isShared = /\bt="s"/.test(cell);
        const isInline = /\bt="inlineStr"/.test(cell);
        if (isInline) {
          const t = cell.match(/<t\b[^>]*>([\s\S]*?)<\/t>/)?.[1] ?? '';
          vals.push(decodeXmlEntities(t).replace(/\s+/g, ' ').trim());
        } else {
          const v = cell.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? '';
          if (isShared) {
            const idx = Number(v);
            vals.push((shared[idx] ?? '').replace(/\s+/g, ' ').trim());
          } else {
            vals.push(decodeXmlEntities(v).trim());
          }
        }
      }
      if (vals.some(Boolean)) lines.push(vals.join(' | '));
    }
    if (lines.length > 0) {
      blocks.push(`--- 工作表 ${num} ---\n${lines.join('\n')}`);
    }
  }
  return blocks.join('\n\n');
}

async function parseOfficeFile(file: File, ext: string): Promise<ParsedAttachment> {
  if (file.size > MAX_OFFICE_BYTES) {
    throw new Error(`Office 文件「${file.name}」超过 15MB 限制`);
  }
  const buf = await file.arrayBuffer();
  let extracted = '';

  if (ext === 'docx') {
    const entries = await unzipXmlEntries(buf, (n) => n === 'word/document.xml');
    const docXml = entries.get('word/document.xml');
    if (!docXml) throw new Error('未能读取 Word 文档正文');
    extracted = extractDocxText(docXml);
  } else if (ext === 'pptx') {
    const entries = await unzipXmlEntries(buf, (n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
    extracted = extractPptxText(entries);
  } else if (ext === 'xlsx') {
    const entries = await unzipXmlEntries(
      buf,
      (n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n),
    );
    extracted = extractXlsxText(entries);
  }

  if (!extracted.trim()) {
    throw new Error(`未从「${file.name}」中提取到文字（如果是纯图片扫描文档，建议另存为 PDF 上传）`);
  }

  const clipped =
    extracted.length > MAX_TEXT_CHARS
      ? `${extracted.slice(0, MAX_TEXT_CHARS)}\n\n[注：文档较长，已截取前 ${MAX_TEXT_CHARS} 字符]`
      : extracted;

  return {
    id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: file.name,
    size: file.size,
    category: 'office',
    summary: `${ext.toUpperCase()} · ${formatBytes(file.size)}`,
    payload: {
      kind: 'text',
      name: file.name,
      mimeType: file.type || 'text/plain',
      text: clipped,
    },
  };
}

export async function parseAttachmentFile(file: File): Promise<ParsedAttachment> {
  const ext = getExt(file.name);
  const mime = (file.type || '').toLowerCase();

  // 1. Images
  if (mime.startsWith('image/') && ext !== 'svg') {
    return compressImage(file);
  }

  // 2. Native PDF (sent directly to Gemini so it reads text + charts + scanned pages!)
  if (mime === 'application/pdf' || ext === 'pdf') {
    if (file.size > MAX_BINARY_BYTES) {
      throw new Error(`PDF「${file.name}」超过 10MB 上限，请压缩或拆分后再传`);
    }
    const buf = await file.arrayBuffer();
    return {
      id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: file.name,
      size: file.size,
      category: 'pdf',
      summary: `PDF · ${formatBytes(file.size)}`,
      payload: {
        kind: 'inline',
        name: file.name,
        mimeType: 'application/pdf',
        data: arrayBufferToBase64(buf),
      },
    };
  }

  // 3. Native Audio
  if (mime.startsWith('audio/') || ext in AUDIO_EXT_MIME) {
    if (file.size > MAX_BINARY_BYTES) {
      throw new Error(`音频「${file.name}」超过 10MB 上限`);
    }
    const resolvedMime =
      mime === 'audio/x-m4a' ? 'audio/mp4' : mime.startsWith('audio/') ? mime : AUDIO_EXT_MIME[ext];
    const buf = await file.arrayBuffer();
    return {
      id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: file.name,
      size: file.size,
      category: 'audio',
      summary: `音频 · ${formatBytes(file.size)}`,
      payload: {
        kind: 'inline',
        name: file.name,
        mimeType: resolvedMime,
        data: arrayBufferToBase64(buf),
      },
    };
  }

  // 4. Modern Office documents (.docx / .pptx / .xlsx)
  if (ext === 'docx' || ext === 'pptx' || ext === 'xlsx') {
    return parseOfficeFile(file, ext);
  }

  if (ext === 'doc' || ext === 'ppt' || ext === 'xls') {
    throw new Error(`暂不支持老版本 .${ext} 二进制格式，请另存为 .${ext}x 或 PDF 后上传`);
  }

  // 5. Plain text, Markdown, CSV, JSON, and source code files
  if (mime.startsWith('text/') || mime === 'application/json' || TEXT_EXTENSIONS.has(ext)) {
    if (file.size > 4 * 1024 * 1024) {
      throw new Error(`文本文件「${file.name}」过大（上限 4MB）`);
    }
    const rawText = await file.text();
    const clipped =
      rawText.length > MAX_TEXT_CHARS
        ? `${rawText.slice(0, MAX_TEXT_CHARS)}\n\n[注：文件较长，已截取前 ${MAX_TEXT_CHARS} 字符]`
        : rawText;
    return {
      id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: file.name,
      size: file.size,
      category: 'text',
      summary: `${ext ? ext.toUpperCase() : 'TEXT'} · ${formatBytes(file.size)}`,
      payload: {
        kind: 'text',
        name: file.name,
        mimeType: mime || 'text/plain',
        text: clipped,
      },
    };
  }

  throw new Error(
    `暂不支持「${file.name}」格式。支持：图片、PDF、Word(.docx)、Excel(.xlsx)、PPT(.pptx)、TXT/MD/CSV/JSON/代码、音频`,
  );
}
