/**
 * Window titles can contain email subjects, chat messages, document names and
 * URLs. WorkLens never stores raw titles. For a short allow-list of IDEs it
 * extracts the workspace / project name only; every other app gets no context.
 */

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const URL_LIKE = /\b(?:https?:\/\/|www\.)\S+/gi;
const LONG_NUMBER = /\b\d{5,}\b/g;
const PATH_LIKE = /[A-Za-z]:\\\S*|(?:^|(?<=\s))~?\/[\w.-]+\/\S*/g;
const SEP = /\s+[-–—]\s+/; // " - ", " – ", " — "

function clean(value: string | undefined): string | null {
  if (!value) return null;
  const out = value
    .replace(/[●•◦]/g, '') // unsaved-file dots
    .replace(EMAIL, '[redacted]')
    .replace(URL_LIKE, '[redacted]')
    .replace(PATH_LIKE, '[redacted]')
    .replace(LONG_NUMBER, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim();
  if (!out || out === '[redacted]') return null;
  return out.length > 60 ? `${out.slice(0, 57)}...` : out;
}

function parts(title: string): string[] {
  return title
    .split(SEP)
    .map((p) => p.trim())
    .filter(Boolean);
}

const PRODUCT_SEGMENT = /^(visual studio code(?: - insiders)?|cursor|windsurf|antigravity(?: ide)?)$/i;

/**
 * VS Code family. The workspace is the segment right before the product name:
 *   "[file] - [workspace] - Visual Studio Code"
 *   "[workspace] - Antigravity IDE - [agent conversation title]"
 * Anything after the product name (e.g. a conversation title) is discarded.
 */
function vscodeFamily(title: string): string | null {
  const p = parts(title);
  const productIdx = p.findIndex((segment) => PRODUCT_SEGMENT.test(segment));
  if (productIdx > 0) return clean(p[productIdx - 1]);
  if (productIdx === 0) return null;
  if (p.length >= 3) return clean(p[p.length - 2]);
  if (p.length === 2) return clean(p[0]);
  return null;
}

/** JetBrains: "project – file". Project comes first. */
function jetbrains(title: string): string | null {
  const p = parts(title);
  return p.length >= 2 ? clean(p[0]) : null;
}

/** Visual Studio: "Solution (Running) - Microsoft Visual Studio". */
function visualStudio(title: string): string | null {
  const p = parts(title);
  return p.length >= 2 ? clean(p[0].replace(/\(.*?\)/g, '')) : null;
}

const EXTRACTORS: Record<string, (title: string) => string | null> = {
  code: vscodeFamily,
  'code - insiders': vscodeFamily,
  cursor: vscodeFamily,
  windsurf: vscodeFamily,
  antigravity: vscodeFamily,
  'antigravity ide': vscodeFamily,
  devenv: visualStudio,
  idea64: jetbrains,
  pycharm64: jetbrains,
  webstorm64: jetbrains,
  rider64: jetbrains,
  goland64: jetbrains,
  phpstorm64: jetbrains,
  clion64: jetbrains,
  datagrip64: jetbrains,
  studio64: jetbrains,
};

const PRODUCT_NAMES = /^(visual studio code|visual studio|cursor|antigravity|windsurf|welcome|settings)$/i;

export function sanitizeContext(processName: string, title: string | null | undefined): string | null {
  if (!title) return null;
  const key = processName.trim().replace(/\.exe$/i, '').toLowerCase();
  const extractor = EXTRACTORS[key];
  if (!extractor) return null;
  const context = extractor(title);
  if (!context || PRODUCT_NAMES.test(context)) return null;
  return context;
}
