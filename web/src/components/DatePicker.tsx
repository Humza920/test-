import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { shiftDate } from '../format';

export function DatePicker({ date, today, onChange }: { date: string; today: string; onChange: (date: string) => void }) {
  return (
    <div className="flex items-center gap-2">
      <div className="flex items-center rounded-xl border border-slate-200 bg-white shadow-sm">
        <button
          type="button"
          className="inline-flex h-9 w-9 items-center justify-center rounded-l-xl text-slate-500 hover:bg-slate-50 hover:text-slate-800"
          onClick={() => onChange(shiftDate(date, -1))}
          aria-label="Previous day"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <label className="flex h-9 items-center gap-2 border-x border-slate-200 px-3 text-sm text-slate-700">
          <CalendarDays className="h-4 w-4 text-slate-400" aria-hidden />
          <span className="sr-only">Date</span>
          <input
            type="date"
            value={date}
            max={today}
            onChange={(e) => e.target.value && onChange(e.target.value)}
            className="tabular bg-transparent text-sm outline-none"
          />
        </label>
        <button
          type="button"
          className="inline-flex h-9 w-9 items-center justify-center rounded-r-xl text-slate-500 hover:bg-slate-50 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
          onClick={() => onChange(shiftDate(date, 1))}
          disabled={date >= today}
          aria-label="Next day"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      {date !== today && (
        <button
          type="button"
          onClick={() => onChange(today)}
          className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
        >
          Today
        </button>
      )}
    </div>
  );
}
