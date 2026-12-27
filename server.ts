import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const USER_AGENT = 'NOVALauncher/0.1.0 (https://github.com/nova-launcher/nova)';
const FETCH_TIMEOUT_MS = 10_000;
const execFileAsync = promisify(execFile);

const MC_VERSION_RE = /^[a-zA-Z0-9._-]{1,40}$/;
const PROJECT_ID_RE = /^[a-zA-Z0-9_-]{2,64}$/;
const SERVER_ADDRESS_RE = /^[a-zA-Z0-9.-]{1,120}(:\d{1,5})?$/;

const ALLOWED_LOADERS = new Set(['vanilla', 'fabric', 'forge', 'neoforge', 'quilt']);
const ALLOWED_PROJECT_TYPES = new Set(['mod', 'shader', 'resourcepack', 'modpack']);
const ALLOWED_SORT_INDICES = new Set(['relevance', 'downloads', 'follows', 'newest', 'updated']);
const MS_CLIENT_ID_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getMicrosoftClientIdStatus(): {
  clientId: string | null;
  issue: 'missing' | 'invalid-format' | null;
} {
  const raw = (process.env.MICROSOFT_CLIENT_ID || '').trim();
  if (!raw) return { clientId: null, issue: 'missing' };
  if (!MS_CLIENT_ID_UUID_RE.test(raw)) return { clientId: null, issue: 'invalid-format' };
  return { clientId: raw, issue: null };
}

function formatMicrosoftAuthError(
  rawMessage: unknown,
  fallback = 'Microsoft sign-in could not be completed. Please try again.'
): string {
  if (typeof rawMessage !== 'string' || !rawMessage.trim()) return fallback;
  const text = rawMessage.trim();
  if (/AADSTS700016/i.test(text) || /application with identifier .* was not found/i.test(text)) {
    return 'Microsoft could not find that Client ID. Check that MICROSOFT_CLIENT_ID is your exact Entra ID Application (client) ID UUID and supports personal Microsoft accounts.';
  }
  if (/AADSTS7000218/i.test(text) || /AADSTS70002/i.test(text) || /must send a 'client_assertion' or 'client_secret'/i.test(text)) {
    return 'Public client sign-in is disabled for this Entra ID app. Open Authentication in Azure Portal and turn on "Allow public client flows".';
  }
  if (/AADSTS50194/i.test(text) || /not configured as a multi-tenant application/i.test(text)) {
    return 'This Entra ID app is not configured for personal Microsoft accounts. Select "Personal Microsoft accounts only" in your app registration.';
  }
  if (/AADSTS900144/i.test(text)) {
    return 'A required sign-in field was missing from the Microsoft request. Verify your app registration settings and try again.';
  }
  if (/invalid_client/i.test(text)) {
    return 'Microsoft rejected the configured Client ID. Verify MICROSOFT_CLIENT_ID matches your Entra ID Application (client) ID.';
  }
  if (/authorization_declined/i.test(text)) {
    return 'Sign-in was declined on Microsoft.';
  }
  if (/expired_token/i.test(text)) {
    return 'That code expired. Request a fresh code to try again.';
  }
  return (
    text
      .replace(/\s*Trace ID:[\s\S]*$/i, '')
      .replace(/\s*Correlation ID:[\s\S]*$/i, '')
      .replace(/\s*Timestamp:[\s\S]*$/i, '')
      .trim() || fallback
  );
}

// In-memory short TTL cache to avoid hammering upstream public APIs
interface CacheEntry<T> {
  expiresAt: number;
  data: T;
}

const cache = new Map<string, CacheEntry<unknown>>();

function getCached<T>(key: string): T | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.data as T;
}

function setCached<T>(key: string, data: T, ttlMs: number): void {
  if (cache.size > 200) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
  cache.set(key, { expiresAt: Date.now() + ttlMs, data });
}

async function fetchJsonUpstream(url: string): Promise<{ ok: boolean; status: number; data: unknown }> {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data };
}

async function fetchTextUpstream(url: string): Promise<{ ok: boolean; status: number; text: string }> {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text };
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));

// NOVA Optimizer diagnostics run in the Linux environment hosting this server.
// ChromeOS host metrics are intentionally not inferred from Crostini's view.
let cpuBaseline: Array<{ idle: number; total: number }> | null = null;
function readCpuTicks() {
  return os.cpus().map((cpu) => {
    const times = cpu.times;
    return { idle: times.idle, total: Object.values(times).reduce((sum, value) => sum + value, 0) };
  });
}

app.get('/api/optimizer/metrics', async (_req: Request, res: Response) => {
  const current = readCpuTicks();
  const cpu = cpuBaseline && cpuBaseline.length === current.length
    ? current.reduce((sum, item, index) => {
        const prior = cpuBaseline![index];
        const total = item.total - prior.total;
        return sum + (total > 0 ? 100 * (1 - (item.idle - prior.idle) / total) : 0);
      }, 0) / current.length
    : null;
  cpuBaseline = current;
  let memoryTotal = os.totalmem();
  let memoryUsed = memoryTotal - os.freemem();
  try {
    const [limitRaw, usedRaw] = await Promise.all([
      fs.promises.readFile('/sys/fs/cgroup/memory.max', 'utf8'),
      fs.promises.readFile('/sys/fs/cgroup/memory.current', 'utf8'),
    ]);
    const limit = Number(limitRaw.trim());
    const used = Number(usedRaw.trim());
    if (Number.isFinite(limit) && limit > 0 && limit < memoryTotal && Number.isFinite(used)) {
      memoryTotal = limit;
      memoryUsed = Math.min(used, limit);
    }
  } catch {
    try {
      const [limitRaw, usedRaw] = await Promise.all([
        fs.promises.readFile('/sys/fs/cgroup/memory/memory.limit_in_bytes', 'utf8'),
        fs.promises.readFile('/sys/fs/cgroup/memory/memory.usage_in_bytes', 'utf8'),
      ]);
      const limit = Number(limitRaw.trim());
      const used = Number(usedRaw.trim());
      if (Number.isFinite(limit) && limit > 0 && limit < memoryTotal && Number.isFinite(used)) {
        memoryTotal = limit;
        memoryUsed = Math.min(used, limit);
      }
    } catch { /* host memory view is the available fallback */ }
  }
  let storage: { total: number; free: number } | null = null;
  try {
    const stat = await fs.promises.statfs(process.env.HOME || process.cwd());
    storage = { total: Number(stat.blocks * stat.bsize), free: Number(stat.bavail * stat.bsize) };
  } catch { /* unavailable in restricted filesystems */ }
  let processes: Array<{ pid: number; name: string; cpu: number; memory: number; rssKb: number }> = [];
  try {
    const { stdout } = await execFileAsync('ps', ['-eo', 'pid=,comm=,pcpu=,pmem=,rss=', '--sort=-pcpu'], { timeout: 1500, maxBuffer: 256 * 1024 });
    processes = stdout.trim().split('\n').slice(0, 9).map((line) => {
      const match = line.trim().match(/^(\d+)\s+(.*?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\d+)$/);
      return match ? { pid: Number(match[1]), name: match[2], cpu: Number(match[3]), memory: Number(match[4]), rssKb: Number(match[5]) } : null;
    }).filter((value): value is NonNullable<typeof value> => Boolean(value));
  } catch { /* ps may not be installed */ }
  let gpu = { available: false, adapter: 'Not exposed to Crostini', renderNodes: 0 };
  try {
    const nodes = (await fs.promises.readdir('/dev/dri')).filter((name) => name.startsWith('renderD'));
    gpu = { available: nodes.length > 0, adapter: nodes.length ? 'Linux render device available' : 'No render device exposed', renderNodes: nodes.length };
  } catch { /* host GPU details are commonly hidden */ }
  let temperatureC: number | null = null;
  try {
    const zones = await fs.promises.readdir('/sys/class/thermal');
    for (const zone of zones.filter((name) => /^thermal_zone\d+$/.test(name))) {
      const raw = Number((await fs.promises.readFile(`/sys/class/thermal/${zone}/temp`, 'utf8')).trim());
      if (Number.isFinite(raw) && raw > 0) { temperatureC = raw > 1000 ? raw / 1000 : raw; break; }
    }
  } catch { /* thermal sensors are not forwarded into many containers */ }
  res.json({ timestamp: Date.now(), cpuPercent: cpu, memory: { total: memoryTotal, used: memoryUsed, free: Math.max(0, memoryTotal - memoryUsed) }, storage, gpu, temperatureC, processes, scope: 'Crostini Linux container' });
});

