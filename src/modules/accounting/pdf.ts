/**
 * Minimalist A4 PDF for the accounting report. Pure JS with built-in PDF
 * fonts, so it needs no browser, system fonts or writable disk in Docker.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { formatMoney } from "./format";
import { formatCell, type AccountingReport, type ReportRow, type ReportTable } from "./report";

const W = 595.28;
const H = 841.89;
const M = 48;
const CW = W - M * 2;
const BOTTOM = 56;

const INK = rgb(0.11, 0.1, 0.08);
const MUTED = rgb(0.42, 0.4, 0.36);
const RULE = rgb(0.86, 0.84, 0.8);
const BRAND = rgb(0.12, 0.3, 0.23);
const TINT = rgb(0.94, 0.96, 0.945);
const NEG = rgb(0.65, 0.16, 0.13);

const REPLACE: Record<string, string> = {
  "−": "-",
  "‐": "-",
  "‑": "-",
  "→": "->",
  "≥": ">=",
  "≤": "<=",
};

class Writer {
  page!: PDFPage;
  y = 0;
  private charset: Set<number>;

  constructor(
    readonly doc: PDFDocument,
    readonly regular: PDFFont,
    readonly bold: PDFFont,
    readonly running: string,
  ) {
    this.charset = new Set(regular.getCharacterSet());
    this.newPage(true);
  }

  clean(input: string): string {
    let out = "";
    for (const ch of input.normalize("NFC")) {
      const cp = ch.codePointAt(0)!;
      if (/\s/.test(ch)) out += " ";
      else if (/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufe00-\ufe0f\ufeff\u0000-\u001f\u007f]/.test(ch)) continue;
      else if (this.charset.has(cp)) out += ch;
      else if (REPLACE[ch]) out += REPLACE[ch];
      else {
        const base = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        if (base && [...base].every((c) => this.charset.has(c.codePointAt(0)!))) out += base;
        else if (/\p{L}|\p{N}/u.test(ch)) out += "?";
      }
    }
    return out.replace(/ {2,}/g, " ").trim();
  }

  newPage(first = false) {
    this.page = this.doc.addPage([W, H]);
    this.y = H - M;
    if (!first) {
      this.text(this.fit(this.running, this.regular, 8, CW), M, this.y - 4, 8, this.regular, MUTED);
      this.rule(this.y - 11);
      this.y -= 32;
    }
  }

  ensure(h: number): boolean {
    if (this.y - h >= BOTTOM) return false;
    this.newPage();
    return true;
  }

  text(s: string, x: number, y: number, size: number, font = this.regular, color: RGB = INK) {
    const t = this.clean(s);
    if (t) this.page.drawText(t, { x, y, size, font, color });
  }

  right(s: string, x: number, y: number, size: number, font = this.regular, color: RGB = INK) {
    const t = this.clean(s);
    if (t) this.page.drawText(t, { x: x - font.widthOfTextAtSize(t, size), y, size, font, color });
  }

  width(s: string, font: PDFFont, size: number) {
    return font.widthOfTextAtSize(this.clean(s), size);
  }

  rule(y: number, color: RGB = RULE, thickness = 0.6) {
    this.page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness, color });
  }

  fit(s: string, font: PDFFont, size: number, max: number): string {
    let t = this.clean(s);
    if (font.widthOfTextAtSize(t, size) <= max) return t;
    while (t.length > 1 && font.widthOfTextAtSize(`${t}…`, size) > max) t = t.slice(0, -1);
    return `${t.trimEnd()}…`;
  }

  wrap(s: string, font: PDFFont, size: number, max: number): string[] {
    const words = this.clean(s).split(" ").filter(Boolean);
    const lines: string[] = [];
    let cur = "";
    for (let word of words) {
      while (font.widthOfTextAtSize(word, size) > max && word.length > 1) {
        let n = word.length - 1;
        while (n > 1 && font.widthOfTextAtSize(word.slice(0, n), size) > max) n -= 1;
        if (cur) lines.push(cur);
        lines.push(word.slice(0, n));
        cur = "";
        word = word.slice(n);
      }
      const next = cur ? `${cur} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= max) cur = next;
      else {
        lines.push(cur);
        cur = word;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  para(s: string, size = 9, color: RGB = MUTED, indent = 0) {
    for (const l of this.wrap(s, this.regular, size, CW - indent)) {
      this.ensure(size + 4);
      this.y -= size + 4;
      this.text(l, M + indent, this.y, size, this.regular, color);
    }
  }

  heading(title: string, keep = 150) {
    this.ensure(keep);
    this.y -= 22;
    this.text(title, M, this.y, 13, this.bold, BRAND);
    this.y -= 7;
    this.rule(this.y, BRAND, 0.8);
    this.y -= 4;
  }

  table(t: ReportTable) {
    const size = t.detail ? 8.5 : 9;
    const pad = 6;
    const lineH = t.detail ? 11 : 12;
    const rowPad = t.detail ? 4 : 6;
    const totalW = t.columns.reduce((s, c) => s + c.width, 0);
    const widths = t.columns.map((c) => (c.width / totalW) * CW);
    const xs = widths.map((_, i) => M + widths.slice(0, i).reduce((s, w) => s + w, 0));

    // Keep short tables on one page.
    const whole = t.rows.length <= 12 ? t.rows.length * (lineH + rowPad) + 50 : 0;
    this.ensure(Math.max(whole, t.title ? 100 : 80));
    if (t.title) {
      this.y -= 18;
      this.text(t.title, M, this.y, 10, this.bold);
      this.y -= 6;
    }
    if (!t.rows.length) {
      this.para(t.empty ?? "Sin datos.");
      this.y -= 6;
      return;
    }

    const header = () => {
      if (t.plain) return;
      this.y -= 15;
      t.columns.forEach((c, i) => {
        if (c.kind === "text") this.text(c.label, xs[i] + pad, this.y, 8, this.bold, MUTED);
        else this.right(c.label, xs[i] + widths[i] - pad, this.y, 8, this.bold, MUTED);
      });
      this.y -= 6;
      this.rule(this.y, MUTED, 0.6);
    };
    header();

    t.rows.forEach((r: ReportRow, idx) => {
      const strong = r.style === "total" || r.style === "subtotal";
      const font = strong ? this.bold : this.regular;
      const cells = t.columns.map((c, i) => {
        const v = formatCell(r.cells[i] ?? null, c.kind);
        if (c.kind !== "text") return [v];
        // Let a lone label in a total row spill into empty neighbours.
        let span = widths[i];
        for (let j = i + 1; j < t.columns.length && t.columns[j].kind === "text" && !r.cells[j]; j++) span += widths[j];
        const lines = this.wrap(v, font, size, span - pad * 2);
        return lines.length > 3 ? [...lines.slice(0, 2), this.fit(lines.slice(2).join(" "), font, size, span - pad * 2)] : lines;
      });
      const h = Math.max(1, ...cells.map((c) => c.length)) * lineH + rowPad;
      const keep = idx === t.rows.length - 2 ? h + 20 : h;
      if (this.ensure(keep)) {
        if (t.title) {
          this.y -= 8;
          this.text(`${t.title} (continuación)`, M, this.y, 9, this.bold, MUTED);
          this.y -= 4;
        }
        header();
      }
      const top = this.y;
      if (r.style === "total") {
        this.page.drawRectangle({ x: M, y: top - h, width: CW, height: h, color: TINT });
        this.rule(top, BRAND, 0.8);
      } else if (r.style === "subtotal") {
        this.rule(top, MUTED, 0.6);
      }
      const base = top - rowPad / 2 - lineH + 2.5;
      t.columns.forEach((c, i) => {
        const raw = r.cells[i];
        let color = r.style === "muted" ? MUTED : INK;
        if (strong && c.kind === "money" && typeof raw === "number" && raw < 0 && /utilidad|pérdida/i.test(String(r.cells[0]))) color = NEG;
        if (c.kind === "text") cells[i].forEach((l, k) => this.text(l, xs[i] + pad, base - k * lineH, size, font, color));
        else this.right(cells[i][0], xs[i] + widths[i] - pad, base, size, font, color);
      });
      this.y = top - h;
      if (r.style !== "total") this.rule(this.y, RULE, 0.4);
    });
    this.y -= 8;
  }
}

export async function renderAccountingPdf(report: AccountingReport): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Reporte contable - ${report.businessName} - ${report.periodLabel}`);
  doc.setAuthor(report.businessName);
  doc.setCreator("NOESIS");
  doc.setProducer("NOESIS");
  doc.setLanguage("es");
  doc.setCreationDate(new Date(report.generatedAt));
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const w = new Writer(doc, regular, bold, `${report.businessName}  ·  Reporte contable  ·  ${report.periodLabel}`);

  // Header
  w.text("REPORTE CONTABLE", M, w.y - 6, 8.5, bold, BRAND);
  w.right("NOESIS", W - M, w.y - 6, 8.5, bold, MUTED);
  w.y -= 14;
  for (const l of w.wrap(report.businessName, bold, 22, CW).slice(0, 2)) {
    w.y -= 24;
    w.text(l, M, w.y, 22, bold);
  }
  if (report.storeNames.length) {
    w.y -= 15;
    w.text(w.fit(`Tiendas: ${report.storeNames.join(", ")}`, regular, 9.5, CW), M, w.y, 9.5, regular, MUTED);
  }
  w.y -= 22;
  const meta: [string, string][] = [
    ["Período", report.periodLabel],
    ["Generado", report.generatedLabel],
  ];
  meta.forEach(([k, v], i) => {
    const x = M + i * 200;
    w.text(k.toUpperCase(), x, w.y, 7.5, bold, MUTED);
    w.text(v, x, w.y - 13, 10);
  });
  w.y -= 22;
  w.para(`Incluye: ${report.included.join(", ")}.`, 8.5);
  w.y -= 16;

  // KPI strip
  const kpis = report.kpis;
  const perRow = Math.min(kpis.length, 3);
  const gap = 10;
  const boxW = (CW - gap * (perRow - 1)) / perRow;
  const boxH = 54;
  kpis.forEach((k, i) => {
    const r = Math.floor(i / perRow);
    const c = i % perRow;
    const x = M + c * (boxW + gap);
    const y = w.y - (r + 1) * boxH - r * gap;
    w.page.drawRectangle({
      x, y, width: boxW, height: boxH,
      borderColor: k.primary ? BRAND : RULE,
      borderWidth: k.primary ? 1 : 0.7,
      color: k.primary ? TINT : undefined,
    });
    w.text(k.label.toUpperCase(), x + 10, y + boxH - 14, 7.5, bold, MUTED);
    const value = formatMoney(k.value);
    let size = 14;
    while (size > 8 && w.width(value, bold, size) > boxW - 20) size -= 0.5;
    w.text(value, x + 10, y + 21, size, bold, k.primary && k.value < 0 ? NEG : INK);
    if (k.hint) w.text(w.fit(k.hint, regular, 7.5, boxW - 20), x + 10, y + 9, 7.5, regular, MUTED);
  });
  const rows = Math.ceil(kpis.length / perRow);
  w.y -= rows * boxH + (rows - 1) * gap + 2;

  for (const s of report.sections) {
    w.heading(s.title);
    if (s.note) {
      w.para(s.note);
      w.y -= 4;
    }
    for (const t of s.tables) w.table(t);
  }

  w.heading("Notas", 70);
  w.y -= 4;
  for (const n of [...report.warnings.map((x) => `Atención: ${x}`), ...report.notes]) {
    w.ensure(14);
    w.text("•", M, w.y - 12.5, 8.5, regular, MUTED);
    w.para(n, 8.5, MUTED, 10);
    w.y -= 3;
  }

  const pages = doc.getPages();
  pages.forEach((p, i) => {
    w.page = p;
    w.rule(40);
    w.text(w.fit(`${report.businessName} · Generado ${report.generatedLabel}`, regular, 7.5, CW - 90), M, 28, 7.5, regular, MUTED);
    w.right(`Página ${i + 1} de ${pages.length}`, W - M, 28, 7.5, regular, MUTED);
  });

  return doc.save();
}
