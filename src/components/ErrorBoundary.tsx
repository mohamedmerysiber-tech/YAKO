import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let display = error.message || 'Une erreur inattendue est survenue.';
    try {
      const parsed = JSON.parse(display) as { error?: string; operationType?: string };
      if (parsed.error) {
        display = `Erreur base de données (${parsed.operationType || 'opération'}) : ${parsed.error}`;
      }
    } catch {
      // keep raw message
    }
    return { hasError: true, message: display };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#F5F2EB] dark:bg-[#161615] text-[#1A1917] dark:text-[#F1EFEA]">
          <div className="max-w-md w-full rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1F1F1D] p-6 shadow-sm">
            <div className="flex items-center gap-3 text-[#E86F2C] mb-3">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h2 className="text-lg font-semibold">Oups, YAKO a rencontré un souci</h2>
            </div>
            <p className="text-sm text-[#5E5B55] dark:text-[#A8A49E] mb-5 break-words">
              {this.state.message}
            </p>
            <button
              onClick={() => window.location.reload()}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-[#E86F2C] text-white font-medium text-sm hover:bg-[#D45F20] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Recharger l&apos;application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
