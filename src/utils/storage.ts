import {
  APP_VERSION,
  DEFAULT_CONFIG,
  normalizeConfig,
  type HistoryEntry,
  type PresetRoadFilter,
  type PresetWeatherFilter,
  type RoadDisplayConfig,
} from '../types/config';

const STORAGE_CONFIG_KEY = 'road-display-3d:current-config';
const STORAGE_HISTORY_KEY = 'road-display-3d:history';
const STORAGE_PRESET_META_KEY = 'road-display-3d:preset-meta';
export const MAX_HISTORY_ENTRIES = 5;

const ALLOWED_WEATHER_FILTERS: readonly PresetWeatherFilter[] = [
  'all',
  'sunny',
  'cloudy',
  'rain',
  'snow',
];

const ALLOWED_ROAD_FILTERS: readonly PresetRoadFilter[] = [
  'all',
  'city',
  'bypass',
  'mountain-highway',
  'residential',
];

export interface PresetMetaState {
  presetId: string;
  previousPresetId: string;
  isDirty: boolean;
  weatherFilter: PresetWeatherFilter;
  roadFilter: PresetRoadFilter;
}

export const DEFAULT_PRESET_META: PresetMetaState = {
  presetId: '',
  previousPresetId: '',
  isDirty: false,
  weatherFilter: 'all',
  roadFilter: 'all',
};

function asWeatherFilter(v: unknown): PresetWeatherFilter {
  return typeof v === 'string' && (ALLOWED_WEATHER_FILTERS as readonly string[]).includes(v)
    ? (v as PresetWeatherFilter)
    : 'all';
}

function asRoadFilter(v: unknown): PresetRoadFilter {
  return typeof v === 'string' && (ALLOWED_ROAD_FILTERS as readonly string[]).includes(v)
    ? (v as PresetRoadFilter)
    : 'all';
}

export function loadSavedConfig(): RoadDisplayConfig {
  try {
    const raw = localStorage.getItem(STORAGE_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw);
    return normalizeConfig(parsed?.config ?? parsed);
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveCurrentConfig(config: RoadDisplayConfig): void {
  try {
    localStorage.setItem(
      STORAGE_CONFIG_KEY,
      JSON.stringify({ version: APP_VERSION, savedAt: new Date().toISOString(), config }),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function loadPresetMeta(): PresetMetaState {
  try {
    const raw = localStorage.getItem(STORAGE_PRESET_META_KEY);
    if (!raw) return { ...DEFAULT_PRESET_META };
    const parsed = JSON.parse(raw);
    return {
      presetId: typeof parsed?.presetId === 'string' ? parsed.presetId : '',
      previousPresetId: typeof parsed?.previousPresetId === 'string' ? parsed.previousPresetId : '',
      isDirty: typeof parsed?.isDirty === 'boolean' ? parsed.isDirty : false,
      weatherFilter: asWeatherFilter(parsed?.weatherFilter),
      roadFilter: asRoadFilter(parsed?.roadFilter),
    };
  } catch {
    return { ...DEFAULT_PRESET_META };
  }
}

export function savePresetMeta(meta: PresetMetaState): void {
  try {
    localStorage.setItem(
      STORAGE_PRESET_META_KEY,
      JSON.stringify({ version: APP_VERSION, ...meta }),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function loadHistory(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_HISTORY_ENTRIES).map((item, idx) => ({
      id: typeof item?.id === 'string' ? item.id : `hist-${Date.now()}-${idx}`,
      label: typeof item?.label === 'string' && item.label.trim() ? item.label : `保存 ${idx + 1}`,
      savedAt: typeof item?.savedAt === 'string' ? item.savedAt : new Date().toISOString(),
      config: normalizeConfig(item?.config),
      presetId: typeof item?.presetId === 'string' ? item.presetId : undefined,
      presetWeatherFilter:
        item?.presetWeatherFilter !== undefined
          ? asWeatherFilter(item.presetWeatherFilter)
          : undefined,
      presetRoadFilter:
        item?.presetRoadFilter !== undefined ? asRoadFilter(item.presetRoadFilter) : undefined,
    }));
  } catch {
    return [];
  }
}

export function persistHistory(entries: HistoryEntry[]): HistoryEntry[] {
  const trimmed = entries.slice(0, MAX_HISTORY_ENTRIES);
  try {
    localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore quota errors
  }
  return trimmed;
}

export interface HistoryMetaOptions {
  presetId?: string;
  presetWeatherFilter?: PresetWeatherFilter;
  presetRoadFilter?: PresetRoadFilter;
}

export function pushHistoryEntry(
  current: HistoryEntry[],
  config: RoadDisplayConfig,
  label?: string,
  meta?: HistoryMetaOptions,
): HistoryEntry[] {
  const now = new Date();
  const timeLabel = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
  const entry: HistoryEntry = {
    id: `hist-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    label: label && label.trim() ? label.trim() : `スナップショット ${timeLabel}`,
    savedAt: now.toISOString(),
    config: normalizeConfig(config),
    presetId: meta?.presetId || undefined,
    presetWeatherFilter: meta?.presetWeatherFilter,
    presetRoadFilter: meta?.presetRoadFilter,
  };
  return persistHistory([entry, ...current]);
}

export function exportConfigJson(
  config: RoadDisplayConfig,
  label = 'Road Display 3D Export',
  meta?: HistoryMetaOptions,
): string {
  return JSON.stringify(
    {
      app: 'Road Display 3D',
      version: APP_VERSION,
      label,
      exportedAt: new Date().toISOString(),
      presetId: meta?.presetId ?? '',
      presetWeatherFilter: meta?.presetWeatherFilter ?? 'all',
      presetRoadFilter: meta?.presetRoadFilter ?? 'all',
      config,
    },
    null,
    2,
  );
}

export function importConfigJson(jsonText: string): {
  config: RoadDisplayConfig;
  filledMissingCount: number;
  label?: string;
  presetId?: string;
  presetWeatherFilter?: PresetWeatherFilter;
  presetRoadFilter?: PresetRoadFilter;
} {
  const parsed = JSON.parse(jsonText);
  const rawObj = (
    parsed?.config && typeof parsed.config === 'object' ? parsed.config : parsed
  ) as Record<string, unknown>;
  if (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj)) {
    throw new Error('有効な設定JSONオブジェクトではありません。');
  }
  const defaultKeys = Object.keys(DEFAULT_CONFIG) as (keyof RoadDisplayConfig)[];
  let filledMissingCount = 0;
  for (const key of defaultKeys) {
    if (!(key in rawObj) || rawObj[key] === undefined || rawObj[key] === null) {
      filledMissingCount += 1;
    }
  }
  const config = normalizeConfig(rawObj);
  const label = typeof parsed?.label === 'string' ? parsed.label : undefined;
  const presetId = typeof parsed?.presetId === 'string' ? parsed.presetId : undefined;
  const presetWeatherFilter =
    parsed?.presetWeatherFilter !== undefined
      ? asWeatherFilter(parsed.presetWeatherFilter)
      : undefined;
  const presetRoadFilter =
    parsed?.presetRoadFilter !== undefined ? asRoadFilter(parsed.presetRoadFilter) : undefined;
  return { config, filledMissingCount, label, presetId, presetWeatherFilter, presetRoadFilter };
}

export function triggerJsonDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
