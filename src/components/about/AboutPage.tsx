// A short "About" page. Opens like the other panels: its own page on phones,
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
            About this app
          </h3>
          <p className="mt-3">An interactive view of the CHI programme.</p>
        </div>

        <Section title="Reading the flowers">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              Each flower is a research topic, such as Accessibility or Health.
            </li>
            <li>
              Each filament is a person presenting a talk on that topic. Bigger
              flowers have more people.
            </li>
            <li>
              Tap a flower to see its people and their talks. Tap a filament’s
              tip to jump to that person.
            </li>
            <li>
              After “Find people like me”, your matches are gold on every flower
              they’re in.
            </li>
            <li>
              A bridge joins two topics that share many presenters, so topics
              with a lot of people in common sit side by side. The biggest topic
              bridges to the centre.
            </li>
            <li>
              “My people” and “My schedule” show the same map with only your
              saved people, or only the presenters in your schedule.
            </li>
            <li>
              Topics are found from the words in each talk’s title and session
              name, so someone can be in more than one.
            </li>
            <li>
              The flowers represents Pennsylvania's state flower, Mountain
              laurel. The three rivers running through Pittsburgh and its
              bridges are shown
            </li>
          </ul>
        </Section>

        <Section title="Features">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              Search topics, people, tracks and talks. Tracks and talks open
              their schedule details.
            </li>
            <li>
              Plan my schedule: answer a few questions to get a list of sessions
              with no time clashes. You can save it as a PDF or copy it.
            </li>
            <li>
              Find people like me: see presenters whose work matches yours, with
              times and rooms.
            </li>
            <li>Night mode, 3D view and pause rotation.</li>
          </ul>
        </Section>

        <Section title="Programme data">
          <p>
            Sessions, talks, rooms and authors come from the{" "}
            <a
              href="https://chidigitalexperience.org"
              target="_blank"
              rel="noreferrer"
              className="text-ink underline underline-offset-2"
            >
              CHI Digital Experience
            </a>{" "}
            programme data. The app checks for updates every minute. Times are
            shown as published, in conference local time.
          </p>
          {(published || programme?.cc_licence) && (
            <p className="text-xs text-mute">
              {published && <>Last published: {published}. </>}
              {programme?.cc_licence && <>Licence: {programme.cc_licence}.</>}
            </p>
          )}
        </Section>

        <Section title="Your answers">
          <p>
            Quiz answers are stored in this browser only and are not sent
            anywhere.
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
