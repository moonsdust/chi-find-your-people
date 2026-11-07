const BASE = 'https://chidigitalexperience.org/data/chi2026';
// const BASE = 'https://chidigitalexperience.org/data/sandbox/latest.json';

interface VersionInfo {
  revision: number; 
  revision_url: string;
}

export async function firstFetch() {
  // This function is only called when the page loads to get the initial data 
  const res = await fetch(`${BASE}/version.json?t=${Date.now()}`, {
    cache: 'no-store'
  });
  // Store retrieved data  
  const { revision, revision_url }: VersionInfo = await res.json();
  // Get the programme to be returned 
  const programme = await fetch(revision_url).then(r => r.json());
  return { revision, programme };
}

export async function fetchProgrammeIfChanged(knownRevision: number) {
  try {
    // The ?t= makes every request a distinct URL, so no cache can answer it.
    const res = await fetch(`${BASE}/version.json?t=${Date.now()}`, {
      cache: 'no-store'
    });
    // Store retrieved data  
    const { revision, revision_url }: VersionInfo = await res.json();

    // console.log(revision);

    // if true, no new changes
    if (revision === knownRevision) return null;

    const programme = await fetch(revision_url).then(r => r.json());
    return { revision, programme };
  } catch (error) {
    // console.log("hi, there's an error"); 
    console.error(error);
    return null; 
  }
}