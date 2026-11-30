import { CHART_H, CHART_W, chartDescription, chartTable } from './chart';
import type { Align, Block, MemoDoc } from './types';
import { zip } from './zip';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const PAGE_W = 11906; // A4 in twentieths of a point
const MARGIN = 1000;
const TEXT_W = PAGE_W - 2 * MARGIN;

/** Escape text for XML and drop characters XML does not allow. */
export function esc(s: string): string {
  return s
    .replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** A tab character inside text must be a tab element, or Word shows it as a plain space. */
const run = (text: string, rpr = '') => `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}${text.split('\t').map((t) => `<w:t xml:space="preserve">${esc(t)}</w:t>`).join('<w:tab/>')}</w:r>`;

function para(text: string, opts: { style?: string; jc?: Align; bold?: boolean; italic?: boolean; color?: string; before?: number; after?: number; indent?: number; hanging?: number; keepNext?: boolean } = {}): string {
  const rpr = (opts.bold ? '<w:b/>' : '') + (opts.italic ? '<w:i/>' : '') + (opts.color ? `<w:color w:val="${opts.color}"/>` : '');
  const ppr =
    (opts.style ? `<w:pStyle w:val="${opts.style}"/>` : '') +
    (opts.keepNext ? '<w:keepNext/>' : '') +
    (opts.before !== undefined || opts.after !== undefined ? `<w:spacing w:before="${opts.before ?? 0}" w:after="${opts.after ?? 0}"/>` : '') +
    (opts.indent !== undefined ? `<w:ind w:left="${opts.indent}"${opts.hanging ? ` w:hanging="${opts.hanging}"` : ''}/>` : '') +
    (opts.jc === 'r' ? '<w:jc w:val="right"/>' : '');
  return `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${run(text, rpr)}</w:p>`;
}

/** Text typed by a person can hold line breaks. Each line becomes its own paragraph. */
const paras = (text: string, opts: Parameters<typeof para>[1] = {}) => text.split(/\r?\n/).map((l) => para(l, opts)).join('');

function table(b: Extract<Block, { kind: 'table' }>): string {
  const cols = b.head.length;
  const rel = b.widths && b.widths.length === cols ? b.widths : Array.from({ length: cols }, (_, i) => (i === 0 ? 2.2 : 1));
  const total = rel.reduce((a, c) => a + c, 0);
  const w = rel.map((r) => Math.floor((r / total) * TEXT_W));
  const align = (i: number): Align => b.align?.[i] ?? 'l';
  const border = (n: string) => `<w:${n} w:val="single" w:sz="4" w:space="0" w:color="BFC8D4"/>`;
  const cell = (text: string, i: number, head: boolean, keep: boolean) =>
    `<w:tc><w:tcPr><w:tcW w:w="${w[i]}" w:type="dxa"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="E8EEF5"/>' : ''}</w:tcPr>${paras(text, { jc: align(i), bold: head, before: 20, after: 20, keepNext: keep })}</w:tc>`;
  // The last row stays on the same page as the note under the table, and the header row with the first row.
  const row = (cells: string[], head: boolean, keep = head) => `<w:tr><w:trPr><w:cantSplit/>${head ? '<w:tblHeader/>' : ''}</w:trPr>${cells.map((c, i) => cell(c, i, head, keep)).join('')}</w:tr>`;
  const xml =
    `<w:tbl><w:tblPr><w:tblW w:w="${TEXT_W}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
    `<w:tblGrid>${w.map((x) => `<w:gridCol w:w="${x}"/>`).join('')}</w:tblGrid>` +
    row(b.head, true) +
    b.rows.map((r, n) => row(Array.from({ length: cols }, (_, i) => r[i] ?? ''), false, n === b.rows.length - 1)).join('') +
    '</w:tbl>';
  return xml + (b.note ? para(b.note, { style: 'Muted', before: 40, after: 160 }) : para('', { after: 120 }));
}

/** A picture of a chart, made in the browser. Word shows it inline. */
export interface ChartImage {
  png: Uint8Array;
}

interface Media {
  name: string;
  rid: string;
  data: Uint8Array;
}

const isPng = (b: Uint8Array) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

/** A chart becomes an inline picture. With no usable picture it becomes the same figures in a table, so nothing is lost. */
function chartBlock(b: Extract<Block, { kind: 'chart' }>, img: ChartImage | undefined, media: Media[]): string {
  if (!img || !isPng(img.png)) return para(b.spec.title, { style: 'Heading2' }) + table(chartTable(b.spec));
  const n = media.length + 1;
  const rid = `rId${10 + n}`;
  media.push({ name: `chart${n}.png`, rid, data: img.png });
  const cx = TEXT_W * 635; // twentieths of a point to English metric units
  const cy = Math.round((cx * CHART_H) / CHART_W);
  const d = esc(chartDescription(b.spec));
  return (
    `<w:p><w:pPr><w:keepNext/><w:spacing w:before="80" w:after="120"/></w:pPr><w:r><w:drawing>` +
    `<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>` +
    `<wp:docPr id="${n}" name="Chart ${n}" descr="${d}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>` +
    `<pic:nvPicPr><pic:cNvPr id="0" name="chart${n}.png" descr="${d}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
  );
}

function block(b: Block, img: ChartImage | undefined, media: Media[]): string {
  switch (b.kind) {
    case 'heading':
      return para(b.text, { style: b.level === 1 ? 'Heading1' : 'Heading2' });
    case 'para':
      return paras(b.text, b.muted ? { style: 'Muted', after: 100 } : { after: 100 });
    case 'bullets':
      return b.items.map((t) => para('•\t' + t, { indent: 360, hanging: 360, after: 40 })).join('');
    case 'table':
      return table(b);
    case 'chart':
      return chartBlock(b, img, media);
    case 'pagebreak':
      return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
  }
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="60"/></w:pPr><w:rPr><w:b/><w:color w:val="1F3A5F"/><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="200"/></w:pPr><w:rPr><w:color w:val="55606E"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="280" w:after="100"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="1F3A5F"/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="180" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:color w:val="2B2F36"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Muted"><w:name w:val="Muted"/><w:basedOn w:val="Normal"/><w:rPr><w:i/><w:color w:val="55606E"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style></w:styles>`;

/** images holds a picture for a chart block, keyed by the block's position in doc.blocks. */
export function buildDocx(doc: MemoDoc, footerText: string, when: Date = new Date(), images?: Record<number, ChartImage>): Uint8Array {
  const enc = new TextEncoder();
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const media: Media[] = [];
  const body =
    para(doc.title, { style: 'Title' }) +
    para(doc.subtitle, { style: 'Subtitle' }) +
    doc.blocks.map((b, i) => block(b, images?.[i], media)).join('') +
    `<w:sectPr><w:footerReference w:type="default" r:id="rId2"/><w:pgSz w:w="${PAGE_W}" w:h="16838"/><w:pgMar w:top="${MARGIN}" w:right="${MARGIN}" w:bottom="${MARGIN}" w:left="${MARGIN}" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr>`;
  const footer = `${head}<w:ftr ${NS}><w:p><w:pPr><w:pStyle w:val="Muted"/><w:jc w:val="center"/></w:pPr>${run(footerText + '  |  Page ', '<w:i/><w:color w:val="55606E"/><w:sz w:val="16"/>')}<w:r><w:rPr><w:i/><w:color w:val="55606E"/><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr><w:i/><w:color w:val="55606E"/><w:sz w:val="16"/></w:rPr><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:rPr><w:i/><w:color w:val="55606E"/><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="separate"/></w:r>${run('1', '<w:i/><w:color w:val="55606E"/><w:sz w:val="16"/>')}<w:r><w:rPr><w:i/><w:color w:val="55606E"/><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`;
  const files = [
    { name: '[Content_Types].xml', text: `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${media.length ? '<Default Extension="png" ContentType="image/png"/>' : ''}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>` },
    { name: '_rels/.rels', text: `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>` },
    { name: 'word/_rels/document.xml.rels', text: `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>${media.map((m) => `<Relationship Id="${m.rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${m.name}"/>`).join('')}</Relationships>` },
    { name: 'word/document.xml', text: `${head}<w:document ${NS} xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}</w:body></w:document>` },
    { name: 'word/styles.xml', text: STYLES },
    { name: 'word/footer1.xml', text: footer },
  ];
  return zip([...files.map((f) => ({ name: f.name, data: enc.encode(f.text) })), ...media.map((m) => ({ name: `word/media/${m.name}`, data: m.data }))], when);
}
