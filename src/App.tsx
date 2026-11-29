import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { firstFetch, fetchProgrammeIfChanged, type ProgrammeVersion } from "./api/programme";
import FlowerMap, { type FlowerMapControls } from "./components/flowers/FlowerMap";
import Sidebar, { type SearchFilter } from "./components/sidebar/sidebar";
import ScheduleQuiz from "./components/quiz/ScheduleQuiz";
import PeopleQuiz from "./components/quiz/PeopleQuiz";
import AboutPage from "./components/about/AboutPage";
import SearchResults from "./components/search/SearchResults";
import TopicPanel from "./components/topics/TopicPanel";
import MySchedule, { type SavedTab } from "./components/saved/MySchedule";
import { savedCount, useSavedSchedule } from "./utils/savedSchedule";
import { useSavedPeople } from "./utils/savedPeople";
import { Toaster } from "sonner";
import { buildTracks } from "./types/tracks";
import { getTopicMap } from "./utils/topicPeople";
import { myPeopleMap, myScheduleMap, type MapView } from "./utils/myMaps";
import { loadJSON, saveJSON } from "./utils/share";
import type { ID, ProgrammeData } from "./types/programmeData";

const NO_FILTER: SearchFilter = { contentId: null, contentTypeId: null };

/** A closing panel is removed when its fade-out (.panel-leave in index.css) ends. This is only a
    fallback in case that never fires (e.g. transitions switched off), so it's longer than the fade. */
const PANEL_EXIT_FALLBACK_MS = 300;

/** Which map was showing (everyone, your people, your schedule), so it opens that way next time */
const MAP_VIEW_KEY = "chi-map-view-mode";

/** Your matches from "Find people like me" (gold on the map), kept so they're still there next visit */
const MATCHES_KEY = "chi-people-matches-v1";


