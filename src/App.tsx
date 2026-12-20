import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronUp,
  Filter,
  Maximize2,
  Minimize2,
  RotateCcw,
} from 'lucide-react';
import { ControlPanel } from './components/ControlPanel';
import { ErrorFallback } from './components/ErrorFallback';
import { GuideFrameOverlay } from './components/GuideFrameOverlay';
import { PresetBar } from './components/PresetBar';
import { ROAD_PRESETS } from './data/presets';
import { RoadDisplayEngine, type GuideCornerScreenPoints } from './engine/roadScene';
import {
  APP_VERSION,
  DEFAULT_CONFIG,
  type ControlTab,
  type CustomTextureStatusMap,
  type HistoryEntry,
  type PresetRoadFilter,
  type PresetWeatherFilter,
  type RoadDisplayConfig,
  type SimulationStatus,
} from './types/config';
import {
  DEFAULT_PRESET_META,
  exportConfigJson,
  importConfigJson,
  loadHistory,
  loadPresetMeta,
  loadSavedConfig,
  persistHistory,
  pushHistoryEntry,
  saveCurrentConfig,
  savePresetMeta,
  triggerJsonDownload,
  type PresetMetaState,
} from './utils/storage';

const INITIAL_STATUS: SimulationStatus = {
  phase: 'green',
  pedSignal: 'stop',
  crossingPedestrians: 0,
  waitingPedestrians: 0,
  exitingPedestrians: 0,
  effectiveSpeedKmh: 0,
  stoppedBySafetyInterlock: false,
  stoppedByRedLight: false,
  distanceToStopLine: 0.7,
};

