import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, X } from 'lucide-react';
import {
  PRESET_ROAD_FILTERS,
  PRESET_WEATHER_FILTERS,
  formatPresetSummary,
  type RoadPreset,
} from '../data/presets';
import type {
  PresetRoadFilter,
  PresetWeatherFilter,
  RoadDisplayConfig,
  SignalControlMode,
  SimulationStatus,
} from '../types/config';

const SPEED_CHIPS = [0, 20, 40, 60, 80] as const;

const SIGNAL_MODES: Array<{ value: SignalControlMode; label: string; activeCls: string }> = [
  { value: 'auto', label: '自動', activeCls: 'bg-sky-500/25 border-sky-400/75 text-sky-100' },
  { value: 'green', label: '青', activeCls: 'bg-emerald-500/25 border-emerald-400/75 text-emerald-100' },
  { value: 'yellow', label: '黄', activeCls: 'bg-amber-500/25 border-amber-400/75 text-amber-100' },
  { value: 'red', label: '赤', activeCls: 'bg-rose-500/25 border-rose-400/75 text-rose-100' },
];

interface PresetBarProps {
  presets: RoadPreset[];
  filteredPresets: RoadPreset[];
  selectedPresetId: string;
  previousPresetId: string;
  isDirty: boolean;
  weatherFilter: PresetWeatherFilter;
  roadFilter: PresetRoadFilter;
  currentConfig: RoadDisplayConfig;
  status: SimulationStatus;
  expanded: boolean;
  onWeatherFilterChange: (filter: PresetWeatherFilter) => void;
  onRoadFilterChange: (filter: PresetRoadFilter) => void;
  onClearFilters: () => void;
  onPresetSelect: (presetId: string) => void;
  onRevert: () => void;
  onQuickUpdate: (patch: Partial<RoadDisplayConfig>) => void;
}