app.get('/api/optimizer/analysis', async (_req: Request, res: Response) => {
  try {
    const meminfo = await fs.promises.readFile('/proc/meminfo', 'utf8');
    const swapTotal = Number(meminfo.match(/^SwapTotal:\s+(\d+)/m)?.[1] || 0) * 1024;
    const swapFree = Number(meminfo.match(/^SwapFree:\s+(\d+)/m)?.[1] || 0) * 1024;
    res.json({ swapTotal, swapUsed: Math.max(0, swapTotal - swapFree), uptimeSeconds: os.uptime(), cpuCount: os.cpus().length, hostname: os.hostname(), platform: `${os.type()} ${os.release()}`, linux: true });
  } catch { res.json({ swapTotal: 0, swapUsed: 0, uptimeSeconds: os.uptime(), cpuCount: os.cpus().length, linux: process.platform === 'linux' }); }
});

app.post('/api/optimizer/cleanup/preview', async (_req: Request, res: Response) => {
  const root = os.tmpdir();
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const files: Array<{ name: string; size: number }> = [];
  try {
    for (const name of await fs.promises.readdir(root)) {
      const filePath = path.join(root, name);
      try { const stat = await fs.promises.lstat(filePath); if (stat.isFile() && !stat.isSymbolicLink() && stat.mtimeMs < cutoff) files.push({ name, size: stat.size }); } catch { /* raced with another process */ }
    }
  } catch { /* temp path unavailable */ }
  res.json({ files, bytes: files.reduce((sum, file) => sum + file.size, 0), root, ageDays: 7 });
});

app.post('/api/optimizer/cleanup/run', async (_req: Request, res: Response) => {
  const root = os.tmpdir();
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  let removed = 0; let bytes = 0;
  try {
    for (const name of await fs.promises.readdir(root)) {
      const filePath = path.join(root, name);
      try {
        const stat = await fs.promises.lstat(filePath);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.mtimeMs >= cutoff) continue;
        await fs.promises.unlink(filePath); removed += 1; bytes += stat.size;
      } catch { /* locked or concurrently removed */ }
    }
  } catch { res.status(500).json({ error: 'Temporary directory could not be read.' }); return; }
  res.json({ removed, bytes });
});

app.post('/api/optimizer/backup', async (_req: Request, res: Response) => {
  const configDir = path.join(os.homedir(), '.config', 'nova-optimizer');
  const source = path.join(configDir, 'settings.json');
  const backupDir = path.join(configDir, 'backups');
  try {
    await fs.promises.mkdir(configDir, { recursive: true, mode: 0o700 });
    await fs.promises.mkdir(backupDir, { recursive: true, mode: 0o700 });
    try { await fs.promises.access(source); } catch { await fs.promises.writeFile(source, JSON.stringify({ profile: 'balanced', javaMemoryMb: 2048, createdBy: 'NOVA OPTIMIZER' }, null, 2), { mode: 0o600, flag: 'wx' }); }
    const backup = path.join(backupDir, `settings-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    await fs.promises.copyFile(source, backup, fs.constants.COPYFILE_EXCL);
    res.json({ backup: path.relative(os.homedir(), backup), source: path.relative(os.homedir(), source) });
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : 'Backup failed.' }); }
});

app.post('/api/optimizer/chat', async (req: Request, res: Response) => {
  const prompt = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 600) : '';
  const context = typeof req.body?.context === 'string' ? req.body.context.slice(0, 1600) : '';
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!prompt) { res.status(400).json({ error: 'Enter a question first.' }); return; }
  if (!apiKey) { res.json({ configured: false }); return; }
  try {
    const ai = new GoogleGenAI({ apiKey });
    const result = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: `You are NOVA OPTIMIZER, a concise Linux and Chromebook performance assistant. The user has an ASUS Chromebook CX15 with an Intel N50, Intel UHD Graphics, and 4 GB total system RAM running Debian through ChromeOS Crostini. State Crostini limits clearly: it cannot tune ChromeOS host settings, and Bedrock does not use Java JVM flags. Never suggest unsafe root commands or killing processes without the user's choice. Prefer conservative, reversible advice. Use the live system data below only as context; explain if a measurement is container-only.\n\nLive system context:\n${context}\n\nUser question: ${prompt}`,
      config: { maxOutputTokens: 350, temperature: 0.35 },
    });
    res.json({ configured: true, answer: result.text || 'I could not generate a response. Please try again.' });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'AI service request failed.' });
  }
});

const OPTIMIZER_PACKAGES: Record<string, string> = {
  'install-java-17': 'openjdk-17-jre-headless',
  'install-java-21': 'openjdk-21-jre-headless',
  'install-glx-utils': 'mesa-utils',
  'install-zstd': 'zstd',
};

