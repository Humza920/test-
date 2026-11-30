export type AppCategory =
  | 'development'
  | 'browser'
  | 'communication'
  | 'design'
  | 'productivity'
  | 'media'
  | 'system'
  | 'other';

export interface AppInfo {
  name: string;
  category: AppCategory;
}

/** Keys are lower-case process names without the `.exe` suffix. */
const KNOWN_APPS: Record<string, AppInfo> = {
  // Development
  code: { name: 'VS Code', category: 'development' },
  'code - insiders': { name: 'VS Code Insiders', category: 'development' },
  cursor: { name: 'Cursor', category: 'development' },
  windsurf: { name: 'Windsurf', category: 'development' },
  antigravity: { name: 'Antigravity IDE', category: 'development' },
  'antigravity ide': { name: 'Antigravity IDE', category: 'development' },
  devenv: { name: 'Visual Studio', category: 'development' },
  idea64: { name: 'IntelliJ IDEA', category: 'development' },
  pycharm64: { name: 'PyCharm', category: 'development' },
  webstorm64: { name: 'WebStorm', category: 'development' },
  rider64: { name: 'Rider', category: 'development' },
  goland64: { name: 'GoLand', category: 'development' },
  phpstorm64: { name: 'PhpStorm', category: 'development' },
  clion64: { name: 'CLion', category: 'development' },
  datagrip64: { name: 'DataGrip', category: 'development' },
  studio64: { name: 'Android Studio', category: 'development' },
  sublime_text: { name: 'Sublime Text', category: 'development' },
  'notepad++': { name: 'Notepad++', category: 'development' },
  windowsterminal: { name: 'Windows Terminal', category: 'development' },
  wt: { name: 'Windows Terminal', category: 'development' },
  powershell: { name: 'PowerShell', category: 'development' },
  pwsh: { name: 'PowerShell', category: 'development' },
  cmd: { name: 'Command Prompt', category: 'development' },
  mintty: { name: 'Git Bash', category: 'development' },
  githubdesktop: { name: 'GitHub Desktop', category: 'development' },
  postman: { name: 'Postman', category: 'development' },
  insomnia: { name: 'Insomnia', category: 'development' },
  'docker desktop': { name: 'Docker Desktop', category: 'development' },
  ssms: { name: 'SQL Server Management Studio', category: 'development' },
  dbeaver: { name: 'DBeaver', category: 'development' },
  // Browsers
  chrome: { name: 'Google Chrome', category: 'browser' },
  msedge: { name: 'Microsoft Edge', category: 'browser' },
  firefox: { name: 'Firefox', category: 'browser' },
  brave: { name: 'Brave', category: 'browser' },
  opera: { name: 'Opera', category: 'browser' },
  vivaldi: { name: 'Vivaldi', category: 'browser' },
  arc: { name: 'Arc', category: 'browser' },
  // More browsers (Windows process names; Linux classes map here through LINUX_ALIASES).
  iexplore: { name: 'Internet Explorer', category: 'browser' },
  browser: { name: 'Yandex Browser', category: 'browser' }, // Yandex (and Coc Coc) run as browser.exe
  yandex: { name: 'Yandex Browser', category: 'browser' },
  waterfox: { name: 'Waterfox', category: 'browser' },
  palemoon: { name: 'Pale Moon', category: 'browser' },
  seamonkey: { name: 'SeaMonkey', category: 'browser' },
  basilisk: { name: 'Basilisk', category: 'browser' },
  thorium: { name: 'Thorium', category: 'browser' },
  supermium: { name: 'Supermium', category: 'browser' },
  iron: { name: 'SRWare Iron', category: 'browser' },
  slimjet: { name: 'Slimjet', category: 'browser' },
  epic: { name: 'Epic Privacy Browser', category: 'browser' },
  maxthon: { name: 'Maxthon', category: 'browser' },
  ucbrowser: { name: 'UC Browser', category: 'browser' },
  whale: { name: 'Naver Whale', category: 'browser' },
  comet: { name: 'Comet', category: 'browser' },
  duckduckgo: { name: 'DuckDuckGo', category: 'browser' },
  sidekick: { name: 'Sidekick', category: 'browser' },
  wavebox: { name: 'Wavebox', category: 'browser' },
  avastbrowser: { name: 'Avast Secure Browser', category: 'browser' },
  avgbrowser: { name: 'AVG Secure Browser', category: 'browser' },
  ccleanerbrowser: { name: 'CCleaner Browser', category: 'browser' },
  nortonbrowser: { name: 'Norton Browser', category: 'browser' },
  '360chrome': { name: '360 Browser', category: 'browser' },
  '360se': { name: '360 Browser', category: 'browser' },
  qqbrowser: { name: 'QQ Browser', category: 'browser' },
  sogouexplorer: { name: 'Sogou Browser', category: 'browser' },
  mullvadbrowser: { name: 'Mullvad Browser', category: 'browser' },
  tor: { name: 'Tor Browser', category: 'browser' },
  helium: { name: 'Helium', category: 'browser' },
  min: { name: 'Min', category: 'browser' },
  midori: { name: 'Midori', category: 'browser' },
  falkon: { name: 'Falkon', category: 'browser' },
  qutebrowser: { name: 'qutebrowser', category: 'browser' },
  konqueror: { name: 'Konqueror', category: 'browser' },
  ladybird: { name: 'Ladybird', category: 'browser' },
  floorp: { name: 'Floorp', category: 'browser' },
  librewolf: { name: 'LibreWolf', category: 'browser' },
  zen: { name: 'Zen Browser', category: 'browser' },
  chromium: { name: 'Chromium', category: 'browser' },
  // Communication
  slack: { name: 'Slack', category: 'communication' },
  teams: { name: 'Microsoft Teams', category: 'communication' },
  'ms-teams': { name: 'Microsoft Teams', category: 'communication' },
  msteams: { name: 'Microsoft Teams', category: 'communication' },
  discord: { name: 'Discord', category: 'communication' },
  outlook: { name: 'Outlook', category: 'communication' },
  olk: { name: 'Outlook', category: 'communication' },
  thunderbird: { name: 'Thunderbird', category: 'communication' },
  zoom: { name: 'Zoom', category: 'communication' },
  whatsapp: { name: 'WhatsApp', category: 'communication' },
  telegram: { name: 'Telegram', category: 'communication' },
  // Design
  figma: { name: 'Figma', category: 'design' },
  photoshop: { name: 'Photoshop', category: 'design' },
  illustrator: { name: 'Illustrator', category: 'design' },
  afterfx: { name: 'After Effects', category: 'design' },
  'adobe premiere pro': { name: 'Premiere Pro', category: 'design' },
  blender: { name: 'Blender', category: 'design' },
  inkscape: { name: 'Inkscape', category: 'design' },
  gimp: { name: 'GIMP', category: 'design' },
  mspaint: { name: 'Paint', category: 'design' },
  // Productivity
  winword: { name: 'Microsoft Word', category: 'productivity' },
  excel: { name: 'Microsoft Excel', category: 'productivity' },
  powerpnt: { name: 'PowerPoint', category: 'productivity' },
  onenote: { name: 'OneNote', category: 'productivity' },
  notion: { name: 'Notion', category: 'productivity' },
  obsidian: { name: 'Obsidian', category: 'productivity' },
  notepad: { name: 'Notepad', category: 'productivity' },
  acrobat: { name: 'Adobe Acrobat', category: 'productivity' },
  acrord32: { name: 'Adobe Acrobat Reader', category: 'productivity' },
  claude: { name: 'Claude', category: 'productivity' },
  // Media
  spotify: { name: 'Spotify', category: 'media' },
  vlc: { name: 'VLC', category: 'media' },
  steam: { name: 'Steam', category: 'media' },
  // System
  explorer: { name: 'File Explorer', category: 'system' },
  snippingtool: { name: 'Snipping Tool', category: 'system' },
  taskmgr: { name: 'Task Manager', category: 'system' },
  systemsettings: { name: 'Settings', category: 'system' },
  applicationframehost: { name: 'Windows App', category: 'system' },
  searchhost: { name: 'Windows Search', category: 'system' },
  shellexperiencehost: { name: 'Windows Shell', category: 'system' },
  startmenuexperiencehost: { name: 'Start Menu', category: 'system' },
  lockapp: { name: 'Screen Locked', category: 'system' },
  // Linux-only apps (keys are the canonical names produced by linuxAppKey below)
  codium: { name: 'VSCodium', category: 'development' },
  zed: { name: 'Zed', category: 'development' },
  kate: { name: 'Kate', category: 'development' },
  'gnome-text-editor': { name: 'Text Editor', category: 'development' },
  gedit: { name: 'gedit', category: 'development' },
  neovide: { name: 'Neovide', category: 'development' },
  emacs: { name: 'Emacs', category: 'development' },
  kitty: { name: 'kitty', category: 'development' },
  alacritty: { name: 'Alacritty', category: 'development' },
  foot: { name: 'foot', category: 'development' },
  wezterm: { name: 'WezTerm', category: 'development' },
  ghostty: { name: 'Ghostty', category: 'development' },
  konsole: { name: 'Konsole', category: 'development' },
  'gnome-terminal': { name: 'GNOME Terminal', category: 'development' },
  'gnome-console': { name: 'Console', category: 'development' },
  ptyxis: { name: 'Ptyxis', category: 'development' },
  tilix: { name: 'Tilix', category: 'development' },
  terminator: { name: 'Terminator', category: 'development' },
  xterm: { name: 'XTerm', category: 'development' },
  'xfce4-terminal': { name: 'Xfce Terminal', category: 'development' },
  epiphany: { name: 'GNOME Web', category: 'browser' },
  'libreoffice-writer': { name: 'LibreOffice Writer', category: 'productivity' },
  'libreoffice-calc': { name: 'LibreOffice Calc', category: 'productivity' },
  'libreoffice-impress': { name: 'LibreOffice Impress', category: 'productivity' },
  libreoffice: { name: 'LibreOffice', category: 'productivity' },
  onlyoffice: { name: 'ONLYOFFICE', category: 'productivity' },
  evince: { name: 'Document Viewer', category: 'productivity' },
  okular: { name: 'Okular', category: 'productivity' },
  mpv: { name: 'mpv', category: 'media' },
  nautilus: { name: 'Files', category: 'system' },
  dolphin: { name: 'Dolphin', category: 'system' },
  thunar: { name: 'Thunar', category: 'system' },
  nemo: { name: 'Nemo', category: 'system' },
  pcmanfm: { name: 'PCManFM', category: 'system' },
  'gnome-control-center': { name: 'Settings', category: 'system' },
};

