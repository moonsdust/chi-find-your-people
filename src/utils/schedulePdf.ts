// Saves the personal schedule, or the list of saved people, as an A4 PDF in the app's colours
// and font.
//
// Each page is drawn on a canvas (so names and titles in any script render in the app's font),
// then the pages are wrapped in a minimal PDF written here (no PDF library).
// Pages break between sessions, never through the middle of one (unless a single session is
// taller than a whole page). The text isn't selectable; "Copy text" covers that.
import { cssVar, resolveColor } from "./cssVars";
import type { SavedPerson } from "./savedPeople";
import type { PlannedDay } from "./schedule";

/* ---------- page and drawing sizes (canvas px; the layout is 1080px wide) ---------- */
const W = 1080;
const PAD = 64;
const CARD_PAD = 32;
/** A4 in PDF points */
const A4 = { w: 595.28, h: 841.89 };
/** One page's height in layout px, at the same width-to-height ratio as A4 */
const PAGE_H = Math.round((W * A4.h) / A4.w);
/** Pixel density of the page images: 1.25 x 1080px across A4 is about 165 dpi */
const RENDER_SCALE = 1.25;
const JPEG_QUALITY = 0.82;
/** Talks listed under each session */
const TALKS_PER_SESSION = 5;
/** Space kept for the page number at the bottom of every page */
const FOOTER = 48;

/** Colours and font come from the CSS theme (index.css), read when the PDF is made. */
function theme() {
  return {
    bgTop: cssVar("--color-paper-dim"),
    bgBottom: cssVar("--color-sky-bottom"),
    card: cssVar("--color-paper"),
    ink: cssVar("--color-ink"),
    fg: cssVar("--color-fg"),
    mute: cssVar("--color-mute"),
    accent: cssVar("--color-accent"),
    font: cssVar("--font-sans", undefined, "sans-serif"),
  };
}
type Theme = ReturnType<typeof theme>;

/** Split text into lines that fit `max` pixels wide. */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width <= max) {
      line = test;
      continue;
    }
    if (line) lines.push(line);
    // a single word wider than the line: break it up
    let w = word;
    while (ctx.measureText(w).width > max) {
      let n = w.length;
      while (n > 1 && ctx.measureText(w.slice(0, n)).width > max) n--;
      lines.push(w.slice(0, n));
      w = w.slice(n);
    }
    line = w;
  }
  if (line) lines.push(line);
  return lines;
}


/** Writes a line of text (wrapped) at the current position and moves down. */
type TextFn = (s: string, x: number, size: number, weight: number, color: string, max: number, lh?: number) => void;

/** What a document's content gets to lay itself out with (see layout()). */
interface Writer {
  text: TextFn;
  /** Move down by px */
  gap: (px: number) => void;
  /** A section heading (e.g. the day); a page may start here, and it stays with the card after it */
  heading: (label: string) => void;
  /** A card: white box with the yellow bar, sized to what `body` writes. Pages break between cards. */
  card: (body: (c: CardWriter) => void) => void;
}
interface CardWriter {
  text: TextFn;
  gap: (px: number) => void;
  /** Left edge and width for text inside the card */
  x: number;
  max: number;
  /** One talk: a square in its type's colour, "Title (Type)", and optionally where and when */
  talk: (t: { title: string; typeName: string; color: string }, where?: string) => void;
}

/**
 * Lays the document out as one long column; draws only when `draw` is true. Returns the total
 * height and the places a page may break (before headings, and between cards).
 */
