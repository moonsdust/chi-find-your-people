const FEED = "https://chidigitalexperience.org/data";

// Editions in order of preference. `from` skips an edition until its feed is due, so the
// console doesn't log a 404 every minute. `sandbox` is synthetic test data at CHI 2027 scale.
const EDITION_LIST: { edition: string; from?: number }[] = [
  { edition: "chi2027", from: Date.UTC(2027, 3, 1) }, // feed available from April 2027
  { edition: "chi2026" },
];
const editions = () => EDITION_LIST.filter((e) => !e.from || Date.now() >= e.from).map((e) => e.edition);

// Revisions only count up within an edition, so both are compared
export interface ProgrammeVersion {
  edition: string;
  revision: number;
}

interface VersionInfo {
  revision: number;
  revision_url: string;
}

// version.json of the first published edition, or null
async function latestVersion(): Promise<(ProgrammeVersion & { revisionUrl: string }) | null> {
  for (const edition of editions()) {
    try {
      // ?t= keeps the request out of caches (per the feed docs)
      const res = await fetch(`${FEED}/${edition}/version.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) continue; // not published yet (chi2027 is a 404 until April 2027)
      const { revision, revision_url }: VersionInfo = await res.json();
      return { edition, revision, revisionUrl: revision_url };
    } catch {
      // On a network error, try the next edition
    }
  }
  return null;
}

async function loadRevision(url: string) {
  // Revision files never change, so they may be cached
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Programme download failed (${res.status})`);
  return res.json();
}

// Throws if no programme can be loaded
export async function firstFetch() {
  const latest = await latestVersion();
  if (!latest) throw new Error("No programme feed could be reached");
  const programme = await loadRevision(latest.revisionUrl);
  return { version: { edition: latest.edition, revision: latest.revision }, programme };
}

// Polled once a minute (fair use allows every 30 seconds per file). Returns the new programme
// if the edition or revision changed, else null. With `null`, any programme counts as new.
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
