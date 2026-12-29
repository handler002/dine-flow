import type { OperatingHour, Restaurant } from '@prisma/client';

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export interface ZonedClock {
  dayOfWeek: number; // 0 (Sun) .. 6 (Sat)
  minutesSinceMidnight: number; // 0 .. 1439
  businessDate: Date; // UTC midnight representing local YYYY-MM-DD
}

export function getZonedClock(timezone: string, now: Date = new Date()): ZonedClock {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone || 'Asia/Kolkata',
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(now);
  const map = new Map<string, string>();
  for (const part of parts) {
    map.set(part.type, part.value);
  }

  const weekdayStr = map.get('weekday') ?? 'Sun';
  const dayOfWeek = WEEKDAY_MAP[weekdayStr] ?? 0;
  const rawHour = Number(map.get('hour') ?? '0');
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map.get('minute') ?? '0');
  const year = Number(map.get('year') ?? now.getUTCFullYear());
  const month = Number(map.get('month') ?? now.getUTCMonth() + 1);
  const day = Number(map.get('day') ?? now.getUTCDate());

  return {
    dayOfWeek,
    minutesSinceMidnight: hour * 60 + minute,
    businessDate: new Date(Date.UTC(year, month - 1, day)),
  };
}

/**
 * Compute exact UTC start and end timestamps corresponding to [fromDateStr 00:00:00, toDateStr 23:59:59.999]
 * in the given IANA timezone (e.g. Asia/Kolkata = UTC+05:30).
 */
export function getUtcRangeForLocalDates(
  timezone: string,
  fromDateStr?: string,
  toDateStr?: string
): { start: Date; end: Date; fromLabel: string; toLabel: string } {
  const localToday = getZonedClock(timezone).businessDate;
  const fromLabel = fromDateStr ?? localToday.toISOString().slice(0, 10);
  const toLabel = toDateStr ?? fromLabel;

  const toUtcStartOfLocalDay = (dateStr: string): Date => {
    const [y, m, d] = dateStr.split('-').map(Number);
    if (!y || !m || !d || Number.isNaN(y) || Number.isNaN(m) || Number.isNaN(d)) {
      throw new Error(`Invalid date "${dateStr}". Expected YYYY-MM-DD.`);
    }
    const utcGuess = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
    // Determine local wall-clock time at utcGuess and shift by the offset
    const zonedAtGuess = getZonedClock(timezone, utcGuess);
    const guessLocalDayMs = zonedAtGuess.businessDate.getTime();
    const targetDayMs = Date.UTC(y, m - 1, d);
    const dayDiffMinutes = Math.round((guessLocalDayMs - targetDayMs) / 60000);
    const offsetMinutes = dayDiffMinutes + zonedAtGuess.minutesSinceMidnight;
    return new Date(utcGuess.getTime() - offsetMinutes * 60000);
  };

  const start = toUtcStartOfLocalDay(fromLabel);
  const nextDayDate = new Date(`${toLabel}T00:00:00.000Z`);
  nextDayDate.setUTCDate(nextDayDate.getUTCDate() + 1);
  const endExclusive = toUtcStartOfLocalDay(nextDayDate.toISOString().slice(0, 10));

  return {
    start,
    end: new Date(endExclusive.getTime() - 1),
    fromLabel,
    toLabel,
  };
}

export interface StoreAvailability {
  is_open_now: boolean;
  is_paused: boolean;
  pause_message: string | null;
  next_open_label: string | null;
}

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function formatMinutes12h(minutesSinceMidnight: number): string {
  const normalized = ((minutesSinceMidnight % 1440) + 1440) % 1440;
  const hour24 = Math.floor(normalized / 60);
  const minute = normalized % 60;
  const period = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${period}`;
}

function findNextOpenLabel(
  operatingHours: readonly Pick<
    OperatingHour,
    'day_of_week' | 'open_time_minutes' | 'close_time_minutes' | 'is_closed'
  >[],
  clock: ZonedClock
): string | null {
  for (let offset = 0; offset < 7; offset++) {
    const day = (clock.dayOfWeek + offset) % 7;
    const candidates = operatingHours
      .filter((slot) => {
        if (slot.day_of_week !== day || slot.is_closed) return false;
        if (offset === 0) {
          return slot.open_time_minutes > clock.minutesSinceMidnight;
        }
        return true;
      })
      .sort((a, b) => a.open_time_minutes - b.open_time_minutes);

    if (candidates.length > 0) {
      const dayText =
        offset === 0
          ? 'today'
          : offset === 1
            ? 'tomorrow'
            : DAY_LABELS[day];
      return `Opens ${dayText} at ${formatMinutes12h(candidates[0].open_time_minutes)}`;
    }
  }
  return null;
}

export function evaluateStoreAvailability(
  restaurant: Pick<Restaurant, 'timezone' | 'is_paused' | 'pause_message' | 'pause_until'>,
  operatingHours: readonly Pick<
    OperatingHour,
    'day_of_week' | 'open_time_minutes' | 'close_time_minutes' | 'is_closed'
  >[],
  now: Date = new Date()
): StoreAvailability {
  const isPausedActive =
    restaurant.is_paused &&
    (!restaurant.pause_until || restaurant.pause_until > now);

  if (isPausedActive) {
    return {
      is_open_now: false,
      is_paused: true,
      pause_message:
        restaurant.pause_message ??
        'Restaurant has temporarily paused new orders.',
      next_open_label: null,
    };
  }

  // If no operating hours configured yet, treat as closed
  if (operatingHours.length === 0) {
    return {
      is_open_now: false,
      is_paused: false,
      pause_message: null,
      next_open_label: null,
    };
  }

  const clock = getZonedClock(restaurant.timezone, now);
  const prevDay = (clock.dayOfWeek + 6) % 7;

  // 1. Check today's regular slots (e.g. 11:00 -> 23:30 or 11:00 -> 26:00)
  const openInTodaySlot = operatingHours.some(
    (slot) =>
      slot.day_of_week === clock.dayOfWeek &&
      !slot.is_closed &&
      clock.minutesSinceMidnight >= slot.open_time_minutes &&
      clock.minutesSinceMidnight < slot.close_time_minutes
  );

  if (openInTodaySlot) {
    return {
      is_open_now: true,
      is_paused: false,
      pause_message: null,
      next_open_label: null,
    };
  }

  // 2. Check yesterday's post-midnight spillover (close_time_minutes > 1440)
  const spilloverMinutes = clock.minutesSinceMidnight + 1440;
  const openInPrevDaySpillover = operatingHours.some(
    (slot) =>
      slot.day_of_week === prevDay &&
      !slot.is_closed &&
      slot.close_time_minutes > 1440 &&
      spilloverMinutes >= slot.open_time_minutes &&
      spilloverMinutes < slot.close_time_minutes
  );

  return {
    is_open_now: openInPrevDaySpillover,
    is_paused: false,
    pause_message: null,
    next_open_label: openInPrevDaySpillover
      ? null
      : findNextOpenLabel(operatingHours, clock),
  };
}