function layout(ctx: CanvasRenderingContext2D, C: Theme, title: string, subtitle: string, content: (w: Writer) => void, draw: boolean) {
  let y = PAD;
  const breaks: number[] = [];
  const inner = W - PAD * 2;
  const text: TextFn = (s, x, size, weight, color, max, lh = 1.35) => {
    ctx.font = `${weight} ${size}px ${C.font}`;
    for (const l of wrap(ctx, s, max)) {
      if (draw) {
        ctx.fillStyle = color;
        ctx.fillText(l, x, y + size);
      }
      y += size * lh;
    }
  };
  const gap = (px: number) => {
    y += px;
  };

  // header
  text(title, PAD, 60, 600, C.fg, inner, 1.2);
  y += 8;
  text(subtitle, PAD, 26, 400, C.mute, inner);
  y += 28;

  let afterHeading = false;
  const heading = (label: string) => {
    breaks.push(y - 12);
    text(label, PAD, 34, 600, C.ink, inner);
    if (draw) {
      ctx.fillStyle = C.ink;
      ctx.fillRect(PAD, y + 4, inner, 2);
    }
    y += 28;
    afterHeading = true;
  };

  const card = (body: (c: CardWriter) => void) => {
    const top = y;
    if (!afterHeading) breaks.push(top - 12); // the first card after a heading stays with it
    afterHeading = false;
    const x = PAD + CARD_PAD + 8; // room for the yellow bar
    const max = inner - CARD_PAD * 2 - 8;
    const talk: CardWriter["talk"] = (t, where) => {
      const start = y;
      text(`${t.title} (${t.typeName})`, x + 28, 24, 400, C.fg, max - 28);
      if (where) text(where, x + 28, 20, 400, C.mute, max - 28);
      if (draw) {
        ctx.fillStyle = resolveColor(t.color); // may be a var(--color-type-n)
        ctx.fillRect(x, start + 10, 14, 14);
      }
      y += 6;
    };
    // measure the card first, then paint its background, then its text
    const run = (paint: boolean) => {
      const was = draw;
      draw = paint;
      y = top + CARD_PAD;
      body({ text, gap, x, max, talk });
      y += CARD_PAD - 6;
      draw = was;
      return y - top;
    };
    const h = run(false);
    if (draw) {
      ctx.fillStyle = C.card;
      ctx.fillRect(PAD, top, inner, h);
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 2;
      ctx.strokeRect(PAD + 1, top + 1, inner - 2, h - 2);
      ctx.fillStyle = C.accent;
      ctx.fillRect(PAD, top, 10, h);
      run(true);
    }
    y = top + h + 24;
  };

  content({ text, gap, heading, card });

  breaks.push(y - 12);
  text("Made with the CHI schedule planner", PAD, 22, 400, C.mute, inner);
  return { height: y + PAD - 22, breaks };
}

/** The saved schedule: a heading per day, a card per session. */
const scheduleContent =
  (C: Theme, days: PlannedDay[]) =>
  ({ heading, card, gap }: Writer) => {
    for (const day of days) {
      heading(day.label);
      for (const s of day.sessions) {
        card(({ text, gap, x, max, talk }) => {
          text(`${s.timeLabel}, ${s.room}${s.floor ? ` (${s.floor})` : ""}`, x, 26, 600, C.ink, max);
          gap(6);
          text(s.name, x, 34, 600, C.fg, max, 1.3);
          if (s.reasons.length) {
            gap(6);
            text(s.reasons.join(", "), x, 22, 400, C.mute, max);
          }
          const talks = s.matches.slice(0, TALKS_PER_SESSION);
          if (talks.length) gap(12);
          for (const t of talks) talk(t);
          const more = s.matches.length - talks.length + s.others.length;
          if (more > 0) text(`+ ${more} more talk${more === 1 ? "" : "s"} in this session`, x + 28, 22, 400, C.mute, max - 28);
        });
      }
      gap(24);
    }
  };

/** The saved people: a card per person, with what you have in common and every talk they give. */
const peopleContent =
  (C: Theme, people: SavedPerson[]) =>
  ({ card }: Writer) => {
    for (const p of people) {
      card(({ text, gap, x, max, talk }) => {
        text(p.name, x, 34, 600, C.fg, max, 1.3);
        if (p.affiliation) text(p.affiliation, x, 22, 400, C.mute, max);
        if (p.reasons.length) {
          gap(6);
          text(`In common: ${p.reasons.slice(0, 4).join(", ")}`, x, 22, 400, C.ink, max);
        }
        if (p.talks.length) gap(12);
        for (const t of p.talks) talk(t, [t.when, t.room, t.session].filter(Boolean).join(", ") || undefined);
      });
    }
  };

/** Where each page starts and ends in the long column, breaking at the latest safe place that fits. */
function paginate(height: number, breaks: number[]) {
  const pages: { start: number; end: number; offset: number }[] = [];
  let start = 0;
  while (start < height) {
    const offset = pages.length === 0 ? 0 : PAD; // later pages get a top margin (the first has the layout's own)
    const room = PAGE_H - offset - FOOTER;
    let end = start + room;
    if (end < height) {
      // latest break that fits, as long as it doesn't leave the page mostly empty
      const fit = breaks.filter((b) => b > start + room * 0.3 && b <= start + room);
      if (fit.length) end = fit[fit.length - 1];
    } else {
      end = height;
    }
    pages.push({ start, end, offset });
    start = end;
  }
  return pages;
}

