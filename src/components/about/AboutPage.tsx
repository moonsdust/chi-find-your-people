// A short "About this map" page. Opens like the other panels: its own page on phones,
// the right half of the screen on desktop.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import type { ProgrammeData } from "../../types/programmeData";
import { QuizFrame } from "../quiz/QuizFrame";

export interface AboutPageProps {
  programme: ProgrammeData | null;
  onClose: () => void;
  className?: string;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="border-b border-ink pb-1 text-base font-semibold text-ink">
        {title}
      </h3>
      {children}
    </section>
  );
}

export default function AboutPage({
  programme,
  onClose,
  className = "",
}: AboutPageProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Start at the top and put screen-reader focus on the page heading
  useEffect(() => {
    if (window.matchMedia("(max-width: 767px)").matches) window.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  const conf = programme?.conference;
  const published = programme?.publicationInfo?.publicationDate;

  return (
    <QuizFrame
      id="about"
      title="About"
      step={1}
      total={0}
      onClose={onClose}
      className={className}
    >
      <div className="max-w-prose space-y-8 text-sm leading-relaxed">
        <div>
          <h3
            ref={headingRef}
            tabIndex={-1}
            className="text-2xl font-semibold leading-tight tracking-tight outline-none"
          >
            About this map
          </h3>
          <p className="mt-3">
            This is the CHI programme drawn as a map. Use it to find people whose
            work is like yours, and to plan which talks to go to.
          </p>
        </div>

        <Section title="Reading the map">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Each flower is a research topic, such as Accessibility or Health.</li>
            <li>
              Each thin line in a flower is one person giving a talk on that
              topic. More people make a bigger flower.
            </li>
            <li>
              Lines between flowers are Pittsburgh’s bridges. They join topics that
              share a lot of speakers.
            </li>
            <li>A person can be in more than one topic.</li>
            <li>After “Find people like me”, the people who match you are gold.</li>
            <li>
              The flowers are mountain laurel, Pennsylvania’s state flower. The
              rivers are Pittsburgh’s three rivers.
            </li>
          </ul>
        </Section>

        <Section title="What you can do">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              On a computer, drag to turn the map and scroll to zoom. On a phone, drag to
              move it, pinch to zoom and twist with two fingers to turn it.
            </li>
            <li>
              Tap a flower to see who’s in that topic and what they’re
              presenting.
            </li>
            <li>
              Search for a person, topic, room or talk. Press Enter to see all
              results.
            </li>
            <li>
              Find people like me: answer three questions and get up to 30
              people, best match first.
            </li>
            <li>
              Plan my schedule: answer a few questions and get sessions that
              don’t overlap.
            </li>
            <li>
              Tap Add to save a person, talk or session. “My people” shows your
              saved people as cards. “My schedule &amp; people” lists everything
              you’ve saved, and can save it as a PDF.
            </li>
            <li>
              My card: make a card about yourself, with your name, what you’re
              interested in, up to three topics and a link. Pick a colour and shuffle
              the bridge. It saves in this browser, so it’s there next time. Show it
              full screen (tap to flip it over), or save it as an image.
            </li>
            <li>List view shows the map as a plain list.</li>
          </ul>
        </Section>

        <Section title="Where the data comes from">
          <p>
            Talks, times, rooms and authors come from the{" "}
            <a
              href="https://chidigitalexperience.org"
              target="_blank"
              rel="noreferrer"
              className="text-ink underline underline-offset-2"
            >
              CHI Digital Experience
            </a>{" "}
            programme data. The map checks for changes every minute. Times are
            the conference’s local time.
          </p>
          {(published || programme?.cc_licence) && (
            <p className="text-xs text-mute">
              {published && <>Last published: {published}. </>}
              {programme?.cc_licence && <>Licence: {programme.cc_licence}.</>}
            </p>
          )}
        </Section>

        <Section title="Your saved things">
          <p>
            Your answers, your card, and the people, talks and sessions you save
            are kept in this browser only. They aren’t sent anywhere.
          </p>
        </Section>

        {conf?.accessibilityFaqUrl && (
          <Section title="Accessibility">
            <p>
              For help at the conference itself, see the{" "}
              <a
                href={conf.accessibilityFaqUrl}
                target="_blank"
                rel="noreferrer"
                className="text-ink underline underline-offset-2"
              >
                {conf.shortName || "conference"} accessibility FAQ
              </a>
              .
            </p>
          </Section>
        )}

        {conf?.url && (
          <p className="text-xs text-mute">
            Official conference site:{" "}
            <a
              href={conf.url}
              target="_blank"
              rel="noreferrer"
              className="text-ink underline underline-offset-2"
            >
              {conf.url.replace(/^https?:\/\//, "").replace(/\/$/, "")}
            </a>
          </p>
        )}
      </div>
    </QuizFrame>
  );
}
