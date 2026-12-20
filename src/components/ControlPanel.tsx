import { useRef, useState } from 'react';
import {
  Download,
  History,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  APP_VERSION,
  getGuideLinkedFactor,
  getLaneGeometry,
  type ArrowStyle,
  type ControlTab,
  type CustomTextureStatusMap,
  type FlowerPalette,
  type GuardrailColor,
  type HistoryEntry,
  type LaneConfig,
  type MotionEasing,
  type PlanterMaterialStyle,
  type RoadDisplayConfig,
  type SeasonMode,
  type SidewalkColorPreset,
  type SidewalkPattern,
  type SignalControlMode,
  type SimulationStatus,
  type SpeedLimitValue,
  type WeatherMode,
} from '../types/config';
import { usePWAInstall } from '../utils/usePWAInstall';
import { SliderField, ToggleRow } from './SliderField';

interface ControlPanelProps {
  config: RoadDisplayConfig;
  activeTab: ControlTab;
  onTabChange: (tab: ControlTab) => void;
  onUpdate: (patch: Partial<RoadDisplayConfig>) => void;
  onResetCamera: () => void;
  onResetDefaults: () => void;
  status: SimulationStatus;
  textureStatuses: CustomTextureStatusMap;
  history: HistoryEntry[];
  onSaveHistory: (label: string) => void;
  onApplyHistory: (entry: HistoryEntry) => void;
  onDeleteHistory: (id: string) => void;
  onExportJson: () => void;
  onImportJson: (text: string) => void;
}

const TABS: Array<{ id: ControlTab; label: string }> = [
  { id: 'driving', label: '走行・ガイド' },
  { id: 'road', label: '道路・線' },
  { id: 'surface', label: '路面・積雪' },
  { id: 'weather', label: '天候・光' },
  { id: 'props', label: '路外設備' },
  { id: 'save', label: '保存・履歴' },
];

const TEXTURE_LABELS: Record<keyof CustomTextureStatusMap, string> = {
  asphaltAlbedo: 'アスファルト色',
  asphaltNormal: 'アスファルト法線',
  asphaltRoughness: 'アスファルト粗さ',
  sidewalkAlbedo: '歩道タイル色',
};

function SectionHeading({ title, note }: { title: string; note?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 pb-1 mb-2 border-b border-white/10">
      <h3 className="text-[12px] font-semibold text-slate-100">{title}</h3>
      {note && <span className="text-[11px] text-slate-400">{note}</span>}
    </div>
  );
}

