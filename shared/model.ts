import { z } from 'zod';
import type { VisitorGallery } from './visitor-gallery.ts';

export const kinds = ['Tower', 'Floor', 'Unit', 'Other'] as const;
export const point = z.tuple([z.number().min(0).max(1000), z.number().min(0).max(1000)]);
export const label = z.string().trim().min(1).max(100);
export const statuses = ['Unspecified', 'Available', 'Booked', 'Sold', 'Hold', 'Blocked'] as const;
export const statusColors = { Available: '#38db79', Booked: '#f9a553', Sold: '#ef646c', Hold: '#37c9e6', Blocked: '#c29bf2' };
const polygon = z.array(point).min(3).max(256).refine(points => new Set(points.map(p => p.join(','))).size >= 3);
const customColor = z.string().regex(/^#[0-9a-f]{6}$/i).nullable();
export const mapCategories = ['Road', 'Landmark', 'School', 'Mall', 'Hotel', 'Transit', 'Business', 'Custom'] as const;
const roadHandles = z.array(z.tuple([z.number().min(-1000).max(1000), z.number().min(-1000).max(1000)]).nullable()).max(256);
const roadPathInput = z.array(point).min(2).max(256).refine(points => new Set(points.map(p => p.join(','))).size >= 2);
const mapPhoto = z.string().max(180_000).regex(/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/]+={0,2}$/i);
export const maxMapPhotos = 5;
export function mapPhotos(details?: { photo?: string | null; photos?: string[] } | null): string[] {
  return details?.photos ?? (details?.photo ? [details.photo] : []);
}
const mapDetailsFields = z.object({
  category: z.enum(mapCategories),
  customCategory: z.string().trim().max(50).optional(),
  photo: mapPhoto.nullable().optional(),
  photos: z.array(mapPhoto).max(maxMapPhotos).optional(),
  description: z.string().trim().max(500),
  distanceFromProject: z.string().trim().max(50).optional(),
  animated: z.boolean(),
  reverse: z.boolean(),
  projectAnchor: point.optional(),
  projectCardPlacement: z.enum(['top', 'bottom', 'left', 'right']).optional(),
  landmarkAnchor: point.optional(),
  markerDisplay: z.enum(['icon', 'gallery', 'custom']).optional(),
  markerImage: mapPhoto.nullable().optional(),
  legendOnly: z.boolean().optional(),
  hideInLegend: z.boolean().optional(),
  connection: z.object({
    mode: z.enum(['hidden', 'line', 'forward', 'reverse', 'both']).optional(),
    start: point.optional(),
    end: point.optional(),
    lift: z.number().int().min(10).max(60).optional(),
    color: customColor.optional(),
    icon: z.enum(['chevron', 'arrow', 'double']).optional(),
    speed: z.number().int().min(25).max(250).optional(),
    size: z.number().int().min(50).max(200).optional(),
    animated: z.boolean().optional(),
  }).strict().optional(),
  projectOutlineVisibility: z.enum(['always', 'hover', 'hidden']).optional(),
  projectFillOpacity: z.number().int().min(0).max(100).optional(),
  projectStrokeOpacity: z.number().int().min(0).max(100).optional(),
  projectStrokeWidth: z.number().int().min(1).max(12).optional(),
  outlineRounding: z.number().int().min(0).max(50).optional(),
  direction: z.enum(['both', 'forward', 'reverse']).optional(),
  roadWidth: z.number().int().min(2).max(14).optional(),
  roadOpacity: z.number().int().min(0).max(100).optional(),
  arrowSpeed: z.number().int().min(25).max(250).optional(),
  arrowSize: z.number().int().min(50).max(200).optional(),
}).strict();
const mapDetailsInput = mapDetailsFields.extend({
  legendCategory: z.string().trim().min(1).max(50).optional(),
  handles: roadHandles.optional(),
  laneHandles: z.array(roadHandles).max(31).optional(),
  libraryId: z.uuid().optional(),
}).refine(value => value.category !== 'Custom' || Boolean(value.customCategory), 'Enter a custom map category.');
export const outlineStyleInput = z.object({
  color: customColor.optional(),
  fillOpacity: z.number().int().min(0).max(100).optional(),
  strokeOpacity: z.number().int().min(0).max(100).optional(),
  strokeWidth: z.number().int().min(1).max(12).optional(),
  rounding: z.number().int().min(0).max(50).optional(),
}).strict();
export const mapLibraryItemInput = z.object({
  id: z.uuid(),
  label,
  color: customColor,
  outlineStyle: outlineStyleInput.optional(),
  details: mapDetailsFields.omit({ projectAnchor: true, projectCardPlacement: true, landmarkAnchor: true, markerDisplay: true, markerImage: true, legendOnly: true, hideInLegend: true, connection: true, projectOutlineVisibility: true, projectFillOpacity: true,
    projectStrokeOpacity: true, projectStrokeWidth: true }).refine(value => value.category !== 'Custom' || Boolean(value.customCategory)),
}).strict();
export type MapLibraryItem = z.infer<typeof mapLibraryItemInput>;
export type MapLibrary = Record<string, MapLibraryItem>;
export function mapCategoryLabel(details?: { category?: string; customCategory?: string } | null) {
  return details?.category === 'Custom' ? details.customCategory || 'Landmark' : details?.category ?? 'Landmark';
}
export function mapCategoryDisplay(category: string) {
  return ['Road', 'Landmark', 'Mall', 'School', 'Hotel'].includes(category) ? category + 's' : category;
}
export type OutlineStyle = z.infer<typeof outlineStyleInput>;
export const hotspotInput = z.object({
  label,
  kind: z.enum(kinds),
  points: z.array(point).max(256),
  polygons: z.array(roadPathInput).max(31).default([]),
  color: customColor.default(null),
  polygonColors: z.array(customColor).max(32).default([]),
  polygonNames: z.array(z.string().trim().max(100)).max(32).default([]),
  status: z.enum(statuses).default('Unspecified'),
  towerId: z.uuid().nullable().default(null),
  targetId: z.uuid().nullable(),
  outlineStyle: outlineStyleInput.optional(),
  mapDetails: mapDetailsInput.nullable().optional(),
}).strict().refine(input => {
  const road = input.mapDetails?.category === 'Road';
  if (!input.points.length) return input.kind === 'Other' && !road && Boolean(input.targetId && input.mapDetails?.projectAnchor) &&
    !input.polygons.length && !input.mapDetails?.handles?.length;
  return (!input.mapDetails || input.kind === 'Other') && (road
    ? (input.mapDetails?.laneHandles?.length ?? 0) <= input.polygons.length &&
      input.polygons.every((lane, index) => (input.mapDetails?.laneHandles?.[index]?.length ?? 0) <= lane.length)
    : input.polygons.every(shape => polygon.safeParse(shape).success)) && (input.mapDetails?.handles?.length ?? 0) <= input.points.length &&
    new Set(input.points.map(p => p.join(','))).size >= (road ? 2 : 3);
}, 'Place the project marker, or draw at least three distinct outline points (two for roads).').refine(input => Math.max(input.polygonColors.length, input.polygonNames.length) <= input.polygons.length + 1, 'Names and colors must belong to existing polygons.');

