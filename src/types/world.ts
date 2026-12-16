export type Point2 = [number, number];

export interface BBox2D {
  minx: number;
  maxx: number;
  minz: number;
  maxz: number;
  cx: number;
  cz: number;
  w: number;
  d: number;
}

export interface RawBuilding {
  id: string;
  name: string;
  short?: string;
  campus?: string;
  type?: string;
  polygon?: Point2[];
  footprint?: Point2[];
  center?: Point2;
  meters?: { width: number; depth: number; height: number };
  floors?: number;
  height_m?: number;
  enterable?: boolean;
  restricted?: boolean;
  plan?: string | null;
  door?: string;
  map_color?: string;
  source_label?: string;
}

export interface RawPolygonFeature {
  id: string;
  name?: string;
  type?: string;
  campus?: string;
  polygon: Point2[];
  center?: Point2;
}

export interface RawLabel {
  id: string;
  name: string;
  x: number;
  y: number;
  campus?: string;
}

export interface OsmRoadSegment {
  id: string;
  name: string;
  highway: string;
  widthM: number;
  isBridge: boolean;
  isTunnel: boolean;
  layer: number;
  points: Point2[];
}

export interface OsmMajorCorridor {
  id: string;
  name: string;
  points: Point2[];
  widthM: number;
}

export interface OsmRoadsData {
  meta: {
    source?: string;
    majorCorridors: OsmMajorCorridor[];
    jinzhai_viaduct?: { points: Point2[]; widthM: number; deckY: number };
    underpass?: { points: Point2[]; widthM: number };
  };
  roads: OsmRoadSegment[];
}

export interface CampusGateMeta {
  id: string;
  name: string;
  campus: 'east' | 'mid' | 'west';
  pos: Point2;
  angle: number;
}

export interface CampusCourtMeta {
  id: string;
  campus: 'east' | 'mid' | 'west';
  sport: string;
  polygon: Point2[];
}

export interface CampusMapData {
  meta?: {
    source?: string;
    coordinate_system?: string;
    origin_latlon?: [number, number];
    image_size?: [number, number];
    scale_m_per_px?: number;
    campus_bounds_px?: Record<string, [number, number, number, number]>;
    yexi_island_center?: Point2;
    yexi_island_poly?: Point2[];
    cafe1958_center?: Point2;
    ai_hill_center?: Point2;
    ai_hill_poly?: Point2[];
    jinzhai_viaduct?: { points: Point2[]; widthM: number; deckY: number };
    hezuohua_viaduct?: { points: Point2[]; widthM: number; deckY: number };
    jinzhai_underpass?: { points: Point2[]; widthM: number };
    gates?: CampusGateMeta[];
    old_north_gate?: { pos: Point2; angle: number };
    campus_bounds?: { west?: Point2[]; mid?: Point2[]; east?: Point2[] };
    courts?: CampusCourtMeta[];
  };
  groundRect?: [number, number, number, number];
  world_size_m?: [number, number];
  scale_m_per_px?: number;
  buildings: RawBuilding[];
  water: RawPolygonFeature[];
  fields: RawPolygonFeature[];
  roads: RawPolygonFeature[];
  lawns: RawPolygonFeature[];
  plaza: RawPolygonFeature[];
  labels: RawLabel[];
}

export interface BuildingInstance {
  id: string;
  mapId: string;
  name: string;
  short: string;
  campus: 'east' | 'mid' | 'west';
  type: string;
  polygon: Point2[];
  bbox: BBox2D;
  center: { x: number; z: number };
  baseY: number;
  height: number;
  floors: number;
  planKey: string | null;
  hasInterior: boolean;
  restricted: boolean;
  doorDir: 'n' | 's' | 'e' | 'w';
  doorPoint: { x: number; z: number };
  doorNormal: { x: number; z: number };
  mapColor: string;
}

export interface FloorPlanRoom {
  id?: string;
  name?: string;
  label?: string;
  kind?: string;
  polygon?: Point2[];
  rect?: [number, number, number, number];
  center?: Point2;
}

export interface FloorPlanLevel {
  level: number;
  label: string;
  frame?: [number, number, number, number];
  outline?: Point2[];
  corridors?: Point2[][];
  rooms?: FloorPlanRoom[];
  courts?: Point2[][];
  stairs?: Array<{ x: number; y: number; w?: number; h?: number } | Point2[]>;
  entry?: { x: number; y: number; side?: string };
}

export interface FloorPlanBuilding {
  name: string;
  floors: FloorPlanLevel[];
}

export interface FloorPlanCollection {
  plans: Record<string, FloorPlanBuilding>;
}

