import { useEffect, useState } from 'react';

interface SliderFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  decimals?: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}

export function SliderField({
  label,
  value,
  min,
  max,
  step = 0.01,
  unit = '',
  decimals = 2,
  disabled = false,
  onChange,
}: SliderFieldProps) {
  const [draft, setDraft] = useState(value.toFixed(decimals));
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) {
      setDraft(Number.isInteger(step) ? String(Math.round(value)) : value.toFixed(decimals));
    }
  }, [value, decimals, step, editing]);

  const commitDraft = (raw: string) => {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      const clamped = Math.min(max, Math.max(min, parsed));
      onChange(step >= 1 ? Math.round(clamped) : Number(clamped.toFixed(decimals)));
    } else {
      setDraft(Number.isInteger(step) ? String(Math.round(value)) : value.toFixed(decimals));
    }
  };

  return (
    <div className={`flex flex-col gap-1 ${disabled ? 'opacity-45 pointer-events-none' : ''}`}>
      <div className="flex items-center justify-between gap-2">
        <label className="text-[12px] text-slate-300 truncate">{label}</label>
        <div className="flex items-center gap-1 shrink-0">
          <input
            type="number"
            min={min}
            max={max}
            step={step}
            value={draft}
            disabled={disabled}
            onFocus={() => setEditing(true)}
            onBlur={() => {
              setEditing(false);
              commitDraft(draft);
            }}
            onChange={(e) => {
              setDraft(e.target.value);
              const parsed = Number(e.target.value);
              if (Number.isFinite(parsed)) {
                const clamped = Math.min(max, Math.max(min, parsed));
                onChange(clamped);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                (e.currentTarget as HTMLInputElement).blur();
              }
            }}
            className="w-16 h-6 px-1.5 rounded bg-slate-900/90 border border-white/15 text-right text-[11px] font-mono-num text-slate-100 focus:outline-none focus:border-sky-400"
          />
          {unit && <span className="text-[11px] text-slate-400 min-w-[1.2rem]">{unit}</span>}
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={Math.min(max, Math.max(min, value))}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="rd-slider"
      />
    </div>
  );
}

interface ToggleRowProps {
  label: string;
  checked: boolean;
  note?: string;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

export function ToggleRow({ label, checked, note, disabled = false, onChange }: ToggleRowProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`flex items-center justify-between gap-2 w-full min-h-[34px] px-2.5 py-1.5 rounded-md border text-left transition-colors ${
        checked
          ? 'bg-sky-500/18 border-sky-400/50 text-slate-50'
          : 'bg-slate-900/65 border-white/10 text-slate-300 hover:bg-slate-800/75'
      } ${disabled ? 'opacity-45 pointer-events-none' : ''}`}
    >
      <span className="text-[12px] truncate">{label}</span>
      <span className="flex items-center gap-1.5 shrink-0">
        {note && <span className="text-[10px] text-slate-400">{note}</span>}
        <span
          className={`inline-flex items-center w-8 h-4 rounded-full p-0.5 transition-colors ${
            checked ? 'bg-sky-400 justify-end' : 'bg-slate-700 justify-start'
          }`}
        >
          <span className="w-3 h-3 rounded-full bg-slate-950 shadow-sm" />
        </span>
      </span>
    </button>
  );
}
