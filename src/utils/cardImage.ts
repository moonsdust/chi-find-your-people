// Saves "My card" as a PNG, drawn on a canvas to look like the card on screen. The colours and font
// are read from the card preview itself, so the image always matches what the person sees.
import { BRIDGE_BOX, bridgePathFor } from "../components/saved/bridgeDots";
import type { MyCard } from "./myCard";
import { linkLabel } from "./myCard";

/** Card size in CSS px (as on screen) and how many image pixels per CSS px */
const CARD = { w: 272, h: 440, radius: 22, padX: 18, padTop: 16, padBottom: 18 };
const SCALE = 3;
const ART_H = 130;

/** Split text into lines that fit `max` px wide; the last allowed line ends with "…" if cut */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const tryLine = line ? `${line} ${w}` : w;
    if (ctx.measureText(tryLine).width <= max) line = tryLine;
    else {
      if (line) lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last && ctx.measureText(`${last}…`).width > max) last = last.slice(0, -1);
  kept[maxLines - 1] = `${last.trimEnd()}…`;
  return kept;
}

/**
 * `preview` is the on-screen card (the .pcard element), used for its colours and font.
 * `topics` are the labels of the chosen topics.
 */
export async function cardToPng(preview: HTMLElement, card: MyCard, topics: string[]): Promise<Blob> {
  const face = preview.querySelector<HTMLElement>(".pface") ?? preview;
  const style = getComputedStyle(face);
  const bg = style.backgroundColor;
  const ink = style.color;
  const dot = getComputedStyle(preview.querySelector<HTMLElement>(".pcard-art") ?? face).color;
  const tint = getComputedStyle(preview.querySelector<HTMLElement>(".pcard-tint-probe") ?? face).backgroundColor;
  const font = style.fontFamily;
  try {
    await Promise.all([document.fonts.load(`400 14px ${font}`), document.fonts.load(`600 14px ${font}`)]);
  } catch {
    // a fallback font is used
  }

  const canvas = document.createElement("canvas");
  canvas.width = CARD.w * SCALE;
  canvas.height = CARD.h * SCALE;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(SCALE, SCALE);
  const inner = CARD.w - CARD.padX * 2;
  const text = (s: string, x: number, y: number, size: number, weight: number, alpha = 1) => {
    ctx.font = `${weight} ${size}px ${font}`;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = ink;
    ctx.fillText(s, x, y);
    ctx.globalAlpha = 1;
  };

  // card
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(0, 0, CARD.w, CARD.h, CARD.radius);
  ctx.fill();

  // bridge, fitted into the picture area
  const fit = Math.min(inner / BRIDGE_BOX.w, ART_H / BRIDGE_BOX.h);
  ctx.save();
  ctx.translate(CARD.padX + (inner - BRIDGE_BOX.w * fit) / 2, CARD.padTop + (ART_H - BRIDGE_BOX.h * fit) / 2);
  ctx.scale(fit, fit);
  ctx.fillStyle = dot;
  ctx.fill(new Path2D(bridgePathFor(card.bridge)));
  ctx.restore();

  // "CHI 2027" badge in the picture's corner
  ctx.font = `600 11px ${font}`;
  const badge = "CHI 2027";
  const bw = ctx.measureText(badge).width + 16;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(CARD.padX + inner - bw - 8, CARD.padTop + 8, bw, 19, 10);
  ctx.fill();
  text(badge, CARD.padX + inner - bw, CARD.padTop + 22, 11, 600);

  // words
  let y = CARD.padTop + ART_H + 16;
  text("Hi, I’m", CARD.padX, y + 12, 13, 600, 0.75);
  y += 20;
  ctx.font = `600 22px ${font}`;
  for (const l of wrap(ctx, card.name || "Your name", inner, 2)) {
    text(l, CARD.padX, y + 20, 22, 600);
    y += 27;
  }
  const affiliation = (card.affiliation ?? "").trim();
  if (affiliation) {
    ctx.font = `600 13px ${font}`;
    for (const l of wrap(ctx, affiliation, inner, 2)) {
      text(l, CARD.padX, y + 14, 13, 600, 0.85);
      y += 18;
    }
  }
  if (card.interest) {
    y += 4;
    ctx.font = `400 13px ${font}`;
    for (const l of wrap(ctx, card.interest, inner, 4)) {
      text(l, CARD.padX, y + 13, 13, 400, 0.8);
      y += 18;
    }
  }

  // topics, as pills that wrap onto more rows
  if (topics.length) {
    y += 10;
    ctx.font = `600 12px ${font}`;
    let x = CARD.padX;
    for (const t of topics) {
      const w = Math.min(inner, ctx.measureText(t).width + 20);
      if (x + w > CARD.padX + inner) {
        x = CARD.padX;
        y += 30;
      }
      ctx.fillStyle = tint;
      ctx.beginPath();
      ctx.roundRect(x, y, w, 24, 12);
      ctx.fill();
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w - 10, 24);
      ctx.clip();
      text(t, x + 10, y + 16, 12, 600);
      ctx.restore();
      x += w + 6;
    }
  }

  // link, at the foot of the card
  const link = linkLabel(card.link);
  if (link) {
    ctx.font = `600 13px ${font}`;
    const [l] = wrap(ctx, link, inner, 1);
    text(l, CARD.padX, CARD.h - CARD.padBottom - 4, 13, 600);
  }

  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn’t make the image"))), "image/png"),
  );
}