export function PresetBar({
  presets,
  filteredPresets,
  selectedPresetId,
  previousPresetId,
  isDirty,
  weatherFilter,
  roadFilter,
  currentConfig,
  status,
  expanded,
  onWeatherFilterChange,
  onRoadFilterChange,
  onClearFilters,
  onPresetSelect,
  onRevert,
  onQuickUpdate,
}: PresetBarProps) {
  const hasFilter = weatherFilter !== 'all' || roadFilter !== 'all';
  const activePreset = presets.find((p) => p.id === selectedPresetId);
  const revertTarget =
    isDirty && activePreset
      ? activePreset
      : presets.find((p) => p.id === previousPresetId);

  const summaryText = formatPresetSummary(
    activePreset && !isDirty ? activePreset.config : currentConfig,
  );

  const stepPreset = (delta: number) => {
    if (filteredPresets.length === 0) return;
    const idx = filteredPresets.findIndex((p) => p.id === selectedPresetId);
    const nextIdx =
      idx === -1
        ? delta > 0
          ? 0
          : filteredPresets.length - 1
        : (idx + delta + filteredPresets.length) % filteredPresets.length;
    onPresetSelect(filteredPresets[nextIdx].id);
  };

  const quickSpeedRow = (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3.5 py-1.5 rounded-xl border border-white/12 bg-[#0f151d]/88 shadow-lg">
      {/* Scroll ON/OFF + Speed Slider + Numeric Input + Preset Chips */}
      <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
        <button
          type="button"
          onClick={() => onQuickUpdate({ scrollActive: !currentConfig.scrollActive })}
          aria-pressed={currentConfig.scrollActive}
          className={`h-7 px-2.5 rounded-md border text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
            currentConfig.scrollActive
              ? 'bg-emerald-500/22 border-emerald-400/70 text-emerald-100 hover:bg-emerald-500/30'
              : 'bg-slate-900/80 border-white/15 text-slate-200 hover:bg-slate-800'
          }`}
        >
          {currentConfig.scrollActive ? (
            <>
              <Pause className="w-3 h-3" />
              走行中
            </>
          ) : (
            <>
              <Play className="w-3 h-3" />
              停止中
            </>
          )}
        </button>

        <div className="flex items-center gap-2 min-w-[200px] flex-1 max-w-[330px]">
          <label htmlFor="quick-speed-slider" className="text-[10px] font-medium text-slate-400 whitespace-nowrap">
            巡航
          </label>
          <input
            id="quick-speed-slider"
            type="range"
            min={0}
            max={120}
            step={1}
            value={Math.min(120, Math.max(0, currentConfig.speedKmh))}
            onChange={(e) => onQuickUpdate({ speedKmh: Number(e.target.value) })}
            className="flex-1 h-1.5 rounded-full bg-slate-700 accent-sky-400 cursor-pointer"
          />
          <div className="flex items-center gap-0.5 shrink-0">
            <input
              aria-label="巡航速度数値入力"
              type="number"
              min={0}
              max={160}
              step={1}
              value={Math.round(currentConfig.speedKmh)}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) {
                  onQuickUpdate({ speedKmh: Math.min(160, Math.max(0, Math.round(v))) });
                }
              }}
              className="w-12 h-6 px-1.5 text-right rounded border border-white/15 bg-slate-900 text-[11px] font-mono-num text-slate-100 focus:outline-none focus:border-sky-400"
            />
            <span className="text-[10px] text-slate-400">km/h</span>
          </div>
        </div>

        <div className="hidden md:flex items-center gap-1 shrink-0" role="group" aria-label="速度プリセット">
          {SPEED_CHIPS.map((sp) => {
            const active = Math.round(currentConfig.speedKmh) === sp;
            return (
              <button
                key={sp}
                type="button"
                onClick={() =>
                  onQuickUpdate({
                    speedKmh: sp,
                    scrollActive: sp > 0 ? true : currentConfig.scrollActive,
                  })
                }
                className={`h-6 px-1.5 rounded border text-[10px] font-mono-num whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-sky-500/25 border-sky-400/75 text-sky-100'
                    : 'bg-slate-900/70 border-white/10 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {sp}
              </button>
            );
          })}
        </div>

        <span className="hidden xl:inline text-[10px] font-mono-num text-slate-300 whitespace-nowrap pl-1">
          実測 {status.effectiveSpeedKmh}km/h
        </span>
      </div>

      {/* Signal mode selector */}
      <div className="flex items-center gap-1 shrink-0" role="group" aria-label="信号モード">
        <span className="text-[10px] font-medium text-slate-400 mr-0.5 whitespace-nowrap">
          信号
        </span>
        {SIGNAL_MODES.map((m) => {
          const active = currentConfig.signalMode === m.value;
          return (
            <button
              key={m.value}
              type="button"
              onClick={() => onQuickUpdate({ signalMode: m.value })}
              aria-pressed={active}
              className={`h-6 px-2 rounded border text-[11px] font-medium whitespace-nowrap transition-colors ${
                active
                  ? m.activeCls
                  : 'bg-slate-900/75 border-white/10 text-slate-300 hover:bg-slate-800'
              }`}
            >
              {m.label}
            </button>
          );
        })}
      </div>
    </div>
  );

  if (!expanded) {
    return (
      <div className="flex flex-col gap-1.5">
        {quickSpeedRow}
        <div className="flex items-center justify-between gap-2 px-3.5 py-1 rounded-lg border border-white/10 bg-[#0f151d]/84 text-[11px] text-slate-300 shadow">
          <div className="flex items-center gap-2 min-w-0">
            <span className="truncate font-medium text-slate-100">
              {activePreset ? activePreset.name : 'カスタム設定'}
            </span>
            <span className="hidden sm:inline text-slate-500">|</span>
            <span className="hidden sm:inline truncate text-slate-300 font-mono-num">
              {summaryText}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => stepPreset(-1)}
              disabled={filteredPresets.length === 0}
              aria-label="前のプリセット"
              className="h-5 w-5 flex items-center justify-center rounded border border-white/12 bg-slate-900/80 hover:bg-slate-800 disabled:opacity-35 text-slate-200"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="text-[10px] font-mono-num text-slate-400 px-1">
              {filteredPresets.length}/{presets.length}
            </span>
            <button
              type="button"
              onClick={() => stepPreset(1)}
              disabled={filteredPresets.length === 0}
              aria-label="次のプリセット"
              className="h-5 w-5 flex items-center justify-center rounded border border-white/12 bg-slate-900/80 hover:bg-slate-800 disabled:opacity-35 text-slate-200"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      {quickSpeedRow}

      <div className="flex flex-col gap-1.5 px-3.5 py-2 rounded-xl border border-white/12 bg-[#0f151d]/88 shadow-lg">
        {/* Row 1: Filter chips */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
            <div className="flex items-center gap-1 flex-wrap" role="group" aria-label="天候フィルタ">
              <span className="text-[10px] font-medium text-slate-400 mr-0.5 whitespace-nowrap">
                天候
              </span>
              {PRESET_WEATHER_FILTERS.map((chip) => {
                const active = weatherFilter === chip.value;
                return (
                  <button
                    key={chip.value}
                    type="button"
                    onClick={() => onWeatherFilterChange(chip.value)}
                    aria-pressed={active}
                    className={`h-6 px-2 rounded-md border text-[11px] font-medium whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-sky-500/25 border-sky-400/75 text-sky-100'
                        : 'bg-slate-900/75 border-white/10 text-slate-300 hover:bg-slate-800 hover:text-slate-100'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            <span className="hidden lg:block w-px h-4 bg-white/15" aria-hidden="true" />

            <div className="flex items-center gap-1 flex-wrap" role="group" aria-label="道路種別フィルタ">
              <span className="text-[10px] font-medium text-slate-400 mr-0.5 whitespace-nowrap">
                道路
              </span>
              {PRESET_ROAD_FILTERS.map((chip) => {
                const active = roadFilter === chip.value;
                return (
                  <button
                    key={chip.value}
                    type="button"
                    onClick={() => onRoadFilterChange(chip.value)}
                    aria-pressed={active}
                    className={`h-6 px-2 rounded-md border text-[11px] font-medium whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-emerald-500/22 border-emerald-400/70 text-emerald-100'
                        : 'bg-slate-900/75 border-white/10 text-slate-300 hover:bg-slate-800 hover:text-slate-100'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            <span className="text-[11px] font-mono-num text-slate-300 whitespace-nowrap">
              {filteredPresets.length}/{presets.length}件
            </span>
            {hasFilter && (
              <button
                type="button"
                onClick={onClearFilters}
                className="h-6 px-1.5 rounded-md border border-white/12 bg-slate-900/80 hover:bg-slate-800 text-[10px] text-slate-300 flex items-center gap-0.5 whitespace-nowrap"
              >
                <X className="w-3 h-3" />
                解除
              </button>
            )}
            <div className="flex items-center gap-0.5 pl-1 border-l border-white/12">
              <button
                type="button"
                onClick={() => stepPreset(-1)}
                disabled={filteredPresets.length === 0}
                aria-label="前のプリセット"
                className="h-6 w-6 flex items-center justify-center rounded-md border border-white/12 bg-slate-900/80 hover:bg-slate-800 disabled:opacity-35 text-slate-200"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => stepPreset(1)}
                disabled={filteredPresets.length === 0}
                aria-label="次のプリセット"
                className="h-6 w-6 flex items-center justify-center rounded-md border border-white/12 bg-slate-900/80 hover:bg-slate-800 disabled:opacity-35 text-slate-200"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Row 2: Single-line summary of selected preset + optional revert */}
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/8 text-[11px] min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-slate-100 font-medium whitespace-nowrap truncate max-w-[240px]">
              {activePreset ? activePreset.name : 'カスタム設定'}
            </span>
            <span className="text-slate-500 shrink-0">·</span>
            <span className="text-slate-300 font-mono-num truncate">
              {summaryText}
            </span>
            {activePreset && !isDirty && (
              <span className="hidden xl:inline text-slate-400 truncate">
                — {activePreset.description}
              </span>
            )}
          </div>

          {revertTarget && (
            <button
              type="button"
              onClick={onRevert}
              title={`「${revertTarget.name}」へ戻す`}
              className="h-5 px-2 rounded border border-amber-400/35 bg-amber-500/12 hover:bg-amber-500/22 text-[10px] font-medium text-amber-200 flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              {isDirty && activePreset
                ? 'プリセットへ戻す'
                : `直前: ${revertTarget.name.slice(0, 10)}${revertTarget.name.length > 10 ? '…' : ''}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