/**
 * Linux window classes / process names → the canonical keys above, so reports,
 * IDE context and admin limit rules ("chrome", "whatsapp"...) behave like on Windows.
 * Keys are lower-case.
 */
const LINUX_ALIASES: Record<string, string> = {
  'com.microsoft.vscode': 'code',
  vscode: 'code',
  'code-oss': 'code',
  'visual-studio-code': 'code',
  'code-insiders': 'code - insiders',
  vscodium: 'codium',
  'com.vscodium.codium': 'codium',
  'dev.zed.zed': 'zed',
  'org.kde.kate': 'kate',
  'org.gnome.texteditor': 'gnome-text-editor',
  'org.gnome.gedit': 'gedit',
  'jetbrains-idea': 'idea64',
  'jetbrains-idea-ce': 'idea64',
  'intellij-idea-ultimate-edition': 'idea64',
  'intellij-idea-community-edition': 'idea64',
  'jetbrains-pycharm': 'pycharm64',
  'jetbrains-pycharm-ce': 'pycharm64',
  pycharm: 'pycharm64',
  'jetbrains-webstorm': 'webstorm64',
  'jetbrains-rider': 'rider64',
  'jetbrains-goland': 'goland64',
  'jetbrains-phpstorm': 'phpstorm64',
  'jetbrains-clion': 'clion64',
  'jetbrains-datagrip': 'datagrip64',
  'jetbrains-studio': 'studio64',
  'android-studio': 'studio64',
  'sublime-text': 'sublime_text',
  subl: 'sublime_text',
  'com.sublimetext.three': 'sublime_text',
  'github desktop': 'githubdesktop',
  'github-desktop': 'githubdesktop',
  'io.github.shiftey.desktop': 'githubdesktop',
  'com.getpostman.postman': 'postman',
  'io.dbeaver.dbeaverce': 'dbeaver',
  'com.mitchellh.ghostty': 'ghostty',
  'org.wezfurlong.wezterm': 'wezterm',
  'org.kde.konsole': 'konsole',
  'gnome-terminal-server': 'gnome-terminal',
  'org.gnome.terminal': 'gnome-terminal',
  'org.gnome.console': 'gnome-console',
  kgx: 'gnome-console',
  'org.gnome.ptyxis': 'ptyxis',
  'com.gexperts.tilix': 'tilix',
  'google-chrome': 'chrome',
  'google-chrome-stable': 'chrome',
  'google-chrome-beta': 'chrome',
  'google-chrome-unstable': 'chrome',
  'com.google.chrome': 'chrome',
  'chromium-browser': 'chromium',
  'org.chromium.chromium': 'chromium',
  'microsoft-edge': 'msedge',
  'microsoft-edge-stable': 'msedge',
  'microsoft-edge-beta': 'msedge',
  'microsoft-edge-dev': 'msedge',
  'com.microsoft.edge': 'msedge',
  'brave-browser': 'brave',
  'brave-browser-stable': 'brave',
  'com.brave.browser': 'brave',
  'firefox-esr': 'firefox',
  'firefox-developer-edition': 'firefox',
  'org.mozilla.firefox': 'firefox',
  'io.gitlab.librewolf-community': 'librewolf',
  'zen-browser': 'zen',
  'zen-alpha': 'zen',
  'app.zen_browser.zen': 'zen',
  'one.ablaze.floorp': 'floorp',
  'vivaldi-stable': 'vivaldi',
  'vivaldi-bin': 'vivaldi',
  'com.vivaldi.vivaldi': 'vivaldi',
  'com.opera.opera': 'opera',
  'org.gnome.epiphany': 'epiphany',
  'google-chrome-canary': 'chrome',
  'com.google.chromedev': 'chrome',
  'ungoogled-chromium': 'chromium',
  'chromium-freeworld': 'chromium',
  'io.github.ungoogled_software.ungoogled_chromium': 'chromium',
  'com.github.eloston.ungoogledchromium': 'chromium',
  'microsoft-edge-canary': 'msedge',
  'brave-browser-beta': 'brave',
  'brave-browser-nightly': 'brave',
  'com.brave.browser.nightly': 'brave',
  'firefox-nightly': 'firefox',
  'firefox-beta': 'firefox',
  'firefox-bin': 'firefox',
  'org.mozilla.firefox.nightly': 'firefox',
  navigator: 'firefox', // Firefox's WM_CLASS instance name on X11
  'cachy-browser': 'firefox',
  'vivaldi-snapshot': 'vivaldi',
  'opera-beta': 'opera',
  'opera-developer': 'opera',
  'yandex-browser': 'yandex',
  'yandex-browser-stable': 'yandex',
  'yandex-browser-beta': 'yandex',
  'ru.yandex.browser': 'yandex',
  'thorium-browser': 'thorium',
  'net.waterfox.waterfox': 'waterfox',
  'waterfox-g': 'waterfox',
  'mullvad-browser': 'mullvadbrowser',
  'net.mullvad.mullvadbrowser': 'mullvadbrowser',
  'tor browser': 'tor',
  torbrowser: 'tor',
  'tor-browser': 'tor',
  'torbrowser-launcher': 'tor',
  'org.torproject.torbrowser-launcher': 'tor',
  'net.imput.helium': 'helium',
  'helium-browser': 'helium',
  'org.qutebrowser.qutebrowser': 'qutebrowser',
  'org.kde.falkon': 'falkon',
  'org.kde.konqueror': 'konqueror',
  'org.midori_browser.midori': 'midori',
  'com.electronjs.min': 'min',
  'org.ladybird.ladybird': 'ladybird',
  'io.github.zen_browser.zen': 'zen',
  'librewolf-bin': 'librewolf',
  'floorp-bin': 'floorp',
  'zen-bin': 'zen',
  'zen-browser-bin': 'zen',
  'com.slack.slack': 'slack',
  'teams-for-linux': 'teams',
  'com.github.isaacdealmeida.teams-for-linux': 'teams',
  vesktop: 'discord',
  webcord: 'discord',
  'com.discordapp.discord': 'discord',
  'dev.vencord.vesktop': 'discord',
  'org.mozilla.thunderbird': 'thunderbird',
  'us.zoom.zoom': 'zoom',
  'zoom.us': 'zoom',
  'whatsapp-for-linux': 'whatsapp',
  'whatsapp-desktop': 'whatsapp',
  'whatsapp-web': 'whatsapp',
  wasistlos: 'whatsapp',
  zapzap: 'whatsapp',
  'com.github.eneshecan.whatsappforlinux': 'whatsapp',
  'com.rtosta.zapzap': 'whatsapp',
  'telegram-desktop': 'telegram',
  telegramdesktop: 'telegram',
  'org.telegram.desktop': 'telegram',
  'figma-linux': 'figma',
  'io.github.figma_linux.figma_linux': 'figma',
  'gimp-2.10': 'gimp',
  'gimp-3.0': 'gimp',
  'org.gimp.gimp': 'gimp',
  'org.inkscape.inkscape': 'inkscape',
  'org.blender.blender': 'blender',
  'notion-app': 'notion',
  'notion-app-enhanced': 'notion',
  'md.obsidian.obsidian': 'obsidian',
  soffice: 'libreoffice',
  'libreoffice-startcenter': 'libreoffice',
  'org.libreoffice.libreoffice': 'libreoffice',
  desktopeditors: 'onlyoffice',
  'org.onlyoffice.desktopeditors': 'onlyoffice',
  'org.gnome.evince': 'evince',
  'org.gnome.papers': 'evince',
  'org.kde.okular': 'okular',
  'com.spotify.client': 'spotify',
  'org.videolan.vlc': 'vlc',
  'io.mpv.mpv': 'mpv',
  steamwebhelper: 'steam',
  'com.valvesoftware.steam': 'steam',
  'org.gnome.nautilus': 'nautilus',
  'org.kde.dolphin': 'dolphin',
  'org.gnome.settings': 'gnome-control-center',
  'org.kde.systemsettings': 'systemsettings',
};

