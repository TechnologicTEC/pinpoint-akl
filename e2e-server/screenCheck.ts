import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

export type Size = { width: number; height: number };

/** The smallest phone, a usual one, and a wide screen. */
export const PHONES: Size[] = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
];
export const WIDE: Size[] = [{ width: 1280, height: 800 }];

const MIN_HEIGHT = 44;

type LayoutRules = {
  width: number;
  minHeight: number;
  /** A selector for what lies over the rest of the page for now: only the controls in it count. */
  within?: string;
};

/**
 * What is wrong with the screen as it is laid out, in words. It runs in the page, so it can use
 * nothing from outside it.
 */
function findLayoutFaults({ width, minHeight, within }: LayoutRules): string[] {
  const faults: string[] = [];
  const shown = (element: Element) =>
    element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    !element.closest('[inert]');
  const nameOf = (element: Element) =>
    `${element.tagName.toLowerCase()} “${(
      element.getAttribute('aria-label') ||
      element.textContent ||
      element.getAttribute('data-testid') ||
      element.id
    )
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 50)}”`;

  // Not innerWidth: a phone zooms out to take in what is too wide, and that grows with it.
  const { scrollWidth } = document.documentElement;
  if (scrollWidth > width) faults.push(`The page is ${scrollWidth} px wide.`);

  const headings = [...document.querySelectorAll('h1')].filter(shown);
  if (headings.length !== 1) faults.push(`There are ${headings.length} first-level headings.`);

  /** A link among the words of a sentence, which is as high as they are. */
  const inSentence = (element: Element) => {
    if (element.tagName !== 'A' || getComputedStyle(element).display !== 'inline') return false;
    const block = element.closest('p, li, dd');
    return !!block && block.textContent.trim().length > element.textContent.trim().length;
  };

  const controls = [
    ...document.querySelectorAll('button, a[href], input, select, textarea, summary, [role=button]'),
  ].filter((control) => shown(control) && (!within || control.closest(within)));
  const scrolled = [document.scrollingElement!, ...document.querySelectorAll('*')].map(
    (element) => [element, element.scrollLeft, element.scrollTop] as const,
  );
  for (const control of controls) {
    // Kept for the keyboard alone: it has a size of its own once it has the focus.
    const own = control.getBoundingClientRect();
    if (own.width <= 1 && own.height <= 1) continue;
    const name = nameOf(control);
    if (own.height < minHeight - 0.5 && !inSentence(control))
      faults.push(`${name} is ${own.height.toFixed(1)} px high.`);

    control.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    // A script can scroll what a player cannot.
    for (let box = control.parentElement; box; box = box.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(box);
      const fixed = (overflow: string) => overflow === 'hidden' || overflow === 'clip';
      if (
        box !== document.documentElement &&
        box !== document.body &&
        ((fixed(overflowX) && box.scrollLeft !== 0) || (fixed(overflowY) && box.scrollTop !== 0))
      ) {
        faults.push(`${name} is cut off by what holds it.`);
        box.scrollLeft = box.scrollTop = 0;
      }
    }
    const { left, right, top, bottom } = control.getBoundingClientRect();
    if (left < -0.5 || right > width + 0.5 || top < -0.5 || bottom > window.innerHeight + 0.5) {
      const edges = [left, top, right, bottom].map(Math.round).join(', ');
      faults.push(`${name} is partly off the screen (${edges}).`);
      continue;
    }
    // The middle of a link over two lines may be beside both.
    const [line] = control.getClientRects();
    const box = control.getClientRects().length > 1 ? line : control.getBoundingClientRect();
    const onTop = document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2);
    if (!onTop || !(control.contains(onTop) || onTop.contains(control) && inSentence(control)))
      faults.push(`${name} is covered by ${onTop ? nameOf(onTop) : 'nothing'}.`);
  }
  for (const [element, left, top] of scrolled) {
    element.scrollLeft = left;
    element.scrollTop = top;
  }
  return faults;
}

async function accessibilityFaults(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .setLegacyMode() // in the page itself: another tab would have to open for it otherwise
    .analyze();
  return violations.flatMap(({ id, help, nodes }) =>
    nodes.map(({ target, failureSummary }) =>
      `${id}: ${help}: ${target.join(' ')} ${failureSummary ?? ''}`.replace(/\s+/g, ' '),
    ),
  );
}

/**
 * Takes the screen that `page` shows at each size, and expects nothing to be wrong with it there. All
 * that is wrong at any size is told at once, without ending the test.
 */
export async function checkScreen(page: Page, name: string, sizes: Size[], within?: string) {
  for (const size of sizes) {
    await page.setViewportSize(size);
    // What has just come up may still be fading in, and axe would read its colours half way.
    await page.evaluate(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      for (const animation of document.getAnimations())
        if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish();
    });
    await page.screenshot({
      fullPage: true,
      path: `e2e/screenshots/${test.info().project.name}-layout-${name}-${size.width}.png`,
    });
    const faults = [
      ...(await page.evaluate(findLayoutFaults, {
        width: size.width,
        minHeight: MIN_HEIGHT,
        within,
      })),
      ...(await accessibilityFaults(page)),
    ];
    expect.soft(faults, `${name} at ${size.width} × ${size.height}`).toEqual([]);
  }
}
