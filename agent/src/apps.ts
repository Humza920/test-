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
};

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
