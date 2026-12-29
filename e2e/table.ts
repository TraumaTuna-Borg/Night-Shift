import { test as base, expect, type BrowserContext, type BrowserContextOptions, type Page } from '@playwright/test';

export { expect };

export interface Table {
  gm: Page;
  /** Joins as a player and opens the room in a separate browser session. */
  join: (name: string, options?: BrowserContextOptions) => Promise<Page>;
}

/** A new room with the GM seated. The test fails if any page logs an error. */
export const test = base.extend<{ table: Table }>({
  table: async ({ browser, request, baseURL }, use) => {
    const errors: string[] = [];
    const contexts: BrowserContext[] = [];
    const post = async (path: string, data: object) => {
      const res = await request.post(path, { data });
      expect(res.ok(), await res.text()).toBe(true);
      return (await res.json()) as { code: string; token: string };
    };
    const open = async (code: string, token: string, options: BrowserContextOptions = {}) => {
      const context = await browser.newContext({ baseURL, viewport: { width: 1366, height: 900 }, ...options });
      contexts.push(context);
      const page = await context.newPage();
      page.setDefaultTimeout(6_000);
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      page.on('dialog', (d) => d.accept());
      await page.goto(`/r/${code}#key=${token}`);
      await expect(page.locator('.table')).toBeVisible();
      return page;
    };
    const { code, token } = await post('/api/rooms', { name: 'Gia', roomName: 'Night City' });
    await use({
      gm: await open(code, token),
      join: async (name, options) => open(code, (await post(`/api/rooms/${code}/join`, { name })).token, options),
    });
    for (const c of contexts) await c.close();
    expect(errors, 'errors in the browser').toEqual([]);
  },
});

export async function addCharacter(page: Page, name: string, kind: 'character' | 'NPC' = 'character') {
  const box = page.getByLabel(`New ${kind} name`);
  await box.fill(name);
  await box.press('Enter');
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue(name);
}
/** Types into a field and leaves it, which is what saves it. */
export async function fill(page: Page, label: string | RegExp, value: string | number) {
  const field = page.getByLabel(label, { exact: true });
  await field.fill(String(value));
  await field.press('Tab');
}
/** These boxes tick once the server confirms, so click and then wait. */
export async function show(page: Page, label: string) {
  await page.getByLabel(label).click();
  await expect(page.getByLabel(label)).toBeChecked();
}
export const crewRow = (page: Page, text: string | RegExp) => page.locator('.crew button.row', { hasText: text });
export const lastRoll = (page: Page) => page.locator('.log .entry').last();
