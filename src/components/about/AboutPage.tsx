import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import type { ProgrammeData } from "../../types/programmeData";
import { QuizFrame } from "../quiz/QuizFrame";
import { DemoImage } from "../ui/DemoImage";
import peopleCardsImage from "../../assets/people-cards.png";
import myCardImage from "../../assets/my-card.png";

export interface AboutPageProps {
  programme: ProgrammeData | null;
  onClose: () => void;
  className?: string;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-base font-semibold text-ink">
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

  // Start at the top and focus the heading for screen readers
  useEffect(() => {
    if (window.matchMedia("(max-width: 767px)").matches) window.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  const conf = programme?.conference;

  return (
    <QuizFrame
      id="about"
      title="About"
      step={1}
      total={0}
      onClose={onClose}
      className={className}
    >
      <div className="max-w-prose space-y-10 text-sm leading-relaxed">
        <div>
          <h3
            ref={headingRef}
            tabIndex={-1}
            className="text-2xl font-semibold leading-tight tracking-tight outline-none"
          >
            About this website & help
          </h3>
          <p className="mt-3">
            CHI Find Your People is a web app for YOU, a CHI Conference attendee, who want to connect with others who have similar research interests as you but are overwhelmed with where to start. 
            <br></br><br></br>
            Our app can recommend people that you could meet based on your research interests and build a schedule to meet people with similar interests as you. You can also find people and sessions to save, keep track of people you have met, and personalize your own card about yours to show off to others. 
          </p>
        </div>

        <Section title="Reading the map">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Each flower is a research topic, such as Accessibility or Health.</li>
            <li>Bigger flowers have more people presenting on that topic.</li>
            <li>Lines between join topics where there are many people that fall under those topics.</li>
            <li>A person can be in more than one topic.</li>
            <li>The flowers are mountain laurel, Pennsylvania's state flower. The rivers are Pittsburgh's three rivers.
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
              Tap a flower to see who's in that topic and what they're
              presenting.
            </li>
            <li>
              Search for a person, topic, room or session using the search bar on the main page.
            </li>
            <li>
              Find people like me: Answer three questions and get up to 30
              people that are ranked based on who best matches you.
            </li>
            <li>
              My people: Tap "Add" on anyone you'd like to meet and they show up as cards you can
              flip through. Open them with “My people” at the top of the map. If you have met that person, click on "Met".
              <DemoImage
                className="mt-3"
                src={peopleCardsImage}
                width={1068}
                height={676}
                alt="A stack of four saved people cards, the front one showing a name, affiliation, topic, session count and a More button, with a progress bar above and a Next button below"
                caption="Saved people are stacked as cards. Tap the next card or swipe to go through them, and tap 'More' to flip a card and see their sessions."
              />
            </li>
            <li>
              Plan my schedule: Answer a few questions and get time slots for sessions around your interests and preferences.
            </li>
            <li>
              Tap "Add" to save a person, session or time slot. “Saved” lists everything
              you've saved, and you can save it as a PDF or as plain text.
            </li>
            <li>
              My card: Make a card about yourself that you can show to others you meet.
              The card is only stored in your local browser and you can also save it as an image on your device. 
              <DemoImage
                className="mt-3"
                src={myCardImage}
                width={1146}
                height={703}
                alt="A card shown full screen with a name, university, research interests and topic tags, above Flip, Edit card and Close buttons"
                caption="Tap 'Show my card' to show your card full screen to someone you meet. Tap the card or 'Flip' to see the back, and 'Edit card' to change it."
              />
            </li>
            <li>List view shows the map as a list.</li>
          </ul>
        </Section>

        <Section title="Where the data comes from">
          <p>
            Sessions, times, rooms and authors come from the{" "}
            <a
              href="https://chidigitalexperience.org"
              target="_blank"
              rel="noreferrer"
              className="text-ink underline underline-offset-2"
            >
              CHI Digital Experience
            </a>{" "}
            programme data. Note that the times are in the conference's local time and the web app checks for updates every minute. 
          </p>
        </Section>

        <Section title="Licence">
          <p>
            Programme data © ACM CHI 2027, licensed under{" "}
            <a
              href="https://creativecommons.org/licenses/by-nc-sa/4.0/"
              target="_blank"
              rel="noreferrer"
              className="text-ink underline underline-offset-2"
            >
              CC BY-NC-SA 4.0
            </a>
            . See the{" "}
            <a
              href="https://chidigitalexperience.org/data/LICENCE"
              target="_blank"
              rel="noreferrer"
              className="text-ink underline underline-offset-2"
            >
              full data licence
            </a>
            .
          </p>
          <p>
            This website is under the <a href = "https://github.com/moonsdust/chi-find-your-people/blob/main/LICENSE" target="_blank"
              rel="noreferrer"
              className="text-ink underline underline-offset-2"
            >MIT license</a>. The website is not for commercial use. 
          </p>
        </Section>

        <Section title="Your saved things">
          <p>
            Your answers, your card, and the people, sessions and time slots you save
            are kept only in your local browser and are not shared anywhere else. 
          </p>
        </Section>

        {conf?.accessibilityFaqUrl && (
          <Section title="Accessibility">
            <p>
              For assistance at the conference, see the{" "}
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
        <Section title="Who to contact about the website">
          If you have any questions or problems with the website, please contact             <a
              href="https://www.linkedin.com/in/emilyzsu/"
              target="_blank"
              rel="noreferrer"
              className="text-ink underline underline-offset-2"
            >Emily Su</a>.  
        </Section>
      </div>
    </QuizFrame>
  );
}
