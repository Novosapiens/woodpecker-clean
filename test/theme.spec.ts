/**
 * Theme compatibility tests for woodpecker-clean.css.
 *
 * The theme styles Woodpecker by matching its internal markup (Tailwind class names,
 * route shapes, DOM nesting) and by overriding its --wp-* CSS variables. Neither is a
 * public API, so a Woodpecker release can silently break the theme. These tests catch that:
 *
 *  1. selector coverage   every selector in the theme must match a real element on at least
 *                         one page; a selector that matches nothing is dead (markup changed)
 *  2. variable coverage   every --wp-* variable the theme overrides must still be used by
 *                         Woodpecker's own stylesheet (token renamed or removed upstream)
 *  3. intent checks       computed styles for the theme's key effects (status stripes, navbar,
 *                         tabs, sidebar), plus layout sanity (no horizontal overflow)
 *
 * Screenshots of every page in light and dark mode are written to test-results/screens.
 */
import { test, expect, type Page } from '@playwright/test';
import { readFileSync, mkdirSync, appendFileSync, existsSync } from 'node:fs';
import type { Seed } from './seed.ts';

const seed: Seed = JSON.parse(readFileSync('test/.auth/seed.json', 'utf8'));
const THEMES = ['light', 'dark'] as const;
const SCREEN_DIR = 'test-results/screens';
// With UPDATE_SCREENSHOTS=1, these pages are also saved to docs/screenshots for the README.
const README_SHOTS = new Set(['pipelines', 'pipeline-failure', 'branches', 'admin-agents', 'login', 'active-pipelines']);
async function shoot(page: Page, name: string, theme: string) {
  mkdirSync(SCREEN_DIR, { recursive: true });
  await page.screenshot({ path: `${SCREEN_DIR}/${name}-${theme}.png` });
  if (process.env.UPDATE_SCREENSHOTS && README_SHOTS.has(name)) {
    mkdirSync('docs/screenshots', { recursive: true });
    await page.screenshot({ path: `docs/screenshots/${name}-${theme}.png` });
  }
}

const r = `/repos/${seed.repoId}`;
const P = seed.pipelines;
const PAGES: { name: string; path: string; waitFor?: string; empty?: boolean }[] = [
  { name: 'repos', path: '/repos', waitFor: 'a[href^="/repos/"]' },
  { name: 'repo-add', path: '/repos/add' },
  { name: 'pipelines', path: r, waitFor: 'a[href*="/pipeline/"]' },
  { name: 'branches', path: `${r}/branches`, waitFor: 'a[href*="/branches/"]' },
  { name: 'branch', path: `${r}/branches/feature%2Fdark-mode`, waitFor: 'a[href*="/pipeline/"]' },
  { name: 'pull-requests', path: `${r}/pull-requests`, waitFor: 'a[href*="/pull-requests/"]' },
  { name: 'pull-request', path: `${r}/pull-requests/1`, waitFor: 'a[href*="/pipeline/"]' },
  { name: 'pipeline-success', path: `${r}/pipeline/${P.success}` },
  { name: 'pipeline-failure', path: `${r}/pipeline/${P.failure}`, waitFor: '[class*="font-mono"]' },
  { name: 'pipeline-running', path: `${r}/pipeline/${P.running}` },
  { name: 'pipeline-pending', path: `${r}/pipeline/${P.pending}` },
  { name: 'pipeline-killed', path: `${r}/pipeline/${P.killed}` },
  { name: 'pipeline-blocked', path: `${r}/pipeline/${P.pr}` },
  { name: 'pipeline-error', path: `${r}/pipeline/${P.error}` },
  { name: 'pipeline-errors-tab', path: `${r}/pipeline/${P.error}/errors` },
  { name: 'pipeline-config', path: `${r}/pipeline/${P.success}/config`, waitFor: 'main [class*="overflow-hidden"] > button' },
  { name: 'pipeline-changed-files', path: `${r}/pipeline/${P.pr}/changed-files` },
  { name: 'pipeline-debug', path: `${r}/pipeline/${P.success}/debug` },
  { name: 'manual', path: `${r}/manual` },
  { name: 'repo-settings', path: `${r}/settings` },
  { name: 'repo-secrets', path: `${r}/settings/secrets` },
  { name: 'repo-registries', path: `${r}/settings/registries` },
  { name: 'repo-crons', path: `${r}/settings/crons` },
  { name: 'repo-badge', path: `${r}/settings/badge` },
  { name: 'repo-actions', path: `${r}/settings/actions` },
  { name: 'org', path: `/orgs/${seed.orgId}`, waitFor: 'a[href^="/repos/"]' },
  { name: 'org-settings', path: `/orgs/${seed.orgId}/settings` },
  { name: 'admin', path: '/admin' },
  { name: 'admin-repos', path: '/admin/repos' },
  { name: 'admin-users', path: '/admin/users' },
  { name: 'admin-orgs', path: '/admin/orgs' },
  { name: 'admin-agents', path: '/admin/agents', waitFor: 'span[class*="inline-flex"] > [class*="rounded-l-full"] + span' },
  { name: 'admin-queue', path: '/admin/queue' },
  { name: 'admin-forges', path: '/admin/forges' },
  { name: 'user', path: '/user' },
  { name: 'user-secrets', path: '/user/secrets' },
  { name: 'user-cli', path: '/user/cli-and-api' },
  // Woodpecker shows an empty page with an error toast for unknown objects.
  { name: 'not-found', path: '/this/page/does-not-exist', waitFor: '.vue-notification', empty: true },
];

