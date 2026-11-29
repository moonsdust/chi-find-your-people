// Loads the CHI programme from the Digital Experience feed and checks it for updates.
// Feed docs: https://chidigitalexperience.org/programme-data/
//
// Editions are tried in order and the first published one is used. The CHI 2027 feed goes live
// in April 2027, so until then the app shows CHI 2026. From 1 April it also tries chi2027, and
// once that feed exists the next check (page load or the once-a-minute poll) switches to it.
// If chi2027 is late, it keeps showing CHI 2026.
const FEED = "https://chidigitalexperience.org/data";

/**
 * Which editions to use, preferred first. `from` skips an edition until its feed is due,
 * so the console doesn't log a 404 every minute before then.
 * (`sandbox` is synthetic CHI-2027-scale data for testing.)
 */
const EDITION_LIST: { edition: string; from?: number }[] = [
  { edition: "chi2027", from: Date.UTC(2027, 3, 1) }, // feed "available from April 2027"
  { edition: "chi2026" },
];
const editions = () => EDITION_LIST.filter((e) => !e.from || Date.now() >= e.from).map((e) => e.edition);

/** Which programme is loaded. Revisions only count up within an edition, so both are compared. */
export interface ProgrammeVersion {
  edition: string;
  revision: number;
}

interface VersionInfo {
  revision: number;
  revision_url: string;
}

/** version.json of the first edition that's published, or null if none can be reached. */
async function latestVersion(): Promise<(ProgrammeVersion & { revisionUrl: string }) | null> {
  for (const edition of editions()) {
    try {
      // The ?t= makes each request URL unique so it isn't served from a cache (per the feed docs)
      const res = await fetch(`${FEED}/${edition}/version.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) continue; // not published yet (chi2027 is a 404 until April 2027)
      const { revision, revision_url }: VersionInfo = await res.json();
      return { edition, revision, revisionUrl: revision_url };
    } catch {
      // network error: try the next edition
    }
  }
  return null;
}

async function loadRevision(url: string) {
  // Revision files never change once published, so they may be cached
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Programme download failed (${res.status})`);
  return res.json();
}

/** Called once when the page loads. Throws if no programme can be loaded. */
export async function firstFetch() {
  const latest = await latestVersion();
  if (!latest) throw new Error("No programme feed could be reached");
  const programme = await loadRevision(latest.revisionUrl);
  return { version: { edition: latest.edition, revision: latest.revision }, programme };
}

/**
 * Polled once a minute (the feed's fair use is at most every 30 seconds per file).
 * Returns the new programme if the edition or revision changed, else null.
 * Pass `null` if nothing is loaded yet (e.g. the first load failed), and any programme counts as new.
 */
export async function fetchProgrammeIfChanged(known: ProgrammeVersion | null) {
  try {
    const latest = await latestVersion();
    if (!latest) return null;
    if (known && latest.edition === known.edition && latest.revision === known.revision) return null;
    const programme = await loadRevision(latest.revisionUrl);
    return { version: { edition: latest.edition, revision: latest.revision }, programme };
  } catch (error) {
    console.error(error);
    return null;
  }
}
