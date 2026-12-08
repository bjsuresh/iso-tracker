#!/usr/bin/env node
/**
 * ISO Tracker sync agent.
 *
 * Reads your Claude Code session logs and git commits on this computer and turns
 * them into "work per project per day" for the app's Sync button. It also serves
 * the built app, so one command starts everything:
 *
 *   node tools/sync-agent.mjs [--port 4321] [--open] [--lan]
 *
 * --lan    listen on the local network too (for the phone app); needs the token it prints.
 * --open   open the app in the browser.
 *
 * Nothing leaves this computer. Raw prompts are never sent to the app: only session
 * titles, commit subjects, times and counts.
 */
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DIST = path.join(ROOT, 'dist', 'iso-tracker', 'browser');
const CONFIG_FILE = path.join(HERE, 'sync-agent.config.json');
const CACHE_FILE = path.join(HERE, '.sync-cache.json');
const CACHE_VERSION = 3;
const VERSION = 1;

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const PORT = Number(opt('port', 4321));
const LAN = flag('lan');

// ---- config ------------------------------------------------------------------

const DEFAULT_CONFIG = {
  // Folders holding Claude Code session logs (one sub-folder per project).
  claudeDirs: ['~/.claude/projects', '/media/suresh/4034C2D734C2CF5A/Users/Suresh/.claude/projects'],
  // Windows drive letters in logs written on Windows -> where that drive is mounted here.
  driveMap: { 'C:': '/media/suresh/4034C2D734C2CF5A', 'D:': '/media/suresh/New Volume' },
  // A gap longer than this between two messages ends a block of work.
  idleMinutes: 30,
  // Git author names or emails to count. Empty: the git identity set on this computer.
  gitAuthors: [],
  // More git repos to read commits from (repos seen in Claude sessions are read anyway).
  extraRepos: [],
  // Token for --lan mode; made on first use.
  lanToken: '',
};

function loadConfig() {
  let cfg = {};
  try {
    cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(DEFAULT_CONFIG, null, 2) + '\n');
    console.log(`Made ${path.relative(ROOT, CONFIG_FILE)}; edit it to add or change folders.`);
  }
  const merged = { ...DEFAULT_CONFIG, ...cfg };
  if (LAN && !merged.lanToken) {
    merged.lanToken = crypto.randomBytes(9).toString('base64url');
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(merged, null, 2) + '\n');
  }
  return merged;
}
const config = loadConfig();

const expand = (p) => (p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);
const pad = (n) => String(n).padStart(2, '0');
const localDate = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// ---- reading session logs ------------------------------------------------------

const TEST_RE = /\b(test(s|ing|ed)?|test ?cases?|verif(y|ied|ication)|validat(e|ion)|qa|retest)\b/i;
const DESIGN_RE = /\b(design (change|doc|document|spec)s?|mock-?ups?|wireframes?|figma|redesign)\b/i;
const SECRET_RE = /\b(password|passwd|pwd|token|secret|api[_-]?key)\b\s*[:=]?\s*\S+/gi;
const redact = (s) => String(s ?? '').replace(SECRET_RE, '$1 ***').replace(/\s+/g, ' ').trim();

function promptText(d) {
  if (d.type !== 'user' || d.isMeta || d.isSidechain) return null;
  if (d.origin && d.origin.kind && d.origin.kind !== 'human') return null;
  const c = d.message?.content;
  let text = '';
  if (typeof c === 'string') text = c;
  else if (Array.isArray(c)) {
    if (c.some((x) => x?.type === 'tool_result')) return null;
    text = c.filter((x) => x?.type === 'text').map((x) => x.text).join(' ');
  }
  text = text
    .replace(/<(ide_[a-z_]+|system-reminder|command-[a-z-]+|local-command-[a-z-]+)>[\s\S]*?<\/\1>/g, ' ')
    .trim();
  if (!text || text.startsWith('<') || text.startsWith('This session is being continued')) return null;
  return text;
}

