import { ScanEye } from 'lucide-react';

export function Brand({ subtitle, inverted = false }: { subtitle?: string; inverted?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-lg shadow-blue-600/25">
        <ScanEye className="h-5 w-5" aria-hidden />
      </span>
      <div className="min-w-0">
        <p className={`text-base font-semibold tracking-tight ${inverted ? 'text-white' : 'text-slate-900'}`}>WorkLens</p>
        {subtitle && <p className={`truncate text-xs ${inverted ? 'text-slate-400' : 'text-slate-500'}`}>{subtitle}</p>}
      </div>
    </div>
  );
}
