import { MediaFilename } from './media-filename.tsx';
import { appendMapPhotos, MapPhotoFields, prepareMapPhoto } from './map-library-settings.tsx';
import { bindImageGestures } from './image-gestures.ts';
import type { InventoryPalette, OutlineStyle } from '../shared/model.ts';
import { LandmarkGlyph, MapCategoryGlyph } from './map-symbols.tsx';
import { MapCategorySelect, usesFreeTextCategory } from './map-category-select.tsx';
import { connectedRoadPaths, roadPath, RoadArrows, OutlineColor } from './road-overlay.tsx';
import { VisitorGalleryCard } from './visitor-gallery.tsx';
import { categoryAppearance, categoryGroup, categoryTitle, visitorPanelAttributes, type GalleryEntry, type MapPresentation, type VisitorPanelDefaults } from '../shared/visitor-gallery.ts';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent, MouseEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { siteTowerOutlines } from './site-outlines.ts';
import { divideApartments, divideFloorFaces, joinFloorFaces } from './facade.ts';
import { moveVertices, nearestEdge, outlineContains, outlineLabelPosition, snapVertex } from './vertices.ts';
import { VisitorFilterPanel } from './visitor-controls.tsx';
import { hasVisitorFilters, matchesVisitorFilters } from './visitor-filters.ts';
import type { VisitorFilters } from './visitor-filters.ts';
import { FloorForm } from './structure.tsx';
import { sceneName, sceneOrder } from './scene-picker.tsx';
import { api, errorMessage, json } from './api.ts';
import { apartmentPriceLabel, inventoryCounts, hotspotInput, kinds, mapCategories, mapCategoryLabel, mapPhotos, polygonPath, statuses } from '../shared/model.ts';
import type { Hotspot, MapLibrary, MapLibraryItem, NewFloor, Point, ProjectAppearance, Section } from '../shared/model.ts';

type SceneEdit = { ids: string[]; before: Hotspot[]; after: Hotspot[] };

type EditSnapshot = { draft: Hotspot; part: number; closed: boolean };

type PreviewSelection = Pick<Hotspot, 'id' | 'label' | 'kind' | 'targetId'> & { status: string };

export type PreparedScene = {
  id: string;
  media?: { imageId: string; width: number; height: number; poster?: string; image?: HTMLImageElement };
  plan?: HTMLImageElement;
  hotspots: Hotspot[];
};

type Props = {
  section: Section;
  appearance: ProjectAppearance;
  palette: InventoryPalette;
  sections: Section[];
  path: string;
  preview: boolean;
  preparedScene?: PreparedScene;
  apartmentTools?: ReactNode;
  apartmentImages?: { planId: string; showRender: boolean };
  apartmentTourUrl?: string | null;
  floorNavigator?: ReactNode;
  mapLibrary?: MapLibrary;
  showConnectivity?: boolean;
  connectivitySide?: 'left' | 'right';
  defaultMapCategories?: string[] | null;
  mapPresentation?: MapPresentation;
  galleryEntries?: GalleryEntry[];
  gallerySide?: 'left' | 'right';
  showGalleryImageNames?: boolean;
  panelDefaults?: VisitorPanelDefaults;
  onSaveMapItem(item: MapLibraryItem): Promise<void>;
  onPlaceMapHighlight?(): void;
  mapTargets?: Section[];
  mapProject?: { targetId: string; overviewId?: string; name: string; logoId?: string | null };
  visitorFilters: VisitorFilters;
  onVisitorFilters(filters: VisitorFilters): void;
  visitorMarkings: 'auto' | 'all' | 'hidden';
  onVisitorMarkings(next: 'auto' | 'all' | 'hidden'): void;
  onTowerOpacity(tower: Section, opacity: number | null): Promise<boolean>;
  towerSettingsBusy: boolean;
  onCreateFloor(tower: string, floor: NewFloor): Promise<Section | undefined>;
  onDraftChange(open: boolean): void;
  onRotate?(step: number): void;
  onNavigate(target: string): void;
  onImage(id: string): void;
  onVisitorFrame(frame: { imageId: string; ratio: number }): void;
  onVideoEnd?(): void;
  onVideoUpload?(file: File): Promise<boolean>;
};

function OutlineStyles({ value, color, defaults, visualPicker, onChange }: {
  value: OutlineStyle; color: string; defaults: [number, number]; visualPicker?: boolean; onChange(style: OutlineStyle): void;
}) {
  return <div className="shape-options">
    <OutlineColor label="Outline color" color={color} visualPicker={visualPicker} onChange={color => onChange({ ...value, color })} />
    {([
      ['fillOpacity', 'Fill opacity', 0, 100, defaults[0], '%'],
      ['strokeOpacity', 'Stroke opacity', 0, 100, defaults[1], '%'],
      ['strokeWidth', 'Stroke width', 1, 12, 2, ' px'],
      ['rounding', 'Corner rounding', 0, 50, 0, '%'],
    ] as const).map(([key, label, min, max, fallback, unit]) => <label key={key}>
      {label} · {value[key] ?? fallback}{unit}
      <input type="range" min={min} max={max} value={value[key] ?? fallback}
        onChange={event => onChange({ ...value, [key]: event.target.valueAsNumber })} />
    </label>)}
  </div>;
}

function outlineCSS(style: OutlineStyle): CSSProperties {
  return {
    color: style.color ?? undefined,
    fillOpacity: style.fillOpacity == null ? undefined : style.fillOpacity / 100,
    strokeOpacity: style.strokeOpacity == null ? undefined : style.strokeOpacity / 100,
    strokeWidth: style.strokeWidth,
  };
}

function applyMapItem(hotspot: Hotspot, entry: MapLibraryItem): Hotspot {
  return { ...hotspot, label: entry.label, color: entry.color, polygonColors: [], outlineStyle: entry.outlineStyle,
    mapDetails: { ...entry.details, handles: hotspot.mapDetails?.handles, laneHandles: hotspot.mapDetails?.laneHandles,
      landmarkAnchor: hotspot.mapDetails?.landmarkAnchor, markerDisplay: hotspot.mapDetails?.markerDisplay,
      markerImage: hotspot.mapDetails?.markerImage, legendOnly: hotspot.mapDetails?.legendOnly, hideInLegend: hotspot.mapDetails?.hideInLegend,
      connection: hotspot.mapDetails?.connection, legendCategory: hotspot.mapDetails?.legendCategory, libraryId: entry.id } };
}

function roadHandles(item: Hotspot, index: number) {
  return index === 0 ? item.mapDetails?.handles : item.mapDetails?.laneHandles?.[index - 1];
}

function withRoadHandles(item: Hotspot, handles: ReturnType<typeof roadHandles>[]): Hotspot {
  if (!item.mapDetails) return item;
  const [first, ...lanes] = handles;
  return { ...item, mapDetails: { ...item.mapDetails, handles: first, laneHandles: lanes.map(lane => lane ?? []) } };
}

