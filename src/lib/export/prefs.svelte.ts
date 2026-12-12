// The choices of the Export and Print pages, for this session. PDF export and Print share the page settings.

export type PageSize = 'A4' | 'Letter';
export type Margins = 'narrow' | 'normal' | 'wide';

/** Margins in millimetres, the same as the backend's `Margins::mm`. */
export const MARGIN_MM: Record<Margins, number> = { narrow: 12.7, normal: 20, wide: 30 };

/** Letter where it is the usual paper (the United States, Canada, Mexico, the Philippines and a few others), A4 elsewhere. */
export function localPageSize(locale: string = navigator.language): PageSize {
  const region = (/[-_]([A-Za-z]{2})\b/.exec(locale)?.[1] ?? '').toUpperCase();
  return ['US', 'CA', 'MX', 'PH', 'CL', 'CO', 'VE', 'GT', 'PR'].includes(region) ? 'Letter' : 'A4';
}

export const exportPrefs = $state({
  /** HTML: the theme the app shows, or the clean preset (Dawn). */
  theme: 'current' as 'current' | 'clean',
  /** HTML: leave web images in place (they load when the page is opened) instead of making them links. */
  keepRemote: false,
  pageSize: localPageSize(),
  margins: 'normal' as Margins,
  headerFooter: false,
});
