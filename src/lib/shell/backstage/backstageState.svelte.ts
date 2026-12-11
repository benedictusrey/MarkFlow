// The File backstage's state: whether it is up, and which page it shows. The view itself is a lazy chunk.

export const PAGE_IDS = ['new', 'open', 'save', 'export', 'print', 'properties', 'history', 'preferences', 'about', 'close'] as const;
export type PageId = (typeof PAGE_IDS)[number];

export const isPageId = (v: unknown): v is PageId => typeof v === 'string' && (PAGE_IDS as readonly string[]).includes(v);

export const backstage = $state({
  /** The backstage is up (the rest of the app is inert). */
  open: false,
  /** The view is in the page: up, or still sliding away. */
  mounted: false,
  page: 'new' as PageId,
  /** The Preferences section on show. */
  section: 'general',
});

/** What had the focus before the backstage opened. */
let returnTo: HTMLElement | null = null;

/** Open the backstage, on `page` when it is a page id and on the page it showed last otherwise. */
export function openBackstage(page?: unknown): void {
  if (isPageId(page)) backstage.page = page;
  if (!backstage.open) returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  backstage.mounted = true;
  backstage.open = true;
}

export function closeBackstage(): void {
  backstage.open = false;
}

/** The element that had the focus when the backstage opened, once. */
export function takeReturnTarget(): HTMLElement | null {
  const el = returnTo;
  returnTo = null;
  return el;
}