export default function App() {
  let [programme, setProgramme] = useState<ProgrammeData | null>(null);
  let [loading, setLoading] = useState(true);

  // Topic panel state: which flower (topic) is open and which person (tip) is picked on it
  let [focusIndex, setFocusIndex] = useState(-1);
  let [selectedPersonId, setSelectedPersonId] = useState<ID | null>(null);
  // Track details (from search): which track, which room is picked, and any search filter
  let [openTrackIndex, setOpenTrackIndex] = useState(-1);
  let [selectedRoomId, setSelectedRoomId] = useState<number | null>(null);
  let [searchFilter, setSearchFilter] = useState<SearchFilter>(NO_FILTER);
  let controlsRef = useRef<FlowerMapControls>(null);
  // Which panel is open, if any (a topic's people show when a flower is open and none of these is)
  let [panel, setPanel] = useState<"schedule" | "saved" | "people" | "about" | "search" | "track" | null>(null);
  // Your matches from "Find people like me", drawn in gold on the flowers
  let [matchedIds, setMatchedIds] = useState<ReadonlySet<ID>>(() => new Set(loadJSON<ID[]>(MATCHES_KEY) ?? []));
  let handleMatches = useCallback((ids: ID[]) => {
    setMatchedIds((old) => (old.size === ids.length && ids.every((id) => old.has(id)) ? old : new Set(ids)));
    saveJSON(MATCHES_KEY, ids);
  }, []);
  // What was searched for (Enter in the map's search box), shown on the "search" panel
  let [searchQuery, setSearchQuery] = useState("");
  let openSearch = useCallback((query: string) => {
    setSearchQuery(query);
    setPanel("search");
  }, []);
  // Tracks aren't drawn on the map; search opens their details panel (closing any open flower)
  let openTrack = useCallback((trackIndex: number, filter: SearchFilter = NO_FILTER, roomId: number | null = null) => {
    controlsRef.current?.showAll();
    setOpenTrackIndex(trackIndex);
    setSelectedRoomId(roomId);
    setSearchFilter(filter);
    setPanel("track");
  }, []);
  let saved = useSavedSchedule();
  let savedPeople = useSavedPeople();
  // Which tab "My schedule" opens on: Sessions from the map, People from "Find people like me"
  let [savedTab, setSavedTab] = useState<SavedTab>("sessions");

  // Memoised so the three.js scene is only rebuilt when the programme actually changes
  let tracks = useMemo(() => (programme ? buildTracks(programme) : []), [programme]);
  let topicMap = useMemo(() => (programme ? getTopicMap(programme) : { topics: [], topicsOf: new Map<ID, number[]>() }), [programme]);
  // The map on screen: everyone, or one of your own (only your saved people / your schedule's presenters)
  let [mapView, setMapView] = useState<MapView>(() => {
    const v = loadJSON<MapView>(MAP_VIEW_KEY);
    return v === "people" || v === "schedule" ? v : "all";
  });
  let changeMapView = useCallback((v: MapView) => {
    setMapView(v);
    saveJSON(MAP_VIEW_KEY, v);
    setPanel((p) => (p === "track" || p === "search" ? p : null));
  }, []);
  let viewMap = useMemo(
    () =>
      mapView === "people"
        ? myPeopleMap(topicMap, savedPeople)
        : mapView === "schedule" && programme
          ? myScheduleMap(topicMap, programme, saved)
          : topicMap,
    [mapView, topicMap, savedPeople, saved, programme],
  );

  // Kept stable (useCallback) because FlowerMap rebuilds the scene when these change
  let handleFocusChange = useCallback((index: number) => {
    setFocusIndex(index);
    setSelectedPersonId(null);
    if (index >= 0) setPanel(null); // clicking a flower swaps any open panel for that topic's people
  }, []);

  // (hooks must stay above the loading return below)
  let focusedTopic = focusIndex >= 0 ? viewMap.topics[focusIndex] : undefined;
  let openTrackData = panel === "track" ? tracks[openTrackIndex] : undefined;

  // Which panel should be showing: a questionnaire/About/track, else the clicked topic's people
  let panelKey: string | null =
    panel === "track" ? (openTrackData ? `track-${openTrackData.id}` : null) : (panel ?? (focusedTopic ? `topic-${focusedTopic.id}` : null));

  // Panels fade out before they're removed, so remember what was showing and keep it
  // on screen until its fade has finished.
  let [visiblePanelKey, setVisiblePanelKey] = useState<string | null>(panelKey);
  let [lastTopicIndex, setLastTopicIndex] = useState(focusIndex);
  let [lastTrack, setLastTrack] = useState(openTrackData);
  if (panelKey !== null && panelKey !== visiblePanelKey) setVisiblePanelKey(panelKey);
  if (focusIndex >= 0 && focusIndex !== lastTopicIndex) setLastTopicIndex(focusIndex);
  if (openTrackData && openTrackData !== lastTrack) setLastTrack(openTrackData);
  let panelClosing = panelKey === null && visiblePanelKey !== null;

  // If the panel that's fading out is opened again before it's gone, it fades back in from
  // where it got to (.panel-return) instead of restarting its entrance, which would flicker.
  let [leavingKey, setLeavingKey] = useState<string | null>(null);
  if (panelClosing && leavingKey !== visiblePanelKey) setLeavingKey(visiblePanelKey);
  if (!panelClosing && leavingKey !== null && panelKey !== leavingKey) setLeavingKey(null);
  let panelReturning = !panelClosing && panelKey !== null && panelKey === leavingKey;

  let finishClosing = useCallback(() => {
    setVisiblePanelKey(null);
    setLeavingKey(null);
  }, []);
  useEffect(() => {
    if (!panelClosing) return;
    let timer = window.setTimeout(finishClosing, PANEL_EXIT_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [panelClosing, finishClosing]);

  let sidebarOpen = visiblePanelKey !== null;

  // Mobile: the sidebar replaces the viz like a new page, so start it at the top
  useEffect(() => {
    if (sidebarOpen && window.matchMedia("(max-width: 767px)").matches) window.scrollTo(0, 0);
  }, [sidebarOpen, visiblePanelKey]);

  // A new programme revision (or another map) rebuilds the scene back at the overview, so close the topic too
  useEffect(() => {
    setFocusIndex(-1);
    setSelectedPersonId(null);
  }, [viewMap]);

  useEffect(() => {
    // Check if the component has been mounted
    let hasBeenMounted = true; 
    // Which programme is loaded (edition + revision); null until the first load succeeds
    let version: ProgrammeVersion | null = null;
    let timeoutId: number | undefined;

    async function start() {
      try {
        // When the page loads, get the initial programme 
        const initial = await firstFetch();
        if (!hasBeenMounted) return;

        // Remember which edition and revision we have
        version = initial.version;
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

      // (if the first load failed, version is still null and this loads it once the feed is reachable)
      const update = await fetchProgrammeIfChanged(version);
      if (!hasBeenMounted) return;

      if (update) {
        // New revision, or the CHI 2027 feed is now live: use it
        version = update.version;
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
    return <div className = "flower-map loading-page"><p>Loading programme…</p></div>;
  }


  let panelClass = `min-h-svh w-full md:h-full md:min-h-0 ${
    panelClosing ? "panel-leave" : panelReturning ? "panel-return" : "panel-enter"
  }`;

  // Desktop (md+): viz and sidebar side by side, each half the screen.
  // Mobile: the viz is hidden while a track is open and the sidebar is shown as
  // its own page. The viz stays mounted (just hidden) so the flower keeps its state.
  return (
    <div className="relative flex min-h-svh flex-col md:h-svh md:flex-row md:overflow-hidden">
      {/* Desktop: the viz goes back to full width as soon as a panel is closed (not after its
          fade), so the canvas resizes while the camera zooms out. The closing panel fades out
          on top of it. */}
      <div
        className={`viz-pane relative w-full shrink-0 md:block md:h-full ${sidebarOpen ? "hidden" : "h-svh"} ${
          panelKey !== null ? "md:w-1/2" : ""
        }`}
      >
        <FlowerMap
          topics={viewMap.topics}
          mapView={mapView}
          onMapViewChange={changeMapView}
          myCounts={{ people: savedPeople.length, schedule: savedCount(saved) }}
          tracks={tracks}
          programme={programme}
          controlsRef={controlsRef}
          onFocusChange={handleFocusChange}
          onPersonSelect={setSelectedPersonId}
          onOpenTrack={openTrack}
          matchedIds={matchedIds}
          onSearchSubmit={openSearch}
          onOpenQuiz={() => setPanel("schedule")}
          onOpenSaved={() => {
            setSavedTab("sessions");
            setPanel("saved");
          }}
          savedCount={savedCount(saved) + savedPeople.length}
          onOpenPeople={() => setPanel("people")}
          onOpenAbout={() => setPanel("about")}
          activePanel={visiblePanelKey}
        />
      </div>

      {visiblePanelKey !== null && (
        // key: a different panel (or a different track) remounts, so it animates in again
        <div
          key={visiblePanelKey}
          className={`w-full md:h-full md:w-1/2 ${
            panelClosing ? "md:pointer-events-none md:absolute md:inset-y-0 md:right-0" : ""
          }`}
          // Remove the panel once its own fade-out is done (not a transition bubbling up from inside it)
          onTransitionEnd={(e) => {
            if (panelClosing && e.propertyName === "opacity" && e.target === e.currentTarget.firstElementChild) finishClosing();
          }}
        >
          {visiblePanelKey === "schedule" ? (
            <ScheduleQuiz className={panelClass} programme={programme} onClose={() => setPanel(null)} />
          ) : visiblePanelKey === "saved" ? (
            <MySchedule
              className={panelClass}
              programme={programme}
              onClose={() => setPanel(null)}
              onOpenQuiz={() => setPanel("schedule")}
              onOpenPeopleQuiz={() => setPanel("people")}
              initialTab={savedTab}
            />
          ) : visiblePanelKey === "people" ? (
            <PeopleQuiz
              className={panelClass}
              programme={programme}
              onClose={() => setPanel(null)}
              onMatchesChange={handleMatches}
              onOpenSavedPeople={() => {
                setSavedTab("people");
                setPanel("saved");
              }}
            />
          ) : visiblePanelKey === "about" ? (
            <AboutPage className={panelClass} programme={programme} onClose={() => setPanel(null)} />
          ) : visiblePanelKey === "search" ? (
            <SearchResults
              className={panelClass}
              programme={programme}
              tracks={tracks}
              query={searchQuery}
              onOpenTrack={(trackIndex, roomIndex) =>
                openTrack(trackIndex, NO_FILTER, roomIndex !== undefined && roomIndex >= 0 ? (tracks[trackIndex]?.locations[roomIndex]?.roomId ?? null) : null)
              }
              onClose={() => setPanel(null)}
            />
          ) : visiblePanelKey.startsWith("track-") && lastTrack ? (
            <Sidebar
              className={panelClass}
              programme={programme}
              track={lastTrack}
              selectedRoomId={selectedRoomId}
              filter={searchFilter}
              onClose={() => setPanel(null)}
              onSelectLocation={(j) => setSelectedRoomId(j < 0 ? null : (lastTrack.locations[j]?.roomId ?? null))}
              onClearFilter={() => setSearchFilter(NO_FILTER)}
            />
          ) : visiblePanelKey.startsWith("topic-") && viewMap.topics[lastTopicIndex] ? (
            <TopicPanel
              className={panelClass}
              topicMap={viewMap}
              topicIndex={lastTopicIndex}
              selectedPersonId={selectedPersonId}
              matchedIds={matchedIds}
              onClose={() => controlsRef.current?.showAll()}
              onOpenPeopleQuiz={() => setPanel("people")}
            />
          ) : null}
        </div>
      )}

      {/* "Added to your schedule" toasts (see utils/savedSchedule.ts); styled in index.css.
          Raised so they don't cover the Copy / Share buttons at the bottom of the panels. */}
      <Toaster offset={{ bottom: 96 }} mobileOffset={{ bottom: 88 }} />
    </div>
  );
}