/** Opens .txt, .docx and .pdf inside the sealed frame. Nothing here can reach the network. */
import { strFromU8, unzipSync } from 'fflate';

export type Refusal = 'type' | 'size' | 'broken' | 'scan' | 'empty' | 'pdf-missing';
export class FileError extends Error {
  readonly reason: Refusal;
  constructor(reason: Refusal) {
    super(reason);
    this.reason = reason;
  }
}

export const MAX_BYTES = 15 * 1024 * 1024;
export const MAX_CHARS = 120_000;

interface PdfText {
  str: string;
  hasEOL: boolean;
  transform: number[];
}
interface PdfLib {
  getDocument(o: object): {
    promise: Promise<{ numPages: number; getPage(n: number): Promise<{ getTextContent(): Promise<{ items: PdfText[] }> }> }>;
  };
}
let pdf: Promise<PdfLib> | null = null;

/**
 * pdf.js arrives as bytes through the cable, like the model, and is loaded before the cut.
 * Importing its worker module here makes it run in this thread, without any worker URL.
 */
export function loadPdf(lib: ArrayBuffer, worker: ArrayBuffer): void {
  const at = (bytes: ArrayBuffer) => import(/* @vite-ignore */ URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' })));
  pdf = at(worker).then(() => at(lib)) as Promise<PdfLib>;
  pdf.catch(() => {});
}

/** Text of a Word document: paragraphs, line breaks and tabs, nothing else. */
export function docxText(bytes: Uint8Array): string {
  const files = unzipSync(bytes, { filter: (f) => f.name === 'word/document.xml' && f.originalSize < 40 * 1024 * 1024 });
  const xml = files['word/document.xml'];
  if (!xml) throw new FileError('broken');
  return strFromU8(xml)
    .replace(/<w:tab\b[^>]*\/>/g, '\t')
    .replace(/<w:(?:br|cr)\b[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<w:instrText\b[^>]*>[\s\S]*?<\/w:instrText>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

async function pdfText(bytes: ArrayBuffer): Promise<string> {
  const lib = await pdf?.catch(() => null);
  if (!lib) throw new FileError('pdf-missing');
  const doc = await lib.getDocument({ data: bytes, disableFontFace: true, useSystemFonts: false, isEvalSupported: false }).promise;
  const pages: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const { items } = await (await doc.getPage(n)).getTextContent();
    let page = '';
    let y: number | null = null;
    for (const it of items) {
      if (typeof it.str !== 'string') continue;
      const line = it.transform[5] ?? 0;
      if (y !== null && Math.abs(line - y) > 14 && !page.endsWith('\n\n')) page += page.endsWith('\n') ? (Math.abs(line - y) > 22 ? '\n' : '') : '\n';
      page += it.str + (it.hasEOL ? '\n' : '');
      y = line;
    }
    pages.push(page);
    if (pages.join('').length > MAX_CHARS) break;
  }
  const text = pages.join('\n\n');
  if (text.replace(/\s/g, '').length < 20) throw new FileError('scan');
  return text;
}

export const tidy = (text: string) =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(/\t+/g, '  ')
    .replace(/[ \u00a0]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

export async function readFile(file: File): Promise<string> {
  if (file.size > MAX_BYTES) throw new FileError('size');
  const name = file.name.toLowerCase();
  const bytes = await file.arrayBuffer();
  let text: string;
  if (/\.(txt|md|csv)$/.test(name) || file.type === 'text/plain') {
    text = new TextDecoder('utf-8').decode(bytes);
    // Old Windows files are not UTF-8: the replacement character gives them away.
    if (text.includes('\ufffd')) text = new TextDecoder('windows-1252').decode(bytes);
  } else if (name.endsWith('.docx') || name.endsWith('.pdf')) {
    try {
      text = name.endsWith('.pdf') ? await pdfText(bytes) : docxText(new Uint8Array(bytes));
    } catch (err) {
      throw err instanceof FileError ? err : new FileError('broken');
    }
  } else throw new FileError('type');
  text = tidy(text);
  if (!text) throw new FileError('empty');
  return text;
}