export const inventoryStatusInput = z.string().trim().min(1).max(32)
  .regex(/^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u)
  .refine(name => !['constructor', 'prototype'].includes(name.toLowerCase()) &&
    !statuses.some(status => status !== name && status.toLowerCase() === name.toLowerCase()) &&
    name.toLowerCase() !== 'not set', 'Choose a distinct status name.');
export const inventoryPaletteInput = z.record(inventoryStatusInput, z.string().regex(/^#[0-9a-f]{6}$/i))
  .refine(palette => {
    const names = Object.keys(palette);
    return names.length <= 30 && new Set(names.map(name => name.toLowerCase())).size === names.length;
  }, 'Use up to 30 unique status names.');
export type InventoryPalette = z.infer<typeof inventoryPaletteInput>;
export const defaultInventoryPalette: InventoryPalette = { Unspecified: '#aeb9d0', ...statusColors };

export type Point = z.infer<typeof point>;
export type HotspotInput = z.infer<typeof hotspotInput>;
export type Hotspot = HotspotInput & { id: string };
export type Status = string;
export type SectionKind = 'Overview' | 'Tower' | 'Floor' | 'Unit' | 'Custom';
export const towerDetailsInput = z.object({
  configurations: z.string().trim().max(100).default(''),
  area: z.string().trim().max(100).default(''),
  description: z.string().trim().max(500).default(''),
  outlineFillOpacity: z.number().int().min(0).max(100).nullable().optional(),
}).strict();
export type TowerDetails = z.infer<typeof towerDetailsInput>;

export const apartmentPriceLimit = 1_000_000_000_000;
const rupees = z.number().int().positive().max(apartmentPriceLimit);
export const apartmentPriceInput = z.union([
  z.object({ min: rupees, max: rupees.nullable(), text: z.string().trim().min(1).max(120).optional() }).strict()
    .refine(price => price.max === null || price.max >= price.min, 'Maximum price must be at least the minimum price.'),
  z.object({ text: z.string().trim().min(1).max(120) }).strict(),
]);
export type ApartmentPrice = z.infer<typeof apartmentPriceInput>;

export const priceUnits = { Rupees: 0, Thousand: 3, Lakh: 5, Crore: 7 } as const;
export type PriceUnit = keyof typeof priceUnits;

export function priceToRupees(value: string, unit: PriceUnit): number | null {
  const input = value.trim();
  if (!/^\d{0,13}(?:\.\d{0,12})?$/.test(input)) return null;
  const [whole, decimal = ''] = input.split('.');
  const precision = priceUnits[unit];
  const fraction = decimal.replace(/0+$/, '');
  if (fraction.length > precision) return null;
  const rupees = Number((whole || '0') + fraction.padEnd(precision, '0'));
  return rupees > 0 && rupees <= apartmentPriceLimit ? rupees : null;
}

function formatAmount(rupees: number) {
  const [factor, unit, digits] = rupees >= 10_000_000 ? [10_000_000, 'Cr', 7] as const :
    rupees >= 100_000 ? [100_000, 'Lakh', 5] as const :
    rupees >= 1000 ? [1000, 'Thousand', 3] as const : [1, '', 0] as const;
  const units = new Intl.NumberFormat('en-IN', { maximumFractionDigits: digits }).format(rupees / factor);
  return '₹' + units + (unit ? ' ' + unit : '');
}

export function apartmentPriceLabel(price: ApartmentPrice | null) {
  if (!price) return '';
  if (price.text) return price.text;
  if (!('min' in price)) return '';
  const start = formatAmount(price.min);
  return price.max === null || price.max === price.min ? start : start + '–' + formatAmount(price.max);
}

export const blockFormInput = z.object({
  heading: z.string().trim().max(100).optional(),
  note: z.string().trim().max(500).optional(),
  salesEmail: z.union([z.literal(''), z.email().max(254)]).optional(),
  salesPhone: z.string().trim().regex(/^(?:\+?[0-9 ()-]{7,24})?$/).optional(),
}).strict();
export const unitBlockFormInput = blockFormInput.extend({
  facing: z.string().trim().max(100).optional(),
  imageLayout: z.enum(['both', 'render', 'plan']).optional(),
  renderShare: z.number().int().min(25).max(75).optional(),
  showImageTourButton: z.boolean().optional(),
  imageTourButtonAlignment: z.enum(['left', 'center', 'right']).optional(),
  imageStyle: z.object({
    radius: z.number().int().min(0).max(40),
    strokeWidth: z.number().int().min(0).max(6),
    strokeColor: customColor,
    placement: z.enum(['render-left', 'plan-left', 'render-top', 'plan-top']),
    alignment: z.enum(['start', 'center', 'end']),
  }).strict().optional(),
});
export type BlockForm = z.infer<typeof unitBlockFormInput>;

export type Section = {
  videoId?: string | null;
  videoEnd?: 'loop' | 'stop' | 'next';
  floorPlanSize?: number | null;
  northAngle?: number | null;
  unitPlanId?: string | null;
  blockForm?: BlockForm;
  tourUrl?: string | null;
  id: string; name: string; imageId: string | null; angleOf: string | null;
  kind: SectionKind; parentId: string | null; number: number | null; inventoryStatus: Status; apartmentType: string; apartmentSizeSqFt: number | null; apartmentPrice: ApartmentPrice | null; towerDetails: Partial<TowerDetails>;
};
export function inventoryCounts(apartments: Pick<Section, 'inventoryStatus'>[]) {
  const counts = new Map<Status, number>(statuses.map(status => [status, 0]));
  for (const apartment of apartments) {
    const status = apartment.inventoryStatus;
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }
  return [...counts].map(([status, count]) => ({ status, count })).filter(item => item.count > 0);
}

export type ApartmentDetailsUpdate = Partial<Pick<Section, 'apartmentType' | 'apartmentSizeSqFt' | 'apartmentPrice'>>;
const existingScene = z.uuid().nullable().default(null);
export const floorInput = z.object({
  number: z.number().int().min(-20).max(200), name: label, flats: z.number().int().min(0).max(30),
  existingSectionId: existingScene,
}).strict();
const towerInput = z.object({
  name: label,
  existingSectionId: existingScene,
  initialStatus: z.enum(statuses).default('Available'),
  floors: z.array(floorInput).min(1).max(100)
    .refine(floors => new Set(floors.map(floor => floor.number)).size === floors.length, 'Floor numbers must be unique in each tower.'),
}).strict();
export const structureInput = z.array(towerInput).min(1).max(20)
  .refine(towers => new Set(towers.map(tower => tower.name.toLowerCase())).size === towers.length, 'Tower names must be unique.')
  .refine(towers => {
    const existing = towers.flatMap(tower => [tower.existingSectionId, ...tower.floors.map(floor => floor.existingSectionId)]).filter(Boolean);
    return new Set(existing).size === existing.length;
  }, 'Assign each existing scene to only one tower or floor.')
  .refine(towers => towers.reduce((sum, tower) => sum + 1 + tower.floors.reduce((count, floor) => count + 1 + floor.flats, 0), 0)
    <= 6000, 'A project can generate up to 6,000 tower, floor, and flat records.');
export const newFloorInput = floorInput.omit({ existingSectionId: true }).extend({ initialStatus: z.enum(statuses).default('Available') });
export type NewFloor = z.input<typeof newFloorInput>;
export type Structure = z.input<typeof structureInput>;

export type Project = { id: string; name: string; published?: boolean };

export function towerLayoutKey(sections: Section[], towerId: string): string | undefined {
  const floors = sections.filter(section => section.kind === 'Floor' && section.parentId === towerId);
  function numbers(items: Section[]) {
    const values = items.map(item => item.number);
    return values.includes(null) || new Set(values).size !== values.length ? undefined :
      (values as number[]).sort((a, b) => a - b);
  }
  const floorNumbers = numbers(floors);
  if (!floorNumbers?.length) return;
  const layout = floorNumbers.map(number => numbers(sections.filter(section =>
    section.kind === 'Unit' && section.parentId === floors.find(floor => floor.number === number)?.id)));
  if (layout.some(slots => !slots)) return;
  return JSON.stringify([floorNumbers, layout]);
}
export type VisitorIntro = { cityId: string | null; areaId: string | null; start: 'city' | 'area' | 'site'; sequence?: string[] };
export const projectAppearanceInput = z.object({
  style: z.enum(['glass', 'solid', 'minimal']),
  accent: z.string().regex(/^#[0-9a-f]{6}$/i),
  panel: z.string().regex(/^#[0-9a-f]{6}$/i),
  roadArrow: z.enum(['chevron', 'arrow', 'double']),
  roadOpacity: z.number().int().min(15).max(100).default(95),
  roadWidth: z.number().int().min(2).max(14).default(5),
  arrowSpeed: z.number().int().min(25).max(250).default(100),
  arrowSize: z.number().int().min(50).max(200).default(100),
  compassSize: z.number().int().min(50).max(200).default(100),
  compassPlacement: z.enum(['top-left', 'top-right', 'bottom-left', 'bottom-right']).default('bottom-right'),
  sceneTransition: z.enum(['zoom', 'fade', 'slide', 'none']).default('zoom'),
  sceneTransitionMs: z.number().int().min(150).max(800).default(350),
  landmark: z.enum(['building', 'pin', 'flag']),
}).strict();
export type ProjectAppearance = z.infer<typeof projectAppearanceInput>;
export const defaultProjectAppearance: ProjectAppearance = {
  style: 'glass', accent: '#a9baff', panel: '#141f37', roadArrow: 'chevron', landmark: 'building',
  roadOpacity: 95, roadWidth: 5, arrowSpeed: 100, arrowSize: 100, compassSize: 100, compassPlacement: 'bottom-right',
  sceneTransition: 'zoom', sceneTransitionMs: 350,
};

export type ProjectDetail = Project & { sections: Section[]; tourUrl: string | null; logoId: string | null; visitorIntro: VisitorIntro; visitorGallery?: VisitorGallery; mapLibrary?: MapLibrary; appearance: ProjectAppearance; inventoryPalette?: InventoryPalette; blockForm?: BlockForm };

export function polygonPath(points: Point[], closed: boolean, rounding = 0, aspect = 1) {
  if (closed && points.length >= 3 && rounding > 0) {
    const corners = points.map(([x, y], index) => {
      const previous = points[(index + points.length - 1) % points.length];
      const next = points[(index + 1) % points.length];
      const incoming = Math.hypot((previous[0] - x) * aspect, previous[1] - y);
      const outgoing = Math.hypot((next[0] - x) * aspect, next[1] - y);
      const trim = Math.min(incoming, outgoing) * rounding / 100;
      const approach = (neighbor: Point, length: number) => {
        const fraction = length ? trim / length : 0;
        return [x + (neighbor[0] - x) * fraction, y + (neighbor[1] - y) * fraction].join(' ');
      };
      const cross = (next[0] - x) * (previous[1] - y) - (next[1] - y) * (previous[0] - x);
      const rightAngle = (previous[0] === x && next[1] === y) || (previous[1] === y && next[0] === x);
      const curve = rightAngle && trim > 0
        ? ' A ' + trim / aspect + ' ' + trim + ' 0 0 ' + Number(cross > 0) + ' '
        : ' Q ' + x + ' ' + y + ' ';
      return { entry: approach(previous, incoming), curve, exit: approach(next, outgoing) };
    });
    return corners.map(({ entry, curve, exit }, index) =>
      (index ? 'L ' : 'M ') + entry + curve + exit).join(' ') + ' Z';
  }
  return points.length ? 'M ' + points.map(p => p.join(' ')).join(' L ') + (closed ? ' Z' : '') : '';
}

