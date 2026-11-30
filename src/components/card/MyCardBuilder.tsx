// "My card" builder: make a card about yourself to show people at the conference. Pick a colour,
// shuffle the bridge, write your name and what you're interested in, choose up to three topics and
// add a link. Shown on the map screen when "My card" is picked in the map switcher.
// The preview updates as you type and the card saves in this browser as you go. "Show my card" shows it
// full screen to play with and show people (CardShowcase.tsx); "Save as image" saves it as a PNG (on
// phones, the share sheet, so it can go to Photos). Everything is kept in this browser.
import { useEffect, useMemo, useRef, useState } from "react";
import type { ProgrammeData } from "../../types/programmeData";
import { cardToPng } from "../../utils/cardImage";
import {
  CARD_AFFILIATION_MAX,
  CARD_INTEREST_MAX,
  CARD_LOOKS,
  CARD_NAME_MAX,
  isLinkOk,
  linkLabel,
  loadCard,
  MAX_CARD_TOPICS,
  saveCard,
  type MyCard,
} from "../../utils/myCard";
import { saveFile } from "../../utils/share";
import { getTopicIndex } from "../../utils/topics";
import { BRIDGES, randomBridge } from "../saved/bridgeDots";
import { CardShowcase } from "./CardShowcase";
import { MyCardView } from "./MyCardView";
import { btnPrimary, btnSecondary, chip, chipOff, chipOn, focusRing } from "../ui/styles";

/** The swatch for each colour choice (the same colours as .pcard.look-* in index.css) */
const SWATCHES = [
  "var(--color-paper-dim)",
  "var(--color-paper)",
  "color-mix(in srgb, var(--color-accent) 22%, var(--color-paper))",
  "var(--color-ink)",
  "var(--color-sky-bottom)",
];

function ShuffleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 4.5h2.5c3 0 4 7 7 7H14M2 11.5h2.5c1.2 0 2-1 2.7-2.3M14 4.5h-2.5c-1.2 0-2 1-2.7 2.3M12 2.5l2 2-2 2M12 9.5l2 2-2 2" />
    </svg>
  );
}

export interface MyCardBuilderProps {
  programme: ProgrammeData | null;
  className?: string;
}

