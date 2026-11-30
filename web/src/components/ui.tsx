import {
  AppWindow,
  Code2,
  Globe,
  Lock,
  MessagesSquare,
  Monitor,
  Music2,
  Palette,
  FileText,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { AppCategory } from '../api';

const CATEGORY_ICONS: Record<AppCategory, LucideIcon> = {
  development: Code2,
  browser: Globe,
  communication: MessagesSquare,
  design: Palette,
  productivity: FileText,
  media: Music2,
  system: Monitor,
  other: AppWindow,
};

export const CATEGORY_LABELS: Record<AppCategory, string> = {
  development: 'Development',
  browser: 'Browser',
  communication: 'Communication',
  design: 'Design',
  productivity: 'Productivity',
  media: 'Media',
  system: 'System',
  other: 'Other',
};

export function AppIcon({ category, locked, size = 'md' }: { category: AppCategory; locked?: boolean; size?: 'sm' | 'md' }) {
  const Icon = locked ? Lock : CATEGORY_ICONS[category] ?? AppWindow;
  const box = size === 'sm' ? 'h-7 w-7 rounded-lg' : 'h-9 w-9 rounded-xl';
  const icon = size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';
  return (
    <span
      className={`${box} inline-flex shrink-0 items-center justify-center border border-slate-200 bg-slate-50 text-slate-600`}
      title={locked ? 'Screen locked' : CATEGORY_LABELS[category]}
    >
      <Icon className={icon} strokeWidth={2} aria-hidden />
    </span>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <section
      className={`rounded-2xl border border-slate-200/80 bg-white/90 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-12px_rgba(15,23,42,0.08)] backdrop-blur ${className}`}
    >
      {children}
    </section>
  );
}

export function CardHeader({
  icon: Icon,
  title,
  subtitle,
  action,
}: {
  icon: LucideIcon;
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
      <div className="flex min-w-0 items-start gap-3">
        <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
          <Icon className="h-4 w-4" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-slate-900">{title}</h2>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

export function StatePill({ state, locked }: { state: 'ACTIVE' | 'IDLE'; locked?: boolean }) {
  if (locked) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
        <Lock className="h-3 w-3" aria-hidden /> Locked
      </span>
    );
  }
  return state === 'ACTIVE' ? (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-medium text-blue-700">
      <span className="h-1.5 w-1.5 rounded-full bg-blue-600" aria-hidden /> Active
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
      <span className="h-1.5 w-1.5 rounded-full bg-slate-400" aria-hidden /> Idle
    </span>
  );
}

export function EmptyState({ icon: Icon, title, body }: { icon: LucideIcon; title: string; body: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500">
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <p className="text-sm font-medium text-slate-800">{title}</p>
      <p className="max-w-sm text-xs text-slate-500">{body}</p>
    </div>
  );
}