app.get('/api/optimizer/dependencies', async (_req: Request, res: Response) => {
  const checks: Array<{ id: string; label: string; installed: boolean; detail: string; actionId?: string }> = [];
  for (const [id, label, command, args, actionId] of [
    ['java', 'Java runtime', 'java', ['-version'], 'install-java-21'],
    ['glxinfo', 'OpenGL diagnostics', 'glxinfo', ['-B'], 'install-glx-utils'],
    ['zstd', 'Zstandard archive support', 'zstd', ['--version'], 'install-zstd'],
  ] as const) {
    try {
      const { stdout, stderr } = await execFileAsync(command, [...args], { timeout: 2500, maxBuffer: 16 * 1024 });
      checks.push({ id, label, installed: true, detail: `${stdout || stderr}`.trim().split('\n')[0] || 'Available' });
    } catch (error) {
      const err = error as NodeJS.ErrnoException & { code?: number; stderr?: string };
      const missing = err.code === 'ENOENT';
      checks.push({ id, label, installed: false, detail: missing ? 'Not installed or unavailable on PATH' : 'Check failed', ...(missing ? { actionId } : {}) });
    }
  }
  res.json({ checks });
});

app.get('/api/optimizer/startup', async (_req: Request, res: Response) => {
  const roots = [path.join(os.homedir(), '.config', 'autostart'), '/etc/xdg/autostart'];
  const entries: Array<{ name: string; scope: 'user' | 'system'; enabled: boolean; path: string; command: string }> = [];
  for (const root of roots) {
    try {
      for (const name of await fs.promises.readdir(root)) {
        if (!name.endsWith('.desktop')) continue;
        try {
          const target = path.join(root, name);
          const stat = await fs.promises.lstat(target);
          if (!stat.isFile() || stat.isSymbolicLink()) continue;
          const text = await fs.promises.readFile(target, 'utf8');
          const hidden = /^Hidden=true\s*$/mi.test(text) || /^X-GNOME-Autostart-enabled=false\s*$/mi.test(text);
          const command = text.match(/^Exec=(.+)$/mi)?.[1]?.slice(0, 150) || '(command not declared)';
          entries.push({ name, scope: root === roots[0] ? 'user' : 'system', enabled: !hidden, path: target, command });
        } catch { /* unreadable entries are omitted */ }
      }
    } catch { /* directory may not exist */ }
  }
  const disabledRoot = path.join(os.homedir(), '.config', 'nova-optimizer', 'disabled-autostart');
  try {
    for (const name of await fs.promises.readdir(disabledRoot)) {
      if (!name.endsWith('.desktop')) continue;
      try {
        const target = path.join(disabledRoot, name);
        const stat = await fs.promises.lstat(target);
        if (!stat.isFile() || stat.isSymbolicLink()) continue;
        const text = await fs.promises.readFile(target, 'utf8');
        entries.push({ name, scope: 'user', enabled: false, path: target, command: text.match(/^Exec=(.+)$/mi)?.[1]?.slice(0, 150) || '(command not declared)' });
      } catch { /* unreadable entries are omitted */ }
    }
  } catch { /* no disabled entries */ }
  res.json({ entries, systemEntriesReadOnly: true, note: 'Autostart files are candidates for review; NOVA does not infer that an application is unnecessary.' });
});

app.post('/api/optimizer/startup/change', async (req: Request, res: Response) => {
  const name = typeof req.body?.name === 'string' ? req.body.name : '';
  const action = req.body?.action;
  if (!/^[A-Za-z0-9_.-]{1,160}\.desktop$/.test(name) || !['disable', 'restore'].includes(action)) {
    res.status(400).json({ error: 'Unsupported startup file action.' }); return;
  }
  const userDir = path.join(os.homedir(), '.config', 'autostart');
  const disabledDir = path.join(os.homedir(), '.config', 'nova-optimizer', 'disabled-autostart');
  const source = action === 'disable' ? path.join(userDir, name) : path.join(disabledDir, name);
  const destination = action === 'disable' ? path.join(disabledDir, name) : path.join(userDir, name);
  try {
    const stat = await fs.promises.lstat(source);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Startup entry is not a regular file.');
    try { await fs.promises.lstat(destination); throw new Error('A startup file already exists at the destination. No file was overwritten.'); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    if (action === 'disable') await fs.promises.mkdir(disabledDir, { recursive: true, mode: 0o700 });
    else await fs.promises.mkdir(userDir, { recursive: true, mode: 0o700 });
    await fs.promises.rename(source, destination);
    const moved = await fs.promises.lstat(destination);
    if (!moved.isFile() || moved.isSymbolicLink()) throw new Error('Startup change did not verify at the destination.');
    try { await fs.promises.lstat(source); throw new Error('Startup source still exists after the move.'); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    res.json({ ok: true, action, name, rollback: action === 'disable' ? 'restore' : 'disable' });
  } catch (err) { res.status(400).json({ error: err instanceof Error ? err.message : 'Startup entry could not be changed.' }); }
});

app.post('/api/optimizer/actions/execute', async (req: Request, res: Response) => {
  const actionId = typeof req.body?.actionId === 'string' ? req.body.actionId : '';
  const packageName = OPTIMIZER_PACKAGES[actionId];
  if (!packageName) { res.status(400).json({ verified: false, error: 'This action is not in the approved command allowlist.' }); return; }
  const command = `sudo -n apt-get install -y --no-install-recommends ${packageName}`;
  const startedAt = Date.now();
  try {
    const { stdout, stderr } = await execFileAsync('sudo', ['-n', 'apt-get', 'install', '-y', '--no-install-recommends', packageName], { timeout: 120_000, maxBuffer: 256 * 1024, windowsHide: true });
    const verifyCommand = packageName;
    const verified = await execFileAsync('dpkg-query', ['-W', '-f=${Status}', verifyCommand], { timeout: 3000, maxBuffer: 4096 }).then(({ stdout: status }) => status.trim() === 'install ok installed').catch(() => false);
    res.json({ actionId, command, exitCode: 0, verified, verification: verified ? `${packageName} is installed.` : `Install command exited successfully, but dpkg-query could not confirm ${packageName}.`, output: `${stdout}\n${stderr}`.trim().slice(-8000), durationMs: Date.now() - startedAt });
  } catch (error) {
    const err = error as NodeJS.ErrnoException & { code?: number | string; stdout?: string; stderr?: string; killed?: boolean };
    const timedOut = err.killed === true;
    const detail = err.code === 'ENOENT' ? 'sudo or apt-get is unavailable.' : err.code === 'EACCES' ? 'Permission denied.' : (err.stderr || err.message || 'Command failed.').slice(-3000);
    res.json({ actionId, command, exitCode: typeof err.code === 'number' ? err.code : null, verified: false, error: timedOut ? 'Command timed out after 120 seconds.' : detail, output: `${err.stdout || ''}\n${err.stderr || ''}`.trim().slice(-8000), durationMs: Date.now() - startedAt });
  }
});

app.post('/api/optimizer/crash/analyze', async (req: Request, res: Response) => {
  const log = typeof req.body?.text === 'string' ? req.body.text.slice(0, 60_000) : '';
  if (!log.trim()) { res.status(400).json({ error: 'Select a non-empty text log first.' }); return; }
  const rules: Array<{ pattern: RegExp; title: string; advice: string }> = [
    { pattern: /OutOfMemoryError|Cannot reserve .* bytes|Java heap space/i, title: 'Java ran out of heap memory', advice: 'Reduce render distance and mods, then set a conservative 1.5–1.75 GB heap on this 4 GB Chromebook. Increasing heap may reduce memory available to ChromeOS.' },
    { pattern: /NoClassDefFoundError|ClassNotFoundException|ModResolutionException|Could not find required mod/i, title: 'Missing or incompatible dependency', advice: 'Read the missing class or required mod name in the nearby error. Install a build matching the exact Minecraft version and loader.' },
    { pattern: /Mixin apply failed|InjectionError|InvalidMixinException|IncompatibleClassChangeError/i, title: 'Likely mod or loader conflict', advice: 'Check the named mod and loader versions, then temporarily disable that mod in the launcher profile to isolate the conflict.' },
    { pattern: /UnsupportedClassVersionError|class file version|requires Java [0-9]+/i, title: 'Java runtime version mismatch', advice: 'Use the Java version required by this Minecraft release and confirm the launcher selects that runtime.' },
    { pattern: /GLXBadFBConfig|OpenGL.*(error|not supported)|GL_INVALID|failed to create.*context/i, title: 'Graphics context or driver issue', advice: 'Crostini GPU forwarding is limited. Try no shaders, fewer resource packs, and a lower resolution; verify glxinfo is available before changing graphics libraries.' },
    { pattern: /No space left on device|ENOSPC/i, title: 'Linux storage is full', advice: 'Review large files and backups in the Linux filesystem. ChromeOS storage management is outside Crostini control.' },
  ];
  const findings = rules.filter((rule) => rule.pattern.test(log)).map(({ title, advice }) => ({ title, advice }));
  const errorLines: string[] = log.split(/\r?\n/).filter((line: string) => /error|exception|failed|caused by|missing|outofmemory/i.test(line)).slice(-14).map((line: string) => line.slice(0, 300));
  let aiSummary: string | null = null;
  if (process.env.GEMINI_API_KEY?.trim()) {
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY.trim() });
      const response = await ai.models.generateContent({ model: 'gemini-2.5-flash', contents: `Analyze this user-provided Minecraft Java crash log. Give the most likely cause, evidence from the log, and safe next steps. Do not claim certainty when evidence is incomplete. Do not recommend deleting worlds, running unreviewed shell commands, or installing mismatched mods. Hardware: Chromebook with 4 GB shared system memory running Debian Crostini.\n\n${log}`, config: { maxOutputTokens: 500, temperature: 0.2 } });
      aiSummary = response.text || null;
    } catch { aiSummary = null; }
  }
  res.json({ findings, errorLines, aiSummary, analyzer: aiSummary ? 'gemini' : 'local-patterns', charactersAnalyzed: log.length, truncated: typeof req.body?.text === 'string' && req.body.text.length > 60_000 });
});

