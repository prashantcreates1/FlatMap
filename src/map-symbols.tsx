import type { ProjectAppearance } from '../shared/model.ts';

export const roadArrowPaths: Record<ProjectAppearance['roadArrow'], string> = {
  chevron: 'M -8 -8 L 4 0 L -8 8',
  arrow: 'M -10 0 H 6 M 0 -6 L 6 0 L 0 6',
  double: 'M -10 -6 L -3 0 L -10 6 M -2 -6 L 5 0 L -2 6',
};

const categoryGlyphs = [
  [/\b(business|offices?)\b/i, 'M3 8h18v13H3zM8 8V4h8v4M3 13h18m-11 0v2h4v-2'],
  [/\b(roads?|highways?|expressways?|streets?)\b/i, 'M7 3 4 21m13-18 3 18M12 4v3m0 3v3m0 3v3'],
  [/\b(transit|metros?|rail|trains?|stations?)\b/i, 'M7 18l-2 3m12-3 2 3M5 13h14M8 16h.01m8 0h.01M8 3h8a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Z'],
  [/\b(schools?|colleges?|education|universit(?:y|ies))\b/i, 'm2 9 10-5 10 5-10 5-10-5Zm5 3v5l5 3 5-3v-5m5-3v6'],
  [/\b(malls?|shops?|shopping|retail|markets?)\b/i, 'M5 8h14l2 13H3L5 8Zm4 2V6a3 3 0 0 1 6 0v4'],
  [/\b(hotels?|resorts?|lodging)\b/i, 'M3 18V6m18 12v-6h-9v6M3 16h18M6 10h3v3H6z'],
  [/\b(rivers?|lakes?|water|canals?)\b/i, 'M3 7c3 0 3-2 6-2s3 2 6 2 3-2 6-2M3 13c3 0 3-2 6-2s3 2 6 2 3-2 6-2M3 19c3 0 3-2 6-2s3 2 6 2 3-2 6-2'],
  [/\b(project|buildings?|landmarks?)\b/i, 'M3 20h18M5 20V9l7-5 7 5v11m-9 0v-5h4v5'],
] as const;

export function MapCategoryGlyph({ category }: { category?: string }) {
  const path = !category ? 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z' :
    categoryGlyphs.find(([pattern]) => pattern.test(category))?.[1] ??
    'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Zm-7-2a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z';
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
}

export function LandmarkGlyph({ icon }: { icon: ProjectAppearance['landmark'] }) {
  if (icon === 'flag') return <path d="M14 10v11m0-10h8l-2 3 2 3h-8"
    fill="none" stroke="#f6fbff" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" />;
  if (icon === 'pin') return <circle cx="18" cy="15" r="3.3" fill="#f6fbff" />;
  return <><path d="M12.5 16.2l5.5-5 5.5 5v3.5h-11Z" fill="#f6fbff" />
    <path d="M17 17.5h2v2.2h-2z" fill="#526e84" /></>;
}

