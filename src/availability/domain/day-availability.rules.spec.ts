import { SEED_SCHEDULE } from '../../catalog/domain/seed-schedule';
import { WeeklySchedule } from '../../shared/domain/schedule/schedule';
import {
  AvailabilityLocation,
  ServiceSelection,
  locationAgenda,
} from './availability';
import {
  checkDate,
  dayAvailability,
  isClosedDay,
} from './day-availability.rules';

// 2026-10-19 is a Monday, 2026-10-18 a Sunday.
const MONDAY = '2026-10-19';
const SUNDAY = '2026-10-18';

const location = (
  schedule: WeeklySchedule = SEED_SCHEDULE,
): AvailabilityLocation => ({
  id: 'principal',
  name: 'Principal',
  schedule,
});

const selection = (totalDuration = 30): ServiceSelection => ({
  mode: 'professional',
  services: [{ id: 'corte', name: 'Corte', duration: totalDuration }],
  professionals: [
    { id: 'ana', name: 'Ana' },
    { id: 'beto', name: 'Beto' },
  ],
  totalDuration,
});

describe('checkDate', () => {
  it('answers the day of week of a real calendar date', () => {
    expect(checkDate(MONDAY)).toEqual({ ok: true, value: 1 });
    expect(checkDate(SUNDAY)).toEqual({ ok: true, value: 0 });
  });

  it.each([
    undefined,
    null,
    42,
    ['2026-10-19'],
    '',
    'abc',
    '2026-13-40',
    '2026-02-30',
  ])('fails with InvalidDate for %p', (value) => {
    const result = checkDate(value);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toBe('date must be a valid YYYY-MM-DD date');
      expect(result.error.kind).toBe('validation');
    }
  });
});

describe('isClosedDay', () => {
  it('is true for a closed day and false for an open one', () => {
    expect(isClosedDay(0, SEED_SCHEDULE)).toBe(true);
    expect(isClosedDay(1, SEED_SCHEDULE)).toBe(false);
  });
});

describe('dayAvailability', () => {
  it('lists the free starts of each professional, in the shape the API sends', () => {
    const result = dayAvailability({
      date: MONDAY,
      dayOfWeek: 1,
      location: location(),
      selection: selection(60),
      occupied: [{ professionalId: 'ana', slots: ['10:00', '10:30'] }],
    });

    expect(Object.keys(result)).toEqual([
      'date',
      'closed',
      'mode',
      'location',
      'services',
      'totalDuration',
      'professionals',
    ]);
    expect(result.closed).toBe(false);
    expect(result.location).toEqual({ id: 'principal', name: 'Principal' });
    expect(result.services).toEqual([
      { id: 'corte', name: 'Corte', duration: 60 },
    ]);
    expect(result.totalDuration).toBe(60);
    const [ana, beto] = result.professionals;
    expect(ana.id).toBe('ana');
    expect(ana.slots).not.toContain('09:30');
    expect(ana.slots).not.toContain('10:00');
    expect(ana.slots).not.toContain('10:30');
    expect(ana.slots).toContain('09:00');
    expect(ana.slots).toContain('11:00');
    expect(beto.slots[0]).toBe('09:00');
    expect(beto.slots).toContain('10:00');
  });

  it('occupancy of a professional does not block another one', () => {
    const result = dayAvailability({
      date: MONDAY,
      dayOfWeek: 1,
      location: location(),
      selection: selection(),
      occupied: [{ professionalId: 'ghost', slots: ['09:00'] }],
    });
    expect(result.professionals.map((p) => p.slots[0])).toEqual([
      '09:00',
      '09:00',
    ]);
  });

  it('a closed day has no slots', () => {
    const result = dayAvailability({
      date: SUNDAY,
      dayOfWeek: 0,
      location: location(),
      selection: selection(),
      occupied: [],
    });
    expect(result.closed).toBe(true);
    expect(result.professionals).toEqual([
      { id: 'ana', name: 'Ana', slots: [] },
      { id: 'beto', name: 'Beto', slots: [] },
    ]);
  });

  it('keeps only the starts the schedule offers (starts of the day)', () => {
    const schedule: WeeklySchedule = {
      ...SEED_SCHEDULE,
      weekly: {
        ...SEED_SCHEDULE.weekly,
        1: {
          closed: false,
          open: '09:00',
          close: '20:00',
          starts: ['09:00', '12:00'],
        },
      },
    };
    const result = dayAvailability({
      date: MONDAY,
      dayOfWeek: 1,
      location: location(schedule),
      selection: selection(),
      occupied: [{ professionalId: 'ana', slots: ['12:00'] }],
    });
    expect(result.professionals.map((p) => p.slots)).toEqual([
      ['09:00'],
      ['09:00', '12:00'],
    ]);
  });
});