// Runtime capabilities & honest backend availability endpoint
app.get('/api/runtime', (_req: Request, res: Response) => {
  const { clientId, issue } = getMicrosoftClientIdStatus();
  const hasMsClientId = clientId !== null;
  res.json({
    mode: 'web-preview',
    platform: process.platform,
    hasMicrosoftClientId: hasMsClientId,
    microsoftClientIdIssue: issue,
    capabilities: {
      liveMojangManifest: true,
      liveLoaderMetadata: true,
      liveModrinthCatalog: true,
      liveServerStatus: true,
      microsoftDeviceCodeAuth: hasMsClientId,
      nativeFileDownloads: false,
      nativeJavaProcessLaunch: false,
      osKeychainTokenStorage: false,
    },
  });
});

// 1. Official Mojang version manifest v2
app.get('/api/versions', async (_req: Request, res: Response) => {
  const cacheKey = 'mojang:manifest_v2';
  const cached = getCached<unknown>(cacheKey);
  if (cached) {
    res.json({ source: 'live-cache', manifest: cached });
    return;
  }

  try {
    const upstream = await fetchJsonUpstream(
      'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
    );
    if (!upstream.ok || !upstream.data) {
      res.status(502).json({ error: `Mojang manifest request failed with HTTP ${upstream.status}.` });
      return;
    }
    setCached(cacheKey, upstream.data, 10 * 60 * 1000);
    res.json({ source: 'live', manifest: upstream.data });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach Mojang version servers.';
    res.status(502).json({ error: message });
  }
});

// 2. Official Mod Loader metadata (Fabric, Quilt, Forge, NeoForge)
app.get('/api/loaders/:loader/:mcVersion', async (req: Request, res: Response) => {
  const loader = String(req.params.loader || '').toLowerCase();
  const mcVersion = String(req.params.mcVersion || '');

  if (!ALLOWED_LOADERS.has(loader)) {
    res.status(400).json({ error: 'Unsupported loader specified.' });
    return;
  }
  if (!MC_VERSION_RE.test(mcVersion)) {
    res.status(400).json({ error: 'Invalid Minecraft version identifier.' });
    return;
  }

  if (loader === 'vanilla') {
    res.json({ loader, mcVersion, source: 'builtin', versions: [{ version: mcVersion, stable: true }] });
    return;
  }

  const cacheKey = `loader:${loader}:${mcVersion}`;
  const cached = getCached<unknown>(cacheKey);
  if (cached) {
    res.json(cached);
    return;
  }

  try {
    let versions: Array<{ version: string; stable: boolean }> = [];

    if (loader === 'fabric') {
      const upstream = await fetchJsonUpstream(
        `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mcVersion)}`
      );
      if (upstream.ok && Array.isArray(upstream.data)) {
        versions = upstream.data.slice(0, 20).map((item: any) => ({
          version: String(item?.loader?.version || ''),
          stable: Boolean(item?.loader?.stable),
        })).filter((v) => v.version.length > 0);
      }
    } else if (loader === 'quilt') {
      const upstream = await fetchJsonUpstream(
        `https://meta.quiltmc.org/v3/versions/loader/${encodeURIComponent(mcVersion)}`
      );
      if (upstream.ok && Array.isArray(upstream.data)) {
        versions = upstream.data.slice(0, 20).map((item: any) => ({
          version: String(item?.loader?.version || ''),
          stable: !String(item?.loader?.version || '').includes('beta'),
        })).filter((v) => v.version.length > 0);
      }
    } else if (loader === 'forge') {
      const upstream = await fetchJsonUpstream(
        'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json'
      );
      if (upstream.ok && upstream.data && typeof upstream.data === 'object') {
        const promos = (upstream.data as { promos?: Record<string, string> }).promos || {};
        const recommended = promos[`${mcVersion}-recommended`];
        const latest = promos[`${mcVersion}-latest`];
        if (recommended) versions.push({ version: recommended, stable: true });
        if (latest && latest !== recommended) versions.push({ version: latest, stable: false });
      }
    } else if (loader === 'neoforge') {
      const upstream = await fetchTextUpstream(
        'https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml'
      );
      if (upstream.ok) {
        const matches = [...upstream.text.matchAll(/<version>([^<]+)<\/version>/g)].map((m) => m[1]);
        const parts = mcVersion.split('.');
        const neoPrefix = parts.length >= 2 && parts[0] === '1' ? `${parts[1]}.${parts[2] || '0'}.` : '';
        const filtered = neoPrefix
          ? matches.filter((v) => v.startsWith(neoPrefix)).reverse()
          : matches.slice(-20).reverse();
        versions = filtered.slice(0, 20).map((v) => ({
          version: v,
          stable: !v.includes('beta') && !v.includes('alpha'),
        }));
      }
    }

    const payload = { loader, mcVersion, source: 'live', versions };
    setCached(cacheKey, payload, 15 * 60 * 1000);
    res.json(payload);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to fetch loader metadata.';
    res.status(502).json({ error: message });
  }
});