/** One session log -> { title, days: { date: { cwd: { minutes, prompts, test, design, titles } } } }. */
async function parseSession(file) {
  const days = {};
  let title = '';
  const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line) continue;
    // Cheap filter before JSON.parse: only these line types matter.
    if (!line.includes('"type":"user"') && !line.includes('"type":"assistant"') && !line.includes('-title"') && !line.includes('"type":"summary"')) continue;
    let d;
    try {
      d = JSON.parse(line);
    } catch {
      continue;
    }
    if (d.type === 'ai-title' && d.aiTitle) title = d.aiTitle;
    else if (d.type === 'custom-title' && d.customTitle) title = d.customTitle;
    else if (d.type === 'summary' && d.summary && !title) title = d.summary;
    if ((d.type !== 'user' && d.type !== 'assistant') || !d.timestamp || !d.cwd) continue;
    const ms = Date.parse(d.timestamp);
    if (Number.isNaN(ms)) continue;
    const date = localDate(ms);
    const day = (days[date] ??= {});
    const slot = (day[d.cwd] ??= { minutes: [], prompts: 0, test: 0, design: 0, titles: [] });
    if (title && !slot.titles.includes(title)) slot.titles.push(title);
    const minute = Math.floor(ms / 60000);
    if (slot.minutes[slot.minutes.length - 1] !== minute) slot.minutes.push(minute);
    const text = promptText(d);
    if (text) {
      slot.prompts++;
      if (TEST_RE.test(text)) slot.test++;
      if (DESIGN_RE.test(text)) slot.design++;
    }
  }
  const clean = (t) => redact(t).slice(0, 120);
  for (const cwds of Object.values(days)) {
    for (const slot of Object.values(cwds)) {
      // A title is written after the first prompt: messages before it take the final title.
      slot.titles = (slot.titles.length ? slot.titles : title ? [title] : []).map(clean);
    }
  }
  return { title: clean(title), days };
}

async function sessionFiles() {
  const out = [];
  for (const dir of config.claudeDirs.map(expand)) {
    let projects;
    try {
      projects = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      continue; // not mounted / not there
    }
    for (const p of projects.filter((x) => x.isDirectory())) {
      const sub = path.join(dir, p.name);
      for (const f of await fsp.readdir(sub).catch(() => [])) {
        if (f.endsWith('.jsonl')) out.push(path.join(sub, f));
      }
    }
  }
  return out;
}

let cache = { version: CACHE_VERSION, files: {} };
try {
  const c = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  if (c.version === CACHE_VERSION) cache = c;
} catch {
  /* first run */
}

/** All sessions, parsed; unchanged files come from the cache. */
async function loadSessions() {
  const files = await sessionFiles();
  let parsed = 0;
  for (const f of files) {
    const st = await fsp.stat(f).catch(() => null);
    if (!st) continue;
    const hit = cache.files[f];
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) continue;
    cache.files[f] = { mtimeMs: st.mtimeMs, size: st.size, ...(await parseSession(f)) };
    parsed++;
  }
  if (parsed) await fsp.writeFile(CACHE_FILE, JSON.stringify(cache));
  return files.filter((f) => cache.files[f]).map((f) => ({ file: f, ...cache.files[f] }));
}

// ---- folders and git -------------------------------------------------------------

const gitTop = new Map();
async function gitRoot(dir) {
  if (gitTop.has(dir)) return gitTop.get(dir);
  let top = null;
  try {
    if (fs.existsSync(dir)) {
      const { stdout } = await run('git', ['-c', 'safe.directory=*', '-C', dir, 'rev-parse', '--show-toplevel'], { timeout: 5000 });
      top = stdout.trim() || null;
    }
  } catch {
    top = null;
  }
  gitTop.set(dir, top);
  return top;
}

const WIN = process.platform === 'win32';