export default function MyCardBuilder({ programme, className = "" }: MyCardBuilderProps) {
  const [card, setCard] = useState<MyCard>(loadCard);
  const [status, setStatus] = useState("");
  const [making, setMaking] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);

  // kept as you go, so the card is still there next time
  useEffect(() => saveCard(card), [card]);
  const update = (change: Partial<MyCard>) => setCard((c) => ({ ...c, ...change }));

  const topics = useMemo(() => (programme ? getTopicIndex(programme).available : []), [programme]);
  const labelOf = new Map(topics.map((t) => [t.id, t.label]));
  const chosen = card.topicIds.filter((id) => labelOf.has(id));
  const chosenLabels = chosen.map((id) => labelOf.get(id)!);
  const full = chosen.length >= MAX_CARD_TOPICS;
  const toggleTopic = (id: string) =>
    update({ topicIds: chosen.includes(id) ? chosen.filter((x) => x !== id) : full ? chosen : [...chosen, id] });

  const linkOk = isLinkOk(card.link);
  const link = linkOk ? linkLabel(card.link) : "";
  const bridgeName = BRIDGES[card.bridge.type % BRIDGES.length].name;

  const onSave = async () => {
    if (!previewRef.current) return;
    setMaking(true);
    setStatus("Making your image…");
    try {
      const blob = await cardToPng(previewRef.current, card, chosenLabels);
      const how = await saveFile(blob, "my-chi-card.png", "My CHI card");
      setStatus(how === "downloaded" ? "Image saved." : how === "shared" ? "Done! Choose “Save Image” to keep it." : "");
    } catch {
      setStatus("Couldn’t make the image. Please try again.");
    } finally {
      setMaking(false);
    }
  };

  const [showing, setShowing] = useState(false);
  const footer = (
    <div className="flex gap-2">
      <button type="button" onClick={() => setShowing(true)} disabled={!card.name.trim()} className={`${btnSecondary} flex-1 px-2`}>
        Show my card
      </button>
      <button type="button" onClick={onSave} disabled={making || !card.name.trim()} className={`${btnPrimary} flex-1 px-2`}>
        Save as image
      </button>
    </div>
  );

  const label = "block text-sm font-semibold text-fg";
  const field = `mt-2 w-full rounded-control border border-ink bg-paper px-3 text-base placeholder:text-ink/50 ${focusRing}`;

  return (
    <section className={`mycard-builder ${className}`} aria-labelledby="mycard-builder-title">
      <h2 id="mycard-builder-title" className="mycard-builder-title text-xl font-semibold tracking-tight text-fg">
        Make your card
      </h2>
      <p className="mycard-builder-intro text-sm text-mute">
        Show this digital card to others so they can get a glimpse into who you are. Scroll down to customize your card.
      </p>
      {showing && (
        <CardShowcase
          card={card}
          topics={chosenLabels}
          link={link}
          fromEl={previewRef.current}
          onClose={() => setShowing(false)}
          onEdit={() => setShowing(false)}
        />
      )}

      {/* side by side when the panel is wide enough (container query), otherwise the card on top */}
      <div className="@container mt-6">
      <div className="grid gap-8 @xl:grid-cols-[auto_minmax(0,1fr)] @xl:items-start">
        {/* the card as it will look; read out as text too */}
        <figure className="mycard-preview" aria-label="Preview of your card">
          <MyCardView ref={previewRef} card={card} topics={chosenLabels} link={link} />
        </figure>

        <div className="space-y-7">
          <div>
            <label htmlFor="card-name" className={label}>
              Your name
            </label>
            <input
              id="card-name"
              type="text"
              autoComplete="name"
              maxLength={CARD_NAME_MAX}
              value={card.name}
              onChange={(e) => update({ name: e.target.value })}
              className={`${field} min-h-12`}
            />
          </div>

          <div>
            <label htmlFor="card-affiliation" className={label}>
              Where you work or study <span className="font-normal text-mute">(optional)</span>
            </label>
            <input
              id="card-affiliation"
              type="text"
              autoComplete="organization"
              placeholder="e.g. Carnegie Mellon University"
              maxLength={CARD_AFFILIATION_MAX}
              value={card.affiliation ?? ""}
              onChange={(e) => update({ affiliation: e.target.value })}
              className={`${field} min-h-12`}
            />
          </div>

          <div>
            <label htmlFor="card-interest" className={label}>
              What you’re interested in
            </label>
            <p id="card-interest-help" className="mt-1 text-xs text-mute">
              A short line in your own words, e.g. “Designing maps for blind travellers”.
            </p>
            <textarea
              id="card-interest"
              rows={3}
              maxLength={CARD_INTEREST_MAX}
              aria-describedby="card-interest-help card-interest-count"
              value={card.interest}
              onChange={(e) => update({ interest: e.target.value })}
              className={`${field} py-2 leading-snug`}
            />
            <p id="card-interest-count" className="mt-1 text-right text-xs text-mute">
              {card.interest.length} of {CARD_INTEREST_MAX}
            </p>
          </div>

          <fieldset>
            <legend className={label}>Topics</legend>
            <p className="mt-1 text-xs text-mute" aria-live="polite">
              Pick up to {MAX_CARD_TOPICS}. {chosen.length > 0 && `${chosen.length} picked.`}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {topics.map((t) => {
                const on = chosen.includes(t.id);
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={on}
                    disabled={!on && full}
                    onClick={() => toggleTopic(t.id)}
                    className={`${chip} ${on ? chipOn : chipOff} disabled:cursor-not-allowed disabled:opacity-40`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <fieldset>
            <legend className={label}>Colour</legend>
            <div className="mt-3 flex flex-wrap gap-3">
              {CARD_LOOKS.map((name, i) => (
                <label key={name} className="mycard-swatch">
                  <input
                    type="radio"
                    name="card-colour"
                    className="sr-only"
                    checked={card.look === i}
                    onChange={() => update({ look: i })}
                  />
                  <span className="mycard-swatch-dot" style={{ background: SWATCHES[i] }} aria-hidden="true" />
                  <span className="text-sm">{name}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div>
            <p className={label}>Bridge</p>
            <p className="mt-1 text-xs text-mute" aria-live="polite">
              A {bridgeName} style. Shuffle for a different one.
            </p>
            <button type="button" onClick={() => update({ bridge: randomBridge() })} className={`${btnSecondary} mt-3 min-h-11 text-sm`}>
              <ShuffleIcon /> Randomize bridge
            </button>
          </div>

          <div>
            <label htmlFor="card-link" className={label}>
              Link <span className="font-normal text-mute">(optional)</span>
            </label>
            <p id="card-link-help" className="mt-1 text-xs text-mute">
              Where people can find you: your website, LinkedIn and so on.
            </p>
            <input
              id="card-link"
              type="url"
              inputMode="url"
              autoComplete="url"
              placeholder="linkedin.com/in/yourname"
              aria-describedby="card-link-help card-link-error"
              aria-invalid={!linkOk}
              value={card.link}
              onChange={(e) => update({ link: e.target.value })}
              className={`${field} min-h-12`}
            />
            {!linkOk && (
              <p id="card-link-error" className="mt-1 text-xs font-semibold text-fg">
                That doesn’t look like a web address. Try something like “yoursite.com”.
              </p>
            )}
          </div>

          {!card.name.trim() && <p className="text-xs text-mute">Add your name to show your card or save it as an image.</p>}
        </div>
      </div>
      </div>
      {/* stays at the bottom of the builder while scrolling */}
      <div className="mycard-builder-actions">
        {footer}
        <p className="mt-2 min-h-5 text-center text-sm text-mute" aria-live="polite">
          {status}
        </p>
      </div>
    </section>
  );
}