// 3. Official Modrinth v2 search (mods, shaders, resource packs)
app.get('/api/modrinth/search', async (req: Request, res: Response) => {
  const query = String(req.query.q || '').trim().slice(0, 120);
  const projectType = String(req.query.type || 'mod').toLowerCase();
  const mcVersion = String(req.query.version || '').trim();
  const loader = String(req.query.loader || '').toLowerCase();
  const sort = String(req.query.sort || 'downloads').toLowerCase();
  const limitRaw = Number(req.query.limit || 20);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.floor(limitRaw), 1), 40) : 20;
  const category = String(req.query.category || '').trim().toLowerCase();

  if (!ALLOWED_PROJECT_TYPES.has(projectType)) {
    res.status(400).json({ error: 'Invalid Modrinth project type.' });
    return;
  }
  const index = ALLOWED_SORT_INDICES.has(sort) ? sort : 'downloads';

  const facets: string[][] = [[`project_type:${projectType}`]];
  if (mcVersion && MC_VERSION_RE.test(mcVersion)) {
    facets.push([`versions:${mcVersion}`]);
  }
  if (projectType === 'mod' && loader && loader !== 'vanilla' && ALLOWED_LOADERS.has(loader)) {
    facets.push([`categories:${loader}`]);
  }
  if (category && /^[a-z0-9_-]{2,32}$/.test(category)) {
    facets.push([`categories:${category}`]);
  }

  const params = new URLSearchParams({
    query,
    limit: String(limit),
    index,
    facets: JSON.stringify(facets),
  });

  const url = `https://api.modrinth.com/v2/search?${params.toString()}`;
  const cacheKey = `modrinth:search:${params.toString()}`;
  const cached = getCached<unknown>(cacheKey);
  if (cached) {
    res.json({ source: 'live-cache', results: cached });
    return;
  }

  try {
    const upstream = await fetchJsonUpstream(url);
    if (!upstream.ok || !upstream.data) {
      res.status(502).json({ error: `Modrinth search failed with HTTP ${upstream.status}.` });
      return;
    }
    setCached(cacheKey, upstream.data, 5 * 60 * 1000);
    res.json({ source: 'live', results: upstream.data });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach Modrinth API.';
    res.status(502).json({ error: message });
  }
});

// 4. Modrinth project versions lookup (real download URLs + SHA-512 hashes)
app.get('/api/modrinth/project/:id/versions', async (req: Request, res: Response) => {
  const projectId = String(req.params.id || '');
  if (!PROJECT_ID_RE.test(projectId)) {
    res.status(400).json({ error: 'Invalid Modrinth project identifier.' });
    return;
  }

  const mcVersion = String(req.query.version || '').trim();
  const loader = String(req.query.loader || '').toLowerCase();

  const params = new URLSearchParams();
  if (mcVersion && MC_VERSION_RE.test(mcVersion)) {
    params.set('game_versions', JSON.stringify([mcVersion]));
  }
  if (loader && loader !== 'vanilla' && ALLOWED_LOADERS.has(loader)) {
    params.set('loaders', JSON.stringify([loader]));
  }

  const qs = params.toString();
  const url = `https://api.modrinth.com/v2/project/${encodeURIComponent(projectId)}/version${qs ? `?${qs}` : ''}`;

  try {
    const upstream = await fetchJsonUpstream(url);
    if (!upstream.ok || !Array.isArray(upstream.data)) {
      res.status(502).json({ error: `Modrinth version lookup failed with HTTP ${upstream.status}.` });
      return;
    }
    res.json({ source: 'live', versions: upstream.data.slice(0, 10) });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach Modrinth version endpoint.';
    res.status(502).json({ error: message });
  }
});

// 5. Live Minecraft Java server status via api.mcstatus.io
app.get('/api/servers/status', async (req: Request, res: Response) => {
  const address = String(req.query.address || '').trim();
  if (!SERVER_ADDRESS_RE.test(address)) {
    res.status(400).json({ error: 'Invalid Minecraft server hostname or port.' });
    return;
  }

  const cacheKey = `mcstatus:${address.toLowerCase()}`;
  const cached = getCached<unknown>(cacheKey);
  if (cached) {
    res.json({ source: 'live-cache', status: cached });
    return;
  }

  try {
    const upstream = await fetchJsonUpstream(
      `https://api.mcstatus.io/v2/status/java/${encodeURIComponent(address)}`
    );
    if (!upstream.ok || !upstream.data) {
      res.status(502).json({ error: `Server status check failed with HTTP ${upstream.status}.` });
      return;
    }
    setCached(cacheKey, upstream.data, 60 * 1000);
    res.json({ source: 'live', status: upstream.data });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to query server status.';
    res.status(502).json({ error: message });
  }
});

const MOJANG_TEXTURE_URL_RE = /^https:\/\/textures\.minecraft\.net\/texture\/[a-f0-9]{16,128}$/i;
const PNG_SIGNATURE_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_SKIN_UPLOAD_BYTES = 128 * 1024;
const MAX_TEXTURE_PROXY_BYTES = 256 * 1024;

interface NormalizedSkin {
  id: string;
  state: 'ACTIVE' | 'INACTIVE';
  url: string;
  variant: 'classic' | 'slim';
  alias?: string;
}

