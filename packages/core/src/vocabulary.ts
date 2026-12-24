/**
 * A page chooses its own tag names, roles, font names and property names. Any of them can hold a sentence
 * written for the agent that reads the report, or the name of a brand. So only words from these lists are
 * kept, and everything else becomes a neutral word. The schema refuses what did not go through here.
 */
const set = (words: string) => new Set(words.trim().split(/\s+/));

const TAGS = set(`a abbr address article aside audio b blockquote body button canvas caption cite code dd details dialog div dl dt em embed
  fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr html i iframe img input label legend li main map mark menu meter nav
  object ol optgroup option output p picture pre progress q s search section select slot small span strong sub summary sup svg table tbody td
  textarea tfoot th thead time tr u ul video`);

const ROLES = set(`alert alertdialog application article banner button cell checkbox columnheader combobox complementary contentinfo definition dialog
  directory document feed figure form grid gridcell group heading img link list listbox listitem log main marquee math menu menubar menuitem
  menuitemcheckbox menuitemradio meter navigation none note option presentation progressbar radio radiogroup region row rowgroup rowheader
  scrollbar search searchbox separator slider spinbutton status switch tab table tablist tabpanel term textbox timer toolbar tooltip tree
  treegrid treeitem`);

const PROPERTIES = set(`all accent-color align-items aspect-ratio backdrop-filter background background-color background-image background-position
  background-position-x background-position-y background-size block-size border border-block border-block-color border-block-width border-bottom
  border-bottom-color border-bottom-left-radius border-bottom-right-radius border-bottom-width border-collapse border-color border-image
  border-inline border-inline-color border-inline-width border-left border-left-color border-left-width border-radius border-right
  border-right-color border-right-width border-spacing border-style border-top border-top-color border-top-left-radius border-top-right-radius
  border-top-width border-width bottom box-shadow caret-color clip clip-path color column-gap columns content-visibility cursor display fill
  fill-opacity filter flex flex-basis flex-grow flex-shrink font font-size font-stretch font-variation-settings font-weight gap
  grid-template-columns grid-template-rows height inline-size inset inset-block inset-inline keyframes left letter-spacing line-height margin
  margin-block margin-bottom margin-inline margin-left margin-right margin-top mask mask-image mask-position mask-size max-block-size max-height
  max-inline-size max-width min-block-size min-height min-inline-size min-width object-fit object-position offset offset-distance offset-path
  offset-rotate opacity order outline outline-color outline-offset outline-width overflow overlay padding padding-block padding-bottom
  padding-inline padding-left padding-right padding-top perspective perspective-origin pointer-events position right rotate row-gap scale
  scroll-margin scrollbar-color stop-color stop-opacity stroke stroke-dasharray stroke-dashoffset stroke-opacity stroke-width text-decoration
  text-decoration-color text-decoration-thickness text-indent text-shadow text-underline-offset top transform transform-origin transition
  translate user-select vertical-align visibility width will-change word-spacing z-index zoom`);

const VALUES = set(`none normal auto hidden solid dashed dotted double groove ridge inset outset wavy underline overline line-through transparent currentcolor
  rgb rgba hsl hsla hwb lab lch oklab oklch color color-mix in srgb srgb-linear display-p3 a98-rgb prophoto-rgb rec2020 xyz xyz-d50 xyz-d65
  matrix matrix3d translate translatex translatey translatez translate3d scale scalex scaley scalez scale3d rotate rotatex rotatey rotatez
  rotate3d skew skewx skewy perspective blur brightness contrast drop-shadow grayscale hue-rotate invert opacity saturate sepia
  linear ease ease-in ease-out ease-in-out step-start step-end cubic-bezier steps start end jump-start jump-end jump-none jump-both`);
const UNITS = set("% px em rem ms s deg rad turn fr vw vh");