/** Reverse-DNS tails too generic to identify an app on their own (org.telegram.desktop...). */
const GENERIC_TAILS = new Set(['desktop', 'client', 'app', 'browser', 'application', 'linux', 'electron']);

function linuxKeyOf(candidate: string | null | undefined): string | null {
  if (!candidate) return null;
  const raw = candidate.trim().toLowerCase().replace(/\.desktop$/, '');
  if (!raw) return null;
  const base = raw.includes('/') ? raw.slice(raw.lastIndexOf('/') + 1) : raw;
  for (const c of [base, base.replace(/\.(bin|real|sh|py|appimage)$/, '')]) {
    if (LINUX_ALIASES[c]) return LINUX_ALIASES[c];
    if (KNOWN_APPS[c]) return c;
  }
  // Reverse-DNS class (e.g. com.microsoft.VSCode): try the last segment.
  const tail = base.split('.').pop() ?? '';
  if (tail !== base && tail.length > 1 && !GENERIC_TAILS.has(tail)) {
    if (LINUX_ALIASES[tail]) return LINUX_ALIASES[tail];
    if (KNOWN_APPS[tail]) return tail;
  }
  return null;
}

/** Interpreters / runtimes whose process name says nothing about the app. */
export const GENERIC_LINUX_PROCESS = /^(electron\d*|python[\d.]*|java|node|bwrap|flatpak-\w+|wine\w*|mono|sh|bash|zsh|appimage\w*|exe|ld-linux.*|steam-runtime.*|.*\.appimage)$/i;