describe('dayAvailability of services without professional (spec 52)', () => {
  const result = dayAvailability({
    date: MONDAY,
    dayOfWeek: 1,
    location: location(),
    selection: {
      mode: 'location',
      services: [{ id: 'cancha', name: 'Cancha', duration: 60 }],
      professionals: [],
      totalDuration: 60,
    },
    occupied: [
      { professionalId: locationAgenda('principal'), slots: ['10:00'] },
      { professionalId: locationAgenda('centro'), slots: ['15:00'] },
      { professionalId: 'ana', slots: ['12:00'] },
    ],
  });

  it('answers the free starts of the location, without professionals', () => {
    expect(result.mode).toBe('location');
    expect(result.professionals).toEqual([]);
    expect(result.times?.[0]).toEqual({ time: '09:00', professionals: [] });
  });

  it('only the bookings without professional of that location block', () => {
    const times = result.times?.map(({ time }) => time);
    expect(times).not.toContain('09:30');
    expect(times).not.toContain('10:00');
    expect(times).toEqual(expect.arrayContaining(['12:00', '15:00']));
  });
});

describe('dayAvailability of a day of blocks (spec 54)', () => {
  const blocks = (...ranges: [number, number][]): string[] =>
    ranges.flatMap(([from, to]) =>
      Array.from({ length: (to - from) * 2 }, (_, i) => {
        const minutes = from * 60 + i * 30;
        return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${minutes % 60 ? '30' : '00'}`;
      }),
    );
  const free = (day: string[], totalDuration: number, taken: string[] = []) => {
    const input = {
      date: MONDAY,
      dayOfWeek: 1 as const,
      location: location({
        ...SEED_SCHEDULE,
        weekly: { ...SEED_SCHEDULE.weekly, 1: { closed: false, blocks: day } },
      }),
    };
    const [ana] = dayAvailability({
      ...input,
      selection: selection(totalDuration),
      occupied: [{ professionalId: 'ana', slots: taken }],
    }).professionals;
    const { times } = dayAvailability({
      ...input,
      selection: { ...selection(totalDuration), mode: 'location' },
      occupied: [{ professionalId: locationAgenda('principal'), slots: taken }],
    });
    // The location and the professionals read the same schedule.
    expect(times?.map(({ time }) => time)).toEqual(ana.slots);
    return ana.slots;
  };
  const SPLIT = blocks([9, 12], [15, 19]);

  it('offers both stretches and nothing in the gap', () => {
    expect(free(SPLIT, 30)).toEqual(SPLIT);
  });

  it('a longer booking never crosses the gap', () => {
    const slots = free(SPLIT, 60);
    expect(slots).toEqual(expect.arrayContaining(['11:00', '15:00', '18:00']));
    expect(slots).not.toContain('11:30');
    expect(slots).not.toContain('18:30');
  });

  it('a full day offers 00:00 and 23:30, and never crosses midnight', () => {
    const FULL = blocks([0, 24]);
    expect(free(FULL, 30)).toHaveLength(48);
    const hour = free(FULL, 60);
    expect(hour[0]).toBe('00:00');
    expect(hour[hour.length - 1]).toBe('23:00');
  });

  it('bookings still block their slots', () => {
    expect(free(SPLIT, 60, ['15:30'])).not.toContain('15:00');
  });
});

describe('bookings that end the next day (spec 57)', () => {
  const ALL_DAY = Array.from(
    { length: 48 },
    (_, i) =>
      `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`,
  );
  const open = { closed: false as const, blocks: ALL_DAY };
  const scheduleWith = (tuesday: WeeklySchedule['weekly'][2]) =>
    ({
      ...SEED_SCHEDULE,
      startIntervalMinutes: 30,
      weekly: {
        0: open,
        1: open,
        2: tuesday,
        3: open,
        4: open,
        5: open,
        6: open,
      },
    }) as WeeklySchedule;
  const starts = (
    tuesday: WeeklySchedule['weekly'][2],
    minutes: number,
    slots: string[] = [],
  ) =>
    dayAvailability({
      date: MONDAY,
      dayOfWeek: 1,
      location: location(scheduleWith(tuesday)),
      selection: selection(minutes),
      occupied: [{ professionalId: 'ana', slots }],
    }).professionals[0].slots;

  it('offers every start of a day that is followed by an open one', () => {
    expect(starts(open, 340)).toEqual(ALL_DAY);
  });

  it.each([
    ['is closed', { closed: true as const }, '18:00'],
    [
      'opens later',
      { closed: false as const, open: '09:00', close: '18:00' },
      '18:00',
    ],
    [
      'closes at 02:00',
      { closed: false as const, open: '00:00', close: '02:00' },
      '20:00',
    ],
  ])('ends in time when the next day %s', (_, tuesday, last) => {
    expect(starts(tuesday, 340).at(-1)).toBe(last);
  });

  it('does not reach the next day from a day that closes before midnight', () => {
    const schedule = scheduleWith(open);
    schedule.weekly[1] = { closed: false, open: '09:00', close: '23:00' };
    const { professionals } = dayAvailability({
      date: MONDAY,
      dayOfWeek: 1,
      location: location(schedule),
      selection: selection(120),
      occupied: [],
    });
    expect(professionals[0].slots.at(-1)).toBe('21:00');
  });

  it('leaves out the starts that run into a booking of the next day', () => {
    expect(starts(open, 120, ['25:00']).slice(-2)).toEqual(['22:30', '23:00']);
  });
});
