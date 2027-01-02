import { expect, type Locator, type Page } from '@playwright/test';

const MOST_STOPS = 150;

type Stop = { element: Element; looks: string };

/**
 * Looks at what has the focus and, now that it has gone from it, at the stop before: a stop whose
 * looks are the same with the focus and without shows a player nothing. It runs in the page.
 */
function findFocusFault(): string | null {
  const store = window as typeof window & { lastStop?: Stop };
  const looksOf = (element: Element) => {
    const { outlineStyle, outlineWidth, outlineColor, boxShadow } = getComputedStyle(element);
    return [outlineStyle === 'none' ? 'none' : `${outlineWidth} ${outlineColor}`, boxShadow].join();
  };
  const before = store.lastStop;
  const element = document.activeElement;
  store.lastStop = element ? { element, looks: looksOf(element) } : undefined;
  if (!element || element === document.body) return 'The focus is on the body.';
  if (!before || before.element === element || !before.element.isConnected) return null;
  // A heading takes the focus as a screen opens, for a screen reader. It is not a control.
  if (before.element.matches('h1, h2')) return null;
  return looksOf(before.element) === before.looks
    ? `${before.element.outerHTML.slice(0, 200)} looks the same with the focus.`
    : null;
}

/** Moves on with Tab until `target` has the focus, which has to be seen at every stop. */
export async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  for (let stop = 0; stop < MOST_STOPS; stop += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('Tab');
    // Past the last stop a browser goes to its own controls, and then to the top of the page.
    if (await page.evaluate(() => document.activeElement === document.body)) {
      await page.evaluate(() => {
        delete (window as typeof window & { lastStop?: Stop }).lastStop;
      });
      continue;
    }
    expect(await page.evaluate(findFocusFault)).toBeNull();
  }
  throw new Error(`Tab does not get to ${target}.`);
}

/** Gets to `target` with Tab and presses it. */
export async function tabAndPress(page: Page, target: Locator, key = 'Enter') {
  await tabTo(page, target);
  await page.keyboard.press(key);
}

/** Gets to a field with Tab and types in it, over what it holds. */
export async function tabAndType(page: Page, field: Locator, text: string) {
  await tabTo(page, field);
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(text);
}

/** For when another screen has come up: a player at the keyboard must be somewhere on it. */
export async function expectFocusKept(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.tagName ?? 'nothing'))
    .not.toBe('BODY');
}
