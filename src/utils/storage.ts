import {
  APP_VERSION,
  DEFAULT_CONFIG,
  normalizeConfig,
  type HistoryEntry,
  type RoadDisplayConfig,
} from '../types/config';

const STORAGE_CONFIG_KEY = 'road-display-3d:current-config';
const STORAGE_HISTORY_KEY = 'road-display-3d:history';
export const MAX_HISTORY_ENTRIES = 5;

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

export function pushHistoryEntry(
  current: HistoryEntry[],
  config: RoadDisplayConfig,
  label?: string,
): HistoryEntry[] {
  const now = new Date();
  const timeLabel = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
  const entry: HistoryEntry = {
    id: `hist-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    label: label && label.trim() ? label.trim() : `スナップショット ${timeLabel}`,
    savedAt: now.toISOString(),
    config: normalizeConfig(config),
  };
  return persistHistory([entry, ...current]);
}

export function exportConfigJson(config: RoadDisplayConfig, label = 'Road Display 3D Export'): string {
  return JSON.stringify(
    {
      app: 'Road Display 3D',
      version: APP_VERSION,
      label,
      exportedAt: new Date().toISOString(),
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
} {
  const parsed = JSON.parse(jsonText);
  const rawObj = (parsed?.config && typeof parsed.config === 'object' ? parsed.config : parsed) as Record<string, unknown>;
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
  return { config, filledMissingCount, label };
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
