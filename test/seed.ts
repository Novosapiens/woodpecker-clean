/**
 * Playwright global setup: logs into the test Woodpecker through Forgejo OAuth and
 * seeds repositories and pipelines in every interesting state, so that every page the
 * theme touches has real content. Idempotent: re-runs skip seeding when data exists.
 *
 * Writes test/.auth/state.json (browser session) and test/.auth/seed.json (ids).
 */
import { chromium, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { WOODPECKER_URL as WP, FORGEJO_URL, CHROMIUM_ARGS } from './env.ts';

const FORGEJO = FORGEJO_URL;
const FJ_AUTH = 'Basic ' + Buffer.from('wpadmin:wpadmin-password-1').toString('base64');
const AUTH_DIR = 'test/.auth';

export interface Seed {
  repoId: number;
  orgId: number;
  orgRepoId: number;
  pipelines: Record<'success' | 'failure' | 'killed' | 'branch' | 'pr' | 'error' | 'tag' | 'running' | 'pending', number>;
}

async function fj(method: string, path: string, body?: unknown) {
  const res = await fetch(`${FORGEJO}/api/v1${path}`, {
    method,
    headers: { Authorization: FJ_AUTH, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok && res.status !== 409 && res.status !== 422) {
    throw new Error(`forgejo ${method} ${path}: ${res.status} ${await res.text()}`);
  }
  return res.status === 204 ? null : res.json().catch(() => null);
}

function makeWp(token: string) {
  return async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${WP}/api${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`woodpecker ${method} ${path}: ${res.status} ${await res.text()}`);
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  };
}

async function login(page: Page) {
  await page.goto(`${WP}/login`);
  // Woodpecker shows one button per forge; Forgejo's login form follows.
  await page.getByRole('button', { name: /forgejo/i }).first().click();
  await page.waitForURL(/forgejo:3100/);
  if (await page.locator('#user_name').isVisible().catch(() => false)) {
    await page.fill('#user_name', 'wpadmin');
    await page.fill('#password', 'wpadmin-password-1');
    await page.locator('form button.primary, form button[type=submit]').first().click();
  }
  const authorize = page.locator('#authorize-app, button[name=granted][value=true]');
  await Promise.race([
    page.waitForURL(new RegExp(`^${WP}`), { timeout: 30_000 }),
    authorize.first().waitFor({ timeout: 30_000 }).then(() => authorize.first().click()),
  ]);
  await page.waitForURL(new RegExp(`^${WP}/(?!login)`), { timeout: 30_000 });
}

const CONFIG = `skip_clone: true
steps:
  - name: build
    image: alpine:3.20
    commands:
      - echo "building $\${CI_COMMIT_SHA}"
      - 'case "$\${CI_COMMIT_MESSAGE}" in *"[fail]"*) echo "error: tests failed" >&2; exit 1;; esac'
      - 'case "$\${CI_COMMIT_MESSAGE}" in *"[slow]"*) sleep 21600;; esac'
  - name: test
    image: alpine:3.20
    commands:
      - for i in 1 2 3 4 5; do echo "test case $i ok"; done
`;
const LINT = `skip_clone: true
steps:
  - name: lint
    image: alpine:3.20
    commands:
      - echo lint ok
      - 'case "$\${CI_COMMIT_MESSAGE}" in *"[slow]"*) sleep 21600;; esac'
`;

const b64 = (s: string) => Buffer.from(s).toString('base64');

async function commit(repo: string, branch: string, message: string, files: Record<string, string>) {
  const shas = new Map<string, string>();
  for (const path of Object.keys(files)) {
    const res = await fetch(`${FORGEJO}/api/v1/repos/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`, {
      headers: { Authorization: FJ_AUTH },
    });
    if (res.ok) shas.set(path, ((await res.json()) as any).sha);
  }
  await fj('POST', `/repos/${repo}/contents`, {
    branch,
    message,
    files: Object.entries(files).map(([path, content]) => ({
      operation: shas.has(path) ? 'update' : 'create',
      path,
      content: b64(content),
      ...(shas.has(path) ? { sha: shas.get(path) } : {}),
    })),
  });
}

export default async function globalSetup() {
  mkdirSync(AUTH_DIR, { recursive: true });
  const browser = await chromium.launch({ args: CHROMIUM_ARGS });
  const page = await browser.newPage();
  await login(page);
  await page.context().storageState({ path: `${AUTH_DIR}/state.json` });

  const seedFile = `${AUTH_DIR}/seed.json`;
  if (existsSync(seedFile)) {
    const seed = JSON.parse(readFileSync(seedFile, 'utf8')) as Seed;
    const check = await page.request.get(`${WP}/api/repos/${seed.repoId}/pipelines/${seed.pipelines.running}`);
    const running = check.ok() && (await check.json()).status === 'running';
    await browser.close();
    if (running) return;
    throw new Error('Seeded data is stale or from another stack. Reset with: npm run stack:down && rm -rf test/.auth && npm run stack:up');
  }

  const token: string = await page.evaluate(async () => {
    const res = await fetch('/api/user/token', {
      method: 'POST',
      headers: { 'X-CSRF-TOKEN': (window as any).WOODPECKER_CSRF },
    });
    return res.text();
  });
  await browser.close();
  const wp = makeWp(token.trim());

  // --- Forge content -------------------------------------------------------
  await fj('POST', '/user/repos', { name: 'demo', auto_init: true, default_branch: 'main', description: 'Theme test repo' });
  await fj('POST', '/orgs', { username: 'acme', visibility: 'public' });
  await fj('POST', '/orgs/acme/repos', { name: 'website', auto_init: true, default_branch: 'main' });

  await wp('GET', '/user/repos?all=true');
  const forgeRepos: any[] = await wp('GET', '/user/repos?all=true');
  const activate = async (full: string) => {
    const r = forgeRepos.find((x) => x.full_name === full);
    if (!r) throw new Error(`repo ${full} not visible to woodpecker`);
    return (await wp('POST', `/repos?forge_remote_id=${r.forge_remote_id}`)) as any;
  };
  const repo = await activate('wpadmin/demo');
  const orgRepo = await activate('acme/website');
  await wp('PATCH', `/repos/${repo.id}`, { require_approval: 'pull_requests', cancel_previous_pipeline_events: [] });

  await wp('POST', `/repos/${repo.id}/secrets`, { name: 'deploy_token', value: 'x', events: ['push', 'tag'] });
  await wp('POST', `/repos/${repo.id}/cron`, { name: 'nightly', schedule: '@daily', branch: 'main' });
  await wp('POST', `/repos/${repo.id}/registries`, { address: 'registry.example.test', username: 'bot', password: 'x' }).catch(() => {});

  // --- Pipelines -------------------------------------------------------------
  const latest = async (id: number) => ((await wp('GET', `/repos/${id}/pipelines?perPage=1`)) as any[])[0]?.number ?? 0;
  const waitFor = async (id: number, after: number, statuses: string[]) => {
    for (let i = 0; i < 180; i++) {
      const list: any[] = await wp('GET', `/repos/${id}/pipelines?perPage=5`);
      const p = list.find((x) => x.number > after);
      if (p && statuses.includes(p.status)) return p.number as number;
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error(`pipeline after #${after} never reached ${statuses.join('/')}`);
  };
  const step = async (id: number, statuses: string[], action: () => Promise<unknown>) => {
    const before = await latest(id);
    await action();
    return waitFor(id, before, statuses);
  };
  // Branch/tag creation also fires push events; wait until nothing is queued or running.
  const settle = async (id: number) => {
    for (let i = 0; i < 180; i++) {
      const list: any[] = await wp('GET', `/repos/${id}/pipelines?perPage=20`);
      if (!list.some((x) => ['pending', 'running'].includes(x.status))) return;
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error('pipelines never settled');
  };

  const R = 'wpadmin/demo';
  const p: Partial<Seed['pipelines']> = {};
  p.success = await step(repo.id, ['success'], () =>
    commit(R, 'main', 'Add CI configuration', { '.woodpecker/ci.yaml': CONFIG, '.woodpecker/lint.yaml': LINT }));
  // Branches and the tag start from this green commit so their pipelines are quick.
  await fj('POST', `/repos/${R}/branches`, { new_branch_name: 'feature/dark-mode', old_branch_name: 'main' });
  await fj('POST', `/repos/${R}/branches`, { new_branch_name: 'broken-config', old_branch_name: 'main' });
  p.tag = await step(repo.id, ['success'], () => fj('POST', `/repos/${R}/tags`, { tag_name: 'v1.0.0', target: 'main' }));
  await settle(repo.id);

  await step(orgRepo.id, ['success', 'failure'], () =>
    commit('acme/website', 'main', 'Add CI configuration', { '.woodpecker.yaml': LINT }));

  p.failure = await step(repo.id, ['failure'], () =>
    commit(R, 'main', 'Refactor config parser [fail]', { 'src/parser.txt': 'v2' }));
  p.killed = await step(repo.id, ['running'], () =>
    commit(R, 'main', 'Bump dependencies [slow]', { 'deps.txt': 'v2' }));
  await wp('POST', `/repos/${repo.id}/pipelines/${p.killed}/cancel`);
  await waitFor(repo.id, p.killed - 1, ['killed']);

  p.branch = await step(repo.id, ['success'], () =>
    commit(R, 'feature/dark-mode', 'Add dark mode toggle to the settings page', { 'ui/theme.txt': 'dark' }));
  p.pr = await step(repo.id, ['blocked'], () =>
    fj('POST', `/repos/${R}/pulls`, { head: 'feature/dark-mode', base: 'main', title: 'Add dark mode toggle', body: 'Closes #1' }));
  p.error = await step(repo.id, ['error'], () =>
    commit(R, 'broken-config', 'Break the pipeline config', { '.woodpecker/lint.yaml': 'steps: [ {name: lint, image: }' }));
  await settle(repo.id);

  p.running = await step(repo.id, ['running'], () =>
    commit(R, 'main', 'Deploy to staging [slow]', { 'deploy.txt': 'staging' }));
  p.pending = await step(repo.id, ['pending', 'running'], () =>
    commit(R, 'main', 'Deploy to production [slow]', { 'deploy.txt': 'production' }));

  const seed: Seed = { repoId: repo.id, orgId: orgRepo.org_id, orgRepoId: orgRepo.id, pipelines: p as Seed['pipelines'] };
  writeFileSync(seedFile, JSON.stringify(seed, null, 2));
}
