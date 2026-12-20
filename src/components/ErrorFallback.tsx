import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw, Trash2 } from 'lucide-react';
import { APP_VERSION } from '../types/config';

export async function clearCachesAndReload(): Promise<void> {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.allSettled(regs.map((r) => r.unregister()));
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.allSettled(
        keys
          .filter((k) => k.startsWith('road-display-3d-'))
          .map((k) => caches.delete(k)),
      );
    }
  } catch {
    // Reload regardless of cache-clearing support
  }
  window.location.reload();
}

interface ErrorFallbackProps {
  title?: string;
  message: string;
  onRetry?: () => void;
}

export function ErrorFallback({
  title = '3D表示の初期化に失敗しました',
  message,
  onRetry,
}: ErrorFallbackProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0e1217] text-[#edf2f7] p-6 select-text">
      <div className="w-full max-w-lg rounded-2xl border border-white/15 bg-[#141a22] p-6 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className="shrink-0 mt-0.5 rounded-lg bg-amber-500/15 p-2 text-amber-400">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-[16px] font-semibold text-slate-50 leading-snug">
              {title}
            </h1>
            <p className="mt-1 text-[12px] text-slate-400">
              Road Display 3D {APP_VERSION}
            </p>
          </div>
        </div>

        <p className="mt-4 text-[13px] leading-relaxed text-slate-300">
          ブラウザの古いキャッシュやWebGLの初期化エラーが原因の可能性があります。再読み込み、またはキャッシュ削除をお試しください。
        </p>

        <pre className="mt-3 max-h-40 overflow-auto rounded-lg border border-white/10 bg-[#0b0f14] p-3 text-[11px] font-mono-num text-rose-200 whitespace-pre-wrap break-words">
          {message || '不明なエラーが発生しました。'}
        </pre>

        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => (onRetry ? onRetry() : window.location.reload())}
            className="h-9 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 text-[13px] font-medium text-slate-950 flex items-center gap-1.5 transition cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            再読み込み
          </button>
          <button
            type="button"
            onClick={() => void clearCachesAndReload()}
            className="h-9 px-4 rounded-lg border border-white/15 bg-slate-800 hover:bg-slate-700 text-[13px] font-medium text-slate-100 flex items-center gap-1.5 transition cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            キャッシュを削除して再読込
          </button>
        </div>
      </div>
    </div>
  );
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class AppErrorBoundary extends Component<
  { children: ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Road Display 3D render error:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <ErrorFallback
          title="画面の表示中にエラーが発生しました"
          message={this.state.error.message || String(this.state.error)}
        />
      );
    }
    return this.props.children;
  }
}
