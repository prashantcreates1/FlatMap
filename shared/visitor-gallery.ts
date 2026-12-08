import { z } from 'zod';
import { mapCategoryDisplay } from './model.ts';

export const mapCategoryIcons = ['Road', 'Transit', 'School', 'Mall', 'Hotel', 'Business', 'River', 'Landmark', 'Pin'] as const;
export const mapPresentationInput = z.object({
  title: z.string().trim().max(80).optional(),
  categories: z.record(z.string().min(1).max(50), z.object({
    name: z.string().trim().max(50).optional(),
    icon: z.enum(mapCategoryIcons).optional(),
    deleted: z.boolean().optional(),
  }).strict()).optional(),
}).strict();
export type MapPresentation = z.infer<typeof mapPresentationInput>;
export function categoryAppearance(presentation: MapPresentation | undefined, category: string) {
  const categories = presentation?.categories;
  return categories && Object.hasOwn(categories, category) ? categories[category] : undefined;
}
export function categoryGroup(presentation: MapPresentation | undefined, category: string) {
  return categoryAppearance(presentation, category)?.deleted ? 'Uncategorized' : category;
}
export function categoryTitle(presentation: MapPresentation | undefined, category: string) {
  return categoryAppearance(presentation, category)?.name || mapCategoryDisplay(category);
}

const entry = z.object({
  id: z.uuid(),
  parentId: z.uuid().nullable(),
  title: z.string().trim().min(1).max(100),
});
const category = entry.extend({ kind: z.literal('category') });
const video = entry.extend({ kind: z.literal('video'), videoId: z.string().regex(/^[\w-]{11}$/) });
const image = entry.extend({ kind: z.literal('image'), imageId: z.uuid() });
const panelSide = z.enum(['left', 'right']);
export const galleryPanelPlacement = z.record(z.uuid(), z.object({
  connectivity: panelSide.optional(),
  gallery: panelSide.optional(),
  defaultCategories: z.array(z.string().trim().min(1).max(50)).max(200).nullable().optional(),
}).strict());
export const visitorPanelDefaults = z.object({
  gallery: z.boolean().optional(),
  connectivity: z.boolean().optional(),
  filters: z.boolean().optional(),
  sceneDetails: z.boolean().optional(),
  towerFloors: z.boolean().optional(),
  browseFloors: z.boolean().optional(),
  exploreTowers: z.boolean().optional(),
}).strict();
export type VisitorPanelDefaults = z.infer<typeof visitorPanelDefaults>;
export function visitorPanelAttributes(defaultOpen?: boolean) {
  return { open: defaultOpen || undefined, name: defaultOpen ? undefined : 'visitor-view-panels' };
}
export const galleryEntry = z.discriminatedUnion('kind', [category, video, image]);
export const galleryUpdate = z.object({
  hiddenConnectivity: z.array(z.uuid()).max(600),
  hiddenGallery: z.array(z.uuid()).max(600),
  placement: galleryPanelPlacement.optional(),
  showImageNames: z.boolean().optional(),
  openByDefault: visitorPanelDefaults.optional(),
  mapPresentation: mapPresentationInput.optional(),
  entries: z.array(z.discriminatedUnion('kind', [category, video, image.extend({
    imageId: z.uuid().optional(),
    upload: z.string().max(1_200_000).regex(/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/]+={0,2}$/i).optional(),
  }).refine(item => Boolean(item.upload) !== Boolean(item.imageId))])).max(200),
}).strict().superRefine(({ entries }, ctx) => {
  const byId = new Map(entries.map(item => [item.id, item]));
  const valid = byId.size === entries.length && entries.every(item => {
    let parentId = item.parentId;
    const seen = new Set([item.id]);
    while (parentId) {
      const parent = byId.get(parentId);
      if (parent?.kind !== 'category' || seen.has(parentId) || seen.size > 12) return false;
      seen.add(parentId);
      parentId = parent.parentId;
    }
    return true;
  });
  if (!valid) ctx.addIssue({ code: 'custom', message: 'Check the gallery category hierarchy.' });
});

export type GalleryEntry = z.infer<typeof galleryEntry>;
export type GalleryDraft = z.infer<typeof galleryUpdate>;
export type VisitorGallery = Omit<GalleryDraft, 'entries'> & { entries: GalleryEntry[] };
export const emptyGallery: VisitorGallery = { hiddenConnectivity: [], hiddenGallery: [], entries: [] };
