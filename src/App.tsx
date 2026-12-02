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
import { myPeopleMap, type MapView } from "./utils/myMaps";
import { loadJSON, saveJSON } from "./utils/share";
import type { ID, ProgrammeData } from "./types/programmeData";

const NO_FILTER: SearchFilter = { contentId: null, contentTypeId: null };

// Panels are removed when their fade out ends (`.panel-leave` in index.css). This timer is a
// fallback in case that event never fires, e.g. with transitions off.
const PANEL_EXIT_FALLBACK_MS = 400;

// Remembers the last map view so it opens that way next time
const MAP_VIEW_KEY = "chi-map-view-mode";

// Matches from "Find people like me", kept for the next visit
const MATCHES_KEY = "chi-people-matches-v1";

export default function App() {
  let [programme, setProgramme] = useState<ProgrammeData | null>(null);
  let [loading, setLoading] = useState(true);

  let [focusIndex, setFocusIndex] = useState(-1);
  let [selectedPersonId, setSelectedPersonId] = useState<ID | null>(null);
  let [openTrackIndex, setOpenTrackIndex] = useState(-1);
  let [selectedRoomId, setSelectedRoomId] = useState<number | null>(null);
  let [searchFilter, setSearchFilter] = useState<SearchFilter>(NO_FILTER);
  let controlsRef = useRef<FlowerMapControls>(null);
  let [panel, setPanel] = useState<"schedule" | "saved" | "people" | "about" | "search" | "track" | null>(null);
  let [matchedIds, setMatchedIds] = useState<ReadonlySet<ID>>(() => new Set(loadJSON<ID[]>(MATCHES_KEY) ?? []));
  let handleMatches = useCallback((ids: ID[]) => {
    setMatchedIds((old) => (old.size === ids.length && ids.every((id) => old.has(id)) ? old : new Set(ids)));
    saveJSON(MATCHES_KEY, ids);
  }, []);
  let [searchQuery, setSearchQuery] = useState("");
  let openSearch = useCallback((query: string) => {
    setSearchQuery(query);
    setPanel("search");
  }, []);
  // Tracks aren't drawn on the map. Search opens their details and closes any open flower.
  let openTrack = useCallback((trackIndex: number, filter: SearchFilter = NO_FILTER, roomId: number | null = null) => {
    controlsRef.current?.showAll();
    setOpenTrackIndex(trackIndex);
    setSelectedRoomId(roomId);
    setSearchFilter(filter);
    setPanel("track");
  }, []);
  let saved = useSavedSchedule();
  let savedPeople = useSavedPeople();
  // Starting tab for "My schedule": Sessions from the map, People from "Find people like me"
  let [savedTab, setSavedTab] = useState<SavedTab>("sessions");

  // Memoised so the scene only rebuilds when the programme changes
  let tracks = useMemo(() => (programme ? buildTracks(programme) : []), [programme]);
  let topicMap = useMemo(() => (programme ? getTopicMap(programme) : { topics: [], topicsOf: new Map<ID, number[]>() }), [programme]);
  let [mapView, setMapView] = useState<MapView>(() => {
    const v = loadJSON<MapView>(MAP_VIEW_KEY);
    return v === "people" || v === "card" ? v : "all";
  });
  let changeMapView = useCallback((v: MapView) => {
    setMapView(v);
    saveJSON(MAP_VIEW_KEY, v);
    setPanel((p) => (p === "track" || p === "search" ? p : null));
  }, []);
  let viewMap = useMemo(
    () => (mapView === "people" ? myPeopleMap(topicMap, savedPeople) : topicMap),
    [mapView, topicMap, savedPeople],
  );

  // Stable because FlowerMap rebuilds the scene when these change
  let handleFocusChange = useCallback((index: number) => {
    setFocusIndex(index);
    setSelectedPersonId(null);
    if (index >= 0) setPanel(null); // a flower click replaces any open panel with that topic's people
  }, []);

  // Hooks must stay above the loading return below
  let focusedTopic = focusIndex >= 0 ? viewMap.topics[focusIndex] : undefined;
  let openTrackData = panel === "track" ? tracks[openTrackIndex] : undefined;

  // Panel to show: a questionnaire, About or track, otherwise the open topic's people
  let panelKey: string | null =
    panel === "track" ? (openTrackData ? `track-${openTrackData.id}` : null) : (panel ?? (focusedTopic ? `topic-${focusedTopic.id}` : null));

  // Keep the closing panel on screen until its fade finishes
  let [visiblePanelKey, setVisiblePanelKey] = useState<string | null>(panelKey);
  let [lastTopicIndex, setLastTopicIndex] = useState(focusIndex);
  let [lastTrack, setLastTrack] = useState(openTrackData);
  if (panelKey !== null && panelKey !== visiblePanelKey) setVisiblePanelKey(panelKey);
  if (focusIndex >= 0 && focusIndex !== lastTopicIndex) setLastTopicIndex(focusIndex);
  if (openTrackData && openTrackData !== lastTrack) setLastTrack(openTrackData);
  let panelClosing = panelKey === null && visiblePanelKey !== null;

  // Reopening a panel mid fade fades it back from where it was (`.panel-return`) instead of
  // replaying its entrance, which would flicker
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

  // Phones: the panel acts as a new page, so start at the top
  useEffect(() => {
    if (sidebarOpen && window.matchMedia("(max-width: 767px)").matches) window.scrollTo(0, 0);
  }, [sidebarOpen, visiblePanelKey]);

  // A new revision or map rebuilds the scene at the overview, so close the topic too
  useEffect(() => {
    setFocusIndex(-1);
    setSelectedPersonId(null);
  }, [viewMap]);

  useEffect(() => {
    let hasBeenMounted = true;
    // Loaded edition and revision. Null until the first load succeeds.
    let version: ProgrammeVersion | null = null;
    let timeoutId: number | undefined;

    async function start() {
      try {
        const initial = await firstFetch();
        if (!hasBeenMounted) return;

        version = initial.version;
        setProgramme(initial.programme);
      } catch (error) {
        console.error("Could not load the programme:", error);
        if (!hasBeenMounted) return;
      }
      setLoading(false);

      if (hasBeenMounted) timeoutId = window.setTimeout(poll, 60_000);
    }

    async function poll() {
      // Checks for a new programme revision every minute. If the first load failed, version is
      // still null and this loads it once the feed is reachable.
      const update = await fetchProgrammeIfChanged(version);
      if (!hasBeenMounted) return;

      if (update) {
        // New revision, or the CHI 2027 feed is now live
        version = update.version;
        setProgramme(update.programme);
      }

      timeoutId = window.setTimeout(poll, 60_000);
    }

    void start();

    return () => {
      hasBeenMounted = false;
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    };
  }, []);

  if (loading) {
    return <div className="flower-map loading-page"><p>Loading programme…</p></div>;
  }

  let panelClass = `min-h-svh w-full md:h-full md:min-h-0 ${
    panelClosing ? "panel-leave" : panelReturning ? "panel-return" : "panel-enter"
  }`;

  // Desktop: map and panel side by side, half the screen each.
  // Phones: the panel shows as its own page. The map stays mounted so the scene keeps its state.
  return (
    <div className="relative flex min-h-svh flex-col md:h-svh md:flex-row md:overflow-hidden">
      {/* Desktop: the map returns to full width as soon as a panel starts closing, so the canvas
         resizes while the camera zooms out. The closing panel fades out on top. */}
      <div
        // Phones: the map waits under an opening panel, then hides (see `.viz-under` in index.css)
        className={`viz-pane relative h-svh w-full shrink-0 md:block md:h-full ${
          sidebarOpen ? `viz-under ${panelClosing ? "" : "viz-away"}` : ""
        } ${
          panelKey !== null ? "md:w-1/2" : ""
        }`}
      >
        <FlowerMap
          topics={viewMap.topics}
          mapView={mapView}
          onMapViewChange={changeMapView}
          myCounts={{ people: savedPeople.length }}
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
        // key: a different panel or track remounts, so it animates in again
        <div
          key={visiblePanelKey}
          className={`relative z-10 w-full md:h-full md:w-1/2 ${
            panelClosing ? "md:pointer-events-none md:absolute md:inset-y-0 md:right-0" : ""
          }`}
          // Only the panel's own fade counts, not transitions bubbling up from inside it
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
              onClose={() => controlsRef.current?.showAll()}
              onOpenPeopleQuiz={() => setPanel("people")}
            />
          ) : null}
        </div>
      )}

      {/* Toasts for saved items (see utils/savedSchedule.ts), styled in index.css.
         Raised so they don't cover the Copy and Share buttons at the bottom of panels. */}
      <Toaster offset={{ bottom: 96 }} mobileOffset={{ bottom: 88 }} />
    </div>
  );
}