interface NormalizedCape {
  id: string;
  state: 'ACTIVE' | 'INACTIVE';
  url: string;
  alias: string;
}

interface PublicAccountProfile {
  gamertag: string;
  uuid: string;
  skinUrl: string | null;
  skinVariant: 'classic' | 'slim';
  skins: NormalizedSkin[];
  capes: NormalizedCape[];
  ownsMinecraftJava: boolean;
  expiresAt: string;
}

// In-memory server-side session store (Microsoft/Minecraft tokens never leave the server)
interface ServerAuthSession extends PublicAccountProfile {
  mcAccessToken: string;
  msRefreshToken?: string;
}

const authSessions = new Map<string, ServerAuthSession>();
const MAX_AUTH_SESSIONS = 200;

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return /^[a-f0-9]{64}$/.test(token) ? token : null;
}

function getValidSession(req: Request): { token: string; session: ServerAuthSession } | null {
  const token = extractBearerToken(req);
  if (!token) return null;
  const session = authSessions.get(token);
  if (!session || Date.parse(session.expiresAt) <= Date.now()) {
    authSessions.delete(token);
    return null;
  }
  return { token, session };
}

function toPublicAccount(session: ServerAuthSession | PublicAccountProfile): PublicAccountProfile {
  return {
    gamertag: session.gamertag,
    uuid: session.uuid,
    skinUrl: session.skinUrl,
    skinVariant: session.skinVariant,
    skins: session.skins,
    capes: session.capes,
    ownsMinecraftJava: session.ownsMinecraftJava,
    expiresAt: session.expiresAt,
  };
}

function normalizeMojangProfileData(profileData: any, expiresAt: string): PublicAccountProfile {
  const rawSkins = Array.isArray(profileData?.skins) ? profileData.skins : [];
  const skins: NormalizedSkin[] = rawSkins
    .filter((s: any) => typeof s?.url === 'string' && MOJANG_TEXTURE_URL_RE.test(s.url.trim()))
    .map((s: any) => ({
      id: String(s.id || ''),
      state: s.state === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE',
      url: String(s.url).trim(),
      variant: String(s.variant || '').toLowerCase() === 'slim' ? 'slim' : 'classic',
      alias: typeof s.alias === 'string' ? s.alias : undefined,
    }));

  const rawCapes = Array.isArray(profileData?.capes) ? profileData.capes : [];
  const capes: NormalizedCape[] = rawCapes
    .filter((c: any) => typeof c?.url === 'string' && MOJANG_TEXTURE_URL_RE.test(c.url.trim()))
    .map((c: any) => ({
      id: String(c.id || ''),
      state: c.state === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE',
      url: String(c.url).trim(),
      alias: String(c.alias || 'Cape'),
    }));

  const activeSkin = skins.find((s) => s.state === 'ACTIVE') || skins[0] || null;
  return {
    gamertag: String(profileData.name),
    uuid: String(profileData.id),
    skinUrl: activeSkin ? activeSkin.url : null,
    skinVariant: activeSkin ? activeSkin.variant : 'classic',
    skins,
    capes,
    ownsMinecraftJava: true,
    expiresAt,
  };
}

function validateSkinPngBuffer(buf: Buffer): { valid: boolean; error?: string } {
  if (buf.length === 0) return { valid: false, error: 'Skin image is empty.' };
  if (buf.length > MAX_SKIN_UPLOAD_BYTES) return { valid: false, error: 'Skin PNG must be 128 KB or smaller.' };
  if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIGNATURE_BYTES)) {
    return { valid: false, error: 'Uploaded file must be a valid PNG image.' };
  }
  if (buf.subarray(12, 16).toString('ascii') !== 'IHDR') {
    return { valid: false, error: 'Corrupt PNG header.' };
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width !== 64 || (height !== 64 && height !== 32)) {
    return {
      valid: false,
      error: `Invalid skin dimensions (${width}x${height}). Expected 64x64 or 64x32 PNG.`,
    };
  }
  return { valid: true };
}