const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
const FONTS = new Map(`-apple-system,BlinkMacSystemFont,system-ui,ui-sans-serif,ui-serif,ui-monospace,ui-rounded,sans-serif,serif,monospace,cursive,fantasy,
  Arial,Arial Black,Avenir,Avenir Next,Baskerville,Bodoni 72,Bookman,Calibri,Cambria,Candara,Century Gothic,Charter,Comic Sans MS,Consolas,Constantia,Corbel,
  Courier,Courier New,Didot,Franklin Gothic,Futura,Garamond,Geneva,Georgia,Gill Sans,Helvetica,Helvetica Neue,Hoefler Text,Impact,Iowan Old Style,Lucida Console,
  Lucida Grande,Lucida Sans,Menlo,Monaco,New York,Optima,Palatino,Palatino Linotype,Rockwell,Segoe UI,Segoe UI Variable,SF Mono,SF Pro,SF Pro Display,SF Pro Rounded,
  SF Pro Text,Tahoma,Times,Times New Roman,Trebuchet MS,Verdana,Liberation Sans,Liberation Serif,Liberation Mono,DejaVu Sans,DejaVu Serif,DejaVu Sans Mono,Cantarell,Ubuntu,
  Ubuntu Mono,Abril Fatface,Albert Sans,Alegreya,Anton,Archivo,Archivo Narrow,Arimo,Arvo,Asap,Assistant,Atkinson Hyperlegible,Barlow,Barlow Condensed,Bebas Neue,Be Vietnam Pro,
  Bitter,Bricolage Grotesque,Bungee,Cabin,Cairo,Caveat,Chivo,Commit Mono,Cormorant,Cormorant Garamond,Crimson Pro,Crimson Text,DM Mono,DM Sans,DM Serif Display,
  DM Serif Text,Dancing Script,Domine,Dosis,EB Garamond,Encode Sans,Epilogue,Exo 2,Figtree,Fira Code,Fira Mono,Fira Sans,Fjalla One,Fraunces,Funnel Display,Funnel Sans,Geist,
  Geist Mono,Geist Sans,Gelasio,Golos Text,Hanken Grotesk,Heebo,Hind,Host Grotesk,IBM Plex Mono,IBM Plex Sans,IBM Plex Serif,Inconsolata,Instrument Sans,Instrument Serif,Inter,Inter Display,
  Inter Tight,JetBrains Mono,Josefin Sans,Jost,Kanit,Karla,Lato,Lexend,Lexend Deca,Libre Baskerville,Libre Caslon Text,Libre Franklin,Lobster,Lora,Lusitana,Manrope,Marcellus,
  Martian Mono,Maven Pro,Merriweather,Merriweather Sans,Mona Sans,Montserrat,Mukta,Mulish,Newsreader,Noto Sans,Noto Sans JP,Noto Sans KR,Noto Sans SC,Noto Serif,Nunito,
  Nunito Sans,Old Standard TT,Onest,Open Sans,Oswald,Outfit,Overpass,Oxygen,PT Mono,PT Sans,PT Serif,Pacifico,Paper Mono,Permanent Marker,Playfair,Playfair Display,Plus Jakarta Sans,
  Poppins,Prata,Prompt,Public Sans,Quicksand,Radio Canada,Raleway,Red Hat Display,Red Hat Text,Righteous,Roboto,Roboto Condensed,Roboto Flex,Roboto Mono,Roboto Serif,Roboto Slab,
  Rubik,Sarabun,Schibsted Grotesk,Sen,Signika,Sora,Source Code Pro,Source Sans,Source Sans 3,Source Sans Pro,Source Serif 4,Source Serif Pro,Space Grotesk,Space Mono,Spectral,Syne,Teko,
  Titillium Web,Unbounded,Urbanist,Varela Round,Vollkorn,Work Sans,Yanone Kaffeesatz,Young Serif,Zilla Slab,Font Awesome,Material Icons,Material Symbols`
  .split(",").map((name) => name.trim()).map((name) => [key(name), name]));
const GENERIC = set("sans-serif serif monospace cursive fantasy");
const OTHER_FONTS = new Set(["system", "custom font", ...[...GENERIC].map((generic) => `custom font (${generic})`)]);

/** The first font of a stack if it is a well-known one. Otherwise only its family: a private typeface is not to be reused anyway. */
export function fontName(stack: string): string {
  if (OTHER_FONTS.has(stack)) return stack;
  const names = stack.slice(0, 1000).split(",").map((name) => name.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
  const [first] = names;
  if (first === undefined) return "system";
  // Build tools rename fonts: "__Inter_a1b2c3", "Inter Variable", "Inter Fallback".
  const known = [first, first.replace(/^_+|_[0-9a-f]{5,8}$/gi, "").replace(/[\s_-]*(?:variable|vf|fallback)$/i, "")].map((name) => FONTS.get(key(name))).find(Boolean);
  if (known) return known;
  const generic = names.map((name) => name.toLowerCase()).find((name) => GENERIC.has(name));
  return generic ? `custom font (${generic})` : "custom font";
}

export function tagName(tag: string): string {
  const name = tag.toLowerCase();
  return TAGS.has(name) ? name : "custom element";
}

/** Several roles can be listed: the first one is the one that counts. */
export function roleName(role: string | null | undefined): string | null {
  const name = role?.trim().toLowerCase().split(/\s/)[0] ?? "";
  return ROLES.has(name) ? name : null;
}

/** Takes the CSS spelling and the one of the Web Animations API, such as "backgroundColor". */
export function propertyName(property: string): string {
  if (property.startsWith("--")) return "custom property";
  if (property === "custom property" || property === "other property") return property;
  const name = property.slice(0, 60).replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`).replace(/^-?(?:webkit|moz|ms)-/, "").replace(/^css-/, "");
  return PROPERTIES.has(name) ? name : "other property";
}

/** A control as it is called in a list of states: "button", "tab", "link". */
export function controlName(tagOrRole: string): string {
  const name = tagOrRole.trim().toLowerCase();
  return name === "a" ? "link" : ROLES.has(name) || TAGS.has(name) ? name : "control";
}

const PIECE = /[\s,/()]+|#[0-9a-f]{3,8}(?![\w-])|([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(%|[a-z]+)?(?![\w-])|(-?[a-z][a-z0-9-]*)/iy;

/** Returns the value if it is made of numbers and known CSS words only: a colour, a shadow, a curve, a transform. Otherwise null. */
export function cssValue(value: string, longest = 4000): string | null {
  if (value.length > longest) return null;
  for (PIECE.lastIndex = 0; PIECE.lastIndex < value.length;) {
    const piece = PIECE.exec(value);
    if (!piece) return null;
    const [, , unit, word] = piece;
    if ((unit && !UNITS.has(unit.toLowerCase())) || (word && !VALUES.has(word.toLowerCase()))) return null;
  }
  return value;
}

/** Splits at the commas that are not inside parentheses. */
export function splitList(value: string): string[] {
  const parts = [""];
  let depth = 0;
  for (const letter of value) {
    if (letter === "(") depth++;
    if (letter === ")") depth--;
    if (letter === "," && depth <= 0) parts.push("");
    else parts[parts.length - 1] += letter;
  }
  return parts.map((part) => part.trim());
}