const INITIAL_TEX_STATUS: CustomTextureStatusMap = {
  asphaltAlbedo: 'idle',
  asphaltNormal: 'idle',
  asphaltRoughness: 'idle',
  sidewalkAlbedo: 'idle',
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RoadDisplayEngine | null>(null);
  const idleTimerRef = useRef<number | null>(null);

  const lastHideAtRef = useRef(0);
  const pointerDownRef = useRef<{
    id: number;
    x: number;
    y: number;
    time: number;
    pointerType: string;
  } | null>(null);
  const lastTouchTapRef = useRef<{ time: number; x: number; y: number } | null>(null);

  const [config, setConfig] = useState<RoadDisplayConfig>(() => loadSavedConfig());
  const [presetMeta, setPresetMeta] = useState<PresetMetaState>(() => loadPresetMeta());
  const [presetFilterOpen, setPresetFilterOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<ControlTab>('driving');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const panelsVisible = config.panelsVisible;
  const [toast, setToast] = useState<string | null>(null);
  const [status, setStatus] = useState<SimulationStatus>(INITIAL_STATUS);
  const [texStatuses, setTexStatuses] = useState<CustomTextureStatusMap>(INITIAL_TEX_STATUS);
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());
  const [guideCorners, setGuideCorners] = useState<GuideCornerScreenPoints | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);

  const {
    presetId: selectedPresetId,
    previousPresetId,
    isDirty: isPresetDirty,
    weatherFilter,
    roadFilter,
  } = presetMeta;

  const filteredPresets = useMemo(
    () =>
      ROAD_PRESETS.filter((p) => {
        if (weatherFilter !== 'all' && p.weatherTag !== weatherFilter) return false;
        if (roadFilter !== 'all' && p.roadCategory !== roadFilter) return false;
        return true;
      }),
    [roadFilter, weatherFilter],
  );

  const selectedPreset = useMemo(
    () => ROAD_PRESETS.find((p) => p.id === selectedPresetId),
    [selectedPresetId],
  );

  const selectedOutsideFilter = Boolean(
    selectedPreset && !filteredPresets.some((p) => p.id === selectedPreset.id),
  );

  const activeFilterCount =
    (weatherFilter !== 'all' ? 1 : 0) + (roadFilter !== 'all' ? 1 : 0);

  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const hidePanels = useCallback(() => {
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    lastHideAtRef.current = performance.now();
    setConfig((prev) =>
      prev.panelsVisible || prev.topBarVisible
        ? { ...prev, panelsVisible: false, topBarVisible: false }
        : prev,
    );
  }, []);

  const resetIdleTimer = useCallback(
    (hideSec?: number) => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      const sec = Math.min(120, Math.max(5, hideSec ?? config.idleHideSec));
      idleTimerRef.current = window.setTimeout(() => {
        hidePanels();
      }, sec * 1000);
    },
    [config.idleHideSec, hidePanels],
  );

  const wakeHud = useCallback(() => {
    setConfig((prev) =>
      !prev.panelsVisible || !prev.topBarVisible
        ? { ...prev, panelsVisible: true, topBarVisible: true }
        : prev,
    );
    resetIdleTimer();
  }, [resetIdleTimer]);

  // Mount Three.js engine once inside dedicated isolated container ref
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    let engine: RoadDisplayEngine | null = null;
    try {
      engine = new RoadDisplayEngine(container, config, {
        onStatus: setStatus,
        onTextureStatus: setTexStatuses,
        onGuideFrame: setGuideCorners,
        onCameraGesture: (patch) => {
          setConfig((prev) => ({ ...prev, ...patch }));
        },
      });
      engineRef.current = engine;
      setEngineError(null);
    } catch (err) {
      console.error('RoadDisplayEngine init failed:', err);
      container.innerHTML = '';
      setEngineError(err instanceof Error ? err.message : String(err));
    }

    return () => {
      try {
        engine?.dispose();
      } catch (err) {
        console.error('RoadDisplayEngine dispose failed:', err);
      }
      engineRef.current = null;
    };
    // Intentionally initialize WebGL once to prevent tearing down canvas on UI updates
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Push config changes to Three.js engine & persist locally
  useEffect(() => {
    try {
      engineRef.current?.applyConfig(config);
    } catch (err) {
      console.error('RoadDisplayEngine applyConfig failed:', err);
      setEngineError(err instanceof Error ? err.message : String(err));
    }
    saveCurrentConfig(config);
  }, [config]);

  // Persist preset selection & filter state locally
  useEffect(() => {
    savePresetMeta(presetMeta);
  }, [presetMeta]);

  // Maintain auto-hide idle timer
  useEffect(() => {
    resetIdleTimer(config.idleHideSec);
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, [config.idleHideSec, resetIdleTimer]);

  // Sync fullscreen change listener
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleUpdate = useCallback(
    (patch: Partial<RoadDisplayConfig>) => {
      const normalized =
        'panelsVisible' in patch || 'topBarVisible' in patch
          ? {
              ...patch,
              panelsVisible: patch.panelsVisible ?? patch.topBarVisible ?? true,
              topBarVisible: patch.panelsVisible ?? patch.topBarVisible ?? true,
            }
          : patch;
      if (normalized.panelsVisible === false) {
        lastHideAtRef.current = performance.now();
      }
      setConfig((prev) => ({ ...prev, ...normalized }));
      if (!('panelsVisible' in patch) && !('topBarVisible' in patch)) {
        setPresetMeta((prev) => (prev.isDirty ? prev : { ...prev, isDirty: true }));
      }
      if (normalized.panelsVisible === false) {
        if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      } else {
        resetIdleTimer();
      }
    },
    [resetIdleTimer],
  );

  const handlePresetSelect = useCallback(
    (presetId: string) => {
      if (!presetId) return;
      const preset = ROAD_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      setPresetMeta((prev) => ({
        ...prev,
        previousPresetId:
          prev.presetId && prev.presetId !== preset.id ? prev.presetId : prev.previousPresetId,
        presetId: preset.id,
        isDirty: false,
      }));
      setConfig({ ...preset.config });
      setHistory((prev) =>
        pushHistoryEntry(prev, preset.config, `プリセット: ${preset.name}`, {
          presetId: preset.id,
          presetWeatherFilter: weatherFilter,
          presetRoadFilter: roadFilter,
        }),
      );
      showToast(`プリセット適用: ${preset.name}`);
      resetIdleTimer();
    },
    [resetIdleTimer, roadFilter, showToast, weatherFilter],
  );

  const handleRevertPreset = useCallback(() => {
    if (isPresetDirty && selectedPresetId) {
      const target = ROAD_PRESETS.find((p) => p.id === selectedPresetId);
      if (target) {
        setConfig({ ...target.config });
        setPresetMeta((prev) => ({ ...prev, isDirty: false }));
        showToast(`プリセットへ戻しました: ${target.name}`);
        resetIdleTimer();
        return;
      }
    }
    if (previousPresetId) {
      const prevPreset = ROAD_PRESETS.find((p) => p.id === previousPresetId);
      if (prevPreset) {
        const oldCurrent = selectedPresetId;
        setConfig({ ...prevPreset.config });
        setPresetMeta((prev) => ({
          ...prev,
          presetId: prevPreset.id,
          previousPresetId: oldCurrent && oldCurrent !== prevPreset.id ? oldCurrent : '',
          isDirty: false,
        }));
        showToast(`直前プリセットへ戻しました: ${prevPreset.name}`);
        resetIdleTimer();
      }
    }
  }, [isPresetDirty, previousPresetId, resetIdleTimer, selectedPresetId, showToast]);

  const handleWeatherFilterChange = useCallback(
    (next: PresetWeatherFilter) => {
      setPresetMeta((prev) => ({ ...prev, weatherFilter: next }));
      resetIdleTimer();
    },
    [resetIdleTimer],
  );

  const handleRoadFilterChange = useCallback(
    (next: PresetRoadFilter) => {
      setPresetMeta((prev) => ({ ...prev, roadFilter: next }));
      resetIdleTimer();
    },
    [resetIdleTimer],
  );

  const handleClearFilters = useCallback(() => {
    setPresetMeta((prev) => ({ ...prev, weatherFilter: 'all', roadFilter: 'all' }));
    resetIdleTimer();
  }, [resetIdleTimer]);

  const handleToggleFullscreen = useCallback(async () => {
    resetIdleTimer();
    const doc = document as Document & {
      webkitFullscreenEnabled?: boolean;
    };
    const rootEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    if (!document.fullscreenEnabled && !doc.webkitFullscreenEnabled) {
      showToast('この環境は全画面APIに未対応です。Safariの「ホーム画面に追加」をご利用ください。');
      return;
    }
    try {
      if (!document.fullscreenElement) {
        if (rootEl.requestFullscreen) {
          await rootEl.requestFullscreen();
        } else if (rootEl.webkitRequestFullscreen) {
          await rootEl.webkitRequestFullscreen();
        } else {
          throw new Error('unsupported');
        }
      } else if (document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      showToast('全画面表示がブラウザにより制限されました。iPadは「ホーム画面に追加」を推奨します。');
    }
  }, [resetIdleTimer, showToast]);

  const handleCornerDrag = useCallback(
    (clientX: number, clientY: number) => {
      const engine = engineRef.current;
      if (!engine) return;
      const worldPt = engine.screenToRoadLocal(clientX, clientY);
      if (!worldPt) return;
      const center = engine.getGuideCenterWorld();
      const mult = Math.max(0.4, config.guideScaleMult);
      const nextHalfL = Math.abs(worldPt.x - center.x);
      const nextHalfW = Math.abs(worldPt.z - center.z);
      const guideLength = Math.min(14, Math.max(1.5, Number(((nextHalfL * 2) / mult).toFixed(2))));
      const guideWidth = Math.min(5.5, Math.max(0.9, Number(((nextHalfW * 2) / mult).toFixed(2))));
      setConfig((prev) => ({ ...prev, guideLength, guideWidth }));
      setPresetMeta((prev) => (prev.isDirty ? prev : { ...prev, isDirty: true }));
      resetIdleTimer();
    },
    [config.guideScaleMult, resetIdleTimer],
  );

  const handleSaveHistory = useCallback(
    (label: string) => {
      setHistory((prev) =>
        pushHistoryEntry(prev, config, label, {
          presetId: selectedPresetId,
          presetWeatherFilter: weatherFilter,
          presetRoadFilter: roadFilter,
        }),
      );
      showToast('現在の設定を履歴に保存しました');
      resetIdleTimer();
    },
    [config, resetIdleTimer, roadFilter, selectedPresetId, showToast, weatherFilter],
  );

  const handleApplyHistory = useCallback(
    (entry: HistoryEntry) => {
      setConfig({ ...entry.config });
      const validPresetId =
        entry.presetId && ROAD_PRESETS.some((p) => p.id === entry.presetId) ? entry.presetId : '';
      setPresetMeta((prev) => ({
        presetId: validPresetId,
        previousPresetId:
          prev.presetId && prev.presetId !== validPresetId ? prev.presetId : prev.previousPresetId,
        isDirty: false,
        weatherFilter: entry.presetWeatherFilter ?? prev.weatherFilter,
        roadFilter: entry.presetRoadFilter ?? prev.roadFilter,
      }));
      showToast(`履歴から復元: ${entry.label}`);
      resetIdleTimer();
    },
    [resetIdleTimer, showToast],
  );

  const handleDeleteHistory = useCallback(
    (id: string) => {
      setHistory((prev) => persistHistory(prev.filter((h) => h.id !== id)));
      resetIdleTimer();
    },
    [resetIdleTimer],
  );

  const handleExportJson = useCallback(() => {
    const presetName = selectedPreset?.name ?? 'Custom';
    const json = exportConfigJson(config, presetName, {
      presetId: selectedPresetId,
      presetWeatherFilter: weatherFilter,
      presetRoadFilter: roadFilter,
    });
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    triggerJsonDownload(`road-display-3d-${APP_VERSION}-${stamp}.json`, json);
    showToast('設定JSONを書き出しました');
    resetIdleTimer();
  }, [config, resetIdleTimer, roadFilter, selectedPreset?.name, selectedPresetId, showToast, weatherFilter]);

  const handleImportJson = useCallback(
    (text: string) => {
      try {
        const result = importConfigJson(text);
        setConfig(result.config);
        const validPresetId =
          result.presetId && ROAD_PRESETS.some((p) => p.id === result.presetId)
            ? result.presetId
            : '';
        setPresetMeta((prev) => ({
          presetId: validPresetId,
          previousPresetId:
            prev.presetId && prev.presetId !== validPresetId
              ? prev.presetId
              : prev.previousPresetId,
          isDirty: false,
          weatherFilter: result.presetWeatherFilter ?? prev.weatherFilter,
          roadFilter: result.presetRoadFilter ?? prev.roadFilter,
        }));
        showToast(
          result.filledMissingCount > 0
            ? `JSON読込完了（欠損 ${result.filledMissingCount} 項目を既定値で補完）`
            : '設定JSONを読み込みました',
        );
      } catch {
        showToast('JSONファイルの形式が正しくありません');
      }
      resetIdleTimer();
    },
    [resetIdleTimer, showToast],
  );

  const handleResetDefaults = useCallback(() => {
    setConfig({ ...DEFAULT_CONFIG });
    setPresetMeta((prev) => ({
      ...DEFAULT_PRESET_META,
      weatherFilter: prev.weatherFilter,
      roadFilter: prev.roadFilter,
    }));
    // Intentionally preserve `history` in localStorage on reset!
    showToast('設定をデフォルトにリセットしました（履歴は保持）');
    resetIdleTimer();
  }, [resetIdleTimer, showToast]);

  const phaseText = status.phase === 'green' ? '青' : status.phase === 'yellow' ? '黄' : '赤';
  const pedText = status.pedSignal === 'walk' ? '渡れ' : status.pedSignal === 'blink' ? '点滅' : '止まれ';
  const canRevert =
    (isPresetDirty && Boolean(selectedPreset)) ||
    Boolean(previousPresetId && ROAD_PRESETS.some((p) => p.id === previousPresetId));

  if (engineError) {
    return <ErrorFallback message={engineError} />;
  }

  return (
    <div
      className="relative w-full h-full overflow-hidden bg-[#0e1217]"
      onPointerDown={(e) => {
        if (!panelsVisible) {
          pointerDownRef.current = {
            id: e.pointerId,
            x: e.clientX,
            y: e.clientY,
            time: performance.now(),
            pointerType: e.pointerType,
          };
          return;
        }
        pointerDownRef.current = null;
        resetIdleTimer();
      }}
      onPointerMove={(e) => {
        if (panelsVisible && e.pointerType === 'mouse') {
          resetIdleTimer();
        }
      }}
      onPointerUp={(e) => {
        if (panelsVisible) return;
        const down = pointerDownRef.current;
        pointerDownRef.current = null;
        if (!down || down.id !== e.pointerId) return;
        const now = performance.now();
        if (now - lastHideAtRef.current < 260) return;

        const moveDist = Math.hypot(e.clientX - down.x, e.clientY - down.y);
        const holdMs = now - down.time;
        const maxMove = e.pointerType === 'touch' ? 14 : 8;
        if (moveDist > maxMove || holdMs > 600) return;

        if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
          // Clean single click restores both panels simultaneously (drag excluded by moveDist check)
          wakeHud();
        } else if (e.pointerType === 'touch') {
          // Clean double-tap restores both panels simultaneously
          const prev = lastTouchTapRef.current;
          if (prev && now - prev.time < 360 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 38) {
            lastTouchTapRef.current = null;
            wakeHud();
          } else {
            lastTouchTapRef.current = { time: now, x: e.clientX, y: e.clientY };
          }
        }
      }}
      onPointerCancel={() => {
        pointerDownRef.current = null;
      }}
      onDoubleClick={(e) => {
        if (!panelsVisible && performance.now() - lastHideAtRef.current >= 260) {
          const down = pointerDownRef.current;
          if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) <= 10) {
            wakeHud();
          }
        }
      }}
    >
      {/* Dedicated isolated WebGL canvas container */}
      <div ref={mountRef} className="fixed inset-0 w-full h-full z-0" />

      {/* 3D-projected draggable vehicle guide overlay */}
      <GuideFrameOverlay
        corners={guideCorners}
        config={config}
        hudVisible={panelsVisible}
        onCornerDrag={handleCornerDrag}
        onInteract={wakeHud}
      />

      {/* Minimal Top Bar + Collapsible Preset Filter Strip (synchronized with bottom control panel) */}
      <div
        className={`fixed top-3 left-3 right-3 z-20 flex flex-col gap-1.5 pointer-events-none transition-all duration-300 ${
          panelsVisible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-4'
        }`}
      >
        <header
          className={`flex items-center justify-between gap-2.5 px-3.5 py-2 rounded-xl border border-white/12 bg-[#0f151d]/90 shadow-lg ${
            panelsVisible ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
            <div className="flex items-center gap-2.5 min-w-0 shrink-0">
              <span className="font-display text-[15px] font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0">
                Road Display 3D {APP_VERSION}
              </span>
            </div>

            <div className="flex items-center gap-2 min-w-0 flex-1 justify-center">
              <select
                aria-label="シーンプリセット"
                value={selectedPresetId}
                onChange={(e) => handlePresetSelect(e.target.value)}
                className="h-8 max-w-[280px] w-full px-2.5 rounded-md bg-slate-900 border border-white/15 text-[12px] text-slate-100 focus:outline-none focus:border-sky-400"
              >
                {filteredPresets.length === 0 ? (
                  <option value="">該当なし（0件）</option>
                ) : (
                  <option value="">
                    プリセットを選択（{filteredPresets.length}/{ROAD_PRESETS.length}種）
                  </option>
                )}
                {selectedOutsideFilter && selectedPreset && (
                  <option value={selectedPreset.id}>
                    {selectedPreset.name}（フィルタ外）
                  </option>
                )}
                {filteredPresets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>

              {isPresetDirty && (
                <span
                  title="現在のプリセットからパラメータが変更されています"
                  className="h-6 px-2 rounded-md border border-amber-400/45 bg-amber-500/18 text-[10px] font-semibold text-amber-200 flex items-center whitespace-nowrap shrink-0"
                >
                  <span className="hidden xl:inline">カスタム（未保存変更あり）</span>
                  <span className="xl:hidden">カスタム</span>
                </span>
              )}

              {canRevert && (
                <button
                  type="button"
                  onClick={handleRevertPreset}
                  title={isPresetDirty ? '変更前のプリセットへ戻す' : '直前のプリセットへ戻す'}
                  className="h-8 px-2 rounded-md border border-white/15 bg-slate-900/85 hover:bg-slate-800 text-[11px] text-slate-200 flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span className="hidden md:inline">
                    {isPresetDirty ? '元に戻す' : '直前へ戻す'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setPresetFilterOpen((v) => !v);
                  resetIdleTimer();
                }}
                aria-expanded={presetFilterOpen}
                aria-label="プリセット絞り込み"
                className={`h-8 px-2.5 rounded-md border text-[11px] font-medium flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                  presetFilterOpen || activeFilterCount > 0
                    ? 'border-sky-400/55 bg-sky-500/18 text-sky-100 hover:bg-sky-500/25'
                    : 'border-white/15 bg-slate-900/80 text-slate-200 hover:bg-slate-800'
                }`}
              >
                <Filter className="w-3 h-3" />
                <span className="hidden sm:inline">絞り込み</span>
                {activeFilterCount > 0 && (
                  <span className="font-mono-num text-[10px] px-1 rounded bg-sky-400/25 text-sky-100">
                    {activeFilterCount}
                  </span>
                )}
              </button>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <span className="hidden lg:inline text-[11px] font-mono-num text-slate-300 whitespace-nowrap mr-0.5">
                信号 {phaseText} · 歩行者 {pedText} · {status.effectiveSpeedKmh}km/h
              </span>
              <button
                type="button"
                onClick={() => void handleToggleFullscreen()}
                aria-label={isFullscreen ? '全画面解除' : '全画面表示'}
                className="h-8 px-2.5 rounded-md border border-white/15 bg-slate-900/80 hover:bg-slate-800 text-[12px] text-slate-100 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">{isFullscreen ? '解除' : '全画面'}</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  pointerDownRef.current = null;
                  lastTouchTapRef.current = null;
                  hidePanels();
                }}
                aria-label="上下パネルを隠す"
                title="上下パネルを隠す（クリック・ダブルタップで再表示）"
                className="h-8 px-2.5 rounded-md border border-white/15 bg-slate-900/80 hover:bg-slate-800 text-[12px] text-slate-200 flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <ChevronUp className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">隠す</span>
              </button>
            </div>
          </header>

          <div className={panelsVisible ? 'pointer-events-auto' : 'pointer-events-none'}>
            <PresetBar
              presets={ROAD_PRESETS}
              filteredPresets={filteredPresets}
              selectedPresetId={selectedPresetId}
              previousPresetId={previousPresetId}
              isDirty={isPresetDirty}
              weatherFilter={weatherFilter}
              roadFilter={roadFilter}
              currentConfig={config}
              status={status}
              expanded={presetFilterOpen}
              onWeatherFilterChange={handleWeatherFilterChange}
              onRoadFilterChange={handleRoadFilterChange}
              onClearFilters={handleClearFilters}
              onPresetSelect={handlePresetSelect}
              onRevert={handleRevertPreset}
              onQuickUpdate={handleUpdate}
            />
          </div>

          {toast && (
            <div className="self-center mt-1 px-4 py-2 rounded-lg border border-white/15 bg-[#0f151d]/95 text-[12px] text-slate-100 shadow-xl pointer-events-none whitespace-nowrap">
              {toast}
            </div>
          )}
        </div>

      {/* Toast fallback when panels are hidden */}
      {toast && !panelsVisible && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-lg border border-white/15 bg-[#0f151d]/95 text-[12px] text-slate-100 shadow-xl pointer-events-none whitespace-nowrap">
          {toast}
        </div>
      )}

      {/* Synchronized Bottom 6-Tab Control Panel (no restore button or hint text when hidden) */}
      <div
        className={`fixed bottom-3 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center transition-all duration-300 ${
          panelsVisible ? 'opacity-100 translate-y-0 pointer-events-auto' : 'opacity-0 translate-y-6 pointer-events-none'
        }`}
      >
        <ControlPanel
          config={config}
          activeTab={activeTab}
          onTabChange={(t) => {
            setActiveTab(t);
            resetIdleTimer();
          }}
          onUpdate={handleUpdate}
          onResetCamera={() => {
            engineRef.current?.resetCamera();
            setConfig((prev) => ({
              ...prev,
              pitchDeg: 90,
              zoom: 1.0,
              panX: 0,
              panZ: 0,
              headingDeg: 0,
            }));
            resetIdleTimer();
          }}
          onResetDefaults={handleResetDefaults}
          status={status}
          textureStatuses={texStatuses}
          history={history}
          onSaveHistory={handleSaveHistory}
          onApplyHistory={handleApplyHistory}
          onDeleteHistory={handleDeleteHistory}
          onExportJson={handleExportJson}
          onImportJson={handleImportJson}
        />
      </div>
    </div>
  );
}