// Status colours from the theme (light and dark share them).
const STATUS = {
  running: 'rgb(59, 130, 246)',
  success: 'rgb(22, 163, 74)',
  failure: 'rgb(220, 38, 38)',
  killed: 'rgb(161, 161, 170)',
  pending: 'rgb(234, 179, 8)',
};

// --- helpers ------------------------------------------------------------------

/** Selector list of the theme, parsed by the browser's own CSS parser. */
const THEME_CSS = readFileSync('woodpecker-clean.css', 'utf8').replace(/@import[^;]+;/g, '');
async function themeSelectors(page: Page): Promise<string[]> {
  return page.evaluate((css) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    const out: string[] = [];
    const split = (text: string) => {
      const parts: string[] = [];
      let depth = 0;
      let cur = '';
      for (const ch of text) {
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; } else cur += ch;
      }
      parts.push(cur.trim());
      return parts;
    };
    const walk = (rules: CSSRuleList) => {
      for (const rule of rules) {
        if (rule instanceof CSSStyleRule) out.push(...split(rule.selectorText));
        else if ('cssRules' in rule) walk((rule as CSSGroupingRule).cssRules);
      }
    };
    walk(sheet.cssRules);
    return [...new Set(out)];
  }, THEME_CSS);
}

/** Strip states/pseudo-elements so a selector can be tested with querySelector. */
function matchable(sel: string): string | null {
  if (/::(-webkit-scrollbar|selection)/.test(sel)) return null; // not DOM-matchable
  if (/^([a-z]+|\*|:root|html|body)$/.test(sel)) return null; // plain element rules don't depend on Woodpecker markup
  const s = sel
    .replace(/::?(before|after)\b/g, '')
    .replace(/:(hover|focus|focus-visible|focus-within|active)\b/g, '')
    .trim();
  return s || null;
}

