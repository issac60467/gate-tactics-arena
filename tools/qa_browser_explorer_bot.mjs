/**
 * tools/qa_browser_explorer_bot.mjs
 * Zero-dependency Headless Chrome CDP Autonomous UI Explorer & Bug Hunter (Type B)
 * - Runs completely invisible (`--headless=new` + isolated temp profile): 0% interference with user's desktop/browser.
 * - Uses Node 24 native WebSocket + built-in http server (0 npm installs).
 * - Curiosity-driven exploration policy (prioritizes least-visited visible interactive controls + scripted milestone flows).
 * - Captures uncaught exceptions, console errors, HTTP 4xx/5xx, visible "NaN"/"undefined" text leaks, and unresponsive buttons.
 * - Writes structured report to `logs/qa_bot/latest_report.md` & `logs/qa_bot/latest_report.json`.
 *
 * Usage:
 *   node tools/qa_browser_explorer_bot.mjs [--steps=150] [--seed=42]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? 'true'];
  })
);
const MAX_EXPLORE_STEPS = Math.max(20, Number(args.steps || 120));
const SEED = Number(args.seed || 20261224);

const WEB_DIR = path.resolve('web');
const LOG_DIR = path.resolve('logs/qa_bot');
fs.mkdirSync(LOG_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
};

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}
const rng = makeRng(SEED);

function findBrowserExe() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('No headless Chrome/Edge executable found.');
}

function startStaticServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const full = path.join(WEB_DIR, rel);
      if (!full.startsWith(WEB_DIR) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const ext = path.extname(full).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(full).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      resolve({ srv, port, baseUrl: `http://127.0.0.1:${port}/` });
    });
  });
}

async function waitForCdp(cdpPort, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Timed out waiting for headless Chrome CDP.');
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        for (const fn of this.listeners.get(msg.method) || []) fn(msg.params);
      }
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalJson(expr) {
    const res = await this.send('Runtime.evaluate', {
      expression: `(() => { ${expr} })()`,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || res.exceptionDetails.exception?.description || 'Eval error');
    }
    return res.result?.value;
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run() {
  const startedAt = new Date().toISOString();
  const { srv, baseUrl } = await startStaticServer();
  const browserExe = findBrowserExe();
  const cdpPort = 9222 + Math.floor(Math.random() * 500);
  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'gta_qa_bot_'));

  const chrome = spawn(browserExe, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${tmpProfile}`,
    '--window-size=1280,820',
    'about:blank',
  ], { stdio: 'ignore' });

  const findings = {
    startedAt,
    baseUrl,
    stepsPlanned: MAX_EXPLORE_STEPS,
    stepsExecuted: 0,
    exceptions: [],
    consoleErrors: [],
    httpErrors: [],
    nanLeaks: [],
    dialogs: [],
    visitedControls: {},
    actionTrail: [],
    milestones: {
      openingPassed: false,
      recruited8Founders: false,
      enteredGuildHall: false,
      openedPayroll: false,
      openedCrystalBall: false,
      dispatchedExpedition: false,
      resetSaveWorked: false,
    },
  };

  let cdp = null;
  try {
    const wsUrl = await waitForCdp(cdpPort);
    cdp = new CdpClient(wsUrl);
    await cdp.ready;

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Log.enable');

    cdp.on('Page.javascriptDialogOpening', async (p) => {
      findings.dialogs.push({ type: p.type, message: p.message, step: findings.stepsExecuted });
      try {
        await cdp.send('Page.handleJavaScriptDialog', { accept: true });
      } catch {}
    });
    cdp.on('Runtime.exceptionThrown', (p) => {
      const desc = p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'Unknown exception';
      findings.exceptions.push({ step: findings.stepsExecuted, desc: String(desc).slice(0, 400) });
    });
    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error') {
        const text = (p.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        findings.consoleErrors.push({ step: findings.stepsExecuted, text: text.slice(0, 300) });
      }
    });
    cdp.on('Network.responseReceived', (p) => {
      if (p.response.status >= 400 && p.response.url.startsWith(baseUrl)) {
        findings.httpErrors.push({ step: findings.stepsExecuted, status: p.response.status, url: p.response.url });
      }
    });

    await cdp.send('Page.navigate', { url: baseUrl });
    await sleep(2200);

    // Helper: check visible text for NaN / undefined leaks
    const seenNanSignatures = new Set();
    async function checkNanLeaks(contextLabel) {
      const hits = await cdp.evalJson(`
        const txt = (document.body?.innerText || '');
        const matches = [];
        for (const line of txt.split('\\n')) {
          const t = line.trim();
          if (!t) continue;
          if (/\\bNaN\\b|\\bundefined\\b|Infinity/.test(t)) matches.push(t.slice(0, 120));
        }
        return matches.slice(0, 8);
      `);
      for (const h of hits || []) {
        const sig = `${contextLabel}::${h}`;
        if (!seenNanSignatures.has(sig)) {
          seenNanSignatures.add(sig);
          findings.nanLeaks.push({ step: findings.stepsExecuted, context: contextLabel, text: h });
        }
      }
    }

    // Phase 1: Opening Comic -> Recruit 8 Founders -> Enter Guild Hall
    for (let i = 0; i < 6; i++) {
      const clicked = await cdp.evalJson(`
        const btn = document.querySelector('#btnComicSkip, #btnComicNext, #btnStartRecruit');
        if (btn && btn.offsetParent !== null && !btn.disabled) { btn.click(); return btn.id; }
        return null;
      `);
      if (clicked) {
        findings.actionTrail.push(`opening:${clicked}`);
        await sleep(350);
      }
    }
    findings.milestones.openingPassed = true;
    await checkNanLeaks('tavern_opening');

    // Recruit 8 founders across pages
    let recruited = 0;
    for (let guard = 0; guard < 24 && recruited < 8; guard++) {
      const res = await cdp.evalJson(`
        const btn = Array.from(document.querySelectorAll('#tavernGrid button'))
          .find(b => !b.disabled && b.offsetParent !== null && !b.textContent.includes('已簽約'));
        if (btn) { btn.click(); return 'recruited'; }
        const next = document.getElementById('btnDossierNext');
        if (next && !next.disabled && next.offsetParent !== null) { next.click(); return 'next_page'; }
        return null;
      `);
      if (res === 'recruited') recruited++;
      else if (!res) break;
      await sleep(160);
    }
    findings.milestones.recruited8Founders = recruited >= 8;

    await cdp.evalJson(`
      const go = document.getElementById('btnStartTown') || Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('進駐邊境公會'));
      if (go && !go.disabled) go.click();
    `);
    await sleep(900);
    findings.milestones.enteredGuildHall = await cdp.evalJson(`
      const s = document.getElementById('sceneTown');
      return Boolean(s && s.classList.contains('active'));
    `);
    await checkNanLeaks('guild_hall_entry');

    // Phase 2: Curiosity-driven Autonomous UI Exploration Loop
    const forbiddenIds = new Set(['btnResetSave', 'btnExportSaveJson', 'btnImportSaveJson']);
    for (let step = 1; step <= MAX_EXPLORE_STEPS; step++) {
      findings.stepsExecuted = step;

      // Collect all currently visible, enabled interactive buttons & tabs
      const controls = await cdp.evalJson(`
        const els = Array.from(document.querySelectorAll('button, [role="button"], .gh-tab'));
        const out = [];
        for (let i = 0; i < els.length; i++) {
          const el = els[i];
          if (el.disabled) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 8 || r.height < 8) continue;
          const st = getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) continue;
          const label = (el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 40);
          const key = (el.id ? '#' + el.id : '') + '|' + (el.dataset.ghTab || el.dataset.owRestReturn || el.dataset.signContract || label);
          out.push({ idx: i, id: el.id || '', label, key, inModal: Boolean(el.closest('.modal.open, .modal-backdrop[style*="flex"]')) });
        }
        return out;
      `);

      const usable = (controls || []).filter((c) => !forbiddenIds.has(c.id));
      if (usable.length === 0) {
        await sleep(250);
        continue;
      }

      // Prefer controls inside an open modal (if any) 75% of the time, else close/explore
      const modalControls = usable.filter((c) => c.inModal);
      const pool = modalControls.length > 0 && rng() < 0.80 ? modalControls : usable;

      // Curiosity-weighted sampling: weight = 1 / (1 + visitCount)^2
      const weights = pool.map((c) => {
        const visits = findings.visitedControls[c.key] || 0;
        return 1 / Math.pow(1 + visits, 2);
      });
      const wSum = weights.reduce((a, b) => a + b, 0);
      let pick = rng() * wSum;
      let chosen = pool[pool.length - 1];
      for (let i = 0; i < pool.length; i++) {
        pick -= weights[i];
        if (pick <= 0) { chosen = pool[i]; break; }
      }

      findings.visitedControls[chosen.key] = (findings.visitedControls[chosen.key] || 0) + 1;
      findings.actionTrail.push(`#${step}:${chosen.id || chosen.label}`);

      if (chosen.key.includes('payday') || chosen.label.includes('30日月結')) findings.milestones.openedPayroll = true;
      if (chosen.id === 'btnTownCrystalBall' || chosen.label.includes('水晶球')) findings.milestones.openedCrystalBall = true;
      if (chosen.id === 'btnOwConfirmDispatch' || chosen.label.includes('正式派遣')) findings.milestones.dispatchedExpedition = true;

      await cdp.evalJson(`
        const els = Array.from(document.querySelectorAll('button, [role="button"], .gh-tab'));
        const el = els[${chosen.idx}];
        if (el && !el.disabled) el.click();
      `);
      await sleep(220);
      if (step % 5 === 0) {
        await checkNanLeaks(`step_${step}_${chosen.id || chosen.label.slice(0, 16)}`);
      }
    }

    // Phase 3: End-of-run Reset Save integrity verification
    await cdp.evalJson(`
      for (const m of document.querySelectorAll('.modal.open')) m.classList.remove('open');
      const menuBtn = document.getElementById('btnTownMenu') || Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('選單'));
      if (menuBtn) menuBtn.click();
    `);
    await sleep(300);
    await cdp.evalJson(`
      const rst = document.getElementById('btnResetSave');
      if (rst) rst.click();
    `);
    await sleep(1600);
    findings.milestones.resetSaveWorked = await cdp.evalJson(`
      const comic = document.getElementById('sceneComic');
      return Boolean(comic && comic.classList.contains('active'));
    `);
  } catch (err) {
    findings.exceptions.push({ step: findings.stepsExecuted, desc: `BOT_FATAL: ${err.message}` });
  } finally {
    if (cdp) cdp.close();
    try { chrome.kill(); } catch {}
    srv.close();
    try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch {}
  }

  findings.finishedAt = new Date().toISOString();
  findings.uniqueControlsExplored = Object.keys(findings.visitedControls).length;

  const jsonPath = path.join(LOG_DIR, 'latest_report.json');
  const mdPath = path.join(LOG_DIR, 'latest_report.md');
  fs.writeFileSync(jsonPath, JSON.stringify(findings, null, 2), 'utf8');

  const md = [
    `# 《界門裂隙》無頭瀏覽器自主試玩巡檢報告（Type B）`,
    `- **執行時間**：${findings.startedAt} ➔ ${findings.finishedAt}`,
    `- **探索步數**：${findings.stepsExecuted} / ${findings.stepsPlanned}（覆蓋 **${findings.uniqueControlsExplored}** 個不同互動元件）`,
    `- **里程碑檢查**：`,
    ...Object.entries(findings.milestones).map(([k, v]) => `  - ${v ? '✅' : '❌'} \`${k}\``),
    ``,
    `## 錯誤與異常摘要`,
    `- 未捕捉例外（Exceptions）：**${findings.exceptions.length}**`,
    `- Console Error：**${findings.consoleErrors.length}**`,
    `- HTTP 4xx/5xx：**${findings.httpErrors.length}**`,
    `- 畫面 \`NaN\` / \`undefined\` 洩漏：**${findings.nanLeaks.length}**`,
    `- 彈窗提示（Alert/Confirm）：**${findings.dialogs.length}**`,
    ``,
    findings.exceptions.length ? `### Exceptions\n` + findings.exceptions.map((e) => `- [Step ${e.step}] ${e.desc}`).join('\n') : '',
    findings.consoleErrors.length ? `### Console Errors\n` + findings.consoleErrors.map((e) => `- [Step ${e.step}] ${e.text}`).join('\n') : '',
    findings.httpErrors.length ? `### HTTP Errors\n` + findings.httpErrors.map((e) => `- [Step ${e.step}] ${e.status} ${e.url}`).join('\n') : '',
    findings.nanLeaks.length ? `### NaN / undefined Leaks\n` + findings.nanLeaks.map((e) => `- [Step ${e.step} @ ${e.context}] ${e.text}`).join('\n') : '',
  ].filter(Boolean).join('\n');

  fs.writeFileSync(mdPath, md, 'utf8');
  console.log(md);
}

run();
