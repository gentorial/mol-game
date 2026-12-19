import * as THREE from 'three';
import type {
  BlueRoadsData,
  CampusMapData,
  FacadeRefMap,
  FloorPlanCollection,
  OsmRoadsData,
  Teach3PlansData,
  V21ManifestData,
  WestGradeData,
} from '@/types/world';
import { ModelLoader } from '@/render/ModelLoader';
import type { ToonMaterials } from '@/render/ToonMaterials';

export type HighPolyModelMap = Map<string, THREE.Group>;

export function assetUrl(path: string): string {
  const base = (import.meta.env?.BASE_URL ?? '/').replace(/\/$/, '');
  const clean = path.startsWith('/') ? path : `/${path}`;
  return `${base}${clean}`;
}

export const HIGH_POLY_MODEL_URLS: Record<string, string> = {
  // Props, Foliage, Furniture, Vehicles & Statues (11)
  tree_deciduous: '/models/props/tree_deciduous.glb',
  tree_metasequoia: '/models/props/tree_metasequoia.glb',
  tree_sakura: '/models/props/tree_sakura.glb',
  street_lamp_ustc: '/models/props/street_lamp_ustc.glb',
  classroom_desk_chair: '/models/props/classroom_desk_chair.glb',
  dorm_loft_unit: '/models/props/dorm_loft_unit.glb',
  bench_campus: '/models/props/bench_campus.glb',
  hedge_trimmed: '/models/props/hedge_trimmed.glb',
  bike_campus: '/models/props/bike_campus.glb',
  ebike_campus: '/models/props/ebike_campus.glb',
  statue_bronze: '/models/props/statue_bronze.glb',
  // Hero Landmarks — West Core + West Batch 2 + Mid + East Showcase (26)
  yexi_pavilion: '/models/landmarks/yexi_pavilion.glb',
  west_library_hero: '/models/landmarks/west_library_hero.glb',
  west_activity_hero: '/models/landmarks/west_activity_hero.glb',
  yexi_pergola: '/models/landmarks/yexi_pergola.glb',
  yexi_stage_canopy: '/models/landmarks/yexi_stage_canopy.glb',
  stone_lion: '/models/landmarks/stone_lion.glb',
  mid_gym_roof_hero: '/models/landmarks/mid_gym_roof_hero.glb',
  mid_training_dome: '/models/landmarks/mid_training_dome.glb',
  mid_swim_hall_hero: '/models/landmarks/mid_swim_hall_hero.glb',
  mid_ai_pavilion_hero: '/models/landmarks/mid_ai_pavilion_hero.glb',
  mid_dorm_podium_wing: '/models/landmarks/mid_dorm_podium_wing.glb',
  mid_dorm_tower_hero: '/models/landmarks/mid_dorm_tower_hero.glb',
  east_auditorium_hero: '/models/landmarks/east_auditorium_hero.glb',
  east_old_library_hero: '/models/landmarks/east_old_library_hero.glb',
  east_water_hall_hero: '/models/landmarks/east_water_hall_hero.glb',
  east_library_hero: '/models/landmarks/east_library_hero.glb',
  east_dorm_pitched_hero: '/models/landmarks/east_dorm_pitched_hero.glb',
  teach3_skybridge_hero: '/models/landmarks/teach3_skybridge_hero.glb',
  west_synchrotron_hero: '/models/landmarks/west_synchrotron_hero.glb',
  west_life_science_hero: '/models/landmarks/west_life_science_hero.glb',
  west_canteen_hero: '/models/landmarks/west_canteen_hero.glb',
  mid_taoliyuan_hero: '/models/landmarks/mid_taoliyuan_hero.glb',
  east_history_hero: '/models/landmarks/east_history_hero.glb',
  east_tower16_hero: '/models/landmarks/east_tower16_hero.glb',
  east_material_b_hero: '/models/landmarks/east_material_b_hero.glb',
  east_canteen_hero: '/models/landmarks/east_canteen_hero.glb',
  // Campus Entities, NPCs, Vehicles & Viaduct Kit (11)
  membrane_orb: '/models/entities/membrane_orb.glb',
  campus_shuttle_bus: '/models/entities/campus_shuttle_bus.glb',
  traffic_car: '/models/entities/traffic_car.glb',
  bus_stop_ustc: '/models/entities/bus_stop_ustc.glb',
  signpost_ustc: '/models/entities/signpost_ustc.glb',
  campus_cat: '/models/entities/campus_cat.glb',
  professor_npc: '/models/entities/professor_npc.glb',
  security_guard_npc: '/models/entities/security_guard_npc.glb',
  trash_bin_recycle: '/models/entities/trash_bin_recycle.glb',
  flowerbed_anime: '/models/entities/flowerbed_anime.glb',
  viaduct_pier: '/models/entities/viaduct_pier.glb',
  // High-Poly Architectural Interior Kit (6)
  elevator_portal: '/models/interiors/elevator_portal.glb',
  elevator_cabin: '/models/interiors/elevator_cabin.glb',
  dorm_door_unit: '/models/interiors/dorm_door_unit.glb',
  fire_hydrant_cabinet: '/models/interiors/fire_hydrant_cabinet.glb',
  corridor_led_fixture: '/models/interiors/corridor_led_fixture.glb',
  water_dispenser_ustc: '/models/interiors/water_dispenser_ustc.glb',
  // USTC V21 Full 3-Campus Real-Architecture Packs — Landmarks, Gates, Buildings & Enterable Shells (22)
  v21_east_grandstand: '/models/v21/v21_east_grandstand.glb',
  v21_west_cafe1958: '/models/v21/v21_west_cafe1958.glb',
  v21_west_bus_station: '/models/v21/v21_west_bus_station.glb',
  v21_east_main_gate: '/models/v21/v21_east_main_gate.glb',
  v21_mid_west_gate: '/models/v21/v21_mid_west_gate.glb',
  v21_west_east_gate: '/models/v21/v21_west_east_gate.glb',
  v21_guomoruo_plaza: '/models/v21/v21_guomoruo_plaza.glb',
  v21_pavilions_lakes: '/models/v21/v21_pavilions_lakes.glb',
  v21_west_library_plaza: '/models/v21/v21_west_library_plaza.glb',
  v21_mid_sports_complex: '/models/v21/v21_mid_sports_complex.glb',
  v21_shell_teach1: '/models/v21/v21_shell_teach1.glb',
  v21_shell_teach2: '/models/v21/v21_shell_teach2.glb',
  v21_shell_teach3: '/models/v21/v21_shell_teach3.glb',
  v21_shell_teach5: '/models/v21/v21_shell_teach5.glb',
  v21_shell_mid_dorm6: '/models/v21/v21_shell_mid_dorm6.glb',
  v21_shell_mid_art: '/models/v21/v21_shell_mid_art.glb',
  v21_shell_mid_gym: '/models/v21/v21_shell_mid_gym.glb',
  v21_shell_east_cafe1958: '/models/v21/v21_shell_east_cafe1958.glb',
  v21_west_buildings: '/models/v21/v21_west_buildings.glb',
  v21_mid_buildings: '/models/v21/v21_mid_buildings.glb',
  v21_east_buildings: '/models/v21/v21_east_buildings.glb',
  v21_gate_signs: '/models/v21/v21_gate_signs.glb',
};

