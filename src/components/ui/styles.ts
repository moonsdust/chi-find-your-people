// Flowbite component recipes (flowbite.com/docs), using the app palette through the tokens in
// index.css. Flowbite's `focus:ring` is swapped for `focusRing` so the ring only shows for keyboard use.
export const focusRing =
  "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ink";

// Flowbite button
const btn =
  "inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-base border px-5 text-base font-medium shadow-xs " +
  "disabled:cursor-not-allowed disabled:opacity-40 " +
  focusRing;
const brand = "border-transparent bg-brand text-white hover:bg-brand-strong";
const secondary = "border-default-medium bg-neutral-secondary-medium text-heading hover:bg-neutral-tertiary-medium";
export const btnPrimary = `${btn} ${brand}`;
export const btnSecondary = `${btn} ${secondary}`;
export const btnBack = `${btn} min-h-11 px-3.5 text-sm ${secondary}`;
// Quiet text button for secondary actions, e.g. "Redo the quiz"
export const btnQuiet =
  "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-base px-3 text-sm font-medium text-fg-brand underline-offset-2 hover:underline " +
  focusRing;

// Flowbite icon button
export const iconBtn =
  `size-11 shrink-0 cursor-pointer place-items-center rounded-base border shadow-xs ${secondary} ` +
  focusRing;

// Toggle chips: Flowbite small buttons, brand when on
export const chip =
  "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-base border px-3.5 text-sm font-medium shadow-xs " +
  focusRing;
export const chipOn = brand;
export const chipOff = secondary;

// Flowbite input
export const input =
  "block min-h-12 w-full rounded-base border border-default-medium bg-neutral-primary px-4 text-base text-heading shadow-xs " +
  // Lighter than secondary text so hints don't read as typed in; matches the map search
  "placeholder:text-mute/65 focus:border-brand " +
  focusRing;

// Flowbite badge. Tags are one size everywhere; search suggestion tags (`.search-tag` in App.css)
// use the same padding.
const tagBase = "inline-flex items-center gap-1.5 rounded-tag px-3.5 py-1.5 text-sm leading-tight";
export const tag = `${tagBase} border border-default bg-neutral-primary font-medium text-heading`;
// No fill, for tags that set their own colour
export const tagSmall = tagBase;