async function openPage(page: Page, path: string, theme: string, waitFor?: string, empty = false) {
  await page.addInitScript((t) => localStorage.setItem('woodpecker:theme', t), theme);
  await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await page.locator('#app > *').first().waitFor();
  expect(await page.evaluate(() => [...document.styleSheets].some((s) => s.href?.endsWith('/assets/custom.css'))),
    'custom.css is not loaded: is WOODPECKER_CUSTOM_CSS_FILE set?').toBe(true);
  // Routes are lazy-loaded: wait until the page has real content (a blank page also fails here).
  if (!empty) await page.waitForFunction(() => {
    const root = document.querySelector('main') ?? document.querySelector('#app');
    return ((root as HTMLElement | null)?.innerText.trim().length ?? 0) > 20;
  }, undefined, { timeout: 15_000 });
  if (waitFor) await page.locator(waitFor).first().waitFor({ timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400); // let async lists render
}

// --- 1 + 3: walk every page in both themes --------------------------------------

// Matches are appended to a file so the final report survives worker restarts after a failure.
const HITS_FILE = 'test-results/selector-hits.jsonl';
const record = (pageName: string, matched: string[]) => {
  mkdirSync('test-results', { recursive: true });
  appendFileSync(HITS_FILE, JSON.stringify({ page: pageName, matched }) + '\n');
};
async function matchedSelectors(page: Page): Promise<string[]> {
  const sels = (await themeSelectors(page)).map(matchable).filter((s): s is string => !!s);
  return page.evaluate((list) => list.filter((s) => {
    try { return document.querySelector(s) !== null; } catch { return false; }
  }), sels);
}

for (const theme of THEMES) {
  for (const p of PAGES) {
    test(`${theme} · ${p.name}`, async ({ page }) => {
      await openPage(page, p.path, theme, p.waitFor, p.empty);
      record(p.name, await matchedSelectors(page));

      // Nothing should scroll sideways.
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, 'page overflows horizontally').toBeLessThanOrEqual(0);

      await shoot(page, p.name, theme);
    });
  }
}

test('logged-out login page renders with the theme', async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await ctx.newPage();
  for (const theme of THEMES) {
    await openPage(page, '/login', theme);
    await expect(page.getByRole('button', { name: /forgejo/i })).toBeVisible();
    const font = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
    expect(font).toContain('Inter');
    // Woodpecker draws a white logo on the primary colour; the theme makes that panel light,
    // so the logo must be recoloured or it disappears.
    const logo = await page.locator('div[class*="bg-wp-primary-200"] > svg').evaluate((svg) => ({
      fill: getComputedStyle(svg).fill,
      bg: getComputedStyle(svg.parentElement!).backgroundColor,
    }));
    expect(logo.fill, 'login logo is invisible against its panel').not.toBe(logo.bg);
    record('login', await matchedSelectors(page));
    await shoot(page, 'login', theme);
  }
  await ctx.close();
});

test('active pipelines sidebar', async ({ page }) => {
  for (const theme of THEMES) {
    await openPage(page, '/repos', theme);
    const aside = page.locator('main > aside');
    // The sidebar remembers whether it is open, so only open it when it is closed.
    if (!(await aside.isVisible())) await page.locator('.active-pipelines-toggle').click();
    await aside.locator('a[href*="/pipeline/"]').first().waitFor();
    const before = await aside.evaluate((el) => getComputedStyle(el, '::before').content);
    expect(before).toBe('"Active pipelines"');
    const stripe = await aside.locator(`a[href$="/pipeline/${P.running}"]`).evaluate((el) => getComputedStyle(el).boxShadow);
    expect(stripe).toContain(STATUS.running);
    record('active-pipelines', await matchedSelectors(page));
    await shoot(page, 'active-pipelines', theme);
  }
});

test('pipeline list: status stripe colour per state', async ({ page }) => {
  await openPage(page, r, 'light', 'a[href*="/pipeline/"]');
  const stripe = (n: number) =>
    page.locator(`.space-y-4 > a[href$="/pipeline/${n}"]`).evaluate((el) => getComputedStyle(el).boxShadow);
  expect(await stripe(P.success)).toContain(STATUS.success);
  expect(await stripe(P.failure)).toContain(STATUS.failure);
  expect(await stripe(P.running)).toContain(STATUS.running);
  expect(await stripe(P.killed)).toContain(STATUS.killed);
  expect(await stripe(P.error)).toContain(STATUS.failure);
  expect(await stripe(P.pending)).toContain(STATUS.pending);
  // The theme turns Woodpecker's status bar into an 8px dot and hides the status icon by position;
  // check the dot really is the status bar (coloured through --wp-* -> --ui-*), not some other element.
  for (const [n, colour] of [[P.success, STATUS.success], [P.failure, STATUS.failure], [P.running, STATUS.running]] as const) {
    const dot = page.locator(`.space-y-4 > a[href$="/pipeline/${n}"] > div:first-child > div:first-child`);
    await expect(dot).toHaveCSS('width', '8px');
    await expect(dot).toHaveCSS('background-color', colour);
  }
  // the list gets its "Pipeline" header
  const header = await page.locator('.space-y-4:has(> a[href*="/pipeline/"])').first()
    .evaluate((el) => getComputedStyle(el, '::before').content);
  expect(header).toBe('"Pipeline"');
});