const canvasToJpeg = (canvas: HTMLCanvasElement) =>
  new Promise<Uint8Array>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? b.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject) : reject(new Error("Could not draw a page"))),
      "image/jpeg",
      JPEG_QUALITY,
    ),
  );

/** "My CHI schedule" -> <FEFF...> (UTF-16 hex), so any title is valid PDF text */
function pdfText(s: string) {
  let hex = "FEFF";
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, "0");
  return `<${hex}>`;
}

/** A minimal PDF: one full-page JPEG per page. */
function buildPdf(pages: { jpeg: Uint8Array; w: number; h: number }[], title: string): Blob {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (p: Uint8Array | string) => {
    const bytes = typeof p === "string" ? enc.encode(p) : p;
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (n: number, body: () => void) => {
    offsets[n] = length;
    push(`${n} 0 obj\n`);
    body();
    push("\nendobj\n");
  };

  // object numbers: 1 catalog, 2 page tree, 3 info, then 3 per page (page, image, drawing)
  const pageObj = (i: number) => 4 + i * 3;
  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  object(1, () => push("<< /Type /Catalog /Pages 2 0 R >>"));
  object(2, () => push(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${pageObj(i)} 0 R`).join(" ")}] >>`));
  object(3, () => push(`<< /Title ${pdfText(title)} /Creator (CHI schedule planner) >>`));
  pages.forEach((p, i) => {
    const n = pageObj(i);
    object(n, () =>
      push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.w} ${A4.h}] /Resources << /XObject << /Im${i} ${n + 1} 0 R >> >> /Contents ${n + 2} 0 R >>`),
    );
    object(n + 1, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
      push(p.jpeg);
      push("\nendstream");
    });
    const draw = `q ${A4.w} 0 0 ${A4.h} 0 0 cm /Im${i} Do Q`;
    object(n + 2, () => push(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
  });

  const count = 4 + pages.length * 3;
  const xref = length;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let n = 1; n < count; n++) push(`${String(offsets[n]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts as BlobPart[], { type: "application/pdf" });
}


/** Draws the pages and wraps them in a PDF. */
async function renderPdf(title: string, subtitle: string, content: (w: Writer) => void): Promise<Blob> {
  const C = theme();
  // make sure the web font is ready, or the canvas falls back to a system font
  try {
    await Promise.all([document.fonts.load(`400 24px ${C.font}`), document.fonts.load(`600 24px ${C.font}`)]);
  } catch {
    // fine, a fallback font is used
  }

  const measure = document.createElement("canvas").getContext("2d")!;
  const { height, breaks } = layout(measure, C, title, subtitle, content, false);
  const plan = paginate(height, breaks);

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(W * RENDER_SCALE);
  canvas.height = Math.round(PAGE_H * RENDER_SCALE);
  const ctx = canvas.getContext("2d")!;
  const pages: { jpeg: Uint8Array; w: number; h: number }[] = [];

  for (const [i, p] of plan.entries()) {
    ctx.setTransform(RENDER_SCALE, 0, 0, RENDER_SCALE, 0, 0);
    const g = ctx.createLinearGradient(0, 0, 0, PAGE_H);
    g.addColorStop(0, C.bgTop);
    g.addColorStop(1, C.bgBottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, PAGE_H);

    // this page's slice of the long column, clipped so the next card doesn't peek in
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, p.offset, W, p.end - p.start);
    ctx.clip();
    ctx.translate(0, p.offset - p.start);
    layout(ctx, C, title, subtitle, content, true);
    ctx.restore();

    if (plan.length > 1) {
      ctx.font = `400 20px ${C.font}`;
      ctx.fillStyle = C.mute;
      ctx.textAlign = "right";
      ctx.fillText(`Page ${i + 1} of ${plan.length}`, W - PAD, PAGE_H - 24);
      ctx.textAlign = "left";
    }
    pages.push({ jpeg: await canvasToJpeg(canvas), w: canvas.width, h: canvas.height });
  }
  return buildPdf(pages, title);
}

export const renderSchedulePdf = (title: string, subtitle: string, days: PlannedDay[]) =>
  renderPdf(title, subtitle, scheduleContent(theme(), days));

export const renderPeoplePdf = (title: string, subtitle: string, people: SavedPerson[]) =>
  renderPdf(title, subtitle, peopleContent(theme(), people));