/** A Windows path from a log written on Windows -> the same folder on this computer. */
function localPath(cwd) {
  const m = /^([a-zA-Z]):[\\/]?(.*)$/.exec(cwd);
  if (!m) return cwd;
  const drive = m[1].toUpperCase() + ':';
  const rest = m[2].replace(/\\/g, '/');
  if (WIN) return `${drive}/${rest}`;
  const base = config.driveMap[drive];
  return base ? path.posix.join(base, rest) : `${drive}/${rest}`;
}

/** The same name for a folder whichever computer reads it: a mounted Windows drive is shown as "D:/...". */
function folderId(folder) {
  if (folder === '~') return '~';
  const f = folder.replace(/\\/g, '/');
  const m = /^([a-zA-Z]):(\/.*)?$/.exec(f);
  if (m) return m[1].toUpperCase() + ':' + (m[2] ?? '/');
  for (const [drive, base] of Object.entries(config.driveMap)) {
    const b = base.replace(/\/+$/, '');
    if (f === b || f.startsWith(b + '/')) return drive + (f.slice(b.length) || '/');
  }
  return f;
}

const folderOf = new Map();
/** The project folder a working directory belongs to, or "~" when it is in no project. */
async function projectFolder(cwd) {
  if (folderOf.has(cwd)) return folderOf.get(cwd);
  // Inside a hidden folder (~/.claude, ~/.config...) is not project work: cut the path there.
  const p = localPath(cwd).replace(/\/+$/, '').replace(/[\\/]\.[^\\/]+([\\/].*)?$/, '');
  let folder = (await gitRoot(p))?.replace(/\\/g, '/') ?? null;
  if (!folder) {
    const m = /^(.*?\/Projects\/[^/]+)/i.exec(p);
    folder = m ? m[1] : '~';
  }
  const home = os.homedir().replace(/\\/g, '/');
  if (folder !== '~' && (folder === home || /\/(Users|home)\/[^/]+$/i.test(folder))) folder = '~';
  folderOf.set(cwd, folder);
  return folder;
}

async function gitIdentity(repo) {
  if (config.gitAuthors.length) return config.gitAuthors;
  const get = async (key) => {
    try {
      return (await run('git', ['-c', 'safe.directory=*', '-C', repo, 'config', key], { timeout: 5000 })).stdout.trim();
    } catch {
      return '';
    }
  };
  return [await get('user.email'), await get('user.name')].filter(Boolean);
}

/** Your commits in a repo between two dates: [{ date, minute, hash, subject }]. */
async function commits(repo, from, to) {
  const authors = await gitIdentity(repo);
  if (!authors.length) return [];
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try {
    const { stdout } = await run(
      'git',
      ['-c', 'safe.directory=*', '-C', repo, 'log', '--all', '--no-merges', `--since=${from} 00:00`, `--until=${to} 23:59:59`,
        ...authors.map((a) => `--author=${esc(a)}`), '--pretty=format:%H%x09%at%x09%s'],
      { timeout: 20000, maxBuffer: 8 * 1024 * 1024 },
    );
    return stdout
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const [hash, at, ...s] = l.split('\t');
        const ms = Number(at) * 1000;
        return { date: localDate(ms), minute: Math.floor(ms / 60000), hash: hash.slice(0, 7), subject: redact(s.join('\t')).slice(0, 140) };
      })
      .filter((c) => c.date >= from && c.date <= to);
  } catch {
    return [];
  }
}

// ---- activity ------------------------------------------------------------------------

/** Minutes of work in sorted minute marks: gaps up to idleMinutes count, each block starts with 5. */
function activeMinutes(marks, idle = config.idleMinutes) {
  let total = 0;
  marks.forEach((m, i) => {
    const gap = i ? m - marks[i - 1] : Infinity;
    total += gap <= idle ? gap : 5;
  });
  return total;
}

