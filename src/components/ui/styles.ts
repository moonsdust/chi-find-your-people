export const focusRing =
  "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ink";

/* Toggle chips (locations, quiz answers) */
export const chip =
  "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control border px-3.5 text-sm " +
  focusRing;
export const chipOn = "border-ink bg-ink text-paper";
export const chipOff = "border-ink bg-paper text-ink hover:bg-paper-dim";

/* Regular buttons */
const btn =
  "inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-control border px-5 text-base " +
  "disabled:cursor-not-allowed disabled:opacity-40 " +
  focusRing;
export const btnPrimary = `${btn} border-ink bg-ink text-paper hover:bg-ink-dark`;
export const btnSecondary = `${btn} border-ink bg-paper text-ink hover:bg-paper-dim`;
/** Small "← All tracks" style back button */
export const btnBack = `${btn} min-h-11 px-3.5 text-sm border-ink bg-paper text-ink hover:bg-paper-dim`;
/** Quiet text button, for actions that shouldn't compete (e.g. "Redo the quiz") */
export const btnQuiet =
  "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control px-3 text-sm text-ink underline-offset-2 hover:underline " +
  focusRing;

/* Square icon button (e.g. close ✕) */
export const iconBtn =
  "size-11 shrink-0 cursor-pointer place-items-center rounded-control border border-ink bg-paper text-ink hover:bg-ink hover:text-paper " +
  focusRing;



/* Tags (room, talk type, award, "why this was picked"): one size everywhere.
   The search suggestion tags (.search-tag in App.css) use the same padding. */
const tagBase = "inline-flex items-center gap-1.5 rounded-tag px-3.5 py-1.5 text-sm leading-tight";
export const tag = `${tagBase} bg-paper text-fg`;
/** Same size, no background: for tags that set their own colour (talk type, award) */
export const tagSmall = tagBase;
