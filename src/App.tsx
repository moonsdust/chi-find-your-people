import { useEffect, useState } from "react";
import { firstFetch, fetchProgrammeIfChanged } from "./api/programme";
import RadialGroups from "./components/radial/RadialGroups";
import { toRadialTracks } from "./types/radialData";
import type { ProgrammeData } from "./types/programmeData";

export default function App() {
  let [programme, setProgramme] = useState<ProgrammeData | null>(null);
  let [loading, setLoading] = useState(true);

  useEffect(() => {
    // Check if the component has been mounted
    let hasBeenMounted = true; 
    let revision = 0; // Revision number of the programme is set to 0 for now
    let timeoutId: number | undefined;

    async function start() {
      try {
        // When the page loads, get the initial programme 
        const initial = await firstFetch();
        if (!hasBeenMounted) return;

        // Set the initial revision number
        revision = initial.revision;
        // Store the programme data 
        setProgramme(initial.programme);

      } catch (error) {
        console.error("Could not load the programme:", error);
        if (!hasBeenMounted) return;
      }
      // Set the loading state to false for now since there's a bit of 
      // delaying loading programme in  
      setLoading(false);

      // Start the timer to eventually check for updates to the 
      // programme 
      if (hasBeenMounted) timeoutId = window.setTimeout(poll, 60_000);
    }

    async function poll() {
      // Function calls the fetching function to check if 
      // programme has been updated after 1 minute

      const update = await fetchProgrammeIfChanged(revision);
      if (!hasBeenMounted) return;

      if (update) {
        // If there's an update, update revision number and 
        // programme data 
        revision = update.revision;
        setProgramme(update.programme);
      }

      // Schedule the next check
      timeoutId = window.setTimeout(poll, 60_000);
    }

    void start();

    return () => {
      hasBeenMounted = false;
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    };
  }, []);

  if (loading) {
    // If data is still loading in, show this text
    return <div className = "rg loading-page"><p>Loading programme…</p></div>;
  }

  // Set tracks with the data (or not) now to be passed into the RadialGroups 
  // component 
  let tracks = programme ? toRadialTracks(programme) : [];

  return (
    <div style={{ height: "100vh" }}>
      <RadialGroups tracks={tracks} />
    </div>
  );
}