/**
 * Canonical Linux app key: the first candidate (window class, process name,
 * executable...) that maps to a known app; null when none is known.
 */
export function linuxAppKey(candidates: Array<string | null | undefined>): string | null {
  for (const c of candidates) {
    const key = linuxKeyOf(c);
    if (key) return key;
  }
  return null;
}

function stripExe(processName: string): string {
  return processName.trim().replace(/\.exe$/i, '');
}

function titleCase(value: string): string {
  return value
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Normalizes `code` / `Code.exe` to `Code.exe`. */
export function toExecutableName(processName: string): string {
  const base = stripExe(processName);
  return base ? `${base}.exe` : 'unknown.exe';
}

/**
 * Resolve a clean display name. Known executables map to curated names; unknown
 * executables fall back to the binary's FileDescription (e.g. "Zoom Workplace"),
 * then to a title-cased process name.
 */
export function resolveApp(processName: string, fileDescription?: string | null): AppInfo {
  const key = stripExe(processName).toLowerCase();
  const known = KNOWN_APPS[key];
  if (known) return known;
  const description = fileDescription?.trim();
  if (description && description.length <= 48 && !/^(application|app)$/i.test(description)) {
    return { name: description, category: 'other' };
  }
  return { name: titleCase(stripExe(processName)) || 'Unknown', category: 'other' };
}

export function categoryFor(processName: string): AppCategory {
  return KNOWN_APPS[stripExe(processName).toLowerCase()]?.category ?? 'other';
}