export function ControlPanel({
  config,
  activeTab,
  onTabChange,
  onUpdate,
  onResetCamera,
  onResetDefaults,
  status,
  textureStatuses,
  history,
  onSaveHistory,
  onApplyHistory,
  onDeleteHistory,
  onExportJson,
  onImportJson,
}: ControlPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [historyLabel, setHistoryLabel] = useState('');
  const [showIOSInstall, setShowIOSInstall] = useState(false);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const laneInfo = getLaneGeometry(config.laneConfig);
  const linkedFactor = getGuideLinkedFactor(config);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportJson(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="w-[min(960px,95vw)] rounded-xl border border-white/12 bg-[#0f151d]/92 shadow-2xl overflow-hidden text-slate-100">
      {/* Tab bar */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-white/10 bg-[#0b1016]/90">
        <div className="flex items-center gap-1 overflow-x-auto rd-scroll">
          {TABS.map((tab) => {
            const active = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={`px-3 py-1.5 rounded-md text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-sky-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white hover:bg-white/8'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        <span className="hidden sm:inline text-[11px] font-mono-num text-slate-400 whitespace-nowrap shrink-0 pr-1">
          {APP_VERSION}
        </span>
      </div>

      {/* Body */}
      <div className="max-h-[34vh] overflow-y-auto rd-scroll p-3.5">
        {activeTab === 'driving' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-2.5">
              <SectionHeading title="カメラ・座標" note="左向き0°基準" />
              <SliderField
                label="ピッチ角（真上90°）"
                value={config.pitchDeg}
                min={30}
                max={90}
                step={0.5}
                decimals={1}
                unit="°"
                onChange={(v) => onUpdate({ pitchDeg: v })}
              />
              <SliderField
                label="ズーム距離倍率"
                value={config.zoom}
                min={0.35}
                max={3.0}
                step={0.02}
                decimals={2}
                unit="×"
                onChange={(v) => onUpdate({ zoom: v })}
              />
              <SliderField
                label="進行方向（回転）"
                value={config.headingDeg}
                min={-180}
                max={180}
                step={1}
                decimals={0}
                unit="°"
                onChange={(v) => onUpdate({ headingDeg: v })}
              />
              <div className="grid grid-cols-2 gap-2">
                <SliderField
                  label="パン X"
                  value={config.panX}
                  min={-24}
                  max={24}
                  step={0.1}
                  decimals={1}
                  unit="m"
                  onChange={(v) => onUpdate({ panX: v })}
                />
                <SliderField
                  label="パン Z"
                  value={config.panZ}
                  min={-24}
                  max={24}
                  step={0.1}
                  decimals={1}
                  unit="m"
                  onChange={(v) => onUpdate({ panZ: v })}
                />
              </div>
              <SliderField
                label="描画先読み倍率"
                value={config.renderMarginScale}
                min={1.0}
                max={2.0}
                step={0.05}
                decimals={2}
                unit="×"
                onChange={(v) => onUpdate({ renderMarginScale: v })}
              />
              <button
                type="button"
                onClick={onResetCamera}
                className="w-full py-1.5 px-3 rounded-md border border-white/15 bg-slate-900/70 hover:bg-slate-800 text-[12px] text-slate-200 flex items-center justify-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                視点リセット（真上90°）
              </button>
            </div>

            <div className="space-y-2.5">
              <SectionHeading
                title="車両ガイド枠"
                note={config.guideLinkedScale ? `連動倍率 ${linkedFactor.toFixed(2)}×` : '連動OFF'}
              />
              <div className="grid grid-cols-2 gap-1.5">
                <ToggleRow
                  label="ガイド表示"
                  checked={config.guideVisible}
                  onChange={(v) => onUpdate({ guideVisible: v })}
                />
                <ToggleRow
                  label="連動スケール"
                  checked={config.guideLinkedScale}
                  onChange={(v) => onUpdate({ guideLinkedScale: v })}
                />
              </div>
              <SliderField
                label="前後長"
                value={config.guideLength}
                min={1.5}
                max={14}
                step={0.1}
                decimals={1}
                unit="m"
                onChange={(v) => onUpdate({ guideLength: v })}
              />
              <SliderField
                label="左右幅"
                value={config.guideWidth}
                min={0.9}
                max={5.5}
                step={0.05}
                decimals={2}
                unit="m"
                onChange={(v) => onUpdate({ guideWidth: v })}
              />
              <SliderField
                label="ガイド倍率"
                value={config.guideScaleMult}
                min={0.4}
                max={3.0}
                step={0.05}
                decimals={2}
                unit="×"
                onChange={(v) => onUpdate({ guideScaleMult: v })}
              />
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <SliderField
                    label="ガイド透明度"
                    value={config.guideOpacity}
                    min={0.05}
                    max={1.0}
                    step={0.01}
                    decimals={2}
                    onChange={(v) => onUpdate({ guideOpacity: v })}
                  />
                </div>
                <div className="flex flex-col items-end gap-1 pt-0.5">
                  <span className="text-[11px] text-slate-400">枠色</span>
                  <input
                    type="color"
                    value={config.guideColor}
                    onChange={(e) => onUpdate({ guideColor: e.target.value })}
                    className="w-8 h-6 rounded border border-white/20 bg-transparent cursor-pointer"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2.5">
              <SectionHeading
                title="走行・信号・歩行者"
                note={`速度 ${status.effectiveSpeedKmh} km/h`}
              />
              <div className="grid grid-cols-2 gap-1.5">
                <ToggleRow
                  label="走行スクロール"
                  checked={config.scrollActive}
                  onChange={(v) => onUpdate({ scrollActive: v })}
                />
                <ToggleRow
                  label="停止線手前停止"
                  checked={config.stopAtLine}
                  onChange={(v) => onUpdate({ stopAtLine: v })}
                />
              </div>
              <SliderField
                label="巡航速度"
                value={config.speedKmh}
                min={0}
                max={160}
                step={1}
                decimals={0}
                unit="km/h"
                onChange={(v) => onUpdate({ speedKmh: v })}
              />
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>加減速イージング</span>
                  <span className="font-mono-num text-slate-300">{config.motionEasing}</span>
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      { id: 'sin', label: 'Sin' },
                      { id: 'easeInOut', label: '滑らか' },
                      { id: 'cubic', label: '3次' },
                      { id: 'linear', label: '直線' },
                    ] as Array<{ id: MotionEasing; label: string }>
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onUpdate({ motionEasing: item.id })}
                      className={`py-1 rounded text-[11px] font-medium border transition-colors ${
                        config.motionEasing === item.id
                          ? 'bg-sky-500/25 border-sky-400 text-white'
                          : 'bg-slate-900/65 border-white/10 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <SliderField
                  label="加速時間"
                  value={config.accelDurationSec}
                  min={0.8}
                  max={8.0}
                  step={0.1}
                  decimals={1}
                  unit="s"
                  onChange={(v) => onUpdate({ accelDurationSec: v })}
                />
                <SliderField
                  label="減速時間"
                  value={config.decelDurationSec}
                  min={0.8}
                  max={8.0}
                  step={0.1}
                  decimals={1}
                  unit="s"
                  onChange={(v) => onUpdate({ decelDurationSec: v })}
                />
              </div>
              <div className="flex items-center gap-1">
                {(['auto', 'green', 'yellow', 'red'] as SignalControlMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => onUpdate({ signalMode: m })}
                    className={`flex-1 py-1.5 rounded text-[11px] font-medium border transition-colors ${
                      config.signalMode === m
                        ? 'bg-sky-500/25 border-sky-400 text-white'
                        : 'bg-slate-900/65 border-white/10 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    {m === 'auto' ? '自動' : m === 'green' ? '青' : m === 'yellow' ? '黄' : '赤'}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <SliderField
                  label="信号サイズ"
                  value={config.trafficLightScale}
                  min={0.4}
                  max={3.0}
                  step={0.05}
                  decimals={2}
                  unit="×"
                  onChange={(v) => onUpdate({ trafficLightScale: v })}
                />
                <SliderField
                  label="信号チルト"
                  value={config.trafficLightTiltBias}
                  min={0}
                  max={35}
                  step={1}
                  decimals={0}
                  unit="°"
                  onChange={(v) => onUpdate({ trafficLightTiltBias: v })}
                />
              </div>
              <ToggleRow
                label="信号チルト自動連動（俯瞰角）"
                checked={config.trafficLightTiltAuto}
                onChange={(v) => onUpdate({ trafficLightTiltAuto: v })}
              />
              <SliderField
                label="歩行者人数"
                value={config.pedestrianCount}
                min={0}
                max={14}
                step={1}
                decimals={0}
                unit="人"
                onChange={(v) => onUpdate({ pedestrianCount: v })}
              />
              <div className="grid grid-cols-2 gap-2 items-center">
                <ToggleRow
                  label="歩行者同士回避"
                  checked={config.pedAvoidanceEnabled}
                  onChange={(v) => onUpdate({ pedAvoidanceEnabled: v })}
                />
                <SliderField
                  label="歩行者間隔"
                  value={config.pedClearance}
                  min={0.4}
                  max={1.6}
                  step={0.05}
                  decimals={2}
                  unit="m"
                  onChange={(v) => onUpdate({ pedClearance: v })}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <SliderField
                  label="立ち止まり率"
                  value={Math.round(config.pedPauseRatio * 100)}
                  min={0}
                  max={65}
                  step={1}
                  decimals={0}
                  unit="%"
                  onChange={(v) => onUpdate({ pedPauseRatio: Number((v / 100).toFixed(2)) })}
                />
                <SliderField
                  label="速度ばらつき"
                  value={Math.round(config.pedSpeedVariance * 100)}
                  min={0}
                  max={70}
                  step={1}
                  decimals={0}
                  unit="%"
                  onChange={(v) => onUpdate({ pedSpeedVariance: Number((v / 100).toFixed(2)) })}
                />
              </div>
              <p className="text-[11px] text-slate-400 font-mono-num">
                横断中 {status.crossingPedestrians} · 待機/停止 {status.waitingPedestrians} · 退場 {status.exitingPedestrians}
                {status.stoppedBySafetyInterlock ? ' — 歩行者横断のため発進待機中' : ''}
              </p>
              <SliderField
                label="無操作自動非表示"
                value={config.idleHideSec}
                min={5}
                max={120}
                step={1}
                decimals={0}
                unit="秒"
                onChange={(v) => onUpdate({ idleHideSec: v })}
              />
              <ToggleRow
                label="上下パネル表示（自動非表示連動）"
                checked={config.panelsVisible}
                onChange={(v) => onUpdate({ panelsVisible: v, topBarVisible: v })}
              />
            </div>
          </div>
        )}

        {activeTab === 'road' && (() => {
          const effectiveCwWear = config.crosswalkWearLinked
            ? Math.min(1, Math.max(0, config.markingWear + config.crosswalkWearBias))
            : config.crosswalkWear;
          return (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-2.5">
                <SectionHeading title="車線構成・横断歩道" note={laneInfo.label} />
                <div className="grid grid-cols-2 gap-1.5">
                  <div className="flex flex-col gap-1 col-span-2">
                    <label className="text-[11px] text-slate-400">車線数パターン</label>
                    <select
                      value={config.laneConfig}
                      onChange={(e) => onUpdate({ laneConfig: e.target.value as LaneConfig })}
                      className="h-9 px-2.5 rounded-md bg-slate-900 border border-white/15 text-[12px] text-slate-100 focus:outline-none focus:border-sky-400"
                    >
                      <option value="oneway-1">一方通行 1車線</option>
                      <option value="oneway-2">一方通行 2車線</option>
                      <option value="oneway-3">一方通行 3車線</option>
                      <option value="twoway-1">往復 1車線ずつ（計2）</option>
                      <option value="twoway-2">往復 2車線ずつ（計4）</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <SliderField
                    label="車線幅スケール"
                    value={config.laneWidthScale}
                    min={0.6}
                    max={2.2}
                    step={0.02}
                    decimals={2}
                    unit="×"
                    onChange={(v) => onUpdate({ laneWidthScale: v })}
                  />
                  <SliderField
                    label="横断歩道の幅"
                    value={config.crosswalkWidth}
                    min={2.0}
                    max={10.0}
                    step={0.1}
                    decimals={1}
                    unit="m"
                    onChange={(v) => onUpdate({ crosswalkWidth: v })}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <SliderField
                    label="縞の本数"
                    value={config.crosswalkStripeCount}
                    min={4}
                    max={16}
                    step={1}
                    decimals={0}
                    unit="本"
                    onChange={(v) => onUpdate({ crosswalkStripeCount: Math.round(v) })}
                  />
                  <SliderField
                    label="縞の幅比率"
                    value={config.crosswalkStripeRatio}
                    min={0.3}
                    max={0.78}
                    step={0.02}
                    decimals={2}
                    onChange={(v) => onUpdate({ crosswalkStripeRatio: v })}
                  />
                </div>
                <SliderField
                  label="停止線との距離"
                  value={config.crosswalkStopGap}
                  min={0.5}
                  max={8.0}
                  step={0.1}
                  decimals={1}
                  unit="m"
                  onChange={(v) => onUpdate({ crosswalkStopGap: v })}
                />
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>横断歩道・信号ループ周期</span>
                    <span className="font-mono-num text-slate-300">{config.crosswalkLoopMeters}m</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {([64, 128, 192] as const).map((len) => (
                      <button
                        key={len}
                        type="button"
                        onClick={() => onUpdate({ crosswalkLoopMeters: len })}
                        className={`py-1 rounded text-[11px] font-mono-num border transition-colors ${
                          config.crosswalkLoopMeters === len
                            ? 'bg-sky-500/25 border-sky-400 text-white'
                            : 'bg-slate-900/65 border-white/10 text-slate-300 hover:bg-slate-800'
                        }`}
                      >
                        {len}m
                      </button>
                    ))}
                  </div>
                </div>
                <ToggleRow
                  label="中央線（黄色実線）"
                  checked={config.centerLineYellow}
                  disabled={laneInfo.isOneWay}
                  note={laneInfo.isOneWay ? '一通無効' : undefined}
                  onChange={(v) => onUpdate({ centerLineYellow: v })}
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <ToggleRow
                    label="横断歩道"
                    checked={config.crosswalkEnabled}
                    onChange={(v) => onUpdate({ crosswalkEnabled: v })}
                  />
                  <ToggleRow
                    label="停止線"
                    checked={config.stopLineEnabled}
                    onChange={(v) => onUpdate({ stopLineEnabled: v })}
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                <SectionHeading title="路面標示・補助標識" />
                <div className="grid grid-cols-2 gap-1.5">
                  <ToggleRow
                    label="ひし形マーク ◇"
                    checked={config.diamondMarkEnabled}
                    onChange={(v) => onUpdate({ diamondMarkEnabled: v })}
                  />
                  <ToggleRow
                    label="転回禁止"
                    checked={config.noUTurnEnabled}
                    disabled={laneInfo.isOneWay}
                    note={laneInfo.isOneWay ? '往復のみ' : undefined}
                    onChange={(v) => onUpdate({ noUTurnEnabled: v })}
                  />
                </div>
                <ToggleRow
                  label="バス優先標示"
                  checked={config.busPriorityEnabled}
                  disabled={laneInfo.isSingleLane}
                  note={laneInfo.isSingleLane ? '1車線制限' : undefined}
                  onChange={(v) => onUpdate({ busPriorityEnabled: v })}
                />
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] text-slate-400">速度制限数字（縦長日本仕様）</label>
                  <div className="grid grid-cols-5 gap-1">
                    {([0, 30, 40, 50, 60] as SpeedLimitValue[]).map((sp) => (
                      <button
                        key={sp}
                        type="button"
                        onClick={() => onUpdate({ speedLimit: sp })}
                        className={`py-1.5 rounded text-[11px] font-mono-num border transition-colors ${
                          config.speedLimit === sp
                            ? 'bg-sky-500/25 border-sky-400 text-white'
                            : 'bg-slate-900/65 border-white/10 text-slate-300 hover:bg-slate-800'
                        }`}
                      >
                        {sp === 0 ? 'なし' : sp}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] text-slate-400">進行方向矢印</label>
                  <select
                    value={config.arrowStyle}
                    onChange={(e) => onUpdate({ arrowStyle: e.target.value as ArrowStyle })}
                    className="h-9 px-2.5 rounded-md bg-slate-900 border border-white/15 text-[12px] text-slate-100 focus:outline-none focus:border-sky-400"
                  >
                    <option value="none">なし</option>
                    <option value="straight">直進のみ</option>
                    <option value="left">左折のみ</option>
                    <option value="right">右折のみ</option>
                    <option value="straight-left" disabled={laneInfo.isSingleLane}>
                      直進＋左折{laneInfo.isSingleLane ? '（複数車線）' : ''}
                    </option>
                    <option value="straight-right" disabled={laneInfo.isSingleLane}>
                      直進＋右折{laneInfo.isSingleLane ? '（複数車線）' : ''}
                    </option>
                  </select>
                </div>
                <ToggleRow
                  label="標示の向きを走行方向に同期"
                  checked={config.markingOrientationSync}
                  note="往復反転"
                  onChange={(v) => onUpdate({ markingOrientationSync: v })}
                />
              </div>

              <div className="space-y-2.5">
                <SectionHeading
                  title="摩耗・標示スケール"
                  note={`実効横断摩耗 ${Math.round(effectiveCwWear * 100)}%`}
                />
                <SliderField
                  label="白線・標示の擦れ具合"
                  value={config.markingWear}
                  min={0}
                  max={1}
                  step={0.01}
                  decimals={2}
                  onChange={(v) => onUpdate({ markingWear: v })}
                />
                <ToggleRow
                  label="横断歩道の擦れを連動"
                  checked={config.crosswalkWearLinked}
                  note={config.crosswalkWearLinked ? '連動＋微調整' : '個別'}
                  onChange={(v) => onUpdate({ crosswalkWearLinked: v })}
                />
                {config.crosswalkWearLinked ? (
                  <SliderField
                    label="横断歩道の擦れ微調整"
                    value={config.crosswalkWearBias}
                    min={-0.5}
                    max={0.5}
                    step={0.01}
                    decimals={2}
                    onChange={(v) => onUpdate({ crosswalkWearBias: v })}
                  />
                ) : (
                  <SliderField
                    label="横断歩道の擦れ具合（個別）"
                    value={config.crosswalkWear}
                    min={0}
                    max={1}
                    step={0.01}
                    decimals={2}
                    onChange={(v) => onUpdate({ crosswalkWear: v })}
                  />
                )}
                <SliderField
                  label="標示サイズ微調整"
                  value={config.markingScale}
                  min={0.5}
                  max={3.0}
                  step={0.05}
                  decimals={2}
                  unit="×"
                  onChange={(v) => onUpdate({ markingScale: v })}
                />
                <p className="text-[11px] leading-relaxed text-slate-400">
                  横断歩道の幅・本数・停止線距離を変えても、標示配置・ガードレール開口・歩行者待機帯を自動再計算して重なりを防ぎます。
                </p>
              </div>
            </div>
          );
        })()}

        {activeTab === 'surface' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-2.5">
              <SectionHeading title="アスファルト質感" />
              <SliderField
                label="路面明度トーン"
                value={config.asphaltTone}
                min={0.12}
                max={0.62}
                step={0.01}
                decimals={2}
                onChange={(v) => onUpdate({ asphaltTone: v })}
              />
              <SliderField
                label="ひび割れ強度"
                value={config.crackIntensity}
                min={0}
                max={1}
                step={0.01}
                decimals={2}
                onChange={(v) => onUpdate({ crackIntensity: v })}
              />
              <SliderField
                label="補修パッチ量"
                value={config.patchIntensity}
                min={0}
                max={1}
                step={0.01}
                decimals={2}
                onChange={(v) => onUpdate({ patchIntensity: v })}
              />
            </div>

            <div className="space-y-2.5">
              <SectionHeading title="濡れ・水たまり・積雪" />
              <SliderField
                label="路面濡れ度（雨上がり）"
                value={config.wetnessOverride}
                min={0}
                max={1}
                step={0.01}
                decimals={2}
                onChange={(v) => onUpdate({ wetnessOverride: v })}
              />
              <SliderField
                label="水たまり量"
                value={config.puddleAmount}
                min={0}
                max={1}
                step={0.01}
                decimals={2}
                onChange={(v) => onUpdate({ puddleAmount: v })}
              />
              <SliderField
                label="積雪マスク量"
                value={config.snowAmount}
                min={0}
                max={1}
                step={0.01}
                decimals={2}
                onChange={(v) => onUpdate({ snowAmount: v })}
              />
              <div className="grid grid-cols-2 gap-2">
                <SliderField
                  label="轍の除雪度"
                  value={config.snowRutClear}
                  min={0}
                  max={1}
                  step={0.01}
                  decimals={2}
                  onChange={(v) => onUpdate({ snowRutClear: v })}
                />
                <SliderField
                  label="走行跡サイズ"
                  value={config.tireTrackScale}
                  min={0.4}
                  max={3.0}
                  step={0.05}
                  decimals={2}
                  unit="×"
                  onChange={(v) => onUpdate({ tireTrackScale: v })}
                />
              </div>
            </div>

            <div className="space-y-2.5">
              <SectionHeading title="外部テクスチャ読込" note="public/assets/" />
              <ToggleRow
                label="カスタムテクスチャ有効"
                checked={config.customTexturesEnabled}
                onChange={(v) => onUpdate({ customTexturesEnabled: v })}
              />
              <div className="space-y-1 text-[11px]">
                {(Object.keys(TEXTURE_LABELS) as Array<keyof CustomTextureStatusMap>).map((key) => {
                  const st = textureStatuses[key];
                  return (
                    <div key={key} className="flex items-center justify-between py-0.5 border-b border-white/6">
                      <span className="text-slate-300">{TEXTURE_LABELS[key]}</span>
                      <span className={st === 'loaded' ? 'text-emerald-300' : 'text-slate-400'}>
                        {st === 'loaded'
                          ? '外部読込済'
                          : st === 'loading'
                            ? '確認中…'
                            : 'プロシージャルPBR'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'weather' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-2.5">
              <SectionHeading title="天候・降水量" />
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'sunny', label: '晴れ' },
                    { id: 'cloudy', label: '曇り' },
                    { id: 'rain', label: '雨' },
                    { id: 'snow', label: '雪' },
                  ] as Array<{ id: WeatherMode; label: string }>
                ).map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => {
                      const patch: Partial<RoadDisplayConfig> = { weather: w.id };
                      if (w.id === 'sunny' || w.id === 'cloudy') patch.precipitation = 0;
                      if (w.id === 'rain' && config.precipitation < 0.1) patch.precipitation = 0.55;
                      if (w.id === 'snow' && config.precipitation < 0.1) patch.precipitation = 0.6;
                      if (w.id === 'snow' && config.snowAmount < 0.2) patch.snowAmount = 0.65;
                      onUpdate(patch);
                    }}
                    className={`py-2 rounded-md text-[12px] font-medium border transition-colors ${
                      config.weather === w.id
                        ? 'bg-sky-500/25 border-sky-400 text-white'
                        : 'bg-slate-900/65 border-white/10 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
              <SliderField
                label="降水量（雨／雪）"
                value={config.precipitation}
                min={0}
                max={1}
                step={0.01}
                decimals={2}
                onChange={(v) => onUpdate({ precipitation: v })}
              />
              <SliderField
                label="全体明るさ（0で真っ暗）"
                value={config.masterBrightness}
                min={0}
                max={2.0}
                step={0.01}
                decimals={2}
                unit="×"
                onChange={(v) => onUpdate({ masterBrightness: v })}
              />
              <ToggleRow
                label="街灯点灯（夜間／夕暮れ）"
                checked={config.nightStreetLights}
                onChange={(v) => onUpdate({ nightStreetLights: v })}
              />
              <SliderField
                label="街灯の明かり強度"
                value={config.streetLightIntensity}
                min={0}
                max={3.0}
                step={0.05}
                decimals={2}
                unit="×"
                onChange={(v) => onUpdate({ streetLightIntensity: v })}
              />
            </div>

            <div className="space-y-2.5">
              <SectionHeading title="太陽光（DirectionalLight）" />
              <SliderField
                label="太陽光の強さ"
                value={config.sunIntensity}
                min={0}
                max={3.8}
                step={0.05}
                decimals={2}
                onChange={(v) => onUpdate({ sunIntensity: v })}
              />
              <SliderField
                label="色温度"
                value={config.sunTempK}
                min={2200}
                max={10000}
                step={100}
                decimals={0}
                unit="K"
                onChange={(v) => onUpdate({ sunTempK: v })}
              />
              <SliderField
                label="方位角"
                value={config.sunAzimuthDeg}
                min={0}
                max={360}
                step={1}
                decimals={0}
                unit="°"
                onChange={(v) => onUpdate({ sunAzimuthDeg: v })}
              />
            </div>

            <div className="space-y-2.5">
              <SectionHeading title="仰角・環境光・影" note="PCFShadowMap" />
              <SliderField
                label="太陽仰角"
                value={config.sunElevationDeg}
                min={8}
                max={88}
                step={1}
                decimals={0}
                unit="°"
                onChange={(v) => onUpdate({ sunElevationDeg: v })}
              />
              <SliderField
                label="環境光の強さ"
                value={config.ambientIntensity}
                min={0.05}
                max={2.2}
                step={0.02}
                decimals={2}
                onChange={(v) => onUpdate({ ambientIntensity: v })}
              />
              <SliderField
                label="影の柔らかさ"
                value={config.shadowSoftness}
                min={0.5}
                max={6.0}
                step={0.1}
                decimals={1}
                onChange={(v) => onUpdate({ shadowSoftness: v })}
              />
            </div>
          </div>
        )}

        {activeTab === 'props' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-2.5">
              <SectionHeading title="街路樹・花壇" />
              <SliderField
                label="路外設備 全体倍率"
                value={config.propScale}
                min={0.4}
                max={2.8}
                step={0.05}
                decimals={2}
                unit="×"
                onChange={(v) => onUpdate({ propScale: v })}
              />
              <div className="grid grid-cols-2 gap-1.5">
                <ToggleRow
                  label="街路樹"
                  checked={config.treesEnabled}
                  onChange={(v) => onUpdate({ treesEnabled: v })}
                />
                <select
                  value={config.season}
                  onChange={(e) => onUpdate({ season: e.target.value as SeasonMode })}
                  className="px-2 rounded-md bg-slate-900 border border-white/15 text-[12px] text-slate-100"
                >
                  <option value="spring">春（桜）</option>
                  <option value="summer">夏（新緑）</option>
                  <option value="autumn">秋（紅葉）</option>
                  <option value="winter">冬（落葉）</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <SliderField
                  label="街路樹スケール"
                  value={config.treeScale}
                  min={0.35}
                  max={3.5}
                  step={0.05}
                  decimals={2}
                  unit="×"
                  onChange={(v) => onUpdate({ treeScale: v })}
                />
                <SliderField
                  label="街路樹の縁石離隔"
                  value={config.treeOffset}
                  min={0.0}
                  max={4.5}
                  step={0.05}
                  decimals={2}
                  unit="m"
                  onChange={(v) => onUpdate({ treeOffset: v })}
                />
              </div>
              <SliderField
                label="街路樹の間隔"
                value={config.treeSpacing}
                min={6.0}
                max={36.0}
                step={0.5}
                decimals={1}
                unit="m"
                disabled={!config.treesEnabled}
                onChange={(v) => onUpdate({ treeSpacing: v })}
              />
              {config.guideLinkedScale && config.treesEnabled && (
                <div className="text-[10px] text-slate-400 -mt-1 font-mono-num">
                  実効間隔: {Math.min(48, Math.max(5, config.treeSpacing * linkedFactor)).toFixed(1)}m（ガイド連動）
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <SliderField
                  label="枝密度・骨格"
                  value={config.treeBranchDensity}
                  min={0.4}
                  max={1.8}
                  step={0.05}
                  decimals={2}
                  unit="×"
                  disabled={!config.treesEnabled}
                  onChange={(v) => onUpdate({ treeBranchDensity: v })}
                />
                <SliderField
                  label="葉密度・ボリューム"
                  value={config.treeFoliageDensity}
                  min={0.3}
                  max={1.6}
                  step={0.05}
                  decimals={2}
                  unit="×"
                  disabled={!config.treesEnabled}
                  onChange={(v) => onUpdate({ treeFoliageDensity: v })}
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <ToggleRow
                  label="プランター／花壇"
                  checked={config.plantersEnabled}
                  onChange={(v) => onUpdate({ plantersEnabled: v })}
                />
                <select
                  value={config.flowerPalette}
                  onChange={(e) => onUpdate({ flowerPalette: e.target.value as FlowerPalette })}
                  className="px-2 rounded-md bg-slate-900 border border-white/15 text-[12px] text-slate-100"
                >
                  <option value="mixed">ミックス</option>
                  <option value="sakura">桜ピンク</option>
                  <option value="marigold">マリーゴールド</option>
                  <option value="lavender">ラベンダー</option>
                  <option value="white">ホワイト</option>
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[11px] text-slate-400">花壇・プランター素材</label>
                <select
                  value={config.planterStyle}
                  onChange={(e) => onUpdate({ planterStyle: e.target.value as PlanterMaterialStyle })}
                  className="h-8 px-2 rounded-md bg-slate-900 border border-white/15 text-[12px] text-slate-100"
                >
                  <option value="concrete">コンクリート（風化）</option>
                  <option value="stone">石積み（切石目地）</option>
                  <option value="terracotta">テラコッタ（素焼き）</option>
                  <option value="dark-metal">ダークメタル（艶消し）</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <SliderField
                  label="花壇スケール"
                  value={config.planterScale}
                  min={0.35}
                  max={3.5}
                  step={0.05}
                  decimals={2}
                  unit="×"
                  onChange={(v) => onUpdate({ planterScale: v })}
                />
                <SliderField
                  label="花壇の縁石離隔"
                  value={config.planterOffset}
                  min={0.0}
                  max={4.5}
                  step={0.05}
                  decimals={2}
                  unit="m"
                  onChange={(v) => onUpdate({ planterOffset: v })}
                />
              </div>
              <SliderField
                label="花壇の間隔"
                value={config.planterSpacing}
                min={3.0}
                max={24.0}
                step={0.5}
                decimals={1}
                unit="m"
                disabled={!config.plantersEnabled}
                onChange={(v) => onUpdate({ planterSpacing: v })}
              />
              {config.guideLinkedScale && config.plantersEnabled && (
                <div className="text-[10px] text-slate-400 -mt-1 font-mono-num">
                  実効間隔: {Math.min(36, Math.max(2.8, config.planterSpacing * linkedFactor)).toFixed(1)}m（ガイド連動）
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              <SectionHeading title="ガードレール・電柱・配電盤" />
              <div className="grid grid-cols-2 gap-1.5">
                <ToggleRow
                  label="ガードレール"
                  checked={config.guardrailEnabled}
                  onChange={(v) => onUpdate({ guardrailEnabled: v })}
                />
                <select
                  value={config.guardrailColor}
                  onChange={(e) => onUpdate({ guardrailColor: e.target.value as GuardrailColor })}
                  disabled={!config.guardrailEnabled}
                  className="px-2 rounded-md bg-slate-900 border border-white/15 text-[12px] text-slate-100 disabled:opacity-45"
                >
                  <option value="galvanized">亜鉛メッキ</option>
                  <option value="white">白塗装（艶抑え）</option>
                  <option value="brown">景観ブラウン</option>
                  <option value="dark">ダークグレー</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <SliderField
                  label="ガード高さ"
                  value={config.guardrailHeight}
                  min={0.55}
                  max={1.25}
                  step={0.02}
                  decimals={2}
                  unit="m"
                  onChange={(v) => onUpdate({ guardrailHeight: v })}
                />
                <SliderField
                  label="縁石オフセット"
                  value={config.guardrailOffset}
                  min={-0.08}
                  max={0.45}
                  step={0.01}
                  decimals={2}
                  unit="m"
                  onChange={(v) => onUpdate({ guardrailOffset: v })}
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <ToggleRow
                  label="電柱"
                  checked={config.polesEnabled}
                  onChange={(v) => onUpdate({ polesEnabled: v })}
                />
                <ToggleRow
                  label="電線"
                  checked={config.wiresEnabled}
                  disabled={!config.polesEnabled}
                  onChange={(v) => onUpdate({ wiresEnabled: v })}
                />
              </div>
              <SliderField
                label="電柱スケール"
                value={config.poleScale}
                min={0.35}
                max={3.2}
                step={0.05}
                decimals={2}
                unit="×"
                disabled={!config.polesEnabled}
                onChange={(v) => onUpdate({ poleScale: v })}
              />
              <ToggleRow
                label="キュービクル／配電盤"
                checked={config.cubicleEnabled}
                onChange={(v) => onUpdate({ cubicleEnabled: v })}
              />
              <SliderField
                label="配電盤スケール"
                value={config.cubicleScale}
                min={0.35}
                max={3.2}
                step={0.05}
                decimals={2}
                unit="×"
                onChange={(v) => onUpdate({ cubicleScale: v })}
              />
              <div className="pt-1 border-t border-white/10 space-y-2">
                <div className="flex items-baseline justify-between text-[11px] text-slate-400">
                  <span>街灯配置</span>
                  <span>横断歩道自動除外</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <SliderField
                    label="街灯オフセット"
                    value={config.streetLightOffsetX}
                    min={-12}
                    max={12}
                    step={0.5}
                    decimals={1}
                    unit="m"
                    onChange={(v) => onUpdate({ streetLightOffsetX: v })}
                  />
                  <SliderField
                    label="街灯間隔"
                    value={config.streetLightSpacing}
                    min={8}
                    max={36}
                    step={0.5}
                    decimals={1}
                    unit="m"
                    onChange={(v) => onUpdate({ streetLightSpacing: v })}
                  />
                </div>
                <SliderField
                  label="街灯の明かり強度"
                  value={config.streetLightIntensity}
                  min={0}
                  max={3.0}
                  step={0.05}
                  decimals={2}
                  unit="×"
                  onChange={(v) => onUpdate({ streetLightIntensity: v })}
                />
              </div>
            </div>

            <div className="space-y-2.5">
              <SectionHeading title="側溝・歩道タイル" />
              <div className="grid grid-cols-2 gap-1.5">
                <ToggleRow
                  label="側溝・グレーチング"
                  checked={config.gutterEnabled}
                  onChange={(v) => onUpdate({ gutterEnabled: v })}
                />
                <ToggleRow
                  label="点字ブロック"
                  checked={config.tactileBlockEnabled}
                  onChange={(v) => onUpdate({ tactileBlockEnabled: v })}
                />
              </div>
              {config.tactileBlockEnabled && (
                <div className="rounded-lg border border-amber-400/15 bg-amber-950/15 px-2.5 py-2 space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-amber-200/80">
                    <span>点字ブロック寸法（1枚 = 正方形 1:1 固定）</span>
                    {config.guideLinkedScale && (
                      <span className="font-mono text-amber-200/90">
                        実寸 {Math.min(1.2, Math.max(0.16, config.tactileTileSize * getGuideLinkedFactor(config))).toFixed(2)}m
                      </span>
                    )}
                  </div>
                  <SliderField
                    label="1枚あたりの辺長"
                    value={config.tactileTileSize}
                    min={0.2}
                    max={0.6}
                    step={0.01}
                    decimals={2}
                    unit="m"
                    onChange={(v) => onUpdate({ tactileTileSize: v })}
                  />
                </div>
              )}
              <SliderField
                label="歩道幅倍率"
                value={config.sidewalkWidthScale}
                min={0.75}
                max={1.8}
                step={0.05}
                decimals={2}
                unit="×"
                onChange={(v) => onUpdate({ sidewalkWidthScale: v })}
              />
              <div className="grid grid-cols-2 gap-1.5">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] text-slate-400">タイルパターン</label>
                  <select
                    value={config.sidewalkPattern}
                    onChange={(e) => onUpdate({ sidewalkPattern: e.target.value as SidewalkPattern })}
                    className="h-8 px-1.5 rounded-md bg-slate-900 border border-white/15 text-[11px] text-slate-100"
                  >
                    <option value="interlocking">インターロッキング</option>
                    <option value="checker">千鳥格子</option>
                    <option value="herringbone">ヘリンボーン</option>
                    <option value="large-slab">大判平板</option>
                    <option value="tile-grid">タイル敷き</option>
                    <option value="tactile-accent">点字ブロック強調</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] text-slate-400">色パターン</label>
                  <select
                    value={config.sidewalkColorPreset}
                    onChange={(e) => onUpdate({ sidewalkColorPreset: e.target.value as SidewalkColorPreset })}
                    className="h-8 px-1.5 rounded-md bg-slate-900 border border-white/15 text-[11px] text-slate-100"
                  >
                    <option value="gray">標準グレー</option>
                    <option value="sand">暖色サンド</option>
                    <option value="slate">寒色スレート</option>
                    <option value="charcoal">ダークチャコール</option>
                    <option value="retro">昭和レトロ石畳</option>
                    <option value="snow-country">雪国風</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <SliderField
                  label="タイルサイズ"
                  value={config.sidewalkTileScale}
                  min={0.3}
                  max={3.0}
                  step={0.05}
                  decimals={2}
                  unit="×"
                  onChange={(v) => onUpdate({ sidewalkTileScale: v })}
                />
                <SliderField
                  label="タイル色ムラ"
                  value={config.sidewalkColorVariation}
                  min={0}
                  max={1}
                  step={0.01}
                  decimals={2}
                  onChange={(v) => onUpdate({ sidewalkColorVariation: v })}
                />
              </div>
              <SliderField
                label="タイル目地幅"
                value={config.sidewalkGroutWidth}
                min={0.01}
                max={0.18}
                step={0.005}
                decimals={3}
                onChange={(v) => onUpdate({ sidewalkGroutWidth: v })}
              />
              <div className="grid grid-cols-2 gap-2">
                <SliderField
                  label="側溝錆・泥"
                  value={config.gutterRust}
                  min={0}
                  max={1}
                  step={0.01}
                  decimals={2}
                  onChange={(v) => onUpdate({ gutterRust: v })}
                />
                <SliderField
                  label="側溝幅倍率"
                  value={config.gutterScale}
                  min={0.35}
                  max={3.0}
                  step={0.05}
                  decimals={2}
                  unit="×"
                  onChange={(v) => onUpdate({ gutterScale: v })}
                />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'save' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-3">
              <SectionHeading title="直近5件の履歴（localStorage永続化）" note="リセット時も保持" />
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={historyLabel}
                  placeholder="履歴ラベル（任意）"
                  onChange={(e) => setHistoryLabel(e.target.value)}
                  className="flex-1 h-9 px-2.5 rounded-md bg-slate-900 border border-white/15 text-[12px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                />
                <button
                  type="button"
                  onClick={() => {
                    onSaveHistory(historyLabel);
                    setHistoryLabel('');
                  }}
                  className="h-9 px-3 rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 text-[12px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Save className="w-3.5 h-3.5" />
                  履歴に保存
                </button>
              </div>
              <div className="space-y-1.5">
                {history.length === 0 ? (
                  <p className="text-[12px] text-slate-400 py-3">
                    まだ保存された履歴はありません。
                  </p>
                ) : (
                  history.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border border-white/10 bg-slate-900/65"
                    >
                      <button
                        type="button"
                        onClick={() => onApplyHistory(entry)}
                        className="flex-1 text-left min-w-0"
                      >
                        <div className="text-[12px] font-medium text-slate-100 truncate">
                          {entry.label}
                        </div>
                        <div className="text-[10px] font-mono-num text-slate-400">
                          {new Date(entry.savedAt).toLocaleString('ja-JP')}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onApplyHistory(entry)}
                        className="px-2 py-1 rounded text-[11px] text-sky-300 hover:bg-sky-500/15 flex items-center gap-1 shrink-0"
                      >
                        <History className="w-3 h-3" />
                        復元
                      </button>
                      <button
                        type="button"
                        aria-label="履歴削除"
                        onClick={() => onDeleteHistory(entry.id)}
                        className="p-1.5 rounded text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="space-y-3">
              <SectionHeading title="JSON入出力・初期化・PWA" note={`バージョン ${APP_VERSION}`} />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onExportJson}
                  className="h-9 px-3 rounded-md border border-white/15 bg-slate-900/80 hover:bg-slate-800 text-[12px] text-slate-100 flex items-center justify-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  JSON書出
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-9 px-3 rounded-md border border-white/15 bg-slate-900/80 hover:bg-slate-800 text-[12px] text-slate-100 flex items-center justify-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  JSON読込
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={handleFileChange}
                />
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                JSON読込時は欠損キーを既定値で自動補完します。デフォルトリセットを実行しても直近5件の履歴は保持されます。
              </p>
              <button
                type="button"
                onClick={onResetDefaults}
                className="w-full h-9 px-3 rounded-md border border-amber-400/35 bg-amber-500/10 hover:bg-amber-500/20 text-[12px] text-amber-200 flex items-center justify-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                設定をデフォルトに戻す（履歴保持）
              </button>

              {!isInstalled && (isInstallable || isIOS) && (
                <div className="pt-2 border-t border-white/10">
                  {isInstallable ? (
                    <button
                      type="button"
                      onClick={() => void install()}
                      className="w-full h-9 px-3 rounded-md bg-slate-100 text-slate-950 text-[12px] font-semibold hover:bg-white transition-colors"
                    >
                      ホーム画面にアプリを追加（PWA）
                    </button>
                  ) : (
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowIOSInstall((v) => !v)}
                        className="w-full h-9 px-3 rounded-md border border-white/20 text-[12px] text-slate-200 hover:bg-white/10"
                      >
                        iPad / iPhone でのアプリ追加手順
                      </button>
                      {showIOSInstall && (
                        <p className="mt-2 text-[11px] text-slate-300 leading-relaxed">
                          Safari の共有ボタンから「ホーム画面に追加」を選択すると全画面ディスプレイとして起動できます。
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