const quarter = (min) => Math.max(0.25, Math.round(min / 15) / 4);

async function activity(from, to, idle = config.idleMinutes) {
  const sessions = await loadSessions();
  const groups = new Map(); // `${date}|${folder}`
  const knownRepos = new Set(config.extraRepos.map(expand));
  for (const s of sessions) {
    for (const [date, cwds] of Object.entries(s.days)) {
      const folders = new Map();
      for (const cwd of Object.keys(cwds)) folders.set(cwd, await projectFolder(cwd));
      // Time in the home folder counts for the project this session worked on most that day.
      const weight = new Map();
      for (const [cwd, slot] of Object.entries(cwds)) {
        const f = folders.get(cwd);
        if (f !== '~') weight.set(f, (weight.get(f) ?? 0) + slot.minutes.length);
      }
      const main = [...weight.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      for (const [cwd, slot] of Object.entries(cwds)) {
        const folder = folders.get(cwd) === '~' && main ? main : folders.get(cwd);
        if (folder !== '~' && (await gitRoot(folder))) knownRepos.add(folder);
        if (date < from || date > to) continue;
        const key = `${date}|${folder}`;
        const g = groups.get(key) ?? { date, folder, marks: new Set(), sessions: new Set(), titles: new Set(), prompts: 0, test: 0, design: 0, commits: [] };
        slot.minutes.forEach((m) => g.marks.add(m));
        g.sessions.add(s.file);
        (slot.titles ?? []).forEach((t) => g.titles.add(t));
        g.prompts += slot.prompts;
        g.test += slot.test;
        g.design += slot.design;
        groups.set(key, g);
      }
    }
  }
  for (const repo of knownRepos) {
    for (const c of await commits(repo, from, to)) {
      const key = `${c.date}|${repo}`;
      const g = groups.get(key) ?? { date: c.date, folder: repo, marks: new Set(), sessions: new Set(), titles: new Set(), prompts: 0, test: 0, design: 0, commits: [] };
      g.commits.push(c);
      groups.set(key, g);
    }
  }

  const items = [...groups.values()].map((g) => {
    const marks = [...g.marks].sort((a, b) => a - b);
    const claudeMin = activeMinutes(marks, idle);
    let minutes = claudeMin;
    let hoursFrom = 'claude';
    if (!marks.length) {
      // Commits only: an hour per commit, 1 to 4 hours.
      minutes = Math.min(4, Math.max(1, g.commits.length)) * 60;
      hoursFrom = 'commits';
    }
    const activity =
      g.prompts && g.test >= Math.max(1, g.prompts * 0.4) ? 'Design validation including testing'
        : g.prompts && g.design >= Math.max(1, g.prompts * 0.4) ? 'Design changes'
          : 'Program development';
    const id = folderId(g.folder);
    return {
      key: `${g.date}|${id}`,
      date: g.date,
      folder: id,
      label: g.folder === '~' ? 'Not in a project folder' : path.basename(g.folder),
      isGit: knownRepos.has(g.folder),
      minutes,
      hours: quarter(minutes),
      hoursFrom,
      start: marks.length ? new Date(marks[0] * 60000).toISOString() : null,
      end: marks.length ? new Date(marks[marks.length - 1] * 60000).toISOString() : null,
      sessions: g.sessions.size,
      prompts: g.prompts,
      titles: [...g.titles].slice(0, 6),
      commits: g.commits.sort((a, b) => a.minute - b.minute).map(({ hash, subject }) => ({ hash, subject })),
      activity,
    };
  });
  items.sort((a, b) => b.date.localeCompare(a.date) || b.minutes - a.minutes);
  return { from, to, generatedAt: new Date().toISOString(), idleMinutes: idle, items };
}

// ---- HTTP ------------------------------------------------------------------------------

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.woff2': 'font/woff2', '.map': 'application/json',
  '.webmanifest': 'application/manifest+json',
};
const LOCAL_ORIGIN = /^(https?|capacitor):\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const isLoopback = (a) => a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';