async function fetchMojangProfileByToken(mcAccessToken: string, expiresAt: string): Promise<PublicAccountProfile> {
  const profileRes = await fetch('https://api.minecraftservices.com/minecraft/profile', {
    headers: { Authorization: `Bearer ${mcAccessToken}`, 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const profileData = await profileRes.json();
  if (!profileRes.ok || !profileData?.id || !profileData?.name) {
    throw new Error('Unable to fetch official Minecraft Java profile.');
  }
  return normalizeMojangProfileData(profileData, expiresAt);
}

async function exchangeMicrosoftForMinecraft(
  msAccessToken: string
): Promise<{ profile: PublicAccountProfile; mcAccessToken: string }> {
  // 1. Xbox Live authentication
  const xblRes = await fetch('https://user.auth.xboxlive.com/user/authenticate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': USER_AGENT },
    body: JSON.stringify({
      Properties: {
        AuthMethod: 'RPS',
        SiteName: 'user.auth.xboxlive.com',
        RpsTicket: `d=${msAccessToken}`,
      },
      RelyingParty: 'http://auth.xboxlive.com',
      TokenType: 'JWT',
    }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const xblData = await xblRes.json();
  if (!xblRes.ok || !xblData?.Token || !xblData?.DisplayClaims?.xui?.[0]?.uhs) {
    throw new Error('Xbox Live authentication failed. Make sure your Microsoft account has an Xbox profile.');
  }
  const xblToken = String(xblData.Token);
  const userHash = String(xblData.DisplayClaims.xui[0].uhs);

  // 2. XSTS token for Minecraft Services
  const xstsRes = await fetch('https://xsts.auth.xboxlive.com/xsts/authorize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': USER_AGENT },
    body: JSON.stringify({
      Properties: {
        SandboxId: 'RETAIL',
        UserTokens: [xblToken],
      },
      RelyingParty: 'rp://api.minecraftservices.com/',
      TokenType: 'JWT',
    }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const xstsData = await xstsRes.json();
  if (!xstsRes.ok || !xstsData?.Token) {
    const xerr = Number(xstsData?.XErr || 0);
    if (xerr === 2148916233) {
      throw new Error('This Microsoft account does not have an Xbox profile yet. Sign in to xbox.com once to create one.');
    }
    if (xerr === 2148916238) {
      throw new Error('This account belongs to someone under 18 and must be added to a Microsoft Family group first.');
    }
    throw new Error('Xbox security token (XSTS) authorization was rejected.');
  }
  const xstsToken = String(xstsData.Token);

  // 3. Minecraft Services token
  const mcRes = await fetch('https://api.minecraftservices.com/authentication/login_with_xbox', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': USER_AGENT },
    body: JSON.stringify({ identityToken: `XBL3.0 x=${userHash};${xstsToken}` }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const mcData = await mcRes.json();
  if (!mcRes.ok || !mcData?.access_token) {
    throw new Error('Minecraft Services login failed.');
  }
  const mcAccessToken = String(mcData.access_token);
  const expiresInSec = Number(mcData.expires_in || 86400);

  // 4. Verify Minecraft Java Edition ownership entitlement
  const entRes = await fetch('https://api.minecraftservices.com/entitlements/mcstore', {
    headers: { Authorization: `Bearer ${mcAccessToken}`, 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const entData = await entRes.json();
  const items = Array.isArray(entData?.items) ? entData.items : [];
  const ownsMinecraftJava = items.some(
    (item: any) =>
      item?.name === 'product_minecraft' || item?.name === 'game_minecraft'
  );

  if (!ownsMinecraftJava) {
    throw new Error('This Microsoft account does not own Minecraft: Java Edition.');
  }

  // 5. Fetch official Minecraft Java profile (including skins & capes)
  const expiresAt = new Date(Date.now() + expiresInSec * 1000).toISOString();
  const profile = await fetchMojangProfileByToken(mcAccessToken, expiresAt);
  return { profile, mcAccessToken };
}

// 6. Official Microsoft OAuth2 Device Code endpoints (NO fake login when unconfigured)
app.post('/api/auth/device-code', async (_req: Request, res: Response) => {
  const { clientId, issue } = getMicrosoftClientIdStatus();
  if (!clientId) {
    res.status(501).json({
      configured: false,
      issue,
      error:
        issue === 'invalid-format'
          ? 'MICROSOFT_CLIENT_ID does not look like a valid UUID yet. Paste your Entra ID Application (client) ID UUID and restart the server.'
          : 'Add your free Microsoft Entra ID public Client ID UUID as MICROSOFT_CLIENT_ID to enable real Microsoft sign-in.',
    });
    return;
  }

  try {
    const body = new URLSearchParams({
      client_id: clientId,
      scope: 'XboxLive.signin offline_access',
    });
    const upstream = await fetch(
      'https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': USER_AGENT },
        body,
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      }
    );
    const data = await upstream.json();
    if (!upstream.ok) {
      res.status(502).json({
        configured: true,
        error: formatMicrosoftAuthError(
          data?.error_description,
          'Microsoft device-code request was rejected.'
        ),
      });
      return;
    }
    res.json({ configured: true, deviceCode: data });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach Microsoft identity servers.';
    res.status(502).json({ configured: true, error: message });
  }
});

// 7. Automatic polling: Microsoft OAuth -> Xbox Live -> XSTS -> Minecraft Services
app.post('/api/auth/poll', async (req: Request, res: Response) => {
  const { clientId, issue } = getMicrosoftClientIdStatus();
  if (!clientId) {
    res.status(501).json({
      status: 'unconfigured',
      error:
        issue === 'invalid-format'
          ? 'MICROSOFT_CLIENT_ID must be a valid Entra ID Application (client) ID UUID.'
          : 'MICROSOFT_CLIENT_ID is not configured.',
    });
    return;
  }

  const deviceCode = typeof req.body?.deviceCode === 'string' ? req.body.deviceCode.trim() : '';
  if (!deviceCode || deviceCode.length < 10 || deviceCode.length > 2048) {
    res.status(400).json({ status: 'error', error: 'Invalid device code.' });
    return;
  }

  try {
    const body = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      client_id: clientId,
      device_code: deviceCode,
    });
    const tokenRes = await fetch('https://login.microsoftonline.com/consumers/oauth2/v2.0/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': USER_AGENT },
      body,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const tokenData = await tokenRes.json();

    if (!tokenRes.ok) {
      const code = String(tokenData?.error || '');
      if (code === 'authorization_pending') {
        res.json({ status: 'pending' });
        return;
      }
      if (code === 'slow_down') {
        res.json({ status: 'slow_down' });
        return;
      }
      if (code === 'expired_token' || code === 'authorization_declined') {
        res.status(400).json({
          status: 'expired',
          error:
            code === 'authorization_declined'
              ? 'Sign-in was declined on Microsoft.'
              : 'That code expired. Request a fresh code to try again.',
        });
        return;
      }
      res.status(502).json({
        status: 'error',
        error: formatMicrosoftAuthError(
          tokenData?.error_description,
          'Microsoft token exchange failed.'
        ),
      });
      return;
    }

    const msAccessToken = String(tokenData?.access_token || '');
    if (!msAccessToken) {
      res.status(502).json({ status: 'error', error: 'Microsoft did not return an access token.' });
      return;
    }

    const { profile: verifiedProfile, mcAccessToken } = await exchangeMicrosoftForMinecraft(msAccessToken);

    if (authSessions.size >= MAX_AUTH_SESSIONS) {
      const oldest = authSessions.keys().next().value;
      if (oldest) authSessions.delete(oldest);
    }

    const sessionToken = crypto.randomBytes(32).toString('hex');
    authSessions.set(sessionToken, {
      ...verifiedProfile,
      mcAccessToken,
      msRefreshToken: typeof tokenData.refresh_token === 'string' ? tokenData.refresh_token : undefined,
    });

    res.json({
      status: 'authenticated',
      sessionToken,
      account: toPublicAccount(verifiedProfile),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to complete Microsoft sign-in.';
    res.status(502).json({ status: 'error', error: message });
  }
});

// 8. Check active opaque Bearer session
app.get('/api/auth/session', (req: Request, res: Response) => {
  const active = getValidSession(req);
  if (!active) {
    res.json({ account: null });
    return;
  }
  res.json({ account: toPublicAccount(active.session) });
});

// 9. Sign out & revoke in-memory session
app.post('/api/auth/sign-out', (req: Request, res: Response) => {
  const token = extractBearerToken(req);
  if (token) authSessions.delete(token);
  res.json({ signedOut: true });
});

// 10. Official Mojang texture CORS proxy (strictly allowlisted to textures.minecraft.net)
app.get('/api/skins/texture', async (req: Request, res: Response) => {
  const rawUrl = String(req.query.url || '').trim();
  if (!MOJANG_TEXTURE_URL_RE.test(rawUrl)) {
    res.status(400).json({ error: 'Only official textures.minecraft.net URLs are permitted.' });
    return;
  }

  try {
    const upstream = await fetch(rawUrl, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!upstream.ok) {
      res.status(502).json({ error: `Texture download failed with HTTP ${upstream.status}.` });
      return;
    }
    const contentLength = Number(upstream.headers.get('content-length') || 0);
    if (contentLength > MAX_TEXTURE_PROXY_BYTES) {
      res.status(502).json({ error: 'Texture file exceeded size limit.' });
      return;
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    if (buf.length > MAX_TEXTURE_PROXY_BYTES || buf.length < 8 || !buf.subarray(0, 8).equals(PNG_SIGNATURE_BYTES)) {
      res.status(502).json({ error: 'Invalid texture PNG received from Mojang.' });
      return;
    }
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(buf);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to fetch Mojang texture.';
    res.status(502).json({ error: message });
  }
});

// 11. Refresh live Mojang profile (skins + capes) for authenticated session
app.get('/api/skins/profile', async (req: Request, res: Response) => {
  const active = getValidSession(req);
  if (!active) {
    res.status(401).json({ error: 'Sign in with Microsoft first to sync your Mojang profile.' });
    return;
  }

  try {
    const updated = await fetchMojangProfileByToken(active.session.mcAccessToken, active.session.expiresAt);
    authSessions.set(active.token, {
      ...updated,
      mcAccessToken: active.session.mcAccessToken,
      msRefreshToken: active.session.msRefreshToken,
    });
    res.json({ account: toPublicAccount(updated) });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to refresh Mojang profile.';
    res.status(502).json({ error: message });
  }
});

// 12. Upload & apply a validated 64x64 / 64x32 PNG skin to the official Mojang profile
app.post(
  '/api/skins/upload',
  express.json({ limit: '512kb' }),
  async (req: Request, res: Response) => {
    const active = getValidSession(req);
    if (!active) {
      res.status(401).json({ error: 'Sign in with Microsoft first to apply a skin to Mojang.' });
      return;
    }

    const variant = String(req.body?.variant || '').toLowerCase() === 'slim' ? 'slim' : 'classic';
    const imageBase64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
    if (!imageBase64 || !/^[A-Za-z0-9+/=]+$/.test(imageBase64)) {
      res.status(400).json({ error: 'Invalid PNG image payload.' });
      return;
    }

    const pngBuffer = Buffer.from(imageBase64, 'base64');
    const check = validateSkinPngBuffer(pngBuffer);
    if (!check.valid) {
      res.status(400).json({ error: check.error || 'Invalid Minecraft skin PNG.' });
      return;
    }

    try {
      const form = new FormData();
      form.append('variant', variant);
      form.append('file', new Blob([pngBuffer], { type: 'image/png' }), 'skin.png');

      const uploadRes = await fetch('https://api.minecraftservices.com/minecraft/profile/skins', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${active.session.mcAccessToken}`,
          'User-Agent': USER_AGENT,
        },
        body: form,
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });

      if (!uploadRes.ok) {
        res.status(uploadRes.status === 401 ? 401 : 502).json({
          error: `Mojang rejected the skin upload (HTTP ${uploadRes.status}). Verify your session is still active.`,
        });
        return;
      }

      const updated = await fetchMojangProfileByToken(active.session.mcAccessToken, active.session.expiresAt);
      authSessions.set(active.token, {
        ...updated,
        mcAccessToken: active.session.mcAccessToken,
        msRefreshToken: active.session.msRefreshToken,
      });
      res.json({ account: toPublicAccount(updated) });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to upload skin to Mojang.';
      res.status(502).json({ error: message });
    }
  }
);

// 13. Reset active skin back to default Mojang skin
app.post('/api/skins/reset', async (req: Request, res: Response) => {
  const active = getValidSession(req);
  if (!active) {
    res.status(401).json({ error: 'Sign in with Microsoft first to reset your Mojang skin.' });
    return;
  }

  try {
    const resetRes = await fetch('https://api.minecraftservices.com/minecraft/profile/skins/active', {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${active.session.mcAccessToken}`,
        'User-Agent': USER_AGENT,
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!resetRes.ok) {
      res.status(502).json({ error: `Mojang rejected skin reset (HTTP ${resetRes.status}).` });
      return;
    }
    const updated = await fetchMojangProfileByToken(active.session.mcAccessToken, active.session.expiresAt);
    authSessions.set(active.token, {
      ...updated,
      mcAccessToken: active.session.mcAccessToken,
      msRefreshToken: active.session.msRefreshToken,
    });
    res.json({ account: toPublicAccount(updated) });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reset Mojang skin.';
    res.status(502).json({ error: message });
  }
});

// 14. Equip or hide an owned Mojang cape
app.post('/api/skins/cape', async (req: Request, res: Response) => {
  const active = getValidSession(req);
  if (!active) {
    res.status(401).json({ error: 'Sign in with Microsoft first to change your cape.' });
    return;
  }

  const capeId = typeof req.body?.capeId === 'string' && req.body.capeId.trim().length > 0
    ? req.body.capeId.trim()
    : null;

  if (capeId && !/^[a-zA-Z0-9-]{4,80}$/.test(capeId)) {
    res.status(400).json({ error: 'Invalid cape identifier.' });
    return;
  }

  try {
    const capeRes = capeId
      ? await fetch('https://api.minecraftservices.com/minecraft/profile/capes/active', {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${active.session.mcAccessToken}`,
            'Content-Type': 'application/json',
            'User-Agent': USER_AGENT,
          },
          body: JSON.stringify({ capeId }),
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        })
      : await fetch('https://api.minecraftservices.com/minecraft/profile/capes/active', {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${active.session.mcAccessToken}`,
            'User-Agent': USER_AGENT,
          },
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });

    if (!capeRes.ok) {
      res.status(502).json({ error: `Mojang rejected cape update (HTTP ${capeRes.status}).` });
      return;
    }

    const updated = await fetchMojangProfileByToken(active.session.mcAccessToken, active.session.expiresAt);
    authSessions.set(active.token, {
      ...updated,
      mcAccessToken: active.session.mcAccessToken,
      msRefreshToken: active.session.msRefreshToken,
    });
    res.json({ account: toPublicAccount(updated) });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to update cape on Mojang.';
    res.status(502).json({ error: message });
  }
});

// Serves a real, secret-free portable ZIP containing the built web app, src-tauri/ Rust
// backend, build scripts, and GitHub Actions multi-OS workflow for building .exe/.deb/.dmg/.ipa.
app.get('/api/package/zip', async (_req: Request, res: Response) => {
  try {
    const mod = (await import('./scripts/build-portable-zip.mjs')) as {
      buildPortableZipBytes: () => { output: Uint8Array; fileCount: number };
    };
    const { output, fileCount } = mod.buildPortableZipBytes();
    const sha256 = crypto.createHash('sha256').update(output).digest('hex');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="nova-launcher-portable.zip"');
    res.setHeader('X-Archive-Files', String(fileCount));
    res.setHeader('X-Archive-Sha256', sha256);
    res.setHeader('Cache-Control', 'no-store');
    res.send(Buffer.from(output));
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to generate portable ZIP package.';
    res.status(500).json({ error: message });
  }
});

// Unknown API routes return clean JSON 404
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NOVA Launcher server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