export interface Teach3Room {
  id?: string;
  name?: string;
  poly?: Point2[];
  polygon?: Point2[];
  pts?: Point2[];
  kind?: string;
  label?: string;
}

export interface Teach3Floor {
  level?: number;
  floor?: number;
  outer: Point2[];
  rooms?: Teach3Room[];
  corridors?: Point2[][];
  stairs?: Point2[][];
  holes?: Point2[][];
}

export interface Teach3PlansData {
  AB: Teach3Floor[];
  C: Teach3Floor[];
  A: Point2[];
  B: Point2[];
  stairs?: Record<string, unknown>;
}

export interface WestGradeData {
  i: number;
  j: number;
  w: number;
  h: number;
  cm: string;
}

export interface BlueRoadsData {
  version?: number;
  imageSize?: [number, number];
  loops: Point2[][];
}

export interface FacadeRefEntry {
  id: string;
  scene: string;
  name: string;
  code: string;
  category: string;
  features: string[];
  notes: string[];
}

export type FacadeRefMap = Record<string, FacadeRefEntry>;

export interface V21NodeManifest {
  nodeName: string;
  v21Name?: string;
  kind: 'landmark' | 'gate' | 'plaza' | 'pavilion' | 'building' | 'enterable_shell' | 'sign';
  molId: string | null;
  v21_center: [number, number];
  v21_z0: number;
  mol_xz: [number, number];
  size: [number, number, number];
  faces: number;
}

export interface V21PackManifest {
  id: string;
  url: string;
  glb_kb: number;
  faces: number;
  nodes: V21NodeManifest[];
}

export interface V21ManifestData {
  version: string;
  affine: { ax: number; bx: number; az: number; bz: number };
  packs: Record<string, V21PackManifest>;
  replaced_mol_ids: string[];
  enterable_shells: Record<string, string[]>;
}

export interface TeleportLocation {
  id: string;
  label: string;
  campus: 'west' | 'mid' | 'east';
  x: number;
  y: number;
  z: number;
  yaw: number;
  note?: string;
}

export interface ContextPrompt {
  key: 'E' | 'Q';
  label: string;
  accent?: string;
}

export interface QuestHudInfo {
  active: boolean;
  levelIndex: number;
  totalLevels: number;
  title: string;
  courseName: string;
  subtitle: string;
  targetLabel: string;
  targetX: number;
  targetZ: number;
  distanceM: number;
  inArrivalZone: boolean;
  sunsetWarning: boolean;
}

export interface ActiveBuffsHud {
  vehicle: 'none' | 'bike' | 'ebike';
  emLevitate: boolean;
  emField: boolean;
  firewall: boolean;
  chemMode: 'heat' | 'freeze';
  coffeeBoostSec: number;
  bioSlowSec: number;
  mathAxisActive: boolean;
  laCubeActive: boolean;
  catOvercharge: number;
  novelReading: boolean;
  novelEfficiencyPct: number;
}

export type ScreenPhase = 'title' | 'playing' | 'level_clear' | 'semester_victory' | 'failed';

export interface HudSnapshot {
  phase: ScreenPhase;
  mode: 'campaign' | 'freeroam';
  fps: number;
  drawCalls: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  campus: string;
  locationLabel: string;
  floorLabel: string;
  flyMode: boolean;
  wireDebug: boolean;
  postProcess: boolean;
  pointerLocked: boolean;
  timeMinutes: number;
  sunPhase: string;
  stamina: number;
  maxStamina: number;
  weightedGpa: number;
  playerName: string;
  playerDeptId: string;
  subjectGpas: Record<string, number>;
  subjectProgress: Record<string, number>;
  activeBookId: string;
  cooldowns: Record<string, number>;
  buffs: ActiveBuffsHud;
  quest: QuestHudInfo | null;
  prompt: ContextPrompt | null;
  worshipPrompt: ContextPrompt | null;
  hitFlash: number;
  defeatedCount: number;
  defeatedBossIds: string[];
  rigidBodyCount: number;
  membraneCount: number;
  buildingCount: number;
  interiorCount: number;
  nearestBoss: { name: string; gpa: number; hpRatio: number; sizeRatio: number; defeated: boolean } | null;
  activeSquad: {
    id: string;
    label: string;
    phase: string;
    phaseText: string;
    aliveCount: number;
    totalCount: number;
  } | null;
  elevatorPanel: { currentFloor: number; floors: number[] } | null;
  elevatorRide: { currentFloor: number; targetFloor: number; direction: 'up' | 'down'; statusText: string } | null;
}
