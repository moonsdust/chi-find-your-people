// "My card", drawn as a card like the people deck's: the front (bridge, name, affiliation, interest,
// topics, link)
// and the back (what to show someone who asks "how do I find you?"). Used by the editor's preview
// and by the full-screen "Show my card".
import { useEffect, useMemo, useState } from "react";
import type { Ref } from "react";
import type { MyCard } from "../../utils/myCard";
import { linkLabel } from "../../utils/myCard";
import { BRIDGE_BOX, BRIDGES, bridgePathFor, type BridgeDesign } from "../saved/bridgeDots";

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** The card's bridge, with the river rippling */
export function BridgeArt({ design }: { design: BridgeDesign }) {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (reducedMotion()) return;
    const start = performance.now();
    const id = window.setInterval(() => setT((performance.now() - start) / 1000), 80);
    return () => window.clearInterval(id);
  }, []);
  const d = useMemo(() => bridgePathFor(design, t), [design, t]);
  return (
    <svg viewBox={`0 0 ${BRIDGE_BOX.w} ${BRIDGE_BOX.h}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
      <path d={d} fill="currentColor" />
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <path d="M6.5 9.5 9.5 6.5M7 4.5l1-1a2.8 2.8 0 0 1 4 4l-1 1M9 11.5l-1 1a2.8 2.8 0 0 1-4-4l1-1" />
    </svg>
  );
}

/** "linkedin.com/in/ana" -> "https://linkedin.com/in/ana", for opening it */
const linkHref = (link: string) => (/^https?:\/\//i.test(link.trim()) ? link.trim() : `https://${linkLabel(link)}`);

export function MyCardView({
  card,
  topics,
  link,
  flipped = false,
  className = "",
  ref,
}: {
  card: MyCard;
  /** Labels of the chosen topics */
  topics: string[];
  /** The link as shown ("linkedin.com/in/ana"), or "" for none */
  link: string;
  /** Show the back */
  flipped?: boolean;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}) {
  const name = card.name.trim();
  const interest = card.interest.trim();
  const affiliation = (card.affiliation ?? "").trim();
  const bridgeName = BRIDGES[card.bridge.type % BRIDGES.length].name;
  return (
    <div ref={ref} className={`pcard is-static look-${card.look}${flipped ? " is-flipped" : ""} ${className}`}>
      <div className="pcard-inner">
        <div className="pface pface-front" inert={flipped}>
          <div className="pcard-art" title={`${bridgeName} style`}>
            <BridgeArt design={card.bridge} />
            <span className="pcard-num">CHI 2027</span>
          </div>
          <p className="pcard-q">Hi, I’m</p>
          <h3 className={`pcard-a${name ? "" : " pcard-placeholder"}`}>{name || "Your name"}</h3>
          {affiliation && <p className="mycard-affiliation">{affiliation}</p>}
          {interest && <p className="pcard-aff pcard-interest">{interest}</p>}
          {topics.length > 0 && (
            <ul className="pcard-topics" aria-label="Topics">
              {topics.map((t) => (
                <li key={t} className="pcard-tone">
                  {t}
                </li>
              ))}
            </ul>
          )}
          <div className="pcard-foot">
            {link && (
              <span className="pcard-link">
                <LinkIcon />
                <span>{link}</span>
              </span>
            )}
          </div>
          {/* not shown: lets the saved image read this card's soft colour */}
          <span className="pcard-tint-probe" hidden />
        </div>

        {/* back: how to find them, in big type, for showing someone */}
        <div className="pface pface-back mycard-back" inert={!flipped}>
          <p className="pcard-q">
            {name || "Your name"}
            {affiliation && `, ${affiliation}`}
          </p>
          {link ? (
            <>
              <p className="mycard-back-k">Find me at</p>
              <a className="mycard-back-link" href={linkHref(card.link)} target="_blank" rel="noreferrer">
                {link}
              </a>
            </>
          ) : (
            <p className="mycard-back-k">Come and say hello at CHI 2027.</p>
          )}
          {interest && <p className="mycard-back-interest">{interest}</p>}
          {topics.length > 0 && (
            <>
              <p className="mycard-back-k">Interested in</p>
              <ul className="pcard-topics" aria-label="Topics">
                {topics.map((t) => (
                  <li key={t} className="pcard-tone">
                    {t}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