test('navbar, tabs and surfaces use theme tokens', async ({ page }) => {
  for (const theme of THEMES) {
    await openPage(page, r, theme, 'a[href*="/pipeline/"]');
    const tokens = await page.evaluate(() => {
      const cs = getComputedStyle(document.documentElement);
      const probe = document.createElement('div');
      document.body.append(probe);
      const resolve = (v: string) => { probe.style.color = cs.getPropertyValue(v); return getComputedStyle(probe).color; };
      const out = { surface: resolve('--ui-surface'), text: resolve('--ui-text'), panel: resolve('--ui-panel') };
      probe.remove();
      return out;
    });
    const nav = page.locator('nav:has(.navbar-link)');
    await expect(nav).toHaveCSS('background-color', tokens.surface);
    await expect(page.locator('.app').first()).toHaveCSS('border-radius', '14px');
    await expect(page.locator('.app').first()).toHaveCSS('background-color', tokens.panel);
    const activeTab = page.locator('main header a[class*="border-b-2"][aria-current="page"]').first();
    await expect(activeTab).toHaveCSS('border-bottom-color', tokens.text);
    await expect(page.locator('main header h1').first()).toHaveCSS('white-space', 'nowrap');
  }
});

test('narrow viewport has no horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/repos', r, `${r}/branches`, `${r}/pipeline/${P.failure}`]) {
    await openPage(page, path, 'light');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${path} overflows at 390px`).toBeLessThanOrEqual(0);
  }
});

// --- 2: --wp-* variables still exist upstream ------------------------------------

test('every overridden --wp-* variable still exists in Woodpecker', async ({ page }) => {
  await openPage(page, '/repos', 'light');
  const { overridden, defined, used } = await page.evaluate(async () => {
    const custom = await (await fetch('/assets/custom.css')).text();
    const overridden = [...new Set([...custom.matchAll(/(--wp-[a-z0-9-]+)\s*:/g)].map((m) => m[1]))];
    let upstream = '';
    for (const s of document.styleSheets) {
      if (s.href && !s.href.endsWith('/assets/custom.css')) upstream += await (await fetch(s.href)).text();
    }
    for (const el of document.querySelectorAll('style')) upstream += el.textContent;
    const names = (re: RegExp) => [...new Set([...upstream.matchAll(re)].map((m) => m[1]))];
    return { overridden, defined: names(/(--wp-[a-z0-9-]+)\s*:/g), used: names(/var\((--wp-[a-z0-9-]+)/g) };
  });
  // Unused-but-defined tokens are harmless (Woodpecker may start using them again): report only.
  const unused = overridden.filter((v) => defined.includes(v) && !used.includes(v));
  if (unused.length) test.info().annotations.push({ type: 'unused upstream', description: unused.join(', ') });
  const missing = overridden.filter((v) => !defined.includes(v));
  expect(missing, `theme overrides variables Woodpecker does not define (renamed or removed?)`).toEqual([]);
});

// --- 1: report -------------------------------------------------------------------

test('every theme selector matches something', async ({ page }) => {
  expect(existsSync(HITS_FILE), 'page tests ran first').toBe(true);
  const hits = new Set(readFileSync(HITS_FILE, 'utf8').trim().split('\n').flatMap((l) => JSON.parse(l).matched));
  await openPage(page, '/repos', 'light');
  const selectors = await themeSelectors(page);
  const dead = selectors
    .map((s) => ({ s, m: matchable(s) }))
    .filter(({ m }) => m && !hits.has(m))
    .map(({ s }) => s);
  expect(dead, `${dead.length} selector(s) matched no element on any page`).toEqual([]);
});
