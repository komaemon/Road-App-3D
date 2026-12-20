import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Maximize2, Minimize2 } from 'lucide-react';
import { ControlPanel } from './components/ControlPanel';
import { GuideFrameOverlay } from './components/GuideFrameOverlay';
import { ROAD_PRESETS } from './data/presets';
import { RoadDisplayEngine, type GuideCornerScreenPoints } from './engine/roadScene';
import {
  APP_VERSION,
  DEFAULT_CONFIG,
  type ControlTab,
  type CustomTextureStatusMap,
  type HistoryEntry,
  type RoadDisplayConfig,
  type SimulationStatus,
} from './types/config';
import {
  exportConfigJson,
  importConfigJson,
  loadHistory,
  loadSavedConfig,
  persistHistory,
  pushHistoryEntry,
  saveCurrentConfig,
  triggerJsonDownload,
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

  const [config, setConfig] = useState<RoadDisplayConfig>(() => loadSavedConfig());
  const [selectedPresetId, setSelectedPresetId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<ControlTab>('driving');
  const [hudVisible, setHudVisible] = useState(true);
  const [panelExpanded, setPanelExpanded] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [status, setStatus] = useState<SimulationStatus>(INITIAL_STATUS);
  const [texStatuses, setTexStatuses] = useState<CustomTextureStatusMap>(INITIAL_TEX_STATUS);
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());
  const [guideCorners, setGuideCorners] = useState<GuideCornerScreenPoints | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const resetIdleTimer = useCallback(
    (hideSec?: number) => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      const sec = Math.min(120, Math.max(5, hideSec ?? config.idleHideSec));
      idleTimerRef.current = window.setTimeout(() => {
        setHudVisible(false);
      }, sec * 1000);
    },
    [config.idleHideSec],
  );

  const wakeHud = useCallback(() => {
    setHudVisible(true);
    resetIdleTimer();
  }, [resetIdleTimer]);

  // Mount Three.js engine once inside dedicated isolated container ref
  useEffect(() => {
    if (!mountRef.current) return;
    const engine = new RoadDisplayEngine(mountRef.current, config, {
      onStatus: setStatus,
      onTextureStatus: setTexStatuses,
      onGuideFrame: setGuideCorners,
      onCameraGesture: (patch) => {
        setConfig((prev) => ({ ...prev, ...patch }));
      },
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // Intentionally initialize WebGL once to prevent tearing down canvas on UI updates
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Push config changes to Three.js engine & persist locally
  useEffect(() => {
    engineRef.current?.applyConfig(config);
    saveCurrentConfig(config);
  }, [config]);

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
      setConfig((prev) => ({ ...prev, ...patch }));
      setSelectedPresetId('');
      resetIdleTimer();
    },
    [resetIdleTimer],
  );

  const handlePresetSelect = useCallback(
    (presetId: string) => {
      if (!presetId) return;
      const preset = ROAD_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      setSelectedPresetId(preset.id);
      setConfig({ ...preset.config });
      showToast(`プリセット適用: ${preset.name}`);
      resetIdleTimer();
    },
    [resetIdleTimer, showToast],
  );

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
      resetIdleTimer();
    },
    [config.guideScaleMult, resetIdleTimer],
  );

  const handleSaveHistory = useCallback(
    (label: string) => {
      const next = pushHistoryEntry(history, config, label);
      setHistory(next);
      showToast('現在の設定を履歴に保存しました');
      resetIdleTimer();
    },
    [config, history, resetIdleTimer, showToast],
  );

  const handleApplyHistory = useCallback(
    (entry: HistoryEntry) => {
      setConfig({ ...entry.config });
      setSelectedPresetId('');
      showToast(`履歴から復元: ${entry.label}`);
      resetIdleTimer();
    },
    [resetIdleTimer, showToast],
  );

  const handleDeleteHistory = useCallback(
    (id: string) => {
      const next = persistHistory(history.filter((h) => h.id !== id));
      setHistory(next);
      resetIdleTimer();
    },
    [history, resetIdleTimer],
  );

  const handleExportJson = useCallback(() => {
    const presetName = ROAD_PRESETS.find((p) => p.id === selectedPresetId)?.name ?? 'Custom';
    const json = exportConfigJson(config, presetName);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    triggerJsonDownload(`road-display-3d-${APP_VERSION}-${stamp}.json`, json);
    showToast('設定JSONを書き出しました');
    resetIdleTimer();
  }, [config, resetIdleTimer, selectedPresetId, showToast]);

  const handleImportJson = useCallback(
    (text: string) => {
      try {
        const result = importConfigJson(text);
        setConfig(result.config);
        setSelectedPresetId('');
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
    setSelectedPresetId('');
    // Intentionally preserve `history` in localStorage on reset!
    showToast('設定をデフォルトにリセットしました（履歴は保持）');
    resetIdleTimer();
  }, [resetIdleTimer, showToast]);

  const phaseText = status.phase === 'green' ? '青' : status.phase === 'yellow' ? '黄' : '赤';
  const pedText = status.pedSignal === 'walk' ? '渡れ' : status.pedSignal === 'blink' ? '点滅' : '止まれ';

  return (
    <div
      className="relative w-full h-full overflow-hidden bg-[#0e1217]"
      onPointerDown={() => {
        if (!hudVisible) wakeHud();
        else resetIdleTimer();
      }}
    >
      {/* Dedicated isolated WebGL canvas container */}
      <div ref={mountRef} className="fixed inset-0 w-full h-full z-0" />

      {/* 3D-projected draggable vehicle guide overlay */}
      <GuideFrameOverlay
        corners={guideCorners}
        config={config}
        hudVisible={hudVisible}
        onCornerDrag={handleCornerDrag}
        onInteract={wakeHud}
      />

      {/* Minimal Top Bar */}
      <header
        className={`fixed top-3 left-3 right-3 z-20 flex items-center justify-between gap-3 px-4 py-2 rounded-xl border border-white/12 bg-[#0f151d]/88 shadow-lg transition-all duration-300 ${
          hudVisible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-4 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0 shrink-0">
          <span className="font-display text-[15px] font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0">
            Road Display 3D {APP_VERSION}
          </span>
        </div>

        <div className="flex items-center gap-3 min-w-0 flex-1 justify-center">
          <select
            aria-label="シーンプリセット"
            value={selectedPresetId}
            onChange={(e) => handlePresetSelect(e.target.value)}
            className="h-8 max-w-[290px] w-full px-2.5 rounded-md bg-slate-900 border border-white/15 text-[12px] text-slate-100 focus:outline-none focus:border-sky-400"
          >
            <option value="">プリセットを選択（{ROAD_PRESETS.length}種）</option>
            {ROAD_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="hidden lg:inline text-[11px] font-mono-num text-slate-300 whitespace-nowrap">
            信号 {phaseText} · 歩行者 {pedText} · {status.effectiveSpeedKmh}km/h
          </span>
          <button
            type="button"
            onClick={() => void handleToggleFullscreen()}
            aria-label={isFullscreen ? '全画面解除' : '全画面表示'}
            className="h-8 px-2.5 rounded-md border border-white/15 bg-slate-900/80 hover:bg-slate-800 text-[12px] text-slate-100 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{isFullscreen ? '解除' : '全画面'}</span>
          </button>
        </div>
      </header>

      {/* Subtle Bottom Control Dock */}
      <div
        className={`fixed bottom-3 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1.5 transition-all duration-300 ${
          hudVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6 pointer-events-none'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            setPanelExpanded((v) => !v);
            resetIdleTimer();
          }}
          className="px-3.5 py-1 rounded-full border border-white/15 bg-[#0f151d]/90 hover:bg-[#161e29] text-[11px] font-medium text-slate-200 flex items-center gap-1.5 shadow"
        >
          {panelExpanded ? (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              操作パネルを隠す
            </>
          ) : (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              操作パネルを表示
            </>
          )}
        </button>

        {panelExpanded && (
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
        )}
      </div>

      {/* Wake hint when HUD is auto-hidden */}
      {!hudVisible && (
        <div className="fixed bottom-3 right-4 z-10 pointer-events-none text-[11px] text-slate-200/55">
          タップして操作パネルを表示
        </div>
      )}

      {/* Toast message */}
      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-lg border border-white/15 bg-[#0f151d]/95 text-[12px] text-slate-100 shadow-xl pointer-events-none whitespace-nowrap">
          {toast}
        </div>
      )}
    </div>
  );
}