export function Workspace({ section, appearance, palette, sections, path, preview, preparedScene, apartmentTools, apartmentImages, apartmentTourUrl, floorNavigator, mapLibrary, showConnectivity = true, connectivitySide = 'left', defaultMapCategories, mapPresentation, galleryEntries, gallerySide, showGalleryImageNames, panelDefaults, onSaveMapItem, onPlaceMapHighlight, mapTargets, mapProject, visitorFilters, onVisitorFilters, visitorMarkings, onTowerOpacity, towerSettingsBusy, onCreateFloor, onVisitorMarkings, onDraftChange, onRotate, onNavigate, onImage, onVisitorFrame, onVideoEnd, onVideoUpload }: Props) {
  const [showStill, setShowStill] = useState((!preview && Boolean(section.imageId)) ||
    Boolean(section.videoId && preparedScene?.media && preparedScene.media.imageId !== section.videoId));
  const showVideo = Boolean(section.videoId && !showStill);
  const mediaId = showVideo ? section.videoId : section.imageId;
  const videoElement = useRef<HTMLVideoElement>(null);
  const [videoDuration, setVideoDuration] = useState(0);
  const [videoTime, setVideoTime] = useState(0);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [towerOpacityDraft, setTowerOpacityDraft] = useState<number | null>();
  const [batchStyle, setBatchStyle] = useState<OutlineStyle>({});
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [hotspotQuery, setHotspotQuery] = useState('');
  const [hotspotFloor, setHotspotFloor] = useState('');
  const sceneHistory = useRef<{ undo: SceneEdit[]; redo: SceneEdit[] }>({ undo: [], redo: [] });
  const [storedHotspots, setHotspots] = useState<Hotspot[]>(() => preparedScene?.hotspots ?? []);
  const [librarySelection, setLibrarySelection] = useState('');
  const [libraryOnly, setLibraryOnly] = useState(false);
  const [attachRoadId, setAttachRoadId] = useState('');
  const hotspots = useMemo(() => storedHotspots.map(item => {
    const id = item.mapDetails?.libraryId;
    const entry = id ? mapLibrary?.[id] : undefined;
    return entry ? applyMapItem(item, entry) : item;
  }), [storedHotspots, mapLibrary]);
  const [draft, setDraft] = useState<Hotspot>();
  const [selection, setSelection] = useState<PreviewSelection>();
  const roadPointer = useRef<{ id: number; anchor: Point; x: number; y: number }>(null);
  const [roadHandlePreview, setRoadHandlePreview] = useState<{ anchor: Point; handle: Point }>();
  const [mapPointerPosition, setMapPointerPosition] = useState<{ id: string; point: Point }>();
  const mapLegend = useRef<HTMLDetailsElement>(null);
  const photoDialog = useRef<HTMLDialogElement>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const resumeSceneVideo = useRef<HTMLVideoElement | null>(null);
  useLayoutEffect(() => {
    const video = videoElement.current;
    if (galleryOpen) {
      if (video && !video.paused) {
        resumeSceneVideo.current = video;
        video.pause();
      }
    } else {
      if (video && resumeSceneVideo.current === video) void video.play().catch(() => {});
      resumeSceneVideo.current = null;
    }
  }, [galleryOpen]);
  const photoStrip = useRef<HTMLDivElement>(null);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [selectedMapFilters, setMapFilters] = useState<string[] | null>();
  const [hover, setHover] = useState<Hotspot>();
  const [cursor, setCursor] = useState<Point>();
  const [floorLinkTower, setFloorLinkTower] = useState('');
  const [scope, setScope] = useState('');
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const [multiMode, setMultiMode] = useState(false);
  const [multiIds, setMultiIds] = useState(new Set<string>());
  const [box, setBox] = useState<{ from: Point; to: Point }>();
  const marquee = useRef<{ id: number; from: Point; x: number; y: number; additive: boolean; moved: boolean }>(null);
  const suppressClick = useRef(false);
  const [batchMode, setBatchMode] = useState(false);
  const [batchSelected, setBatchSelected] = useState<Set<string>>(new Set());
  const [batchCount, setBatchCount] = useState(0);
  const [batchApartmentOrder, setBatchApartmentOrder] = useState<number[]>([]);
  const [batchCuts, setBatchCuts] = useState<number[]>([]);
  const [batchReplace, setBatchReplace] = useState(false);
  const [apartmentLinks, setApartmentLinks] = useState<string[]>([]);
  const [apartmentCuts, setApartmentCuts] = useState<number[]>([]);
  const [replaceApartmentRows, setReplaceApartmentRows] = useState(false);
  const [replaceRows, setReplaceRows] = useState(false);
  const [rowMode, setRowMode] = useState(false);
  const [rowTowerId, setRowTowerId] = useState('');
  const [topFloor, setTopFloor] = useState('');
  const [bottomFloor, setBottomFloor] = useState('');
  const [part, setPart] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState(false);
  const workspace = useRef<HTMLDivElement>(null);
  const fullscreenButton = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const planViewport = useRef<HTMLDivElement>(null);
  const visitorZoom = useRef({ render: 1, plan: 1 });
  const [planZoom, setPlanZoom] = useState(1);
  const pendingImageScroll = useRef(new Map<HTMLElement, {
    pane: HTMLElement; image: HTMLElement; x: number; y: number; anchorX: number; anchorY: number;
  }>());
  const [planRatio, setPlanRatio] = useState(preparedScene?.plan ? preparedScene.plan.naturalWidth / preparedScene.plan.naturalHeight : undefined);
  const panStart = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [closed, setClosed] = useState(false);
  const [rectangleMode, setRectangleMode] = useState(false);
  const rectangleStart = useRef<{ id: number; from: Point }>(null);
  const [rectanglePreview, setRectanglePreview] = useState<Point[]>([]);
  const [snap, setSnap] = useState(false);
  const [outlineLabels, setOutlineLabels] = useState<'hover' | 'hidden' | 'always'>('hover');
  const [hoveredOutline, setHoveredOutline] = useState<string>();
  const [draftHovered, setDraftHovered] = useState(false);
  const [vertexSnap, setVertexSnap] = useState(true);
  const history = useRef<{ undo: EditSnapshot[]; redo: EditSnapshot[] }>({ undo: [], redo: [] });
  const [, refreshHistory] = useState(0);
  const [addingPoint, setAddingPoint] = useState(false);
  const [placingProjectMarker, setPlacingProjectMarker] = useState(false);
  const [markerPreview, setMarkerPreview] = useState<Point>();
  const [placingConnection, setPlacingConnection] = useState<'start' | 'end'>();
  const [vertices, setVertices] = useState(new Set<string>());
  const [snapMarker, setSnapMarker] = useState<Point>();
  const vertexDrag = useRef<{ origin: Point; anchor: Point; shapes: Point[][]; selected: Set<string>; targets: Point[]; recorded: boolean } | null>(null);
  const [dimensions, setDimensions] = useState<{ id: string; width: number; height: number } | undefined>(() => preparedScene?.media
    ? { id: preparedScene.media.imageId, width: preparedScene.media.width, height: preparedScene.media.height } : undefined);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [uploadFilename, setUploadFilename] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(Boolean(preparedScene));
  const imageReady = Boolean(mediaId && dimensions?.id === mediaId);
  const fitWidth = dimensions ? size.width / dimensions.width : 0;
  const fitHeight = dimensions ? size.height / dimensions.height : 0;
  const fit = Math.min(fitWidth, fitHeight) * (preview && section.kind === 'Floor' ? (section.floorPlanSize ?? 100) / 100 : 1);
  const stageWidth = dimensions ? dimensions.width * fit * zoom : 0;
  const stageHeight = dimensions ? dimensions.height * fit * zoom : 0;
  const visitorCanZoom = preview && (section.kind === 'Floor' || section.kind === 'Unit') &&
    Boolean(section.imageId || apartmentImages);
  const shapes = draft ? [draft.points, ...draft.polygons] : [];
  const activePoints = shapes[part] ?? [];
  const draftRoad = draft?.mapDetails?.category === 'Road';
  const minimumDraftPoints = draftRoad ? 2 : 3;
  const byId = new Map(sections.map(item => [item.id, item]));
  const base = (section.angleOf && byId.get(section.angleOf)) || section;
  const ordered = (items: Section[]) => items.sort(sceneOrder);
  const draftOpen = Boolean(draft);
  useEffect(() => {
    onDraftChange(draftOpen);
    return () => onDraftChange(false);
  }, [draftOpen, onDraftChange]);
  const children = ordered(sections.filter(item => item.parentId === base.id));
  const scopeOptions = base.kind === 'Tower' ? children : [];
  const choices = children;
  const sitePreview = preview && base.kind === 'Overview';
  const focused = hover ?? selection;
  const linked = draft?.targetId ? byId.get(draft.targetId) : undefined;
  const assigned = linked && linked.kind !== 'Custom' && linked.kind !== 'Overview' ? linked : undefined;
  const apartmentFloor = scope || (assigned?.kind === 'Floor' ? assigned.id : assigned?.kind === 'Unit' ? assigned.parentId : '') || '';
  const apartmentsForLink = base.kind === 'Tower' && apartmentFloor
    ? ordered(sections.filter(item => item.kind === 'Unit' && item.parentId === apartmentFloor)) : [];
  const towersForFloor = base.kind === 'Overview' ? children.filter(item => item.kind === 'Tower') :
    base.kind === 'Tower' ? [base] : [];
  const linkTower = towersForFloor.find(item => item.id === floorLinkTower) ?? towersForFloor[0];
  const linkableFloors = linkTower ? ordered(sections.filter(item => item.kind === 'Floor' && item.parentId === linkTower.id)) : [];
  const floorApartments = base.kind === 'Tower' && assigned?.kind === 'Floor'
    ? ordered(sections.filter(item => item.kind === 'Unit' && item.parentId === assigned.id)) : [];
  const canBatchSplit = base.kind === 'Tower' || base.kind === 'Overview';
  const selectedFloorShapes = batchMode ? hotspots.filter(item => batchSelected.has(item.id)) : [];
  const batchFloors = selectedFloorShapes.map(item => ({
    outline: item,
    apartments: ordered(sections.filter(scene => scene.kind === 'Unit' && scene.parentId === item.targetId)),
  }));
  const batchTowerId = base.kind === 'Tower' ? base.id : byId.get(batchFloors[0]?.outline.targetId ?? '')?.parentId;
  const batchMax = batchFloors.length ? Math.min(...batchFloors.map(item => item.apartments.length)) : 0;
  const batchPieces = batchCount > 0 ? Math.min(batchCount, batchMax) : batchMax;
  const batchApartmentPositions = Array.from({ length: batchMax }, (_, index) => index);
  const apartmentOrder = [...new Set([...batchApartmentOrder.filter(index => index < batchMax), ...batchApartmentPositions])];
  const cutsForBatch = batchCuts.length === batchPieces - 1 ? batchCuts :
    Array.from({ length: Math.max(0, batchPieces - 1) }, (_, index) => Math.round(1000 * (index + 1) / batchPieces) / 10);
  let batchError = '';
  let batchPreview: { floor: string; style: OutlineStyle; outlines: { apartment: string; points: Point[]; polygons: Point[][] }[] }[] = [];
  if (batchPieces) {
    try {
      batchPreview = batchFloors.map(({ outline, apartments }) => ({
        floor: outline.targetId!,
        style: { ...savedStyle(outline), ...batchStyle },
        outlines: divideApartments([outline.points, ...outline.polygons], batchPieces, cutsForBatch.map(cut => cut / 100))
          .map(([points, ...polygons], index) => ({ apartment: apartments[apartmentOrder[index]].id, points, polygons })),
      }));
    } catch (error) { batchError = errorMessage(error); }
  }
  const savedFloor = draft && hotspots.find(item => item.id === draft.id && item.kind === 'Floor' && item.targetId === assigned?.id);
  let apartmentPreview: Point[][][] = [];
  let apartmentSplitError = '';
  if (savedFloor && apartmentLinks.length) {
    try {
      apartmentPreview = divideApartments([savedFloor.points, ...savedFloor.polygons],
        apartmentLinks.length, apartmentCuts.map(cut => cut / 100));
    } catch (error) { apartmentSplitError = errorMessage(error); }
  }
  const floorsWithApartmentOutlines = new Set(hotspots.flatMap(item => {
    const target = item.kind === 'Unit' && item.targetId ? byId.get(item.targetId) : undefined;
    return target?.parentId ? [target.parentId] : [];
  }));
  const related = focused ? byId.get(focused.targetId ?? '') : base;
  function previewDestination(hotspot: PreviewSelection) {
    const target = hotspot.targetId ? byId.get(hotspot.targetId) : undefined;
    if (base.kind === 'Tower' && target?.kind === 'Unit') {
      const floor = target.parentId ? byId.get(target.parentId) : undefined;
      return floor?.kind === 'Floor' && floor.parentId === base.id ? floor : undefined;
    }
    return target?.kind === 'Unit' && !target.imageId && !target.unitPlanId ? undefined : target;
  }
  const focusedDestination = preview && focused ? previewDestination(focused) : undefined;
  const hoverFocusId = preview && (base.kind === 'Tower' || base.kind === 'Floor') &&
    (hover?.kind === 'Floor' || hover?.kind === 'Unit') ? hover.id : undefined;

  const floorStatus = new Map<string, string>();
  for (const flat of sections) {
    if (flat.kind !== 'Unit' || !flat.parentId) continue;
    const previous = floorStatus.get(flat.parentId);
    const status = flat.inventoryStatus;
    floorStatus.set(flat.parentId, previous === undefined || previous === status ? status :
      previous === 'Available' || status === 'Available' ? 'Available' : 'Unspecified');
  }
  function statusFor(item: PreviewSelection): string {
    const record = item.targetId ? byId.get(item.targetId) : undefined;
    if (record?.kind === 'Unit') return record.inventoryStatus;
    if (record?.kind === 'Floor') return floorStatus.get(record.id) ?? 'Unspecified';
    return item.status;
  }
  const customColorFor = (item: Hotspot, index: number) =>
    index < item.polygonColors.length ? item.polygonColors[index] : item.color;
  function colorFor(item: Hotspot, index = 0) {
    const status = statusFor(item);
    return item.outlineStyle?.color ?? customColorFor(item, index) ?? (status === 'Unspecified' && item.kind !== 'Unit' && item.kind !== 'Floor' ? '#80a8ff' : palette[status] ?? palette.Unspecified);
  }
  function changePolygonColor(color: string | null) {
    if (!draft) return;
    if (draftRoad) { setDraft({ ...draft, color, polygonColors: [], outlineStyle: { ...draft.outlineStyle, color } }); return; }
    setDraft({ ...draft, polygonColors: shapes.map((_, index) => index === part ? color : customColorFor(draft, index)) });
  }
  const filtersActive = preview && hasVisitorFilters(visitorFilters);
  const matchingApartments = new Set<string>();
  const matchingFloors = new Set<string>();
  if (filtersActive) for (const item of sections) {
    if (item.kind !== 'Unit' || !matchesVisitorFilters(item, visitorFilters)) continue;
    matchingApartments.add(item.id);
    if (item.parentId) matchingFloors.add(item.parentId);
  }
  function matchesOutline(item: Hotspot) {
    if (!filtersActive) return true;
    if (item.kind === 'Unit') return item.targetId !== null && matchingApartments.has(item.targetId);
    if (item.kind === 'Floor') return item.targetId !== null && matchingFloors.has(item.targetId);
    return true;
  }
  const siteOutlines = useMemo(() => sitePreview ? siteTowerOutlines(hotspots, sections) : [],
    [sitePreview, hotspots, sections]);
  const isProjectHotspot = (item: Hotspot) => Boolean(mapProject && item.targetId &&
    (item.targetId === mapProject.targetId || item.targetId === mapProject.overviewId));
  function savedStyle(item: Hotspot): OutlineStyle {
    const legacy = item.mapDetails;
    return {
      fillOpacity: legacy?.projectFillOpacity,
      strokeOpacity: legacy?.projectStrokeOpacity,
      strokeWidth: legacy?.projectStrokeWidth,
      rounding: legacy?.outlineRounding,
      ...item.outlineStyle,
    };
  }
  const effectiveTowerOpacity = towerOpacityDraft === undefined ? base.towerDetails.outlineFillOpacity : towerOpacityDraft;
  function outlineStyle(item: Hotspot): CSSProperties {
    const style = savedStyle(item);
    const project = isProjectHotspot(item);
    const towerOpacity = base.kind === 'Tower' && (item.kind === 'Floor' || item.kind === 'Unit')
      ? (preview ? base.towerDetails.outlineFillOpacity : effectiveTowerOpacity)
      : undefined;
    if (towerOpacity != null) style.fillOpacity = towerOpacity;
    if (!project && !sitePreview) return outlineCSS(style);
    return {
      strokeWidth: style.strokeWidth,
      '--outline-fill-opacity': (style.fillOpacity ?? (project ? 17 : 19)) / 100,
      '--outline-stroke-opacity': (style.strokeOpacity ?? (project ? 95 : 100)) / 100,
    } as CSSProperties;
  }
  function splitStyle(style: OutlineStyle): CSSProperties {
    return {
      ...outlineCSS(style),
      fill: style.color || (style.fillOpacity != null ? 'currentColor' : undefined),
      stroke: style.color ?? undefined,
    };
  }
  const canPlaceProjectMarker = Boolean(!preview && mapTargets && draft && closed && !draftRoad && isProjectHotspot(draft));
  const canPlaceLandmark = Boolean(!preview && mapTargets && draft && closed && !libraryOnly && !draftRoad && !isProjectHotspot(draft));
  const markerOnly = Boolean(draft && closed && !draft.points.length && isProjectHotspot(draft));
  const needsMarkerPosition = markerOnly && !draft?.mapDetails?.projectAnchor;
  const placingMarker = placingProjectMarker || needsMarkerPosition;
  useEffect(() => {
    setPlacingProjectMarker(false);
    setPlacingConnection(undefined);
    setMarkerPreview(undefined);
  }, [draft?.id, canPlaceProjectMarker, canPlaceLandmark]);
  const defaultCategory = (item: Hotspot) => isProjectHotspot(item) ? 'Project' : mapCategoryLabel(item.mapDetails);
  const mapCategory = (item: Hotspot) => categoryGroup(mapPresentation, item.mapDetails?.legendCategory ?? defaultCategory(item));
  const mapCategoriesInUse = mapTargets ? [...new Set(hotspots.filter(item => !item.mapDetails?.hideInLegend).map(mapCategory))] : [];
  const configuredCategories = defaultMapCategories?.filter(category => mapCategoriesInUse.includes(category));
  const defaultFilters = defaultMapCategories === null ? null :
    configuredCategories && (configuredCategories.length || !defaultMapCategories?.length) ? configuredCategories :
    mapCategoriesInUse.includes('Road') ? ['Road'] : [];
  const mapFilters = selectedMapFilters === undefined ? defaultFilters : selectedMapFilters;
  const matchesMapCategory = (item: Hotspot) => !showConnectivity || !mapCategoriesInUse.length ||
    mapFilters === null || mapFilters.includes(mapCategory(item));
  const visibleHotspots = sitePreview ? siteOutlines : hotspots.filter(item => matchesOutline(item) &&
    (!preview || !mapTargets || isProjectHotspot(item) || matchesMapCategory(item)));
  const legendItems = visibleHotspots.filter(item => !item.mapDetails?.hideInLegend && matchesMapCategory(item));
  const mapFocus = mapTargets && selection ? visibleHotspots.find(item => item.id === selection.id && matchesMapCategory(item)) : undefined;
  const selectedLandmark = preview && mapFocus && mapFocus.mapDetails?.category !== 'Road' && !isProjectHotspot(mapFocus)
    ? mapFocus : undefined;
  const selectedPhotos = mapPhotos(selectedLandmark?.mapDetails);
  const selectedPhoto = selectedPhotos[0];
  const connectionLandmark = selectedLandmark ?? (canPlaceLandmark ? draft : undefined);
  const connection = connectionLandmark?.mapDetails?.connection;
  const connectionMode = connection?.mode ?? 'forward';
  const connectionHasArrows = connectionMode === 'forward' || connectionMode === 'reverse' || connectionMode === 'both';
  const projectMarker = connectionLandmark && (hotspots.find(item => isProjectHotspot(item) && item.mapDetails?.projectAnchor) ??
    hotspots.find(item => isProjectHotspot(item) && item.points.length >= 3));
  const startOverride = placingConnection === 'start' && markerPreview ? markerPreview : connection?.start;
  const endOverride = placingConnection === 'end' && markerPreview ? markerPreview : connection?.end;
  const connectionStart = startOverride ? { x: startOverride[0], y: startOverride[1] } : connectionLandmark && mapAnchor(connectionLandmark);
  const connectionEnd = endOverride ? { x: endOverride[0], y: endOverride[1] } : projectMarker && mapAnchor(projectMarker);
  let connectionPath: string | undefined;
  if (connectionMode !== 'hidden' && !connectionLandmark?.mapDetails?.legendOnly && connectionStart && connectionEnd && stageWidth > 0 && stageHeight > 0) {
    const { x, y } = connectionStart;
    const dx = connectionEnd.x - x;
    const dy = connectionEnd.y - y;
    const length = Math.hypot(dx * stageWidth / 1000, dy * stageHeight / 1000);
    if (length > 4) {
      const lift = Math.min(380, length * (connection?.lift ?? 34) * 10 / stageHeight);
      const controlY = Math.max(0, (y + connectionEnd.y) / 2 - lift);
      const midpointX = x + dx / 2;
      const vertical = Math.max(0, 1 - Math.abs(dx) * stageWidth / (length * 1000));
      const side = dx ? Math.sign(dy * dx || dx) : midpointX < 500 ? 1 : -1;
      const controlX = Math.max(0, Math.min(1000, midpointX + side * vertical * lift * stageHeight / stageWidth));
      connectionPath = `M ${x} ${y} Q ${controlX} ${controlY} ${connectionEnd.x} ${connectionEnd.y}`;
    }
  }
  useEffect(() => {
    if (!selectedPhoto) photoDialog.current?.close();
  }, [selectedPhoto]);
  useEffect(() => {
    const strip = photoStrip.current;
    const active = strip?.querySelector('[aria-current="true"]');
    if (!strip || !active || !photoDialog.current?.open) return;
    const frame = strip.getBoundingClientRect();
    const thumb = active.getBoundingClientRect();
    if (thumb.left < frame.left) strip.scrollBy(thumb.left - frame.left - 4, 0);
    if (thumb.right > frame.right) strip.scrollBy(thumb.right - frame.right + 4, 0);
  }, [photoIndex]);
  const hoveredMapItem = preview && mapTargets && hover ? visibleHotspots.find(item =>
    item.id === hover.id && !isProjectHotspot(item)) : undefined;
  const roadCardPoint = hoveredMapItem && (mapPointerPosition?.id === hoveredMapItem.id ? mapPointerPosition.point :
    hoveredMapItem.points[Math.floor(hoveredMapItem.points.length / 2)]);
  const roadCardWidth = Math.min(235, stageWidth - 16);
  const roadCardX = roadCardPoint ? roadCardPoint[0] * stageWidth / 1000 : 0;
  const roadCardY = roadCardPoint ? roadCardPoint[1] * stageHeight / 1000 : 0;
  const activeTower = sitePreview && hover?.kind === 'Tower' ? hover.targetId : null;
  const focusedTowerHotspot = activeTower ? visibleHotspots.find(item => item.targetId === activeTower) : undefined;
  const navigation = sitePreview ? [] : ordered(sections.filter(item => item.parentId === base.id))
    .filter(item => !visibleHotspots.some(hotspot => hotspot.targetId === item.id))
    .filter(item => !filtersActive || item.kind === 'Floor' && matchingFloors.has(item.id) ||
      item.kind === 'Unit' && matchingApartments.has(item.id));
  const summaryTower = base.kind === 'Tower' ? base : activeTower ? byId.get(activeTower) : undefined;
  const towerFloorIds = new Set(summaryTower ? sections.filter(item => item.parentId === summaryTower.id).map(item => item.id) : []);
  const towerUnits = towerFloorIds.size ? sections.filter(item => item.kind === 'Unit' && item.parentId && towerFloorIds.has(item.parentId)) : [];
  const filterUnits = base.kind === 'Tower' ? towerUnits :
    base.kind === 'Floor' ? sections.filter(item => item.kind === 'Unit' && item.parentId === base.id) :
    base.kind === 'Unit' ? [base] : sections.filter(item => item.kind === 'Unit');
  const visitorUnits = preview ? sections.filter(item => item.kind === 'Unit') : [];
  const sizes = visitorUnits.flatMap(item => item.apartmentSizeSqFt == null ? [] : [item.apartmentSizeSqFt]);
  const prices = visitorUnits.flatMap(item => {
    const price = item.apartmentPrice;
    return price && 'min' in price ? [price.min, price.max ?? price.min] : [];
  });
  function sliderBounds(values: number[], minimumStep: number) {
    if (!values.length) return undefined;
    const min = Math.min(...values);
    const max = Math.max(...values);
    if (min === max) return { min, max, step: minimumStep };
    const step = Math.max(minimumStep, 10 ** Math.floor(Math.log10((max - min) / 100)));
    return { min: Math.floor(min / step) * step, max: Math.ceil(max / step) * step, step };
  }
  const floorLinks = base.kind === 'Tower' ? ordered(sections.filter(item =>
    item.parentId === base.id && item.kind === 'Floor' && (!filtersActive || matchingFloors.has(item.id)))).reverse() : [];
  const filterTypes = [...new Set(filterUnits.map(item => item.apartmentType).filter(Boolean))].sort();
  const details = summaryTower?.towerDetails;
  const towerCounts = inventoryCounts(towerUnits);
  const showUnitLegend = preview && (base.kind === 'Tower' || base.kind === 'Floor') && visitorMarkings !== 'hidden';
  const unitLegend = showUnitLegend
    ? (base.kind === 'Tower' ? towerCounts : inventoryCounts(filterUnits)).filter(({ count }) => count > 0).map(({ status }) => status)
    : [];
  const overviewTowers = base.kind === 'Overview'
    ? ordered(sections.filter(item => item.kind === 'Tower' && item.parentId === base.id))
    : [];
  const facadeTower = base.kind === 'Tower' ? base : overviewTowers.find(tower => tower.id === rowTowerId);
  const canStartRows = base.kind === 'Tower' || overviewTowers.length > 0;
  const facadeFloors = facadeTower ? sections.filter(item => item.kind === 'Floor' && item.parentId === facadeTower.id)
    .sort((a, b) => sceneOrder(b, a)) : [];
  const firstRow = Math.max(0, facadeFloors.findIndex(floor => floor.id === topFloor));
  const lastMatch = facadeFloors.findIndex(floor => floor.id === bottomFloor);
  const lastRow = lastMatch < 0 ? facadeFloors.length - 1 : lastMatch;
  const rowFloors = facadeFloors.slice(firstRow, lastRow + 1);
  const canDivide = closed && shapes.length > 0 && shapes.every(points => points.length >= 3);
  const savedFloorOutlines = new Map<string, Hotspot>();
  for (const item of hotspots) {
    if (item.kind === 'Floor' && item.targetId && !savedFloorOutlines.has(item.targetId)) {
      savedFloorOutlines.set(item.targetId, item);
    }
  }
  const existingRowCount = rowFloors.filter(floor => savedFloorOutlines.has(floor.id)).length;
  let joinedRowCount = 0;
  let rowPreview: Point[][][] = [];
  let rowError = '';
  if (rowMode && canDivide && rowFloors.length) {
    try {
      const divided = divideFloorFaces(shapes, rowFloors.length);
      const aligned = divided.map((faces, index) => {
        const saved = !replaceRows ? savedFloorOutlines.get(rowFloors[index].id) : undefined;
        const joined = joinFloorFaces(faces, saved ? [saved.points, ...saved.polygons] : []);
        if (joined.joinedSaved) joinedRowCount += 1;
        return joined.faces;
      });
      rowPreview = !replaceRows && existingRowCount && joinedRowCount !== existingRowCount
        ? divided.map(faces => joinFloorFaces(faces).faces) : aligned;
    } catch (error) { rowError = errorMessage(error); }
  }
  const joinSavedRows = !replaceRows && existingRowCount > 0 && joinedRowCount === existingRowCount;
  const canSaveRows = replaceRows || joinSavedRows || existingRowCount < rowFloors.length;
  const types = [...new Set(towerUnits.map(unit => unit.apartmentType).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const detailRecord = preview && !sitePreview && (related?.kind === 'Floor' || related?.kind === 'Unit') ? related : undefined;
  const hoverFloor = detailRecord?.kind === 'Floor' ? detailRecord :
    detailRecord?.kind === 'Unit' ? byId.get(detailRecord.parentId ?? '') : undefined;
  const hoverTower = hoverFloor?.parentId ? byId.get(hoverFloor.parentId) : undefined;
  const floorCaption = hoverFloor?.name ?? '';
  const detailHover = detailRecord ? hover : undefined;
  const unitsOnHoverFloor = detailRecord?.kind === 'Floor' ?
    sections.filter(item => item.kind === 'Unit' && item.parentId === detailRecord.id) : [];
  const hoverTypes = [...new Set(unitsOnHoverFloor.map(unit => unit.apartmentType).filter(Boolean))];
  const hoverSizes = unitsOnHoverFloor.flatMap(unit => unit.apartmentSizeSqFt != null ? [unit.apartmentSizeSqFt] : []);
  const formatSize = (size: number) => size.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  const sizeLabel = detailRecord?.apartmentSizeSqFt != null ? formatSize(detailRecord.apartmentSizeSqFt) + ' sq ft' :
    hoverSizes.length ? (Math.min(...hoverSizes) === Math.max(...hoverSizes) ? formatSize(hoverSizes[0]) :
      formatSize(Math.min(...hoverSizes)) + '–' + formatSize(Math.max(...hoverSizes))) + ' sq ft' : '';
  function priceSummary(apartments: Section[]) {
    const prices = apartments.flatMap(item => item.apartmentPrice ? [item.apartmentPrice] : []);
    const numeric = prices.filter(price => 'min' in price);
    if (!numeric.length) {
      const labels = new Set(prices.map(apartmentPriceLabel));
      return labels.size === 1 ? labels.values().next().value ?? '' : '';
    }
    return apartmentPriceLabel({
      min: Math.min(...numeric.map(price => price.min)),
      max: Math.max(...numeric.map(price => price.max ?? price.min)),
    });
  }
  const towerPriceLabel = priceSummary(towerUnits);
  const hoverPriceLabel = detailRecord?.kind === 'Unit' ? apartmentPriceLabel(detailRecord.apartmentPrice) : priceSummary(unitsOnHoverFloor);
  const angleInfo = detailRecord && <>
    <strong>{hoverTower?.name ?? sceneName(base)}{floorCaption ? ' · ' + floorCaption : ''}</strong>
    {detailRecord.kind === 'Unit' ? <>
      <p>{sceneName(detailRecord)}</p>
      <p>{[detailRecord.apartmentType, sizeLabel, detailRecord.inventoryStatus].filter(Boolean).join(' · ')}</p>
    </> : <>
      <p>{unitsOnHoverFloor.length} {unitsOnHoverFloor.length === 1 ? 'apartment' : 'apartments'}</p>
      {unitsOnHoverFloor.length > 0 && <ul className="tower-counts">
        {inventoryCounts(unitsOnHoverFloor).map(({ status, count }) =>
          <li key={status}><i className="status-dot" style={{ background: palette[status] }} /><b>{count}</b> {status === 'Unspecified' ? 'Not set' : status}</li>)}
      </ul>}
      {hoverTypes.length > 0 && <p>{hoverTypes.join(' · ')}</p>}
      {sizeLabel && <p>{sizeLabel}</p>}
    </>}
    {hoverPriceLabel && <p>Price: {hoverPriceLabel}</p>}
  </>;
  const cardPoints = detailHover ? [detailHover.points, ...detailHover.polygons].flat() :
    focusedTowerHotspot ? [focusedTowerHotspot.points, ...focusedTowerHotspot.polygons].flat() : [];
  const right = cardPoints.length ? Math.max(...cardPoints.map(point => point[0])) * stageWidth / 1000 : 0;
  const left = cardPoints.length ? Math.min(...cardPoints.map(point => point[0])) * stageWidth / 1000 : 0;
  const cardWidth = Math.min(260, stageWidth * .43);
  const cardX = right + cardWidth + 18 <= stageWidth ? right + 10 : Math.max(8, left - cardWidth - 10);
  const outlineTop = cardPoints.length ? Math.min(...cardPoints.map(point => point[1])) / 10 : 5;
  const cardTop = hoverFloor ? Math.min(95, Math.max(5, outlineTop)) : Math.min(55, Math.max(5, outlineTop));
  const towerInfo = summaryTower && <>
    <strong>{summaryTower.name}</strong>
    <p>{towerFloorIds.size} {towerFloorIds.size === 1 ? 'floor' : 'floors'} · {towerUnits.length} {towerUnits.length === 1 ? 'apartment' : 'apartments'}</p>
    {towerUnits.length > 0 && <ul className="tower-counts">{towerCounts.map(({ status, count }) =>
      <li key={status}><i className="status-dot" style={{ background: palette[status] }} /><b>{count}</b> {status === 'Unspecified' ? 'Not set' : status}</li>)}</ul>}
    {(types.length > 0 || details?.configurations) && <p>{types.join(' · ') || details?.configurations}</p>}
    {details?.area && <p>{details.area}</p>}
    {towerPriceLabel && <p>Price: {towerPriceLabel}</p>}
    {details?.description && <p>{details.description}</p>}
  </>;

  function inspect(item: Section) {
    const outline = visibleHotspots.find(hotspot => hotspot.kind === 'Tower' && hotspot.targetId === item.id);
    setHover(outline);
    setSelection(outline ? undefined : { id: item.id, label: sceneName(item), kind: 'Tower', targetId: item.id, status: 'Unspecified' });
  }

  function assign(id: string) {
    const scene = byId.get(id);
    if (!draft) return;
    if (!scene || scene.kind === 'Overview' || scene.kind === 'Custom') {
      setDraft({ ...draft, targetId: null, towerId: null });
      return;
    }
    setDraft({ ...draft, targetId: scene.id,
      label: !draft.label.trim() || (assigned && draft.label === sceneName(assigned)) ? sceneName(scene) : draft.label,
      kind: scene.kind, towerId: null, status: 'Unspecified' });
  }

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = element;
      setSize(current => current.width === width && current.height === height ? current : { width, height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [mediaId, expanded]);

  const editingHotspot = Boolean(draft);
  useEffect(() => {
    if (!preview && editingHotspot) videoElement.current?.pause();
  }, [preview, editingHotspot]);

  useEffect(() => {
    if (!expanded) return;
    fullscreenButton.current?.focus();
    function onEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeExpandedEditor();
      }
    }
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [expanded]);

  function closeExpandedEditor() {
    setExpanded(false);
    requestAnimationFrame(() => fullscreenButton.current?.focus());
  }

  useEffect(() => {
    if (!visitorCanZoom) return;
    const panes = [['render', viewport.current, setZoom], ['plan', planViewport.current, setPlanZoom]] as const;
    const cleanups = panes.flatMap(([key, pane, setPaneZoom]) => pane ? [
      bindImageGestures(pane, () => visitorZoom.current[key], (next, anchor) => {
        if (next === visitorZoom.current[key]) return;
        const image = pane.firstElementChild;
        if (!(image instanceof HTMLElement)) return;
        const bounds = pane.getBoundingClientRect();
        const frame = image.getBoundingClientRect();
        if (!frame.width || !frame.height) return;
        pendingImageScroll.current.set(pane, {
          pane, image, x: (anchor.x - frame.left) / frame.width, y: (anchor.y - frame.top) / frame.height,
          anchorX: anchor.x - bounds.left, anchorY: anchor.y - bounds.top,
        });
        visitorZoom.current[key] = next;
        setPaneZoom(next);
      }),
    ] : []);
    return () => cleanups.forEach(cleanup => cleanup());
  }, [visitorCanZoom, section.imageId, apartmentImages?.planId, apartmentImages?.showRender]);

  useLayoutEffect(() => {
    for (const { pane, image, x, y, anchorX, anchorY } of pendingImageScroll.current.values()) {
      const bounds = pane.getBoundingClientRect();
      const frame = image.getBoundingClientRect();
      pane.scrollBy(frame.left - bounds.left + x * frame.width - anchorX,
        frame.top - bounds.top + y * frame.height - anchorY);
    }
    pendingImageScroll.current.clear();
  }, [zoom, planZoom]);

  function changeZoom(next: number, anchor?: { x: number; y: number }) {
    const element = viewport.current;
    const stage = element?.querySelector<HTMLElement>(':scope > .stage');
    if (!element || !stage || next === zoom) return;
    const bounds = element.getBoundingClientRect();
    const frame = stage.getBoundingClientRect();
    if (!frame.width || !frame.height) return;
    const x = anchor?.x ?? bounds.left + element.clientWidth / 2;
    const y = anchor?.y ?? bounds.top + element.clientHeight / 2;
    pendingImageScroll.current.set(element, {
      pane: element, image: stage, x: (x - frame.left) / frame.width, y: (y - frame.top) / frame.height,
      anchorX: x - bounds.left, anchorY: y - bounds.top,
    });
    setZoom(next);
  }

  useEffect(() => {
    const element = viewport.current;
    if (!element || preview || !mapTargets || !imageReady) return;
    function onWheel(event: WheelEvent) {
      if (!event.deltaY) return;
      event.preventDefault();
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      const next = Math.max(1, Math.min(8, zoom * Math.exp(-delta * .002)));
      changeZoom(next, { x: event.clientX, y: event.clientY });
    }
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [preview, mapTargets, imageReady, zoom]);

  function recordSceneEdit(ids: string[], after: Hotspot[]) {
    if (!ids.length) return;
    const changed = new Set(ids);
    const action = { ids, before: hotspots.filter(item => changed.has(item.id)), after };
    sceneHistory.current = { undo: [...sceneHistory.current.undo.slice(-49), action], redo: [] };
    refreshHistory(version => version + 1);
  }

  function applyChanges(ids: string[], values: Hotspot[]) {
    const byHotspot = new Map(values.map(({ id, ...value }) => [id, value]));
    return api<Hotspot[]>(path + '/hotspots/changes', json('PUT', {
      changes: ids.map(id => ({ id, value: byHotspot.get(id) ?? null })),
    }));
  }

  function undoOrRedo(direction: 'undo' | 'redo') {
    if (draft && history.current[direction].length) { restoreEdit(direction); return; }
    if (draft) return;
    const action = sceneHistory.current[direction].at(-1);
    if (!action) return;
    void change(async () => {
      const updated = await applyChanges(action.ids, direction === 'undo' ? action.before : action.after);
      sceneHistory.current[direction].pop();
      sceneHistory.current[direction === 'undo' ? 'redo' : 'undo'].push(action);
      setHotspots(updated);
      setNotice(direction === 'undo' ? 'Hotspot change undone.' : 'Hotspot change redone.');
    });
  }

  function removeHotspots(ids: string[], prompt: string) {
    if (!ids.length || busy || !window.confirm(prompt)) return;
    void change(async () => {
      const removed = new Set(ids);
      const detached = hotspots.filter(item => !removed.has(item.id) && item.towerId && removed.has(item.towerId))
        .map(item => ({ ...item, towerId: null }));
      const changed = [...ids, ...detached.map(item => item.id)];
      const updated = await applyChanges(changed, detached);
      recordSceneEdit(changed, detached);
      setMultiIds(new Set());
      if (batchMode) finishBatch();
      setHotspots(updated);
      setDraft(undefined);
      setNotice('Hotspots removed from this view. Use Undo to restore.');
    });
  }

  function snapshot(): EditSnapshot | undefined {
    return draft ? { draft, part, closed } : undefined;
  }

  function resetHistory() {
    history.current = { undo: [], redo: [] };
    refreshHistory(version => version + 1);
  }

  function rememberEdit() {
    const state = snapshot();
    if (!state) return;
    const undo = [...history.current.undo.slice(-99), state];
    history.current = { undo, redo: [] };
    refreshHistory(version => version + 1);
  }

  function restoreEdit(direction: 'undo' | 'redo') {
    const state = snapshot();
    const previous = history.current[direction].pop();
    if (!state || !previous) return;
    history.current[direction === 'undo' ? 'redo' : 'undo'].push(state);
    setDraft(previous.draft);
    setPart(previous.part);
    setClosed(previous.closed);
    setVertices(new Set());
    setAddingPoint(false);
    finishDrag();
    setError('');
    refreshHistory(version => version + 1);
  }

  function setOutlineClosed(value: boolean) {
    rememberEdit();
    setClosed(value);
  }

  function saveMapItem() {
    if (!draft?.mapDetails) return;
    const { libraryId, handles, laneHandles, projectAnchor, projectCardPlacement, landmarkAnchor, markerDisplay, markerImage, legendOnly, hideInLegend, legendCategory, connection, projectOutlineVisibility,
      projectFillOpacity, projectStrokeOpacity, projectStrokeWidth, ...details } = draft.mapDetails;
    const entry: MapLibraryItem = { id: libraryId ?? crypto.randomUUID(), label: draft.label.trim(),
      color: draft.outlineStyle?.color ?? customColorFor(draft, 0), outlineStyle: draft.outlineStyle, details };
    void change(async () => {
      await onSaveMapItem(entry);
      setDraft(applyMapItem(draft, entry));
      setLibrarySelection(entry.id);
      if (libraryOnly) setDraft(undefined);
      setNotice(libraryOnly ? 'Map library item saved.' : 'Map library item saved. Save the hotspot to keep this placement.');
    });
  }

  function attachRoad() {
    const source = hotspots.find(item => item.id === attachRoadId && item.mapDetails?.category === 'Road');
    if (!draft || !source) return;
    const sourcePaths = [source.points, ...source.polygons];
    if (shapes.length + sourcePaths.length > 32) {
      setError('A road can have up to 32 paths.');
      return;
    }
    rememberEdit();
    setDraft(withRoadHandles({ ...draft, polygons: [...draft.polygons, ...sourcePaths] }, [
      ...shapes.map((_, index) => roadHandles(draft, index)),
      ...sourcePaths.map((_, index) => roadHandles(source, index)),
    ]));
    setPart(shapes.length);
    setVertices(new Set());
    setAttachRoadId('');
    setError('');
  }

  function removeRoadPath(index: number) {
    if (!draft || shapes.length < 2) return;
    rememberEdit();
    const [points, ...polygons] = shapes.filter((_, shape) => shape !== index);
    setDraft(withRoadHandles({ ...draft, points, polygons },
      shapes.map((_, shape) => roadHandles(draft, shape)).filter((_, shape) => shape !== index)));
    setPart(0);
    setVertices(new Set());
    setClosed(true);
  }

  function deletePoints() {
    if (!draft || !vertices.size) return;
    const remaining = shapes.map((shape, index) => shape.filter((_, point) => !vertices.has(index + ':' + point)));
    if (remaining.some(shape => shape.length < minimumDraftPoints)) {
      setError(draftRoad ? 'Keep at least two points in the road.' : 'Keep at least three points in each outline. Use Remove polygon to delete a whole piece.');
      return;
    }
    rememberEdit();
    const [points, ...polygons] = remaining;
    const updated = { ...draft, points, polygons };
    setDraft(draftRoad ? withRoadHandles(updated, shapes.map((_, shape) =>
      roadHandles(draft, shape)?.filter((_, index) => !vertices.has(shape + ':' + index)))) : updated);
    setVertices(new Set());
    setError('');
  }

  function updatePoints(points: Point[]) {
    rememberEdit();
    setDraft(current => {
      if (!current) return current;
      const updated = part === 0 ? { ...current, points } : {
        ...current, polygons: current.polygons.map((polygon, index) => index === part - 1 ? points : polygon),
      };
      return draftRoad ? withRoadHandles(updated, shapes.map((_, index) =>
        index === part ? roadHandles(current, index)?.slice(0, points.length) : roadHandles(current, index))) : updated;
    });
  }

  useEffect(() => {
    if (preparedScene) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const load = preview
      ? api<{ hotspots: Hotspot[] }>('/viewer' + path.replace('/sections/', '/scenes/'), { signal }).then(scene => scene.hotspots)
      : api<Hotspot[]>(path + '/hotspots', { signal });
    load.then(items => {
      setHotspots(items);
      setLoaded(true);
    }).catch(error => { if (!controller.signal.aborted) setError(errorMessage(error)); });
    return () => controller.abort();
  }, [path, preview, preparedScene]);

  async function change(action: () => Promise<void>) {
    setError('');
    setNotice('');
    setBusy(true);
    try { await action(); }
    catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  function displayLabel(item: PreviewSelection) {
    const unit = item.targetId ? byId.get(item.targetId) : undefined;
    return unit?.kind === 'Unit' && item.label === 'Flat ' + unit.name ? sceneName(unit) : item.label;
  }

  function setApartmentPieces(count: number) {
    setApartmentLinks(Array.from({ length: count }, (_, index) => floorApartments[index]?.id ?? ''));
    setApartmentCuts(Array.from({ length: Math.max(0, count - 1) }, (_, index) => Math.round(1000 * (index + 1) / count) / 10));
  }

  function finishBatch() {
    setBatchMode(false);
    setBatchSelected(new Set());
    setBatchCount(0);
    setBatchApartmentOrder([]);
    setBatchCuts([]);
    setBatchReplace(false);
  }

  function saveBatch() {
    if (!batchPreview.length || busy) return;
    void change(async () => {
      const saved = await api<Hotspot[]>(path + '/apartment-outlines', json('POST', { batches: batchPreview, replace: batchReplace }));
      recordSceneEdit(saved.map(item => item.id), saved);
      const updated = new Set(saved.map(item => item.id));
      setHotspots(items => [...items.filter(item => !updated.has(item.id)), ...saved]);
      setNotice(saved.length ? 'Saved ' + saved.length + ' apartment outlines across the selected floors.' :
        'These apartments already have outlines on this view.');
      finishBatch();
    });
  }

  function generateApartments() {
    if (!savedFloor?.targetId || !apartmentPreview.length) return;
    const floor = savedFloor.targetId;
    void change(async () => {
      const outlines = apartmentPreview.flatMap(([points, ...polygons], index) => {
        const apartment = apartmentLinks[index];
        return apartment ? [{ points, polygons, apartment }] : [];
      });
      if (!outlines.length) return;
      const created = await api<Hotspot[]>(path + '/apartment-outlines', json('POST', { floor, outlines, style: draft ? savedStyle(draft) : {}, replace: replaceApartmentRows }));
      recordSceneEdit(created.map(item => item.id), created);
      const changed = new Set(created.map(item => item.id));
      setHotspots(items => [...items.filter(item => !changed.has(item.id)), ...created]);
      setApartmentLinks([]);
      setDraft(undefined);
      setNotice(created.length ? 'Saved ' + created.length + ' apartment outlines.' :
        'These apartments already have outlines on this view.');
    });
  }

  function generateFloors() {
    if (!facadeTower || !canDivide || !rowPreview.length || !canSaveRows) return;
    void change(async () => {
      const rows = rowPreview.map(([points, ...polygons], index) => ({ points, polygons, floor: rowFloors[index].id }));
      const created = await api<Hotspot[]>(path + '/floor-outlines', json('POST', { tower: facadeTower.id, rows, style: draft ? savedStyle(draft) : {}, replace: replaceRows, extend: joinSavedRows }));
      const updated = new Set(created.map(item => item.id));
      recordSceneEdit([...updated], created);
      setHotspots(items => [...items.filter(item => !updated.has(item.id)), ...created]);
      setRowMode(false);
      setDraft(undefined);
      setNotice(created.length ? (joinSavedRows ? 'Joined saved floor outlines to the new face.' : 'Saved ' + created.length + ' floor outlines.') :
        'These floors already have outlines here.');
    });
  }

  function start(kind: Hotspot['kind'] = 'Tower', road = false, projectLink = false, markerOnly = false, entry?: MapLibraryItem) {
    setRectangleMode(false);
    exitMulti();
    setLibraryOnly(false);
    setAttachRoadId('');
    resetHistory();
    setApartmentLinks([]);
    setReplaceApartmentRows(false);

    setVertices(new Set());
    setAddingPoint(false);
    finishDrag();
    setRowMode(false);
    setReplaceRows(false);
    const hotspot: Hotspot = { id: crypto.randomUUID(), label: projectLink ? mapProject?.name ?? '' : '', kind: base.kind === 'Tower' ? 'Floor' : base.kind === 'Floor' ? 'Unit' : mapTargets ? 'Other' : kind, points: [], polygons: [],
      targetId: projectLink ? mapProject?.targetId ?? null : null, color: projectLink ? '#a7e5d2' : road ? '#f4b956' : null, polygonColors: [], polygonNames: [], status: 'Unspecified', towerId: null,
      ...(mapTargets ? { mapDetails: { category: road ? 'Road' : 'Landmark', description: '', animated: road, reverse: false } } : {}) };
    setDraft(entry ? applyMapItem(hotspot, entry) : hotspot);
    setPart(0);
    setTopFloor('');
    setBottomFloor('');
    setCursor(undefined);
    setPan(false);
    setClosed(markerOnly);
    setNotice('');
  }

  function startRectangle(project = false) {
    start('Tower', false, project);
    setRectangleMode(true);
    setDraft(current => current && { ...current, outlineStyle: { rounding: 12 } });
  }

  const drawingRectangle = Boolean(rectangleMode && draft && !closed && part === 0 && !activePoints.length && !pan && !busy);

  function rectanglePoints(event: PointerEvent<SVGSVGElement>, from: Point): Point[] {
    let [x, y] = grid(position(event, event.currentTarget));
    if (event.shiftKey) {
      const aspect = stageWidth / stageHeight;
      const dx = x - from[0];
      const dy = y - from[1];
      const side = Math.min(Math.max(Math.abs(dx) * aspect, Math.abs(dy)),
        (dx < 0 ? from[0] : 1000 - from[0]) * aspect, dy < 0 ? from[1] : 1000 - from[1]);
      x = from[0] + (dx < 0 ? -side : side) / aspect;
      y = from[1] + (dy < 0 ? -side : side);
    }
    const [left, right] = [Math.min(from[0], x), Math.max(from[0], x)];
    const [top, bottom] = [Math.min(from[1], y), Math.max(from[1], y)];
    return [[left, top], [right, top], [right, bottom], [left, bottom]];
  }

  function cancelRectangle() {
    rectangleStart.current = null;
    setRectanglePreview([]);
  }

  function position(event: { clientX: number; clientY: number }, element: SVGSVGElement): Point {
    const bounds = element.getBoundingClientRect();
    return [(event.clientX - bounds.left) * 1000 / bounds.width, (event.clientY - bounds.top) * 1000 / bounds.height];
  }

  function grid(point: Point): Point {
    const adjust = (value: number) => Math.min(1000, Math.max(0, snap ? Math.round(value / 2) * 2 : value));
    return [adjust(point[0]), adjust(point[1])];
  }

  function finishDrag() {
    vertexDrag.current = null;
    setSnapMarker(undefined);
  }

  function beginVertexDrag(event: PointerEvent<SVGEllipseElement>, shape: number, index: number) {
    if (!closed || busy || pan || addingPoint || placingMarker || placingConnection || event.button !== 0) return;
    const svg = event.currentTarget.ownerSVGElement;
    if (!svg) return;
    event.preventDefault();
    svg.focus();
    const anchor = shapes[shape][index];
    const key = shape + ':' + index;
    const coincident = shapes.flatMap((points, part) => points.flatMap((point, i) =>
      Math.abs(point[0] - anchor[0]) < .00001 && Math.abs(point[1] - anchor[1]) < .00001 ? [part + ':' + i] : []));
    if (event.shiftKey || event.ctrlKey || event.metaKey) {
      const next = new Set(vertices);
      for (const candidate of coincident) {
        if (vertices.has(key)) next.delete(candidate);
        else next.add(candidate);
      }
      setVertices(next);
      return;
    }
    const selected = vertices.has(key) ? new Set([...vertices, ...coincident]) : new Set(coincident);
    setVertices(selected);
    const targets = [
      ...hotspots.filter(item => item.id !== draft?.id).flatMap(item => [item.points, ...item.polygons]).flat(),
      ...shapes.flatMap((points, part) => points.filter((_, i) => !selected.has(part + ':' + i))),
    ];
    vertexDrag.current = { origin: position(event, svg), anchor, shapes, selected, targets, recorded: false };
    svg.setPointerCapture(event.pointerId);
  }

  function addPoint(event: MouseEvent<SVGSVGElement>) {
    if (!draft || closed || busy || pan) return;
    const first = activePoints[0];
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!draftRoad && first && activePoints.length >= 3 && Math.hypot(
      event.clientX - bounds.left - first[0] * bounds.width / 1000,
      event.clientY - bounds.top - first[1] * bounds.height / 1000,
    ) <= 12) {
      setOutlineClosed(true);
      return;
    }
    if (activePoints.length >= 256) return;
    const raw = position(event, event.currentTarget);
    const targets = vertexSnap ? [
      ...hotspots.flatMap(item => [item.points, ...item.polygons]).flat(),
      ...shapes.filter((_, index) => index !== part).flat(),
    ] : [];
    const point = snapVertex(raw, targets, bounds.width, bounds.height) ?? grid(raw);
    const last = activePoints.at(-1);
    if (last?.[0] === point[0] && last[1] === point[1]) return;
    updatePoints([...activePoints, point]);
  }

  function changeMapPhotos(id: string, photos: string[]) {
    setDraft(current => current?.id === id ? {
      ...current, kind: 'Other', mapDetails: {
        category: 'Landmark', description: '', animated: false, reverse: false,
        ...current.mapDetails, photo: null, photos,
      },
    } : current);
  }

  function changeLandmarkConnection(details: NonNullable<NonNullable<Hotspot['mapDetails']>['connection']>) {
    if (!draft?.mapDetails) return;
    setDraft({ ...draft, mapDetails: { ...draft.mapDetails, connection: { ...draft.mapDetails.connection, ...details } } });
  }

  function mapAnchor(item: Hotspot) {
    const customAnchor = isProjectHotspot(item) ? item.mapDetails?.projectAnchor : item.mapDetails?.landmarkAnchor;
    return customAnchor ? { x: customAnchor[0], y: customAnchor[1] } : outlineLabelPosition(item.points);
  }

  function mapPin(item: Hotspot) {
    if (!mapTargets || item.mapDetails?.category === 'Road' || (item.points.length < 3 && !(isProjectHotspot(item) && item.mapDetails?.projectAnchor)) || !stageWidth || !stageHeight) return null;
    const anchor = mapAnchor(item);
    if (!anchor) return null;
    const { x, y } = anchor;
    if (mapProject && isProjectHotspot(item)) {
      const badgeWidth = Math.min(178, stageWidth - 16);
      if (badgeWidth < 90) return null;
      const width = 1000 * badgeWidth / stageWidth;
      const height = 49_000 / stageHeight;
      const gapX = 12_000 / stageWidth;
      const gapY = 12_000 / stageHeight;
      const marginX = 8000 / stageWidth;
      const marginY = 8000 / stageHeight;
      const placements = {
        top: { left: x - width / 2, top: y - height - gapY, fits: y - height - gapY >= marginY },
        bottom: { left: x - width / 2, top: y + gapY, fits: y + gapY + height <= 1000 - marginY },
        left: { left: x - width - gapX, top: y - height / 2, fits: x - width - gapX >= marginX },
        right: { left: x + gapX, top: y - height / 2, fits: x + gapX + width <= 1000 - marginX },
      };
      const preferred = item.mapDetails?.projectCardPlacement ?? 'top';
      const opposite = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' } as const;
      const order = [preferred, opposite[preferred], 'top', 'bottom', 'left', 'right'] as const;
      const placement = placements[order.find(side => placements[side].fits) ?? preferred];
      const left = Math.max(marginX, Math.min(placement.left, 1000 - width - marginX));
      const top = Math.max(0, Math.min(placement.top, 1000 - height));
      const connector = polygonPath([[x, y], [
        Math.max(left, Math.min(x, left + width)),
        Math.max(top, Math.min(y, top + height)),
      ]], false);
      return <g className="map-project-marker" aria-hidden="true">
        <path className="map-project-connector-hit" d={connector} stroke="transparent" strokeWidth="22"
          fill="none" vectorEffect="non-scaling-stroke" />
        <path className="map-project-connector-line" d={connector}
          stroke="#bce9da" strokeWidth="1.5" fill="none" vectorEffect="non-scaling-stroke" />
        <ellipse cx={x} cy={y} rx={4700 / stageWidth} ry={4700 / stageHeight} fill="#bce9da" stroke="#142a31"
          strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        <svg className="map-project-badge-frame" x={left} y={top} width={width} height={height} viewBox={'0 0 ' + badgeWidth + ' 49'}
          preserveAspectRatio="none">
          <foreignObject width={badgeWidth} height="49">
            <div className="map-project-badge">
              {mapProject.logoId && <img src={'/api/media/' + mapProject.logoId} alt="" />}
              <span><small>EXPLORE PROJECT</small><strong>{mapProject.name}</strong></span>
              <span className="map-project-badge-arrow">→</span>
            </div>
          </foreignObject>
        </svg>
      </g>;
    }
    const image = item.mapDetails?.markerDisplay === 'gallery' ? mapPhotos(item.mapDetails)[0] :
      item.mapDetails?.markerDisplay === 'custom' ? item.mapDetails.markerImage : undefined;
    if (image) {
      const width = 80_000 / stageWidth;
      const height = 62_000 / stageHeight;
      return <svg className={'map-default-pin map-image-pin' + (preview ? ' map-pin-fade' : '')}
        x={x - width / 2} y={y - height} width={width} height={height} viewBox="0 0 80 62"
        preserveAspectRatio="none" aria-hidden="true">
        <path d="M34 52h12l-6 9Z" fill={colorFor(item)} />
        <foreignObject width="80" height="54">
          <div className="map-image-pin-frame"><img key={image} src={image} alt="" style={{ outlineColor: colorFor(item) }}
            onLoad={event => {
              const photo = event.currentTarget;
              const scale = Math.min(76 / photo.naturalWidth, 52 / photo.naturalHeight);
              photo.style.width = photo.naturalWidth * scale + 'px';
              photo.style.height = photo.naturalHeight * scale + 'px';
            }} /></div>
        </foreignObject>
      </svg>;
    }
    const width = 36_000 / stageWidth;
    const height = 43_000 / stageHeight;

    const pinGradient = 'map-pin-' + item.id;
    const shineGradient = 'map-pin-shine-' + item.id;
    const color = colorFor(item);
    return <svg className={'map-default-pin' + (preview ? ' map-pin-fade' : '')} x={x - width / 2} y={y - height * .91} width={width} height={height}
      viewBox="0 0 36 43" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={pinGradient} x1="0%" y1="0%" x2="100%" y2="95%">
          <stop stopColor={color} /><stop offset=".48" stopColor={color} />
          <stop offset="1" stopColor="#162838" />
        </linearGradient>
        <radialGradient id={shineGradient} cx="30%" cy="20%" r="75%">
          <stop stopColor="#fff" stopOpacity=".85" /><stop offset=".72" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="18" cy="39" rx="10.5" ry="3" fill="#08121a" opacity=".42" />
      <path d="M18 38C15 33 4 24 4 16a14 14 0 0 1 28 0c0 8-11 17-14 22Z"
        fill={'url(#' + pinGradient + ')'} stroke="#132335" strokeWidth="1.2" />
      <path d="M18 37C15 32 5 24 5 16a13 13 0 0 1 26 0c0 8-10 16-13 21Z"
        fill={'url(#' + shineGradient + ')'} />
      <ellipse cx="18" cy="15" rx="7.2" ry="7" fill="#162b3c" opacity=".65" />
      <LandmarkGlyph icon={appearance.landmark} />
    </svg>;
  }

  function locateMapCard(event: PointerEvent<SVGGElement>, item: Hotspot) {
    const svg = event.currentTarget.ownerSVGElement;
    if (preview && mapTargets && svg) {
      setMapPointerPosition({ id: item.id, point: position(event, svg) });
    }
  }

  function beginRoadPoint(event: PointerEvent<SVGSVGElement>) {
    if (!draftRoad || closed || busy || pan || event.button !== 0 || activePoints.length >= 256) return;
    const raw = position(event, event.currentTarget);
    const bounds = event.currentTarget.getBoundingClientRect();
    const targets = vertexSnap ? [
      ...hotspots.filter(item => item.id !== draft?.id).flatMap(item => [item.points, ...item.polygons]).flat(),
      ...shapes.flatMap((shape, index) => index === part ? [] : shape),
    ] : [];
    roadPointer.current = {
      id: event.pointerId, x: event.clientX, y: event.clientY,
      anchor: snapVertex(raw, targets, bounds.width, bounds.height) ?? grid(raw),
    };
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function roadHandle(event: PointerEvent<SVGSVGElement>, gesture: NonNullable<typeof roadPointer.current>): Point {
    const bounds = event.currentTarget.getBoundingClientRect();
    return [Math.max(-1000, Math.min(1000, 1000 * (event.clientX - gesture.x) / bounds.width)),
      Math.max(-1000, Math.min(1000, 1000 * (event.clientY - gesture.y) / bounds.height))];
  }

  function finishRoadPoint(event: PointerEvent<SVGSVGElement>) {
    const gesture = roadPointer.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    roadPointer.current = null;
    setRoadHandlePreview(undefined);
    if (!draft?.mapDetails || closed || busy) return;
    const last = activePoints.at(-1);
    if (last?.[0] === gesture.anchor[0] && last[1] === gesture.anchor[1]) return;
    const handle = Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) >= 4 ? roadHandle(event, gesture) : null;
    const handles = activePoints.map((_, index) => roadHandles(draft, part)?.[index] ?? null);
    rememberEdit();
    const [points, ...polygons] = shapes.map((shape, index) => index === part ? [...shape, gesture.anchor] : shape);
    setDraft(withRoadHandles({ ...draft, points, polygons }, shapes.map((_, index) =>
      index === part ? [...handles, handle] : roadHandles(draft, index))));
  }

  function insertPoint(event: MouseEvent<SVGSVGElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const edge = nearestEdge(shapes, position(event, event.currentTarget), bounds.width, bounds.height, !draftRoad);
    if (!edge) { setError('Click on an outline edge between two points.'); return; }
    rememberEdit();
    const [points, ...polygons] = shapes.map((shape, index) =>
      index === edge.shape ? [...shape.slice(0, edge.index), edge.point, ...shape.slice(edge.index)] : shape);
    if (!draft) return;
    const updated = { ...draft, points, polygons };
    setDraft(draftRoad ? withRoadHandles(updated, [points, ...polygons].map((shape, index) =>
      index !== edge.shape ? roadHandles(draft, index) : shape.map((_, position) => position === edge.index ? null :
        roadHandles(draft, index)?.[position < edge.index ? position : position - 1] ?? null))) : updated);
    setVertices(new Set([edge.shape + ':' + edge.index]));
    setAddingPoint(false);
    setError('');
  }

  function dragPoint(event: PointerEvent<SVGSVGElement>) {
    if (!draft || busy || pan) return;
    const pointer = position(event, event.currentTarget);
    if (!closed) { setCursor(grid(pointer)); return; }
    const drag = vertexDrag.current;
    if (!drag) return;
    if (!drag.recorded) {
      if (Math.hypot((pointer[0] - drag.origin[0]) * stageWidth / 1000, (pointer[1] - drag.origin[1]) * stageHeight / 1000) < 2) return;
      rememberEdit();
      drag.recorded = true;
    }
    const raw: Point = [drag.anchor[0] + pointer[0] - drag.origin[0], drag.anchor[1] + pointer[1] - drag.origin[1]];
    const bounds = event.currentTarget.getBoundingClientRect();
    const snapped = vertexSnap ? snapVertex(raw, drag.targets, bounds.width, bounds.height) : undefined;
    const [points, ...polygons] = moveVertices(drag.shapes, drag.selected, drag.anchor, snapped ?? grid(raw));
    setDraft(current => current && { ...current, points, polygons });
    setSnapMarker(snapped);
  }

  function save(drawNext = false) {
    if (!draft || !closed) return;
    const { id, ...input } = draft;
    const checked = hotspotInput.safeParse(input);
    if (!checked.success) {
      setError(checked.error.issues[0].message);
      return;
    }
    void change(async () => {
      const linked = draft.mapDetails?.libraryId ? mapLibrary?.[draft.mapDetails.libraryId] : undefined;
      const { id: _id, ...placement } = linked ? applyMapItem(draft, linked) : draft;
      const saved = await api<Hotspot>(path + '/hotspots/' + id, json('PUT', placement));
      recordSceneEdit([id], [saved]);
      setHotspots(items => items.some(item => item.id === id)
        ? items.map(item => item.id === id ? saved : item) : [...items, saved]);
      if (drawNext) start(draft.kind, draftRoad);
      else setDraft(undefined);
      setNotice('Hotspot saved.');
    });
  }

  function savedFloorOutline(hotspot: Hotspot): Hotspot | undefined {
    const target = hotspot.targetId ? byId.get(hotspot.targetId) : undefined;
    const floor = target?.kind === 'Unit' ? byId.get(target.parentId ?? '') : target;
    if (floor?.kind !== 'Floor' || !floor.parentId) return;
    if (base.kind === 'Tower' ? floor.parentId !== base.id : byId.get(floor.parentId)?.parentId !== base.id) return;
    return hotspot.kind === 'Floor' ? hotspot : hotspots.find(item => item.kind === 'Floor' && item.targetId === floor.id);
  }

  function selectBatchFloor(hotspot?: Hotspot) {
    if (preview || !canBatchSplit || busy || pan) return;
    const clicked = hotspot ? savedFloorOutline(hotspot) : undefined;
    if (hotspot && !clicked) {
      setError('Select an outline linked to a floor in this tower.');
      return;
    }
    if (clicked && !sections.some(item => item.kind === 'Unit' && item.parentId === clicked.targetId)) {
      setError('This floor has no apartments to divide.');
      return;
    }
    const saved = draft && hotspots.find(item => item.id === draft.id);
    if (draft && (!saved || rowMode || apartmentLinks.length ||
      JSON.stringify(saved) !== JSON.stringify(draft))) {
      setError('Save or cancel your current edits before selecting multiple floors.');
      return;
    }
    const first = saved ? savedFloorOutline(saved) : undefined;
    const seed = first && sections.some(item => item.kind === 'Unit' && item.parentId === first.targetId) ? first : undefined;
    const chosenTower = batchTowerId ?? (seed ? byId.get(seed.targetId ?? '')?.parentId : undefined);
    if (clicked && chosenTower && byId.get(clicked.targetId ?? '')?.parentId !== chosenTower) {
      setError('Select floor outlines from one tower at a time. Clear the selection to switch towers.');
      return;
    }
    setBatchMode(true);
    setDraft(undefined);
    setError('');
    setBatchSelected(current => {
      const next = new Set(current);
      if (seed && seed.id !== clicked?.id) next.add(seed.id);
      if (clicked) {
        for (const id of next) {
          if (hotspots.find(item => item.id === id)?.targetId === clicked.targetId) next.delete(id);
        }
        if (!current.has(clicked.id)) next.add(clicked.id);
      }
      return next;
    });
  }

  function exitMulti() {
    setMultiMode(false);
    setMultiIds(new Set());
    cancelMarquee();
  }

  function deleteSelection() {
    const selected = batchMode ? batchSelected : multiIds;
    const ids = hotspots.filter(item => selected.has(item.id)).map(item => item.id);
    removeHotspots(ids, 'Delete ' + ids.length + ' selected outlines from this view? Floor and apartment records will stay.');
  }

  function cancelMarquee() {
    marquee.current = null;
    setBox(undefined);
  }

  function marqueeDown(event: PointerEvent<SVGSVGElement>) {
    suppressClick.current = false;
    if (!multiMode || pan || busy || event.button !== 0) { beginRoadPoint(event); return; }
    marquee.current = { id: event.pointerId, from: position(event, event.currentTarget), x: event.clientX, y: event.clientY,
      additive: event.ctrlKey || event.metaKey || event.shiftKey, moved: false };
    workspace.current?.focus({ preventScroll: true });
  }

  function marqueeMove(event: PointerEvent<SVGSVGElement>) {
    const gesture = marquee.current;
    if (!gesture || gesture.id !== event.pointerId) return false;
    if (!gesture.moved && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) >= 5) {
      gesture.moved = true;
      suppressClick.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    if (gesture.moved) setBox({ from: gesture.from, to: position(event, event.currentTarget) });
    return true;
  }

  function marqueeUp(event: PointerEvent<SVGSVGElement>) {
    const gesture = marquee.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    cancelMarquee();
    if (!gesture.moved) return;
    const [x, y] = position(event, event.currentTarget);
    const [startX, startY] = gesture.from;
    const matches = Array.from(event.currentTarget.querySelectorAll<SVGGElement>('[data-selectable-hotspot]'))
      .filter(element => {
        const parts = Array.from(element.querySelectorAll<SVGPathElement>(':scope > path'));
        return (parts.length ? parts : [element]).some(part => {
          const bounds = part.getBBox();
          return bounds.x <= Math.max(x, startX) && bounds.x + bounds.width >= Math.min(x, startX) &&
            bounds.y <= Math.max(y, startY) && bounds.y + bounds.height >= Math.min(y, startY);
        });
      }).map(element => element.dataset.selectableHotspot!);
    setMultiIds(current => new Set(gesture.additive ? [...current, ...matches] : matches));
  }

  function activateHotspot(hotspot: Hotspot, multi: boolean) {
    if (!preview && !batchMode && (multiMode || multi)) {
      if (busy || draft || pan) return;
      setMultiMode(true);
      setMultiIds(current => {
        const next = new Set(current);
        if (next.has(hotspot.id)) next.delete(hotspot.id);
        else next.add(hotspot.id);
        return next;
      });
    } else open(hotspot);
  }

  function open(hotspot: Hotspot) {
    if (preview) {
      if (mapTargets && !isProjectHotspot(hotspot) && hotspot.mapDetails?.category !== 'Road') {
        setSelection(hotspot);
        if (mapLegend.current) mapLegend.current.open = true;
        return;
      }
      const destination = previewDestination(hotspot);
      if (destination) onNavigate(destination.id);
      else setSelection(hotspot);
      return;
    }
    if (batchMode) { selectBatchFloor(hotspot); return; }
    if (!busy && !draft) {
      setLibraryOnly(false);
      setAttachRoadId('');
      resetHistory();
      setApartmentLinks([]);
    setReplaceApartmentRows(false);
  
      setVertices(new Set());
      setAddingPoint(false);
      finishDrag();
      setDraft(hotspot);
      const target = hotspot.targetId ? byId.get(hotspot.targetId) : undefined;
      setScope(target?.parentId && scopeOptions.some(item => item.id === target.parentId) ? target.parentId : '');
        setPart(0);
      setClosed(true);
      setNotice('');
    }
  }

  useEffect(() => {
    if (!onPlaceMapHighlight || !mapProject || !imageReady || !loaded || draft || busy) return;
    onPlaceMapHighlight();
    const existing = hotspots.find(isProjectHotspot);
    if (existing) open(existing);
    else start('Other', false, true, true);
  });

  const editorGroups = new Map<string, { tower?: Section; items: Hotspot[] }>();
  const editorFloors = new Map<string, Section>();
  const floorByHotspot = new Map<string, Section>();
  if (!preview && !draft) {
    for (const item of hotspots) {
      const legacy = item.towerId ? hotspots.find(candidate => candidate.id === item.towerId) : undefined;
      const target = byId.get(item.targetId ?? '');
      const floor = target?.kind === 'Unit' ? byId.get(target.parentId ?? '') : target;
      if (floor?.kind === 'Floor' && (!batchMode || item.kind === 'Floor')) {
        editorFloors.set(floor.id, floor);
        floorByHotspot.set(item.id, floor);
      }
      const tower = target?.kind === 'Tower' ? target :
        floor?.kind === 'Floor' ? byId.get(floor.parentId ?? '') : byId.get(legacy?.targetId ?? '');
      const groupKey = tower?.kind === 'Tower' ? tower.id : '';
      const group = editorGroups.get(groupKey) ?? { tower: groupKey ? tower : undefined, items: [] };
      group.items.push(item);
      editorGroups.set(groupKey, group);
    }
  }
  const groups = [...editorGroups.entries()].sort(([, a], [, b]) => a.tower && b.tower
    ? sceneOrder(a.tower, b.tower) : Number(Boolean(b.tower)) - Number(Boolean(a.tower)));
  const activeHotspotFloor = editorFloors.has(hotspotFloor) ? hotspotFloor : '';
  const hotspotSearch = hotspotQuery.trim().toLowerCase();
  function drawOutlineLabels(item: Hotspot, isDraft: boolean) {
    const scene = item.targetId ? byId.get(item.targetId) : undefined;
    const name = item.label.trim();
    const linkedName = scene ? sceneName(scene) : '';
    const full = [name && name !== linkedName ? name : '', linkedName].filter(Boolean).join(' → ') ||
      (isDraft ? 'New hotspot' : 'Unlinked hotspot');
    return [item.points, ...item.polygons].map((points, index) => {
      const position = outlineLabelPosition(points);
      if (!position) return null;
      const piece = item.polygonNames[index];
      const caption = piece ? piece + ' · ' + full : full;
      const width = position.width * stageWidth / 1000;
      const compact = scene?.kind === 'Unit' ? scene.name :
        scene?.kind === 'Floor' && scene.number != null ? 'F' + scene.number : (piece || linkedName || name || 'New');
      const label = !isDraft && width < caption.length * 6 + 10 ? compact : caption;
      return <span key={item.id + ':' + index} aria-hidden="true"
        className={'editor-outline-label' + (isDraft ? ' editor-outline-label-draft' : '')}
        style={{ left: position.x / 10 + '%', top: position.y / 10 + '%',
          maxWidth: isDraft ? undefined : Math.max(24, width - 2) }}>{label}</span>;
    });
  }

  function compareOutlines(a: Hotspot, b: Hotspot) {
    if (a.kind === 'Tower' || b.kind === 'Tower') {
      const towerFirst = Number(b.kind === 'Tower') - Number(a.kind === 'Tower');
      if (towerFirst) return towerFirst;
    }
    if (a.kind === 'Floor' && b.kind === 'Floor') {
      const first = byId.get(a.targetId ?? '')?.number;
      const second = byId.get(b.targetId ?? '')?.number;
      if (first != null && second != null && first !== second) return first - second;
    }
    return displayLabel(a).localeCompare(displayLabel(b), undefined, { numeric: true });
  }

  const filterPanel = preview && !sitePreview && !apartmentTools && !mapTargets ? <VisitorFilterPanel filters={visitorFilters} onChange={onVisitorFilters} types={filterTypes} defaultOpen={panelDefaults?.filters}
      count={filtersActive ? filterUnits.filter(item => matchingApartments.has(item.id)).length : filterUnits.length}
      total={filterUnits.length} sizeBounds={sliderBounds(sizes, 1)} priceBounds={sliderBounds(prices, 1)} markings={visitorMarkings} onMarkings={onVisitorMarkings} /> : null;
  const apartmentTourLink = apartmentTourUrl && <a className="visitor-accent apartment-image-vr"
    href={apartmentTourUrl} target="_blank" rel="noopener noreferrer" aria-label="Explore VR tour (opens in a new tab)">
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M4 7h16a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-3l-3-3h-4l-3 3H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z" />
      <circle cx="7" cy="11.5" r="1.25" /><circle cx="17" cy="11.5" r="1.25" />
    </svg>
    <span>Explore VR tour</span>
  </a>;

  const workspaceContent = <div tabIndex={preview ? undefined : -1} ref={workspace} className={'work-area' + (preview ? ' preview-area' : '') + (expanded ? ' expanded-editor' : '')}
    onKeyDown={event => {
      if (preview || busy || vertexDrag.current) return;
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]')) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y')) {
        event.preventDefault();
        undoOrRedo(key === 'y' || event.shiftKey ? 'redo' : 'undo');
      } else if (key === 'escape' && multiMode) {
        exitMulti();
      } else if (key === 'delete' && (multiMode || batchMode)) {
        event.preventDefault();
        deleteSelection();
      } else if (key === 'delete' && draft) {
        if (vertices.size) {
          event.preventDefault();
          deletePoints();
        } else if (hotspots.some(item => item.id === draft.id)) {
          event.preventDefault();
          removeHotspots([draft.id], 'Delete this hotspot from this view?');
        }
      }
    }}>

    {floorNavigator ? <aside className="visitor-apartment-tools floor-plan-tools" aria-label="Floor plan tools">
      {floorNavigator}
      {filterPanel}
    </aside> : filterPanel}
    <section className={'panel canvas-panel' + (visitorCanZoom ? ' visitor-zoom-canvas' : '') +
      (apartmentImages ? ' apartment-image-canvas' + (apartmentImages.showRender ? ' apartment-image-pair' : '') : '') +
      (preview && !sitePreview && visitorMarkings === 'hidden' ? ' visitor-no-markings' : '')}
      aria-label="Section canvas">
      {preview && onRotate && <div className="visitor-angle-controls" aria-label="Render angles">
        <button className="visitor-icon-button" aria-label="Previous angle" title="Previous angle" onClick={() => onRotate(-1)}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m14 6-6 6 6 6" /></svg>
        </button>
        <button className="visitor-icon-button" aria-label="Next angle" title="Next angle" onClick={() => onRotate(1)}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m10 6 6 6-6 6" /></svg>
        </button>
      </div>}
      {!preview && <div className="canvas-tools">
        <label className="file-button">{section.imageId ? 'Replace image' : 'Upload image'}
          <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy || Boolean(draft) || batchMode}
            onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (!file) return;
              setUploadFilename(file.name);
              void change(async () => {
                if (file.size > 20 * 1024 * 1024) throw new Error('Images must be 20 MiB or smaller.');
                const result = await api<{ imageId: string }>(path + '/image', { method: 'PUT', body: file });
                onImage(result.imageId);
                setNotice('Image saved: ' + file.name);
              }).finally(() => setUploadFilename(''));
            }} /></label>
        {onVideoUpload && <label className="file-button">{section.videoId ? 'Replace video' : 'Upload video'}
          <input type="file" accept="video/mp4,video/webm,.mp4,.webm" disabled={busy || Boolean(draft) || batchMode}
            onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (!file) return;
              setUploadFilename(file.name);
              void change(async () => {
                if (await onVideoUpload(file)) {
                  setShowStill(false);
                  setVideoPlaying(false);
                }
              }).finally(() => setUploadFilename(''));
            }} />
        </label>}
        {uploadFilename && <small className="media-filename" role="status">Uploading {uploadFilename}…</small>}
        {!uploadFilename && (section.imageId || section.videoId) && <div className="media-file-list">
          <MediaFilename id={section.imageId} fallback="Image uploaded" />
          <MediaFilename id={section.videoId} fallback="Video uploaded" />
        </div>}
        {section.videoId && section.imageId && <button type="button" disabled={busy || Boolean(draft) || batchMode}
          onClick={() => { setShowStill(showVideo); setVideoPlaying(false); }}>{showVideo ? 'Edit over image' : 'Edit over video'}</button>}
        <button disabled={!imageReady || !loaded || busy || Boolean(draft) || batchMode} onClick={() => start()}>{base.kind === 'Overview' ? 'Draw outline' : 'Draw hotspot'}</button>
        <button disabled={!imageReady || !loaded || busy || Boolean(draft) || batchMode} onClick={() => startRectangle()}>Draw rounded rectangle</button>
        {mapProject && <button disabled={!imageReady || !loaded || busy || Boolean(draft)}
          onClick={() => start('Other', false, true, true)}>Add project marker</button>}
        {mapProject && <button disabled={!imageReady || !loaded || busy || Boolean(draft)}
          onClick={() => start('Other', false, true)}>Draw project hotspot</button>}
        {mapProject && <button disabled={!imageReady || !loaded || busy || Boolean(draft) || batchMode}
          onClick={() => startRectangle(true)}>Draw rounded project outline</button>}
        {mapTargets && <button disabled={!imageReady || !loaded || busy || Boolean(draft)}
          onClick={() => start('Other', true)}>Draw road</button>}
        {mapTargets && !draft && <details className="map-library-picker"><summary>Map library</summary>
          <div className="shape-options">
            <label>Saved landmarks and roads<select value={librarySelection} onChange={event => setLibrarySelection(event.target.value)}>
              <option value="">Choose an item</option>
              {Object.values(mapLibrary ?? {}).sort((a, b) => a.label.localeCompare(b.label)).map(item =>
                <option key={item.id} value={item.id}>{item.label} · {item.details.category}</option>)}
            </select></label>
            <button type="button" disabled={!imageReady || !loaded || !mapLibrary?.[librarySelection] || Boolean(draft) || busy}
              onClick={() => { const item = mapLibrary?.[librarySelection]; if (item) start('Other', item.details.category === 'Road', false, false, item); }}>
              Add from library
            </button>
            <div className="button-row">
              <button type="button" disabled={Boolean(draft) || busy} onClick={() => {
                start('Other', false, false, true); setLibraryOnly(true);
              }}>New landmark</button>
              <button type="button" disabled={Boolean(draft) || busy} onClick={() => {
                start('Other', true, false, true); setLibraryOnly(true);
              }}>New road</button>
              {mapLibrary?.[librarySelection] && <button type="button" disabled={Boolean(draft) || busy} onClick={() => {
                const item = mapLibrary?.[librarySelection];
                if (item) { start('Other', item.details.category === 'Road', false, true, item); setLibraryOnly(true); }
              }}>Edit library item</button>}
            </div>
          </div>
        </details>}
        <button type="button" aria-pressed={multiMode} disabled={busy || !loaded || !imageReady || Boolean(draft) || batchMode}
          onClick={() => {
            if (multiMode) exitMulti();
            else { setPan(false); setMultiMode(true); }
          }}>{multiMode ? 'Exit hotspot selection' : 'Select hotspots'}</button>
        {canBatchSplit && <button aria-pressed={batchMode} disabled={busy || !loaded || !imageReady || multiMode}
          title="Select floors for vertical splitting"
          onClick={() => { if (batchMode) finishBatch(); else { setBatchStyle({}); selectBatchFloor(); } }}>
          {batchMode ? 'Exit floor selection' : 'Select multiple floors'}</button>}
        {canStartRows &&
          <button disabled={!imageReady || !loaded || busy || Boolean(draft) || batchMode} onClick={() => {
            start('Floor');
            setRowTowerId(overviewTowers.length === 1 ? overviewTowers[0].id : '');
            setRowMode(true);
          }}>Divide outline into floors</button>}
        <button ref={fullscreenButton} onClick={() => expanded ? closeExpandedEditor() : setExpanded(true)}>{expanded ? 'Exit fullscreen' : 'Fullscreen editor'}</button>
        <div className="button-row">
          <button title="Ctrl+Z" disabled={busy || !(draft ? history : sceneHistory).current.undo.length}
            onClick={() => undoOrRedo('undo')}>Undo</button>
          <button title="Ctrl+Y" disabled={busy || !(draft ? history : sceneHistory).current.redo.length}
            onClick={() => undoOrRedo('redo')}>Redo</button>
          {draft && <button title="Delete" disabled={busy || !vertices.size} onClick={deletePoints}>Delete points</button>}
          {draft && hotspots.some(item => item.id === draft.id) && <button className="danger" disabled={busy}
            onClick={() => removeHotspots([draft.id], 'Delete this hotspot from this view?')}>Delete selected hotspot</button>}
          {(multiMode || batchMode) && <button className="danger" title="Delete" disabled={busy || !(batchMode ? batchSelected : multiIds).size}
            onClick={deleteSelection}>Delete selected ({(batchMode ? batchSelected : multiIds).size})</button>}
          {!draft && !batchMode && !multiMode && <button className="danger" disabled={busy || !hotspots.length}
            onClick={() => removeHotspots(hotspots.map(item => item.id),
              'Clear all ' + hotspots.length + ' hotspots from this view? Your inventory and images will stay.')}>Clear this view</button>}
        </div>
        <label className="check"><input type="checkbox" checked={snap} onChange={event => setSnap(event.target.checked)} /> Grid snap</label>
        <label className="check"><input type="checkbox" checked={vertexSnap} onChange={event => setVertexSnap(event.target.checked)} /> Vertex snap</label>
        <label>Outline labels<select value={outlineLabels}
          onChange={event => setOutlineLabels(event.target.value as typeof outlineLabels)}>
          <option value="hover">On hover</option><option value="hidden">Hidden</option><option value="always">Always visible</option>
        </select></label>
        <div className="zoom-tools" aria-label="Canvas navigation">
          <button aria-label="Zoom out" disabled={!imageReady || zoom === 1} onClick={() => changeZoom(Math.max(1, zoom / 1.5))}>−</button>
          <button disabled={!imageReady} onClick={() => changeZoom(1)}>Fit <span>{Math.round(zoom * 100)}%</span></button>
          <button aria-label="Zoom in" disabled={!imageReady || zoom === 8} onClick={() => changeZoom(Math.min(8, zoom * 1.5))}>+</button>
          <button disabled={!imageReady} aria-pressed={pan} onClick={() => setPan(value => !value)}>Pan</button>
        </div>
      </div>}
      {!preview && showVideo && <div className="canvas-video-tools">
        <button type="button" disabled={!imageReady || editingHotspot} onClick={() => {
          const video = videoElement.current;
          if (!video) return;
          if (video.paused) void video.play().catch(() => setError('This video could not be played.'));
          else video.pause();
        }}>{videoPlaying ? 'Pause video' : 'Play video'}</button>
        <label>Video frame<input type="range" min="0" max={videoDuration} step=".05"
          value={Math.min(videoTime, videoDuration)} disabled={!videoDuration} onChange={event => {
            const time = event.currentTarget.valueAsNumber;
            if (videoElement.current) {
              videoElement.current.pause();
              videoElement.current.currentTime = time;
              setVideoTime(time);
            }
          }} /></label>
      </div>}
      {mediaId && (!apartmentImages || apartmentImages.showRender) ? <div className={'viewport apartment-render-pane' +
        (visitorCanZoom && zoom > 1 ? ' visitor-zoomed-viewport' : '') + (pan ? ' panning' : '') + (onRotate ? ' rotatable' : '')}
        ref={viewport} tabIndex={visitorCanZoom ? 0 : undefined}
        aria-label={visitorCanZoom ? 'Image. Scroll to zoom, drag to pan. Keyboard: plus, minus, zero.' : undefined}
        onPointerDown={event => {
          swiped.current = false;
          if (onRotate && event.button === 0) swipeStart.current = { x: event.clientX, y: event.clientY };
          if (!pan || event.button !== 0) return;
          const element = event.currentTarget;
          element.setPointerCapture(event.pointerId);
          panStart.current = { x: event.clientX, y: event.clientY, left: element.scrollLeft, top: element.scrollTop };
        }}
        onPointerMove={event => {
          const start = panStart.current;
          if (!start) return;
          event.currentTarget.scrollLeft = start.left + start.x - event.clientX;
          event.currentTarget.scrollTop = start.top + start.y - event.clientY;
        }}
        onPointerUp={event => {
          const start = swipeStart.current;
          swipeStart.current = null;
          if (!start || !onRotate) return;
          const dx = event.clientX - start.x;
          if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(event.clientY - start.y)) return;
          swiped.current = true;
          onRotate(dx < 0 ? 1 : -1);
        }}
        onPointerCancel={() => { swipeStart.current = null; }}
        onClickCapture={event => { if (swiped.current) event.stopPropagation(); }}
        onLostPointerCapture={() => { panStart.current = null; }}>
      <div className="stage" data-media-ready={preview && imageReady && fit > 0 || undefined}
        style={imageReady && fit ? { width: stageWidth, height: stageHeight } : undefined}>
        {showVideo ? <video key={mediaId} ref={videoElement} className="visitor-scene-video"
          src={'/api/media/' + mediaId} poster={preparedScene?.media?.poster} autoPlay={preview} muted playsInline
          loop={preview && (section.videoEnd ?? 'loop') === 'loop'} preload={preview ? 'metadata' : 'auto'}
          aria-label={section.name + ' video'}
          onLoadedMetadata={event => {
            const { videoWidth: width, videoHeight: height, duration } = event.currentTarget;
            if (!height) return;
            setDimensions({ id: mediaId, width, height });
            setVideoDuration(Number.isFinite(duration) ? duration : 0);
            setVideoTime(0);
            if (preview) onVisitorFrame({ imageId: mediaId, ratio: width / height });
          }}
          onTimeUpdate={event => { if (!preview) setVideoTime(event.currentTarget.currentTime); }}
          onPlay={event => {
            if (galleryOpen) {
              resumeSceneVideo.current = event.currentTarget;
              event.currentTarget.pause();
            } else if (!preview) setVideoPlaying(true);
          }}
          onPause={() => { if (!preview) setVideoPlaying(false); }}
          onEnded={preview && !galleryOpen && section.videoEnd === 'next' ? onVideoEnd : undefined}
          onError={() => {
            if (section.imageId) setShowStill(true);
            setError('This video could not be played.');
          }} /> : <img key={section.imageId} src={'/api/media/' + section.imageId} alt={section.name} draggable={false}
          onLoad={event => {
            const { naturalWidth: width, naturalHeight: height } = event.currentTarget;
            const imageId = section.imageId!;
            setDimensions({ id: imageId, width, height });
            if (preview && height > 0) onVisitorFrame({ imageId, ratio: width / height });
          }}
          onError={() => setError('The section image could not be displayed. Choose a valid image file.')} />}
        {imageReady && fit > 0 && <svg viewBox="0 0 1000 1000" preserveAspectRatio="none"
          className={multiMode ? 'marquee-mode' : placingMarker || placingConnection || addingPoint || (draft && !closed) ? 'drawing' : ''} aria-label="Interactive hotspots"
          tabIndex={draft ? 0 : undefined}
          onKeyDown={event => {
            if (event.target !== event.currentTarget || !draft || closed || busy) return;
            if (event.key === 'Enter' && activePoints.length >= minimumDraftPoints) setOutlineClosed(true);
            if (event.key === 'Backspace') { event.preventDefault(); updatePoints(activePoints.slice(0, -1)); }
          }}
          onPointerDown={event => {
            if (!drawingRectangle) { marqueeDown(event); return; }
            if (event.button !== 0 || !event.isPrimary) return;
            rectangleStart.current = { id: event.pointerId, from: grid(position(event, event.currentTarget)) };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onClickCapture={event => {
            if (suppressClick.current) { suppressClick.current = false; event.stopPropagation(); }
          }}
          onClick={event => {
            if (placingConnection && canPlaceLandmark && !busy && !pan) {
              rememberEdit();
              changeLandmarkConnection({ [placingConnection]: grid(position(event, event.currentTarget)) });
              setPlacingConnection(undefined);
              setMarkerPreview(undefined);
              return;
            }
            if (placingMarker && (canPlaceProjectMarker || canPlaceLandmark) && draft && !busy && !pan) {
              const anchor = grid(position(event, event.currentTarget));
              rememberEdit();
              setDraft({ ...draft, mapDetails: {
                category: 'Landmark', description: '', animated: false, reverse: false,
                ...draft.mapDetails, [canPlaceProjectMarker ? 'projectAnchor' : 'landmarkAnchor']: anchor,
              } });
              setPlacingProjectMarker(false);
              setMarkerPreview(undefined);
              return;
            }
            if (draft && closed && addingPoint && !busy && !pan) insertPoint(event);
            else if (!draft && preview) setSelection(undefined);
            else if (!draftRoad && !drawingRectangle) addPoint(event);
          }} onPointerMove={event => {
            if ((placingMarker || placingConnection) && !pan) {
              setMarkerPreview(grid(position(event, event.currentTarget)));
              return;
            }
            const rectangle = rectangleStart.current;
            if (rectangle?.id === event.pointerId) {
              setRectanglePreview(rectanglePoints(event, rectangle.from));
              return;
            }
            if (marqueeMove(event)) return;
            const gesture = roadPointer.current;
            if (gesture?.id === event.pointerId) setRoadHandlePreview({ anchor: gesture.anchor, handle: roadHandle(event, gesture) });
            if (draft && outlineLabels === 'hover') {
              const point = position(event, event.currentTarget);
              setDraftHovered(shapes.some(shape => outlineContains(shape, point)));
            }
            dragPoint(event);
          }} onPointerLeave={() => { setCursor(undefined); setMarkerPreview(undefined); setDraftHovered(false); setHoveredOutline(undefined); }}
          onPointerUp={event => {
            const rectangle = rectangleStart.current;
            if (rectangle?.id === event.pointerId) {
              const points = rectanglePoints(event, rectangle.from);
              cancelRectangle();
              if (drawingRectangle && (points[1][0] - points[0][0]) * stageWidth >= 5000 &&
                (points[3][1] - points[0][1]) * stageHeight >= 5000) {
                updatePoints(points);
                setClosed(true);
              }
              return;
            }
            marqueeUp(event);
            finishRoadPoint(event);
            finishDrag();
          }}
          onPointerCancel={event => { cancelMarquee(); if (rectangleStart.current?.id === event.pointerId) cancelRectangle(); }}
          onLostPointerCapture={event => {
            if (rectangleStart.current?.id === event.pointerId) cancelRectangle();
            cancelMarquee(); roadPointer.current = null; setRoadHandlePreview(undefined); finishDrag();
          }}>
          {visibleHotspots.filter(item => item.id !== draft?.id && !(preview && mapTargets && item.mapDetails?.legendOnly && !isProjectHotspot(item)))
            .sort((a, b) => Number(a.kind === 'Unit') - Number(b.kind === 'Unit')).map(item =>
            <g key={item.id} data-selectable-hotspot={!preview ? item.id : undefined}
              data-map-highlight={preview && mapTargets && (hover?.id === item.id || mapFocus?.id === item.id) ? '' : undefined}
              data-map-motion={preview && mapTargets && !galleryOpen ? '' : undefined}
              data-project-outline={isProjectHotspot(item) ? item.mapDetails?.projectOutlineVisibility ?? 'hover' : undefined}
              className={'hotspot' + (isProjectHotspot(item) ? ' map-project-hotspot' : '') + (item.mapDetails?.category === 'Road' ? ' map-road-hotspot' : '') + ((sitePreview ? focusedTowerHotspot : focused)?.id === item.id ? ' selected' : '') +
                (preview && (item.kind !== 'Tower' || focusedTowerHotspot?.id === item.id) ? ' visible-overlay' : '') +
                (sitePreview ? ' site-tower' : '') +
                (item.id === hoverFocusId ? ' preview-outline-muted' : '') +
                (batchSelected.has(item.id) || multiIds.has(item.id) ? ' batch-floor-selected' : '') +
                (batchMode && item.kind !== 'Floor' ? ' batch-ignore' : '') +
                (preview && base.kind === 'Tower' && item.kind === 'Floor' && item.targetId &&
                  floorsWithApartmentOutlines.has(item.targetId) ? ' floor-with-apartments' : '')}
              role={draft || !preview ? undefined : 'button'} tabIndex={!draft && (preview || outlineLabels === 'hover') ? 0 : undefined} aria-label={displayLabel(item)}
              onPointerEnter={event => {
                if (preview) { setHover(item); locateMapCard(event, item); }
                else setHoveredOutline(item.id);
              }}
              onPointerMove={event => locateMapCard(event, item)}
              onPointerLeave={() => {
                if (preview) { setHover(undefined); setMapPointerPosition(undefined); }
                else setHoveredOutline(undefined);
              }}
              onFocus={() => { if (preview) setHover(item); else setHoveredOutline(item.id); }}
              onBlur={() => { if (preview) setHover(undefined); else setHoveredOutline(undefined); }}
              onClick={event => {
                const multi = event.ctrlKey || event.metaKey;
                if (!pan && !draft) {
                  event.stopPropagation();
                  if (!preview) workspace.current?.focus({ preventScroll: true });
                  activateHotspot(item, multi);
                }
              }}
              onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activateHotspot(item, event.ctrlKey || event.metaKey); } }}>
              {item.mapDetails?.category === 'Road' ? <>
                {[item.points, ...item.polygons].map((points, index) =>
                  <path key={index} className="map-road-line" d={roadPath(points, roadHandles(item, index))} vectorEffect="non-scaling-stroke"
                    style={{ color: colorFor(item), strokeWidth: (item.mapDetails?.roadWidth ?? appearance.roadWidth) + (focused?.id === item.id ? 2 : 0),
                      strokeOpacity: (item.mapDetails?.roadOpacity ?? appearance.roadOpacity) / 100 }} />)}
                {item.mapDetails.animated && connectedRoadPaths([item.points, ...item.polygons], index => roadHandles(item, index))
                  .map((route, index) => <RoadArrows key={index} icon={appearance.roadArrow} speed={item.mapDetails?.arrowSpeed ?? appearance.arrowSpeed}
                    size={item.mapDetails?.arrowSize ?? appearance.arrowSize} path={route}
                    direction={item.mapDetails?.direction} paused={galleryOpen} frameSize={{ width: stageWidth, height: stageHeight }} />)}
              </> : [item.points, ...item.polygons].map((points, index) => <path key={index}
                className={preview && mapTargets && !isProjectHotspot(item) ? 'map-landmark-outline' : undefined}
                d={polygonPath(points, true, savedStyle(item).rounding, stageWidth / stageHeight)} vectorEffect="non-scaling-stroke" style={{ ...outlineStyle(item), color: colorFor(item, index) }} />)}
              {mapPin(item)}
            </g>)}
          {connectionPath && <g className="map-project-connection" aria-hidden="true" style={{ color: connection?.color ?? '#ffffff' }}>
            <path d={connectionPath} className="map-connection-shadow" vectorEffect="non-scaling-stroke" />
            <path d={connectionPath} className="map-connection-line" vectorEffect="non-scaling-stroke" />
            {connectionHasArrows && <RoadArrows path={connectionPath} direction={connectionMode} count={1} icon={connection?.icon ?? 'arrow'}
              speed={connection?.speed} size={connection?.size} paused={galleryOpen}
              fixedAtEnd={connection?.animated === false || window.matchMedia('(prefers-reduced-motion: reduce)').matches}
              frameSize={{ width: stageWidth, height: stageHeight }} />}
          </g>}
          {box && <rect className="hotspot-selection-box" x={Math.min(box.from[0], box.to[0])}
            y={Math.min(box.from[1], box.to[1])} width={Math.abs(box.from[0] - box.to[0])}
            height={Math.abs(box.from[1] - box.to[1])} vectorEffect="non-scaling-stroke" />}
          {batchPreview.flatMap((item, index) => item.outlines.map(outline => <path key={index + ':' + outline.apartment}
            className="apartment-split-preview" d={[outline.points, ...outline.polygons].map(points => polygonPath(points, true, item.style.rounding, stageWidth / stageHeight)).join(' ')} style={splitStyle(item.style)}
            vectorEffect="non-scaling-stroke" />))}
          {apartmentPreview.map((pieces, index) => <path key={'apartment-cut-' + index}
            className="apartment-split-preview" d={pieces.map(points => polygonPath(points, true, draft && savedStyle(draft).rounding || 0, stageWidth / stageHeight)).join(' ')} style={draft ? splitStyle(savedStyle(draft)) : undefined}
            vectorEffect="non-scaling-stroke" />)}
          {rowMode && <>
            {rowPreview.map((faces, index) => <path key={index} className="floor-row-preview"
              d={faces.map(points => polygonPath(points, true, draft && savedStyle(draft).rounding || 0, stageWidth / stageHeight)).join(' ')} style={draft ? splitStyle(savedStyle(draft)) : undefined} vectorEffect="non-scaling-stroke" />)}
          </>}
          {draft && <>
            {drawingRectangle && rectanglePreview.length > 0 && <path className="draft"
              d={polygonPath(rectanglePreview, true, savedStyle(draft).rounding, stageWidth / stageHeight)}
              style={outlineStyle(draft)} vectorEffect="non-scaling-stroke" />}
            {(!rowMode || !rowPreview.length) && !apartmentPreview.length && shapes.map((points, index) => <path key={index} className={draftRoad ? 'draft map-road-draft' : isProjectHotspot(draft) ? 'draft project-outline-draft' : 'draft'}
              d={draftRoad ? roadPath(points, roadHandles(draft, index)) : polygonPath(points, index !== part || closed, savedStyle(draft).rounding, stageWidth / stageHeight)} style={{ ...outlineStyle(draft), color: colorFor(draft, index), fill: index === part && !closed ? 'none' : undefined,
                ...(draftRoad ? { strokeWidth: draft.mapDetails?.roadWidth ?? appearance.roadWidth, strokeOpacity: (draft.mapDetails?.roadOpacity ?? appearance.roadOpacity) / 100 } : {}) }}
              vectorEffect="non-scaling-stroke" />)}
            {!draftRoad && (closed || draft.mapDetails?.projectAnchor) && mapTargets && <g className="draft-map-marker">{mapPin(draft)}</g>}
            {draftRoad && draft.mapDetails?.animated && connectedRoadPaths(shapes, index => roadHandles(draft, index))
              .map((route, index) => <RoadArrows key={index} icon={appearance.roadArrow}
                speed={draft.mapDetails?.arrowSpeed ?? appearance.arrowSpeed} size={draft.mapDetails?.arrowSize ?? appearance.arrowSize}
                path={route} direction={draft.mapDetails?.direction} frameSize={{ width: stageWidth, height: stageHeight }} />)}
            {roadHandlePreview && <path className="pen-guide" vectorEffect="non-scaling-stroke"
              d={roadPath([...activePoints, roadHandlePreview.anchor],
                [...activePoints.map((_, index) => roadHandles(draft, part)?.[index] ?? null), roadHandlePreview.handle])} />}
            {!closed && !roadHandlePreview && cursor && activePoints.length > 0 && <path className="pen-guide"
              d={polygonPath([activePoints.at(-1)!, cursor], false)} vectorEffect="non-scaling-stroke" />}
            {!apartmentPreview.length && shapes.map((points, shape) => (closed || shape === part ? points : []).map(([x, y], index) => {
              const key = shape + ':' + index;
              return <ellipse key={key} cx={x} cy={y} rx={6000 / stageWidth} ry={6000 / stageHeight}
                className={closed ? 'vertex' + (vertices.has(key) ? ' vertex-selected' : '') : 'anchor'}
                onPointerDown={event => beginVertexDrag(event, shape, index)} />;
            }))}
            {snapMarker && <ellipse cx={snapMarker[0]} cy={snapMarker[1]} rx={9500 / stageWidth}
              ry={9500 / stageHeight} className="vertex-snap-marker" vectorEffect="non-scaling-stroke" />}
            {(placingMarker || placingConnection) && !pan && markerPreview && <ellipse className="vertex-snap-marker" cx={markerPreview[0]} cy={markerPreview[1]}
              rx={9000 / stageWidth} ry={9000 / stageHeight} vectorEffect="non-scaling-stroke" />}
          </>}
        </svg>}
        {!preview && imageReady && fit > 0 && outlineLabels !== 'hidden' && !rowMode && <>
          {hotspots.filter(item => item.id !== draft?.id && (outlineLabels === 'always' || (!draftHovered && hoveredOutline === item.id)) &&
            (!batchPreview.length || !batchSelected.has(item.id))).map(item => drawOutlineLabels(item, false))}
          {draft && !apartmentPreview.length && (outlineLabels === 'always' || draftHovered) && drawOutlineLabels(draft, true)}
        </>}
        {apartmentPreview.map((pieces, index) => {
          const points = pieces.flat();
          const center = (axis: number) =>
            (Math.min(...points.map(point => point[axis])) + Math.max(...points.map(point => point[axis]))) / 20;
          const apartment = byId.get(apartmentLinks[index]);
          return <span key={index} className="flat-marker" style={{ left: center(0) + '%', top: center(1) + '%' }}>
            {apartment ? apartment.name : 'Piece ' + (index + 1)}
          </span>;
        })}
        {imageReady && hoveredMapItem && roadCardPoint && roadCardWidth > 0 && <div className="road-hover-card" role="tooltip"
          style={{
            width: roadCardWidth,
            left: Math.max(8, roadCardX + roadCardWidth + 18 < stageWidth ? roadCardX + 14 : roadCardX - roadCardWidth - 14),
            top: roadCardY > stageHeight / 2 ? roadCardY - 12 : roadCardY + 12,
            transform: roadCardY > stageHeight / 2 ? 'translateY(-100%)' : undefined,
          }}>
          <strong><i className="status-dot" style={{ background: colorFor(hoveredMapItem) }} />{hoveredMapItem.label}</strong>
          {hoveredMapItem.mapDetails?.distanceFromProject && <p>{hoveredMapItem.mapDetails.distanceFromProject} from project</p>}
          {hoveredMapItem.mapDetails?.description && <p>{hoveredMapItem.mapDetails.description}</p>}
        </div>}
        {imageReady && cardPoints.length > 0 && (sitePreview ? towerInfo : angleInfo) &&
          <div aria-hidden="true" className="tower-hover-card" style={{ left: cardX, top: cardTop + '%', width: cardWidth, transform: cardTop > 63 ? 'translateY(-100%)' : undefined }}>
            {sitePreview ? towerInfo : angleInfo}
          </div>}
        {floorCaption && imageReady && cardPoints.length > 0 && <span className="floor-hover-badge compact-floor-marker"
          aria-hidden="true" style={{ left: cardX, top: cardTop + '%' }}>{floorCaption}</span>}
        {preview && visitorMarkings !== 'hidden' && imageReady && base.kind === 'Floor' && visibleHotspots.filter(item => item.kind === 'Unit').map(item => {
          const count = item.points.length;
          const x = item.points.reduce((sum, point) => sum + point[0], 0) / count / 10;
          const y = item.points.reduce((sum, point) => sum + point[1], 0) / count / 10;
          return <span key={item.id} className="flat-marker" style={{ left: x + '%', top: y + '%' }}>{displayLabel(item)}</span>;
        })}
        {imageReady && fit > 0 && apartmentTourLink}
      </div></div> : !apartmentImages && <div className="blank">
        <h2>{!preview && section.videoId ? 'Still image is optional' : preview ? 'No image for ' + sceneName(section) : 'No section image'}</h2>
        <p>{!preview && section.videoId ? 'The visitor video is shown in the panel above. Upload a still image here to draw hotspots.' :
          preview ? 'Use Back to editor to open this same scene and upload its image.' : 'Upload a PNG, JPEG, or WebP render or floor plan up to 20 MiB.'}</p>
      </div>}
      {apartmentImages && <figure className="visitor-unit-plan" data-media-ready={Boolean(planRatio) || undefined}>
        <div ref={planViewport} className="visitor-unit-plan-scroll" data-zoomed={planZoom > 1 || undefined}
          tabIndex={0} aria-label="2D floor plan. Scroll to zoom, drag to pan. Keyboard: plus, minus, zero.">
          <img src={'/api/media/' + apartmentImages.planId} alt={'2D floor plan for ' + sceneName(section)} draggable={false}
            onLoad={event => setPlanRatio(event.currentTarget.naturalWidth / event.currentTarget.naturalHeight)}
            style={planRatio ? { width: 'calc(min(100cqw, 100cqh * ' + planRatio + ') * ' + planZoom + ')' } : undefined} />
        </div>
        <figcaption>2D floor plan</figcaption>
        {!apartmentImages.showRender && apartmentTourLink}
      </figure>}
      {preview && section.videoId && section.imageId && <button type="button" className="visitor-video-switch"
        onClick={() => setShowStill(showVideo)}>{showVideo ? 'Explore image' : 'Play video'}</button>}
      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p role="status" className="notice">{notice}</p>}
    </section>
    {preview && mapTargets && section.imageId && <p className="map-rotate-hint">Rotate your phone for a wider map view.</p>}
    {preview && mapTargets && (showConnectivity || galleryEntries) && <div className="visitor-map-panels" data-gallery-open={galleryOpen || undefined}>
    {showConnectivity && <details ref={mapLegend} className="visitor-filters visitor-surface map-legend" data-side={connectivitySide} {...visitorPanelAttributes(panelDefaults?.connectivity)}>
      <summary>{mapPresentation?.title || 'Location & Connectivity'}</summary>
      <div className="visitor-filter-body">
        {mapCategoriesInUse.length > 0 && <div className="map-category-filters" role="group" aria-label="Map categories">
          <button className="map-category-all" type="button" aria-pressed={mapFilters === null}
            onClick={() => setMapFilters(null)}><MapCategoryGlyph /><span>Show all</span></button>
          {mapCategoriesInUse.map(category => <button key={category} type="button" aria-pressed={mapFilters?.includes(category) ?? false}
            onClick={() => {
              const current = mapFilters ?? [];
              setMapFilters(current.includes(category) ? current.filter(item => item !== category) : [...current, category]);
            }}>
            <MapCategoryGlyph category={categoryAppearance(mapPresentation, category)?.icon ?? category} />
            <span>{categoryTitle(mapPresentation, category)}</span>
          </button>)}
        </div>}
        {legendItems.length ? <nav className="map-legend-list" aria-label="Roads and landmarks">{legendItems.map(item =>
          <button key={item.id} aria-pressed={mapFocus?.id === item.id} onClick={() =>
            setSelection(current => current?.id === item.id ? undefined : item)}>
            <i className="status-dot" style={{ background: colorFor(item) }} />
            <span>{item.label}</span>
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="m6 4 4 4-4 4" fill="none" stroke="currentColor" strokeLinecap="round" /></svg>
          </button>)}</nav> : <p>{mapCategoriesInUse.length && mapFilters?.length === 0 ? 'Choose a category or select Show all.' : 'No items in the legend.'}</p>}
        {mapFocus && <section className="map-description" aria-live="polite">
          {selectedPhoto && <button type="button" className="map-landmark-photo"
            aria-label={'View photos of ' + mapFocus.label} onClick={() => {
              setPhotoIndex(0);
              photoDialog.current?.showModal();
            }}>
            <img src={selectedPhoto} alt="" />
            <span>{selectedPhotos.length === 1 ? 'View photo ↗' : 'View ' + selectedPhotos.length + ' photos ↗'}</span>
          </button>}
          <strong>{mapFocus.label}</strong>
          {!isProjectHotspot(mapFocus) && mapFocus.mapDetails?.distanceFromProject && <p>{mapFocus.mapDetails.distanceFromProject} from project</p>}
          {mapFocus.mapDetails?.description && <p>{mapFocus.mapDetails.description}</p>}
          {mapFocus.targetId && <button onClick={() => {
            const destination = previewDestination(mapFocus);
            if (destination) onNavigate(destination.id);
          }}>Open linked view →</button>}
        </section>}
      </div>
    </details>}
    {galleryEntries && <VisitorGalleryCard entries={galleryEntries} side={gallerySide} showImageNames={showGalleryImageNames}
      defaultOpen={panelDefaults?.gallery} onViewerOpen={setGalleryOpen} />}
    </div>}
    {preview && mapTargets && showConnectivity && <dialog ref={photoDialog} className="map-photo-dialog" aria-labelledby="map-gallery-title"
      onKeyDown={event => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        event.stopPropagation();
        const step = event.key === 'ArrowLeft' ? -1 : 1;
        setPhotoIndex(index => Math.max(0, Math.min(selectedPhotos.length - 1, index + step)));
      }}>
      {selectedPhoto && selectedLandmark && <>
        <div className="map-photo-dialog-header">
          <strong id="map-gallery-title">{selectedLandmark.label}</strong>
          <span className="map-photo-count" aria-live="polite">{photoIndex + 1} / {selectedPhotos.length}</span>
          <button type="button" aria-label="Close photo" onClick={() => photoDialog.current?.close()}>✕</button>
        </div>
        <div className="map-gallery-stage">
          <img src={selectedPhotos[photoIndex] ?? selectedPhoto} alt={selectedLandmark.label + ' · Photo ' + (photoIndex + 1)} />
          {selectedPhotos.length > 1 && <>
            <button type="button" className="map-gallery-prev" aria-label="Previous photo"
              disabled={photoIndex === 0} onClick={() => setPhotoIndex(index => index - 1)}>‹</button>
            <button type="button" className="map-gallery-next" aria-label="Next photo"
              disabled={photoIndex >= selectedPhotos.length - 1} onClick={() => setPhotoIndex(index => index + 1)}>›</button>
          </>}
        </div>
        {selectedPhotos.length > 1 && <div className="map-photo-strip" ref={photoStrip} role="group" aria-label="Photo thumbnails">
          {selectedPhotos.map((photo, index) => <button type="button" key={index}
            aria-label={'Show photo ' + (index + 1)} aria-current={index === photoIndex ? 'true' : undefined}
            onClick={() => setPhotoIndex(index)}>
            <img src={photo} alt="" />
          </button>)}
        </div>}
      </>}
    </dialog>}
    {apartmentTools}
    {!apartmentTools && !(preview && mapTargets) && <aside className={preview ? 'visitor-inspector' : 'panel inspector'}>
      {unitLegend.length > 0 && <section className="visitor-surface tower-status-key" aria-label="Unit status legend">
        <strong>Unit status legend</strong>
        <ul>{unitLegend.map(status => <li key={status}>
          <i className="status-dot" style={{ background: palette[status] ?? palette.Unspecified }} aria-hidden="true" />
          {status === 'Unspecified' ? 'Not set' : status}
        </li>)}</ul>
      </section>}
      {preview ? <details {...visitorPanelAttributes(sitePreview ? panelDefaults?.exploreTowers :
        base.kind === 'Tower' ? panelDefaults?.towerFloors : panelDefaults?.sceneDetails)}
        className={'visitor-surface visitor-navigation' + (sitePreview ? ' visitor-site-towers' : '')}>
        <summary>{sitePreview ? 'Towers' : base.kind === 'Tower' ? 'Floors' : base.kind === 'Floor' ? 'Apartments' : 'Scene details'}</summary>
        <div className="visitor-navigation-body">
        {!sitePreview && !detailRecord && !(base.kind === 'Tower' && towerInfo && !focused) && <h2>{focused ? displayLabel(focused) : sceneName(base)}</h2>}
        {sitePreview && <nav className="visitor-site-tower-grid" aria-label="Towers on this site">
          {children.filter(item => item.kind === 'Tower').map(item => <button key={item.id}
            onFocus={() => inspect(item)} onMouseEnter={() => inspect(item)}
            onBlur={() => { setHover(undefined); setSelection(undefined); }}
            onMouseLeave={() => { setHover(undefined); setSelection(undefined); }}
            onClick={() => onNavigate(item.id)}>{item.name}</button>)}</nav>}
        {detailRecord && <div className="tower-inspector-details" aria-live="polite">{angleInfo}</div>}
        {!detailRecord && !sitePreview && !focused && base.kind === 'Tower' && towerInfo}
        {!sitePreview && !detailRecord && (Boolean(focused) || base.kind !== 'Tower') &&
          <p>{focused ? focused.kind : 'Choose a hotspot or use the list to explore.'}</p>}
        {!sitePreview && focused && focusedDestination && <button className="primary" onClick={() => onNavigate(focusedDestination.id)}>Open {sceneName(focusedDestination)} →</button>}
        {!sitePreview && !showUnitLegend && visitorMarkings !== 'hidden' && visibleHotspots.some(item => statusFor(item) !== 'Unspecified') && <div className="status-legend" aria-label="Availability legend">
          {Object.keys(palette).filter(status => status !== 'Unspecified').map(status => <span key={status}><i className="status-dot" style={{ background: palette[status] }} />{status}</span>)}
        </div>}
        {!sitePreview && loaded && section.imageId && !hotspots.length &&
          <p>No hotspots have been saved on this image. Use Back to editor to add outlines here.</p>}
        {base.kind === 'Tower' && floorLinks.length > 0 && <nav className="visitor-floor-list" aria-label="Floors">
          {floorLinks.map(floor => <button key={floor.id} onClick={() => onNavigate(floor.id)}>{floor.name}<span aria-hidden="true">↗</span></button>)}
        </nav>}
        {base.kind === 'Tower' && !floorLinks.length && <p>{filtersActive ? 'No floors match these filters.' : 'No floors configured.'}</p>}
        {!sitePreview && base.kind !== 'Tower' && <nav aria-label="Preview hotspots">{visibleHotspots.map(item => <button key={item.id} onClick={() => open(item)}>
          {statusFor(item) !== 'Unspecified' && <i className="status-dot" style={{ background: colorFor(item) }} />}
          {displayLabel(item)}{item.targetId && ' →'}{statusFor(item) !== 'Unspecified' && <span>{statusFor(item)}</span>}</button>)}
          {navigation.map(item => <button key={item.id} onClick={() => {
            if (item.kind === 'Unit' && !item.imageId && !item.unitPlanId) setSelection({
              id: item.id, label: sceneName(item), kind: 'Unit', targetId: item.id, status: item.inventoryStatus,
            });
            else onNavigate(item.id);
          }}>
            {sceneName(item)}{(item.kind !== 'Unit' || item.imageId) && ' →'}
            {item.kind === 'Unit' && <span>{[item.apartmentType, item.inventoryStatus].filter(Boolean).join(' · ')}</span>}
            {item.kind === 'Floor' && !item.imageId && <span>No plan image</span>}</button>)}</nav>}
        </div>
      </details> : <>
        <h2>{batchMode ? 'Select floors' : rowMode ? 'Divide outline into floors' : draft ? 'Edit hotspot' : 'Hotspots'}</h2>
        {draft && mapTargets && !libraryOnly && !rowMode && !batchMode && <label className="shape-options">Map category
          <select value={draft.mapDetails?.legendCategory ?? ''} onChange={event => setDraft({ ...draft, mapDetails: {
            category: 'Landmark', description: '', animated: false, reverse: false, ...draft.mapDetails,
            legendCategory: event.target.value || undefined,
          } })}>
            <option value="">{categoryTitle(mapPresentation, categoryGroup(mapPresentation, defaultCategory(draft)))} (default)</option>
            {[...new Set([
              ...mapCategories.filter(category => category !== 'Custom'), 'Project',
              ...Object.keys(mapPresentation?.categories ?? {}),
              ...(draft.mapDetails?.legendCategory ? [draft.mapDetails.legendCategory] : []),
            ])].filter(category => category === draft.mapDetails?.legendCategory ||
              (category !== defaultCategory(draft) && !categoryAppearance(mapPresentation, category)?.deleted))
              .map(category => <option key={category} value={category}>{categoryTitle(mapPresentation, categoryGroup(mapPresentation, category))}</option>)}
          </select>
        </label>}
        {base.kind === 'Tower' && <details className="tower-outline-opacity" open>
          <summary>Tower outline opacity</summary>
          <div className="shape-options">
            <small>Applies to floor and apartment outlines on every render of this tower.</small>
            <label>Fill opacity · {effectiveTowerOpacity == null ? 'Individual settings' : effectiveTowerOpacity + '%'}
              <input type="range" min="0" max="100" value={effectiveTowerOpacity ?? 34} disabled={towerSettingsBusy}
                onChange={event => setTowerOpacityDraft(event.target.valueAsNumber)} />
            </label>
            <div className="button-row">
              <button type="button" className="primary" disabled={towerSettingsBusy || towerOpacityDraft === undefined ||
                towerOpacityDraft === (base.towerDetails.outlineFillOpacity ?? null)}
                onClick={async () => {
                  if (towerOpacityDraft !== undefined && await onTowerOpacity(base, towerOpacityDraft)) setTowerOpacityDraft(undefined);
                }}>Save opacity</button>
              <button type="button" disabled={towerSettingsBusy || effectiveTowerOpacity == null}
                onClick={() => setTowerOpacityDraft(null)}>Use individual settings</button>
            </div>
          </div>
        </details>}
        {canPlaceLandmark && draft && <div className="button-row">
          <button type="button" aria-pressed={placingMarker} disabled={busy} onClick={() => {
            setAddingPoint(false); setPan(false); setPlacingConnection(undefined); setPlacingProjectMarker(value => !value);
          }}>{placingMarker ? 'Cancel placement' : 'Place landmark marker'}</button>
          {draft.mapDetails?.landmarkAnchor && <button type="button" disabled={busy} onClick={() => {
            rememberEdit();
            setDraft({ ...draft, mapDetails: { ...draft.mapDetails!, landmarkAnchor: undefined } });
          }}>Reset position</button>}
          {placingMarker && <small role="status">Zoom in, then click or tap the map to place the marker.</small>}
        </div>}
        {mapTargets && draft && closed && !libraryOnly && <label>Map visibility
          <select value={draft.mapDetails?.hideInLegend ? 'map' : draft.mapDetails?.legendOnly ? 'legend' : 'both'}
            disabled={busy} onChange={event => {
              const visibility = event.target.value;
              rememberEdit();
              setPlacingConnection(undefined);
              setDraft({ ...draft, mapDetails: {
                category: 'Landmark', description: '', animated: false, reverse: false,
                ...draft.mapDetails, legendOnly: visibility === 'legend', hideInLegend: visibility === 'map',
              } });
            }}>
            <option value="both">Show on map and in legend</option>
            <option value="map">Hide in map legend</option>
            {canPlaceLandmark && <option value="legend">Show only in map legend</option>}
          </select>
        </label>}
        {canPlaceLandmark && draft?.mapDetails && <>
          {!draft.mapDetails.legendOnly && <details>
            <summary>Marker appearance</summary>
            <div className="shape-options">
              <label>Map marker<select value={draft.mapDetails.markerDisplay ?? 'icon'} disabled={busy} onChange={event => {
                const markerDisplay = event.target.value;
                if (markerDisplay !== 'icon' && markerDisplay !== 'gallery' && markerDisplay !== 'custom') return;
                rememberEdit();
                setDraft({ ...draft, mapDetails: { ...draft.mapDetails!, markerDisplay } });
              }}>
                <option value="icon">Themed icon</option>
                <option value="gallery">First gallery photo</option>
                <option value="custom">Custom marker image</option>
              </select></label>
              {draft.mapDetails.markerDisplay === 'gallery' && !mapPhotos(draft.mapDetails).length &&
                <small>Add a gallery photo to display it on the marker.</small>}
              {draft.mapDetails.markerDisplay === 'custom' && <>
                <label className="file-button">{draft.mapDetails.markerImage ? 'Replace marker image' : 'Upload marker image'}
                  <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (!file) return;
                    void change(async () => {
                      const markerImage = await prepareMapPhoto(file);
                      rememberEdit();
                      setDraft(current => current?.id === draft.id && current.mapDetails ? {
                        ...current, mapDetails: { ...current.mapDetails, markerImage },
                      } : current);
                    });
                  }} />
                </label>
                {draft.mapDetails.markerImage && <button type="button" disabled={busy} onClick={() => {
                  rememberEdit();
                  setDraft({ ...draft, mapDetails: { ...draft.mapDetails!, markerImage: null } });
                }}>Remove marker image</button>}
              </>}
            </div>
          </details>}
          {!draft.mapDetails.legendOnly && <details>
            <summary>Connection arrow</summary>
            <div className="shape-options">
              <label>Connection style<select value={connectionMode} onChange={event => {
                const mode = event.target.value;
                if (mode !== 'hidden' && mode !== 'line' && mode !== 'forward' && mode !== 'reverse' && mode !== 'both') return;
                rememberEdit();
                setPlacingConnection(undefined);
                changeLandmarkConnection({ mode });
              }}>
                <option value="hidden">Hidden</option><option value="line">Line only</option>
                <option value="forward">Toward project</option><option value="reverse">Toward hotspot</option>
                <option value="both">Both directions</option>
              </select></label>
              {connectionMode !== 'hidden' && <>
              <div className="button-row">
                {(['start', 'end'] as const).map(endpoint => <button key={endpoint} type="button" disabled={busy}
                  aria-pressed={placingConnection === endpoint} onClick={() => {
                    setAddingPoint(false); setPan(false); setPlacingProjectMarker(false); setMarkerPreview(undefined);
                    setPlacingConnection(placingConnection === endpoint ? undefined : endpoint);
                  }}>{placingConnection === endpoint ? 'Cancel placement' : 'Place ' + endpoint}</button>)}
                {(connection?.start || connection?.end) && <button type="button" disabled={busy} onClick={() => {
                  rememberEdit(); setPlacingConnection(undefined); changeLandmarkConnection({ start: undefined, end: undefined });
                }}>Reset endpoints</button>}
              </div>
              {placingConnection && <small role="status">Click or tap the map to place the {placingConnection} point.</small>}
              {!connectionEnd && <small>Place an end point or add the project marker to this map.</small>}
              <OutlineColor label="Connection color" color={connection?.color ?? '#ffffff'} visualPicker
                onChange={color => changeLandmarkConnection({ color })} />
              {connectionHasArrows && <>
              <label>Arrow icon<select value={connection?.icon ?? 'arrow'} onChange={event => {
                const icon = event.target.value;
                if (icon === 'arrow' || icon === 'chevron' || icon === 'double') changeLandmarkConnection({ icon });
              }}>
                <option value="arrow">Arrow</option><option value="chevron">Chevron</option><option value="double">Double chevron</option>
              </select></label>
              <label className="check"><input type="checkbox" checked={connection?.animated !== false}
                onChange={event => changeLandmarkConnection({ animated: event.target.checked })} />Animate travel</label>
              </>}
              {([['lift', 'Curve height', 10, 60, 34], ['speed', 'Travel speed', 25, 250, 100],
                ['size', 'Arrow size', 50, 200, 100]] as const).filter(([key]) => key === 'lift' || connectionHasArrows)
                .map(([key, label, min, max, fallback]) => <label key={key}>
                {label} · {connection?.[key] ?? fallback}%
                <input type="range" min={min} max={max} value={connection?.[key] ?? fallback}
                  onChange={event => changeLandmarkConnection({ [key]: event.target.valueAsNumber })} />
              </label>)}
              </>}
            </div>
          </details>}
        </>}
        {draft && !draftRoad && !markerOnly && <details open>
          <summary>{isProjectHotspot(draft) ? 'Project outline style' : 'Outline style'}</summary>
          <OutlineStyles key={draft.id} value={savedStyle(draft)} color={colorFor(draft, part)}
            visualPicker={isProjectHotspot(draft)}
            defaults={isProjectHotspot(draft) ? [17, 95] : [34, 80]}
            onChange={outlineStyle => setDraft({ ...draft, outlineStyle })} />
          {draft.outlineStyle?.color && <button type="button" onClick={() => {
            const { color: _, ...outlineStyle } = savedStyle(draft);
            setDraft({ ...draft, outlineStyle });
          }}>Use existing outline color</button>}
        </details>}
        {multiMode && <div className="floor-inventory-edit">
          <strong>{multiIds.size} selected</strong>
          <p>Click outlines or drag a box. Hold Ctrl, Command, or Shift while dragging to add to the selection.</p>
          <button type="button" disabled={busy || !multiIds.size} onClick={() => setMultiIds(new Set())}>Clear selection</button>
        </div>}
        {batchMode && <div className="floor-inventory-edit">
          <p>Select floor outlines from one tower. The same vertical cuts apply to each selected floor.</p>
          <strong>{batchFloors.length} selected</strong>
          <div className="button-row">
            <button disabled={busy || !batchTowerId} onClick={() => {
              const floors = new Map<string, string>();
              for (const item of hotspots) {
                if (item.kind !== 'Floor' || !item.targetId || floors.has(item.targetId)) continue;
                const floor = byId.get(item.targetId);
                if (floor?.kind === 'Floor' && floor.parentId === batchTowerId &&
                  sections.some(unit => unit.kind === 'Unit' && unit.parentId === floor.id)) floors.set(floor.id, item.id);
              }
              setBatchSelected(new Set(floors.values()));
            }}>Select all floors in tower</button>
            <button disabled={busy || !batchSelected.size} onClick={() => setBatchSelected(new Set())}>Clear selection</button>
          </div>
          {batchMax > 0 && <>
            <label>Visible apartments per floor<select value={batchPieces} onChange={event => {
              setBatchCount(Number(event.target.value));
              setBatchCuts([]);
            }}>{Array.from({ length: batchMax }, (_, index) =>
              <option key={index} value={index + 1}>{index + 1} {index === 0 ? 'piece · no cuts' :
                'pieces · ' + index + (index === 1 ? ' cut' : ' cuts')}</option>)}</select></label>
            {apartmentOrder.slice(0, batchPieces).map((position, piece) => <label key={piece}>
              Piece {piece + 1} · apartment slot
              <select value={position} onChange={event => {
                const next = Number(event.target.value);
                const other = apartmentOrder.indexOf(next);
                setBatchApartmentOrder(apartmentOrder.map((item, index) => index === piece ? next : index === other ? position : item));
              }}>
                {batchApartmentPositions.map(index => <option key={index} value={index}>
                  {index + 1} · e.g. {batchFloors[0].apartments[index].name}
                </option>)}
              </select>
            </label>)}
            {cutsForBatch.map((cut, index) => <label key={index}>Cut {index + 1} · {cut}% from the left
              <input type="range" step=".1" value={cut} min={(cutsForBatch[index - 1] ?? 0) + .5}
                max={(cutsForBatch[index + 1] ?? 100) - .5} onChange={event => {
                  const value = event.currentTarget.valueAsNumber;
                  setBatchCuts(cutsForBatch.map((position, i) => i === index ? value : position));
                }} />
            </label>)}
            <details>
              <summary>Split outline style</summary>
              <OutlineStyles value={batchStyle} color={batchStyle.color ?? palette.Available} defaults={[34, 80]} onChange={setBatchStyle} />
            </details>
            <p>Assign the visible pieces from left to right. Apartments outside this angle stay unchanged.</p>
            {batchError && <p role="alert" className="error">{batchError}</p>}
            {batchPreview.some(floor => floor.outlines.some(outline => hotspots.some(item =>
              item.kind === 'Unit' && item.targetId === outline.apartment))) &&
              <label className="check"><input type="checkbox" checked={batchReplace} onChange={event =>
                setBatchReplace(event.target.checked)} /> Update existing apartment outlines</label>}
            <button className="primary" disabled={busy || !batchPreview.length} onClick={saveBatch}>Split selected floors</button>
          </>}
        </div>}
        {rowMode ? <>
          {base.kind === 'Overview' && <label>Tower
            <select value={rowTowerId} onChange={event => {
              setRowTowerId(event.target.value);
              setTopFloor('');
              setBottomFloor('');
              setReplaceRows(false);
            }}>
              <option value="">Choose a tower</option>
              {overviewTowers.map(tower => <option key={tower.id} value={tower.id}>{tower.name}</option>)}
            </select>
          </label>}
          {!closed ? <><h3>1. Draw the outside outline</h3>
            <p>Trace the occupied area around the building. Add a point wherever the outside edge changes direction.</p></> :
            <><h3>2. Choose the floors</h3>
            <p>{shapes.length} {shapes.length === 1 ? 'face' : 'faces'} ready. Add another face or save the rows together.</p>
            <label>Top floor<select disabled={!facadeFloors.length} value={topFloor} onChange={event => setTopFloor(event.target.value)}>
              <option value="">Highest floor</option>
              {facadeFloors.map(floor => <option key={floor.id} value={floor.id}>{floor.name}</option>)}</select></label>
            <label>Bottom floor<select disabled={!facadeFloors.length} value={bottomFloor} onChange={event => setBottomFloor(event.target.value)}>
              <option value="">Lowest floor</option>
              {facadeFloors.map(floor => <option key={floor.id} value={floor.id}>{floor.name}</option>)}</select></label>
            {existingRowCount > 0 &&
              <label className="check"><input type="checkbox" checked={replaceRows} onChange={event => setReplaceRows(event.target.checked)} />
                Replace saved rows for these floors</label>}
            {joinSavedRows && <p role="status">The new face joins the saved floor lines at the corner.</p>}
            {!replaceRows && existingRowCount > 0 && rowPreview.length > 0 && !joinSavedRows && <p>
              Move the new outline edge closer to the saved corner and check the floor range. Saved rows are kept unless you choose Replace.
            </p>}</>}

          {rowError && <p role="alert" className="error">{rowError}</p>}
          <button className="primary" disabled={busy || !canDivide || !rowPreview.length || !canSaveRows} onClick={generateFloors}>
            {joinSavedRows ? 'Join' : 'Save'} {rowFloors.length} floor rows</button>
          <div className="button-row">
            {closed && <button disabled={busy || shapes.length >= 32} onClick={() => {
              if (!draft) return;
              rememberEdit();
              setVertices(new Set());
              setAddingPoint(false);
              setDraft({ ...draft, polygons: [...draft.polygons, []] });
              setPart(shapes.length);
              setClosed(false);
              setCursor(undefined);
              setPan(false);
            }}>Add another face</button>}
            {!closed && part > 0 && <button disabled={busy} onClick={() => {
              if (!draft) return;
              rememberEdit();
              setDraft({ ...draft, polygons: draft.polygons.slice(0, -1) });
              setPart(0);
              setClosed(true);
            }}>Discard new face</button>}
            {!closed && <button disabled={busy || activePoints.length < 3} onClick={() => setOutlineClosed(true)}>Close outline</button>}
            {closed && <button disabled={busy} aria-pressed={addingPoint} onClick={() => setAddingPoint(value => !value)}>
              {addingPoint ? 'Click an edge' : 'Add point'}</button>}
            <button disabled={busy || closed || !activePoints.length} onClick={() => updatePoints(activePoints.slice(0, -1))}>Undo point</button>
            <button disabled={busy} onClick={() => { setRowMode(false); setDraft(undefined); setError(''); }}>Cancel</button>
          </div>
        </> : draft ? <>
          {!libraryOnly && !markerOnly && <p>{drawingRectangle ? 'Drag across the image to draw a rounded rectangle. Hold Shift to draw a square.' :
            draftRoad ? (closed ? 'Drag the road points to adjust the route.' : 'Click for a corner. Click and drag to curve the road, then choose Finish road.') :
            closed ? 'Drag points to fit the render. Shift-click to select several.' : 'Click around the shape, then choose Close outline.'}</p>}
          {closed && !markerOnly && <div className="button-row">
            <button disabled={busy} aria-pressed={addingPoint} onClick={() => setAddingPoint(value => !value)}>
              {addingPoint ? 'Click an edge' : 'Add point'}</button>
            {canStartRows && (base.kind === 'Tower' || draft.kind === 'Tower') &&
              <button disabled={busy} onClick={() => {
                setAddingPoint(false);
                setRowTowerId(assigned?.kind === 'Tower' ? assigned.id : overviewTowers.length === 1 ? overviewTowers[0].id : '');
                setReplaceRows(false);
                setTopFloor('');
                setBottomFloor('');
                setRowMode(true);
              }}>Divide this outline</button>}
          </div>}
          {mapTargets && !markerOnly && <div className="shape-options">
            {libraryOnly && !draftRoad && <label>Map category<MapCategorySelect category={draft.mapDetails?.category ?? 'Landmark'}
              customCategory={draft.mapDetails?.customCategory} presentation={mapPresentation} onChange={(category, customCategory) => {
              setDraft({ ...draft, kind: 'Other', mapDetails: {
                ...draft.mapDetails, category, customCategory, description: draft.mapDetails?.description ?? '', animated: false, reverse: false,
              } });
            }} /></label>}
            {libraryOnly && draft.mapDetails?.category === 'Custom' && usesFreeTextCategory(mapPresentation, draft.mapDetails.customCategory) && <label>Custom category
              <input maxLength={50} placeholder="e.g. Restaurants" value={draft.mapDetails.customCategory ?? ''}
                onChange={event => setDraft({ ...draft, mapDetails: { ...draft.mapDetails!, customCategory: event.target.value } })} />
            </label>}
            {draftRoad && <OutlineColor key={draft.id + ':' + part} label={draftRoad ? 'Road color' : 'Hotspot outline color'}
              color={colorFor(draft, part)} onChange={changePolygonColor} />}
            {!draftRoad && !isProjectHotspot(draft) && <details>
              <summary>Photos ({mapPhotos(draft.mapDetails).length})</summary>
              <MapPhotoFields photos={mapPhotos(draft.mapDetails)} busy={busy}
                onAdd={files => void change(async () => changeMapPhotos(draft.id, await appendMapPhotos(mapPhotos(draft.mapDetails), files)))}
                onRemove={index => changeMapPhotos(draft.id, mapPhotos(draft.mapDetails).filter((_, position) => position !== index))} />
            </details>}
            {!isProjectHotspot(draft) && <label>Distance from project<input maxLength={50} placeholder="e.g. 3.5 km"
              value={draft.mapDetails?.distanceFromProject ?? ''} onChange={event => {
                setDraft({ ...draft, mapDetails: {
                  category: 'Landmark', description: '', animated: false, reverse: false,
                  ...draft.mapDetails, distanceFromProject: event.target.value,
                } });
              }} /></label>}
            <label>Description<textarea rows={3} maxLength={500} value={draft.mapDetails?.description ?? ''}
              onChange={event => setDraft({ ...draft, kind: 'Other', mapDetails: {
                ...draft.mapDetails, category: draft.mapDetails?.category ?? 'Landmark', animated: draft.mapDetails?.animated ?? false,
                reverse: draft.mapDetails?.reverse ?? false, direction: draft.mapDetails?.direction, handles: draft.mapDetails?.handles, description: event.target.value,
              } })} /></label>
            {draftRoad && draft.mapDetails && <>
              <details><summary>Road style</summary><div className="shape-options">
                {([
                  ['roadWidth', 'Stroke width', 2, 14, ' px'],
                  ['roadOpacity', 'Opacity', 0, 100, '%'],
                  ['arrowSpeed', 'Arrow speed', 25, 250, '%'],
                  ['arrowSize', 'Arrow size', 50, 200, '%'],
                ] as const).map(([key, label, min, max, unit]) => <label key={key}>
                  {label} · {draft.mapDetails?.[key] ?? appearance[key]}{unit}
                  <input type="range" min={min} max={max} value={draft.mapDetails?.[key] ?? appearance[key]}
                    onChange={event => setDraft({ ...draft, mapDetails: { ...draft.mapDetails!, [key]: event.target.valueAsNumber } })} />
                </label>)}
              </div></details>
              <label className="check"><input type="checkbox" checked={draft.mapDetails.animated} onChange={event =>
                setDraft({ ...draft, mapDetails: { ...draft.mapDetails!, animated: event.target.checked } })} />Animate arrows</label>
              <label>Arrow direction<select value={draft.mapDetails.direction ?? 'both'} disabled={!draft.mapDetails.animated} onChange={event => {
                const direction = event.target.value;
                if (direction === 'both' || direction === 'forward' || direction === 'reverse') {
                  setDraft({ ...draft, mapDetails: { ...draft.mapDetails!, direction } });
                }
              }}>
                <option value="both">Both directions</option>
                <option value="forward">Start to end</option>
                <option value="reverse">End to start</option>
              </select></label>
            </>}
          </div>}
          {canPlaceProjectMarker && <div className="shape-options">
            <label>Project card placement
              <select value={draft.mapDetails?.projectCardPlacement ?? 'top'} disabled={busy} onChange={event => {
                const placement = event.target.value;
                if (placement !== 'top' && placement !== 'bottom' && placement !== 'left' && placement !== 'right') return;
                rememberEdit();
                setDraft({ ...draft, mapDetails: {
                  category: 'Landmark', description: '', animated: false, reverse: false,
                  ...draft.mapDetails, projectCardPlacement: placement,
                } });
              }}>
                <option value="top">Top</option>
                <option value="bottom">Bottom</option>
                <option value="left">Left</option>
                <option value="right">Right</option>
              </select>
            </label>
            {!markerOnly && <label>Project outline visibility
              <select value={draft.mapDetails?.projectOutlineVisibility ?? 'hover'} disabled={busy}
                onChange={event => {
                  const visibility = event.target.value;
                  if (visibility !== 'always' && visibility !== 'hover' && visibility !== 'hidden') return;
                  setDraft({ ...draft, mapDetails: {
                    category: 'Landmark', description: '', animated: false, reverse: false,
                    ...draft.mapDetails, projectOutlineVisibility: visibility,
                  } });
                }}>
                <option value="always">Always visible</option>
                <option value="hover">On hover</option>
                <option value="hidden">Hidden</option>
              </select>
            </label>}
            <div className="button-row">
              {markerOnly && !needsMarkerPosition && <button type="button" disabled={busy || pan} onClick={() => {
                setPlacingProjectMarker(false);
                setOutlineClosed(false);
              }}>Draw project outline</button>}
              {!needsMarkerPosition && <button type="button" disabled={busy || pan} aria-pressed={placingProjectMarker}
                onClick={() => { setAddingPoint(false); setPan(false); setPlacingProjectMarker(value => !value); }}>
                {placingProjectMarker ? 'Cancel placement' : 'Place project marker'}
              </button>}
              {!markerOnly && draft.mapDetails?.projectAnchor && <button type="button" disabled={busy}
                onClick={() => {
                  setPlacingProjectMarker(false);
                  setDraft({ ...draft, mapDetails: { ...draft.mapDetails!, projectAnchor: undefined } });
                }}>Reset position</button>}
            </div>
            {placingMarker && <p role="status">Scroll to zoom. Click or tap the map to place the marker. Turn off Pan to resume placing.</p>}
          </div>}
          {mapTargets && !markerOnly && !libraryOnly && <label>Opens view
            <select value={draft.targetId ?? ''} onChange={event => {
              const target = byId.get(event.target.value);
              setDraft({ ...draft, kind: 'Other', targetId: target?.id ?? null, towerId: null,
                label: draft.label || (target ? sceneName(target) : '') });
            }}>
              <option value="">Show hotspot details</option>
              {mapTargets.map(scene => <option key={scene.id} value={scene.id}>{sceneName(scene)}</option>)}
            </select>
          </label>}
          {(choices.length > 0 || assigned) && <label>{base.kind === 'Tower' ? 'Link whole floor' : 'Link to'}
            <select value={assigned?.kind === 'Unit' && base.kind === 'Tower' ? '' : assigned?.id ?? ''} onChange={event => {
              if (base.kind === 'Tower' && event.target.value) setScope(event.target.value);
              assign(event.target.value);
            }}>
              <option value="">{assigned?.kind === 'Unit' && base.kind === 'Tower' ? 'Linked to apartment below' : 'Custom hotspot'}</option>
              {assigned && (base.kind !== 'Tower' || assigned.kind !== 'Unit') &&
                !choices.some(item => item.id === assigned.id) && <option value={assigned.id}>{assigned.name}</option>}
              {choices.map(item => <option key={item.id} value={item.id}>{sceneName(item)}</option>)}
            </select></label>}
          {scopeOptions.length > 0 && <div className="floor-inventory-edit">
            <strong>Link to an apartment</strong>
            <label>Apartment floor<select value={apartmentFloor} onChange={event => setScope(event.target.value)}>
              <option value="">Choose a floor</option>
              {scopeOptions.map(item => <option key={item.id} value={item.id}>{sceneName(item)}</option>)}
            </select></label>
            {apartmentFloor && (apartmentsForLink.length ? <label>Apartment number<select
              value={apartmentsForLink.some(item => item.id === assigned?.id) ? assigned?.id : ''}
              onChange={event => { if (event.target.value) assign(event.target.value); }}>
              <option value="" disabled>Choose an apartment</option>
              {apartmentsForLink.map(item => <option key={item.id} value={item.id}>
                {item.name}{item.apartmentType ? ' · ' + item.apartmentType : ''}
              </option>)}
            </select></label> : <p>This floor has no apartment records.</p>)}
          </div>}
          {closed && linkTower && (!assigned || assigned.kind === 'Floor') && <details>
            <summary>{base.kind === 'Overview' ? 'Link or create a floor' : 'Create a new floor for this outline'}</summary>
            <div className="floor-inventory-edit">
              {base.kind === 'Overview' && <>
                <label>Tower<select value={linkTower.id} disabled={busy} onChange={event => setFloorLinkTower(event.target.value)}>
                  {towersForFloor.map(tower => <option key={tower.id} value={tower.id}>{tower.name}</option>)}
                </select></label>
                <label>Existing floor<select
                  value={linkableFloors.some(floor => floor.id === assigned?.id) ? assigned?.id : ''}
                  onChange={event => { if (event.target.value) assign(event.target.value); }}>
                  <option value="" disabled>Choose an existing floor</option>
                  {linkableFloors.map(floor => <option key={floor.id} value={floor.id}>{floor.name}</option>)}
                </select></label>
              </>}
              <FloorForm key={draft.id + linkTower.id} busy={busy} initialName={draft.label} submitLabel="Create and link floor"
                onAddFloor={async floor => {
                  setBusy(true);
                  try {
                    const added = await onCreateFloor(linkTower.id, floor);
                    if (!added) return false;
                    setDraft(current => current && { ...current, label: added.name, kind: 'Floor', targetId: added.id, towerId: null });
                    setNotice('Floor created and linked. Click Save hotspot to save the outline.');
                    return true;
                  } finally { setBusy(false); }
                }} />
            </div>
          </details>}
          <label>Hotspot name<input value={draft.label} maxLength={100} placeholder="e.g. Tower 1 – Floor 18"
            onChange={event => setDraft({ ...draft, label: event.target.value })} /></label>
          {closed && floorApartments.length > 0 && <div className="floor-inventory-edit">
            <strong>Divide into apartments</strong>
            {!savedFloor ? <p>Save this floor outline, then reopen it to split it vertically.</p> :
              !apartmentLinks.length ? <button onClick={() => setApartmentPieces(floorApartments.length)}>Divide vertically</button> : <>
                <label>Number of pieces<select value={apartmentLinks.length}
                  onChange={event => setApartmentPieces(Number(event.target.value))}>
                  {floorApartments.map((_, index) => <option key={index} value={index + 1}>{index + 1}</option>)}
                </select></label>
                {apartmentCuts.map((cut, index) => <label key={index}>
                  Cut {index + 1} · {cut}% from the left
                  <input type="range" step=".1" value={cut} min={(apartmentCuts[index - 1] ?? 0) + .5}
                    max={(apartmentCuts[index + 1] ?? 100) - .5}
                    onChange={event => {
                      const value = event.currentTarget.valueAsNumber;
                      setApartmentCuts(current => current.map((position, i) => i === index ? value : position));
                    }} />
                </label>)}
                {apartmentLinks.map((link, index) => <label key={index}>Piece {index + 1} → Apartment
                  <select value={link} onChange={event => {
                    const value = event.target.value;
                    setApartmentLinks(current => current.map((id, i) => i === index ? value : id));
                  }}>
                    <option value="">Leave unlinked</option>
                    {floorApartments.map(apartment => <option key={apartment.id} value={apartment.id}
                      disabled={link !== apartment.id && apartmentLinks.includes(apartment.id)}>
                      {apartment.name}{apartment.apartmentType ? ' · ' + apartment.apartmentType : ''}
                    </option>)}
                  </select>
                </label>)}
                {apartmentLinks.some(id => hotspots.some(item => item.kind === 'Unit' && item.targetId === id)) &&
                  <label className="check"><input type="checkbox" checked={replaceApartmentRows} onChange={event =>
                    setReplaceApartmentRows(event.target.checked)} /> Update existing apartment outlines</label>}
                {apartmentSplitError && <p role="alert" className="error">{apartmentSplitError}</p>}
                <div className="button-row">
                  <button className="primary" disabled={busy || !apartmentPreview.length || !apartmentLinks.some(Boolean)}
                    onClick={generateApartments}>Save apartment outlines</button>
                  <button disabled={busy} onClick={() => setApartmentLinks([])}>Cancel split</button>
                </div>
              </>}
          </div>}
          {assigned && assigned.kind !== 'Tower' && <p>
            Availability: {statusFor(draft) === 'Unspecified' ? 'Not set or mixed' : statusFor(draft)}. Edit it in Apartment inventory.
          </p>}
          {!draftRoad && !mapTargets && shapes.length > 1 && <div className="hotspot-style">
            <label>{shapes.length > 1 ? (draft.polygonNames[part] || 'Shape ' + (part + 1)) + ' color' : 'Outline color'}
              <input type="color" value={colorFor(draft, part)} onChange={event => changePolygonColor(event.target.value)} /></label>
          </div>}
          {!markerOnly && customColorFor(draft, part) && <button onClick={() => changePolygonColor(null)}>{mapTargets ? 'Reset color' : 'Use status color for this polygon'}</button>}
          {!assigned && !mapTargets && <details><summary>Custom hotspot options</summary>
          <label>Type<select value={draft.kind} onChange={event => {
            const kind = event.target.value as Hotspot['kind'];
            setDraft({ ...draft, kind, towerId: null, mapDetails: kind === 'Other' ? draft.mapDetails : undefined });
          }}>
            {kinds.map(kind => <option key={kind}>{kind}</option>)}</select></label>
          <label>Status<select value={draft.status} onChange={event => setDraft({ ...draft, status: event.target.value as Hotspot['status'] })}>
            {statuses.map(status => <option key={status}>{status}</option>)}</select></label>
          {draft.kind === 'Floor' && <label>Show on tower hover<select value={draft.towerId ?? ''} onChange={event => setDraft({ ...draft, towerId: event.target.value || null })}>
            <option value="">Always visible in preview</option>
            {hotspots.filter(item => item.kind === 'Tower' && item.id !== draft.id).map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>}
          <label>Opens section<select value={draft.targetId ?? ''} onChange={event => setDraft({ ...draft, targetId: event.target.value || null })}>
            <option value="">Show hotspot details</option>
            {sections.filter(item => item.id !== section.id && (item.kind === 'Custom' || item.kind === 'Overview'))
              .map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          </details>}
          {libraryOnly ? null : !closed ? <div className="button-row">
            {isProjectHotspot(draft) && draft.mapDetails?.projectAnchor && part === 0 && !draft.polygons.length &&
              <button disabled={busy} onClick={() => { updatePoints([]); setOutlineClosed(true); }}>Keep marker only</button>}
            <button disabled={!activePoints.length} onClick={() => updatePoints(activePoints.slice(0, -1))}>Undo point</button>
            <button disabled={activePoints.length < minimumDraftPoints} onClick={() => setOutlineClosed(true)}>{draftRoad ? 'Finish road' : 'Close outline'}</button>
            {part > 0 && <button onClick={() => {
              if (draftRoad) { removeRoadPath(part); return; }
              rememberEdit();
              setDraft({ ...draft, polygons: draft.polygons.slice(0, -1), polygonColors: draft.polygonColors.slice(0, shapes.length - 1), polygonNames: draft.polygonNames.slice(0, shapes.length - 1) });
              setPart(0);
              setClosed(true);
            }}>{draftRoad ? 'Discard new path' : 'Discard new polygon'}</button>}
          </div> : draftRoad ? <details open={shapes.length > 1 || undefined}><summary>Lanes and connected paths</summary>
            <div className="shape-options">
              {shapes.length > 1 && <label>Edit path<select value={part} onChange={event => {
                setPart(Number(event.target.value)); setVertices(new Set());
              }}>{shapes.map((_, index) => <option key={index} value={index}>Path {index + 1}</option>)}</select></label>}
              <button disabled={busy || shapes.length >= 32} onClick={() => {
                rememberEdit();
                setDraft({ ...draft, polygons: [...draft.polygons, []] });
                setPart(shapes.length);
                setVertices(new Set());
                setClosed(false);
                setCursor(undefined);
                setPan(false);
              }}>Draw another lane or branch</button>
              {shapes.length > 1 && <button disabled={busy} onClick={() => removeRoadPath(part)}>Remove selected path</button>}
              {hotspots.some(item => item.id !== draft.id && item.mapDetails?.category === 'Road') && <>
                <label>Copy paths from another road<select value={attachRoadId} onChange={event => setAttachRoadId(event.target.value)}>
                  <option value="">Choose a road in this view</option>
                  {hotspots.filter(item => item.id !== draft.id && item.mapDetails?.category === 'Road').map(item =>
                    <option key={item.id} value={item.id}>{item.label}</option>)}
                </select></label>
                <button disabled={busy || !attachRoadId} onClick={attachRoad}>Attach paths</button>
              </>}
            </div>
          </details> : !markerOnly && <details open={shapes.length > 1 || undefined}><summary>More shape options</summary><div className="shape-options">
            {shapes.length > 1 && <label>Edit shape<select value={part} onChange={event => setPart(Number(event.target.value))}>
              {shapes.map((_, index) => <option key={index} value={index}>{draft.polygonNames[index] || 'Shape ' + (index + 1)}</option>)}</select></label>}
            {shapes.length > 1 && <label>Shape name<input value={draft.polygonNames[part] ?? ''} maxLength={100}
              onChange={event => setDraft({ ...draft, polygonNames: shapes.map((_, index) =>
                index === part ? event.target.value : (draft.polygonNames[index] ?? '')) })} /></label>}
            <button disabled={busy || shapes.length >= 32} onClick={() => {
              rememberEdit();
              setVertices(new Set());
              setDraft({ ...draft, polygons: [...draft.polygons, []], polygonColors: [...shapes.map((_, index) => customColorFor(draft, index)), null] });
              setPart(shapes.length);
              setClosed(false);
              setCursor(undefined);
              setPan(false);
            }}>Add another shape to this hotspot</button>
            {shapes.length > 1 && <button disabled={busy} onClick={() => {
              rememberEdit();
              setVertices(new Set());
              const [points, ...polygons] = shapes.filter((_, index) => index !== part);
              setDraft({ ...draft, points, polygons,
                polygonColors: shapes.map((_, index) => customColorFor(draft, index)).filter((_, index) => index !== part),
                polygonNames: draft.polygonNames.filter((_, index) => index !== part) });
              setPart(0);
            }}>Remove polygon</button>}
          </div></details>}
          {mapTargets && draft.mapDetails && !isProjectHotspot(draft) && <div className="shape-options">
            {draft.mapDetails.libraryId && !libraryOnly && <small>Linked to the map library. Use Update library item to share detail or style changes across views.</small>}
            <div className="button-row">
            <button type="button" disabled={busy || !draft.label.trim() || (draft.mapDetails.category === 'Custom' && !draft.mapDetails.customCategory?.trim())}
              onClick={saveMapItem}>{draft.mapDetails.libraryId ? 'Update library item' : 'Save to library'}</button>
            {draft.mapDetails.libraryId && !libraryOnly && <button type="button" disabled={busy} onClick={() => {
              rememberEdit();
              setDraft({ ...draft, mapDetails: { ...draft.mapDetails!, libraryId: undefined } });
            }}>Use only in this view</button>}
            </div>
          </div>}
          <div className="button-row hotspot-save-actions">
            {!libraryOnly && <>
              <button className="primary" disabled={busy || !closed || needsMarkerPosition || !draft.label.trim()} onClick={() => save()}>Save hotspot</button>
              <button disabled={busy || !closed || needsMarkerPosition || !draft.label.trim()} onClick={() => save(true)}>Save &amp; draw next</button>
            </>}
            <button disabled={busy} onClick={() => { setDraft(undefined); setError(''); }}>Cancel</button>
          </div>
        </> : hotspots.length ? <>
          <div className="hotspot-list-controls">
            <label>Find a hotspot<input type="search" placeholder="Name or apartment number"
              value={hotspotQuery} onChange={event => setHotspotQuery(event.target.value)} /></label>
            {editorFloors.size > 1 && <label>Jump to floor<select value={activeHotspotFloor}
              onChange={event => setHotspotFloor(event.target.value)}>
              <option value="">All floors</option>
              {[...editorFloors.values()].sort(sceneOrder).map(floor => <option key={floor.id} value={floor.id}>
                {editorGroups.size > 1 && floor.parentId && byId.has(floor.parentId) ? byId.get(floor.parentId)!.name + ' · ' : ''}{sceneName(floor)}
              </option>)}
            </select></label>}
          </div>
          <nav aria-label="Edit hotspots" className="hotspot-groups">{groups.map(([key, group]) => {
          const rows = group.items.filter(item => (!batchMode || item.kind === 'Floor') &&
            (!activeHotspotFloor || floorByHotspot.get(item.id)?.id === activeHotspotFloor) &&
            (!hotspotSearch || [displayLabel(item), item.label, byId.get(item.targetId ?? '')?.name, floorByHotspot.get(item.id)?.name]
              .some(value => value?.toLowerCase().includes(hotspotSearch)))).sort(compareOutlines);
          if (!rows.length) return null;
          const openGroup = Boolean(hotspotSearch || activeHotspotFloor) || (openGroups[key] ?? groups.length === 1);
          const renderRow = (item: Hotspot) => <button key={item.id} aria-pressed={batchMode ? batchSelected.has(item.id) : multiMode ? multiIds.has(item.id) : undefined}
            onClick={event => activateHotspot(item, event.ctrlKey || event.metaKey)}>
            {displayLabel(item)}
          </button>;
          const floors = new Map<Section, Hotspot[]>();
          const loose = rows.filter(item => {
            const floor = floorByHotspot.get(item.id);
            if (!floor || batchMode) return true;
            const items = floors.get(floor) ?? [];
            items.push(item);
            floors.set(floor, items);
            return false;
          });
          return <div key={key} className="hotspot-group">
            <button type="button" className="hotspot-group-toggle" aria-expanded={openGroup}
              disabled={Boolean(hotspotSearch || activeHotspotFloor)}
              onClick={() => setOpenGroups(current => ({ ...current, [key]: !openGroup }))}>
              {group.tower?.name ?? (mapTargets ? 'Map hotspots' : 'Unassigned')} <span>{rows.length}</span>
            </button>
            {openGroup && <div className="hotspot-group-items">
              {loose.map(renderRow)}
              {[...floors].sort(([a], [b]) => sceneOrder(a, b)).map(([floor, items]) => (
                items.length === 1 || hotspotSearch || activeHotspotFloor
                  ? <div className="hotspot-floor-items" key={floor.id}>{items.map(renderRow)}</div>
                  : <details key={floor.id} className="hotspot-floor-group">
                    <summary>{sceneName(floor)} <span>{items.length}</span></summary>
                    <div className="hotspot-floor-items">{items.map(renderRow)}</div>
                  </details>))}
            </div>}
          </div>;
        })}<p className="hotspot-list-empty">No matching hotspots.</p></nav>
        </> :
          <p>{base.kind === 'Overview' ? 'Draw one outline per tower so visitors can click it.' :
            mapTargets ? 'Upload an image, then add a project marker or draw an outline.' : base.kind === 'Tower' ? 'Divide an outline into floors when you want visitors to click them on this image. The preview also has a floor list.' : 'Draw an outline around each apartment and link its record.'}</p>}
      </>}
    </aside>}
  </div>;
  return expanded ? createPortal(workspaceContent, document.body) : workspaceContent;
}

