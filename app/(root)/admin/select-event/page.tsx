'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useUser } from '@clerk/nextjs';
import { ArrowLeft, CalendarDays, ScanLine } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { formatBilingualDateTime } from '@/lib/utils';

type AttendanceEvent = {
  _id: string;
  title: string;
  startDateTime: string;
  endDateTime: string;
  location: string;
  category?: { name: string };
  maxSeats: number;
  totalRegistrations: number;
  attendedUsers: number;
  cannotReciteAndWalk: number;
  isDraft?: boolean;
};

function EventRows({ events }: { events: AttendanceEvent[] }) {
  return (
    <ul className="divide-y divide-primary-100 overflow-hidden rounded-xl border border-primary-200 bg-white">
      {events.map(event => {
        const start = formatBilingualDateTime(new Date(event.startDateTime)).combined;
        const end = formatBilingualDateTime(new Date(event.endDateTime)).combined;
        return (
          <li key={event._id} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0 flex-1 basis-60 space-y-1 break-words">
              <h3 className="font-bold text-primary-900">{event.title}</h3>
              <p className="text-sm text-primary-700">
                {start.dateOnly} · {start.timeOnly} – {end.timeOnly}
                {event.isDraft && ' · 草稿 / Draft'}
              </p>
              <p className="text-sm text-primary-700">
                {[event.location, event.category?.name].filter(Boolean).join(' · ')}
              </p>
              <p className="text-xs text-primary-700">
                已报名 / Registered {event.totalRegistrations}/{event.maxSeats} · 已出席 / Attended {event.attendedUsers}
                {' · '}不能绕佛 / Cannot recite & walk {event.cannotReciteAndWalk}
              </p>
            </div>
            <Link
              href={`/admin/attendance?eventId=${event._id}`}
              aria-label={`打开报到 / Open check-in — ${event.title}`}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary-700 px-3 py-2 text-sm font-semibold text-white hover:bg-primary-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-700"
            >
              <ScanLine aria-hidden="true" className="h-4 w-4" />
              打开报到 / Open check-in
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export default function SelectEventPage() {
  const { isLoaded, user } = useUser();
  const country = user?.publicMetadata.country as string | undefined;
  const [events, setEvents] = useState<AttendanceEvent[]>([]);
  const [pastQuery, setPastQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!isLoaded) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ _: String(Date.now()) });
    if (country) params.set('country', country);
    setLoading(true);
    setFailed(false);
    async function loadEvents() {
      try {
        const response = await fetch(`/api/events/selection?${params}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('Unable to load events');
        const result = await response.json();
        if (!Array.isArray(result.data)) throw new Error('Invalid event list');
        if (!controller.signal.aborted) setEvents(result.data);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void loadEvents();
    return () => controller.abort();
  }, [isLoaded, country, retry]);

  const now = Date.now();
  const upcoming = events.filter(event => Date.parse(event.endDateTime) >= now)
    .sort((a, b) => Date.parse(a.startDateTime) - Date.parse(b.startDateTime));
  const past = events.filter(event => Date.parse(event.endDateTime) < now)
    .sort((a, b) => Date.parse(b.endDateTime) - Date.parse(a.endDateTime));
  const query = pastQuery.trim().toLowerCase();
  const matchingPast = past.filter(event => {
    const date = formatBilingualDateTime(new Date(event.startDateTime)).combined.dateOnly;
    return `${event.title} ${date} ${event.startDateTime.slice(0, 10)}`.toLowerCase().includes(query);
  });

  return (
    <div className="mx-auto my-6 max-w-4xl space-y-5 px-4 sm:px-6">
      <Link href="/admin/dashboard" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary-800 underline underline-offset-4">
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        返回管理首页 / Admin dashboard
      </Link>
      <h1 className="text-2xl font-bold text-primary-900 sm:text-3xl">选择报到活动 / Choose a check-in event</h1>
      {loading ? (
        <p role="status" className="text-primary-700">正在载入活动 / Loading events…</p>
      ) : failed ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          无法载入活动 / Could not load events.
          <button type="button" className="ml-2 min-h-11 underline" onClick={() => setRetry(value => value + 1)}>
            重试 / Retry
          </button>
        </div>
      ) : (
        <>
          <section aria-labelledby="upcoming-events">
            <h2 id="upcoming-events" className="mb-3 flex items-center gap-2 text-lg font-bold text-primary-900">
              <CalendarDays aria-hidden="true" className="h-5 w-5" />
              今天及即将举行 / Today and upcoming
            </h2>
            {upcoming.length ? <EventRows events={upcoming} /> : (
              <p className="rounded-xl border border-primary-200 bg-primary-50 p-4 text-sm text-primary-800">
                暂无即将举行的活动 / No upcoming events
              </p>
            )}
          </section>
          {past.length > 0 && (
            <details className="rounded-xl border border-primary-200 bg-primary-50 p-4">
              <summary className="min-h-11 cursor-pointer py-2 font-semibold text-primary-900">
                往期活动 / Past events
              </summary>
              <label htmlFor="past-event-search" className="mb-2 mt-3 block text-sm font-semibold text-primary-800">
                按名称或日期搜索 / Search by name or date
              </label>
              <Input id="past-event-search" type="search" value={pastQuery} onChange={event => setPastQuery(event.target.value)} className="mb-3 min-h-11 bg-white" />
              {matchingPast.length ? <EventRows events={matchingPast} /> : (
                <p role="status" className="text-sm text-primary-800">未找到活动 / No matching events</p>
              )}
            </details>
          )}
        </>
      )}
    </div>
  );
}
