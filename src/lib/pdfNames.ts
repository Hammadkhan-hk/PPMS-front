import type { jsPDF } from 'jspdf';

/** Letters used by Urdu and Sindhi. */
const joined = /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufefc]/;
const point = 25.4 / 72, detail = 6;

/** Loads the font for these letters, if the report has any. */
export const loadNameFont = async (text: string) => {
  if (joined.test(text)) await Promise.all(['400', '600'].map((weight) => document.fonts.load(`${weight} 16px "PPMS Naskh"`, 'ا')));
};

/** The PDF's own font has only English letters and jsPDF cannot join Urdu ones, so names typed in Urdu or Sindhi are drawn as small pictures. */
export function drawNames(doc: jsPDF) {
  const pen = document.createElement('canvas').getContext('2d')!;
  const print = doc.text, measure = doc.getStringUnitWidth, split = doc.splitTextToSize;
  const prepare = (text: string, size: number) => {
    pen.font = `${doc.getFont().fontStyle === 'bold' ? 600 : 400} ${size * detail}px "Open Sans", "PPMS Naskh"`;
    pen.direction = joined.test(text.match(/\p{L}/u)?.[0] ?? '') ? 'rtl' : 'ltr';
    return pen.measureText(text).width / detail;
  };
  /** The width in millimetres. */
  const widthOf = (text: string, size: number) => prepare(text, size) * point;

  doc.getStringUnitWidth = (text, options) => (joined.test(text) ? prepare(text, 100) / 100 : measure.call(doc, text, options));
  doc.getTextWidth = (text) => (doc.getStringUnitWidth(text) * doc.getFontSize() * point);
  doc.splitTextToSize = (text: string | string[], room: number, options?: { fontSize?: number }) => [text].flat().flatMap((part) => {
    if (!joined.test(part)) return split.call(doc, part, room, options);
    const lines = [''];
    for (const word of part.split(/\s+/)) {
      const longer = (lines.at(-1) + ' ' + word).trim();
      if (lines.at(-1) && widthOf(longer, options?.fontSize ?? doc.getFontSize()) > room) lines.push(word);
      else lines[lines.length - 1] = longer;
    }
    return lines;
  });
  doc.text = ((text: string | string[], x: number, y: number, options?: { align?: string }, ...rest: never[]) => {
    const lines = [text].flat();
    if (!lines.some((part) => joined.test(part))) return print.call(doc, text, x, y, options as object, ...rest);
    const size = doc.getFontSize();
    lines.forEach((part, i) => {
      const base = y + i * size * point * doc.getLineHeightFactor();
      if (!joined.test(part)) return print.call(doc, part, x, base, options as object);
      const wide = widthOf(part, size), high = size * 2;
      pen.canvas.width = Math.ceil(wide / point * detail) + 2;
      pen.canvas.height = high * detail;
      prepare(part, size);
      pen.fillStyle = doc.getTextColor();
      pen.textAlign = 'left';
      pen.fillText(part, 1, size * 1.3 * detail);
      doc.addImage(pen.canvas.toDataURL('image/png'), 'PNG', options?.align === 'right' ? x - wide : x, base - size * 1.3 * point, pen.canvas.width / detail * point, high * point, undefined, 'FAST');
    });
    return doc;
  }) as typeof doc.text;
}