function send(res, status, body, headers = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { 'Cache-Control': 'no-store', ...headers, ...(typeof body === 'object' && !Buffer.isBuffer(body) ? { 'Content-Type': 'application/json; charset=utf-8' } : {}) });
  res.end(data);
}

async function serveStatic(req, res, pathname) {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    return send(res, 503, 'The app is not built yet. Run: npm run build (or npm run tracker)', { 'Content-Type': 'text/plain; charset=utf-8' });
  }
  const file = path.resolve(DIST, '.' + decodeURIComponent(pathname));
  const inside = file.startsWith(DIST + path.sep) || file === DIST;
  const target = inside && fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(DIST, 'index.html');
  const type = TYPES[path.extname(target)] ?? 'application/octet-stream';
  const cache = /-[A-Za-z0-9_]{8,}\.(js|css)$/.test(target) ? 'public, max-age=31536000, immutable' : 'no-cache';
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache });
  fs.createReadStream(target).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const origin = req.headers.origin;
  const isApi = url.pathname.startsWith('/api/');
  if (isApi) {
    if (origin && (LOCAL_ORIGIN.test(origin) || LAN)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Headers', 'X-Sync-Token');
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') return send(res, 204, '');
    const remoteLocal = isLoopback(req.socket.remoteAddress ?? '');
    const token = req.headers['x-sync-token'] ?? url.searchParams.get('token');
    if (!remoteLocal && token !== config.lanToken) return send(res, 403, { error: 'Wrong or missing sync token.' });
  }
  try {
    if (url.pathname === '/api/health') {
      const files = await sessionFiles();
      return send(res, 200, {
        ok: true, agent: 'iso-tracker-sync', version: VERSION, today: localDate(Date.now()),
        sources: config.claudeDirs.map((d) => ({ dir: d, found: fs.existsSync(expand(d)) })), sessionFiles: files.length,
      });
    }
    if (url.pathname === '/api/activity') {
      const re = /^\d{4}-\d{2}-\d{2}$/;
      const from = url.searchParams.get('from') ?? '';
      const to = url.searchParams.get('to') ?? localDate(Date.now());
      if (!re.test(from) || !re.test(to) || from > to) return send(res, 400, { error: 'Give from and to as YYYY-MM-DD.' });
      if ((Date.parse(to) - Date.parse(from)) / 86400000 > 400) return send(res, 400, { error: 'At most 400 days at a time.' });
      const t0 = Date.now();
      const idle = Number(url.searchParams.get('idle')) || config.idleMinutes;
      const out = await activity(from, to, Math.min(120, Math.max(5, idle)));
      console.log(`${new Date().toLocaleTimeString()} sync ${from}..${to}: ${out.items.length} items in ${Date.now() - t0} ms`);
      return send(res, 200, out);
    }
    if (isApi) return send(res, 404, { error: 'Unknown API path.' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    return serveStatic(req, res, url.pathname);
  } catch (e) {
    console.error(e);
    return send(res, 500, { error: String(e?.message ?? e) });
  }
});

server.listen(PORT, LAN ? '0.0.0.0' : '127.0.0.1', () => {
  const local = `http://localhost:${PORT}`;
  console.log(`ISO Tracker: ${local}  (sync API at ${local}/api)`);
  if (LAN) {
    const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
    console.log(`Phone (same Wi-Fi): agent address http://${ips[0] ?? '<this-computer-ip>'}:${PORT}  token ${config.lanToken}`);
  }
  console.log('Reading Claude sessions from:', config.claudeDirs.filter((d) => fs.existsSync(expand(d))).join(', ') || '(none found)');
  if (flag('open')) {
    const cmd = process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    const a = process.platform === 'win32' ? ['/c', 'start', '', local] : [local];
    execFile(cmd, a, () => {});
  }
});
