import { useCallback, useEffect, useRef, useState } from 'react';
import type { Summary, Timeline } from './api';

/**
 * Loads summary + timeline for a date and refreshes it on an interval while
 * the date is today. Stale responses for a previously selected date are dropped.
 */
export function useDayData(
  key: string | null,
  date: string,
  today: string,
  fetcher: (date: string) => Promise<[Summary, Timeline]>,
  refreshMs = 15_000,
) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const current = useRef('');
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const reload = useCallback(async () => {
    const token = `${key}|${date}`;
    try {
      const [s, t] = await fetcherRef.current(date);
      if (current.current !== token) return;
      setSummary(s);
      setTimeline(t);
      setError(null);
    } catch (err) {
      if (current.current === token) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (current.current === token) setLoading(false);
    }
  }, [key, date]);

  useEffect(() => {
    current.current = `${key}|${date}`;
    setSummary(null);
    setTimeline(null);
    setError(null);
    if (key === null) return;
    setLoading(true);
    void reload();
    if (date !== today) return;
    const id = setInterval(() => void reload(), refreshMs);
    return () => clearInterval(id);
  }, [key, date, today, reload, refreshMs]);

  return { summary, timeline, loading, error, reload };
}