export interface LoadedCampusAssets {
  campusMap: CampusMapData;
  osmRoads: OsmRoadsData;
  floorplans: FloorPlanCollection;
  teach3Plans: Teach3PlansData;
  blueRoads: BlueRoadsData;
  eastAxes: Array<[number, Array<[number, number]>]>;
  westGrade: WestGradeData;
  facadeRefs: FacadeRefMap;
  v21Manifest?: V21ManifestData | null;
  models: HighPolyModelMap;
}

async function fetchJson<T>(url: string): Promise<T> {
  const resolved = assetUrl(url);
  const res = await fetch(resolved);
  if (!res.ok) {
    throw new Error(`Failed to load ${resolved}: ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

export async function loadCampusAssets(
  materials: ToonMaterials,
  onProgress?: (pct: number, label: string) => void,
): Promise<LoadedCampusAssets> {
  onProgress?.(10, '加载校园地图...');
  const modelLoader = new ModelLoader(materials);
  const resolvedModels: Record<string, string> = {};
  for (const [k, u] of Object.entries(HIGH_POLY_MODEL_URLS)) {
    if (k === 'v21_shell_teach3' || k === 'v21_shell_teach5') continue;
    resolvedModels[k] = assetUrl(u);
  }
  const [campusMap, osmRoads, floorplans, teach3Plans, blueRoads, eastAxes, westGrade, facadeRefs, v21Manifest, models] =
    await Promise.all([
      fetchJson<CampusMapData>('/data/campus_map.json'),
      fetchJson<OsmRoadsData>('/data/osm_roads.json'),
      fetchJson<FloorPlanCollection>('/data/floorplans.json'),
      fetchJson<Teach3PlansData>('/data/teach3_plans.json'),
      fetchJson<BlueRoadsData>('/data/blue_roads.json'),
      fetchJson<Array<[number, Array<[number, number]>]>>('/data/east_axes.json'),
      fetchJson<WestGradeData>('/data/west_grade.json'),
      fetchJson<FacadeRefMap>('/data/facade_refs.json'),
      fetchJson<V21ManifestData>('/data/v21_manifest.json').catch(() => null),
      modelLoader.loadBatch(resolvedModels),
    ]);
  onProgress?.(58, '初始化场景...');
  return {
    campusMap,
    osmRoads,
    floorplans,
    teach3Plans,
    blueRoads,
    eastAxes,
    westGrade,
    facadeRefs,
    v21Manifest,
    models,
  };
}
