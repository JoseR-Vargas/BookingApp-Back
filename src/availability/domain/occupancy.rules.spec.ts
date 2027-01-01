import {
  blocksOf,
  datesSharingBlocks,
  freeStartTimes,
  occupiedSlots,
  slotsFrom,
  windowSlots,
} from './occupancy.rules';

const day = ['09:00', '09:30', '10:00', '10:30'];

describe('occupancy rules (moved from the calculator)', () => {
  it('occupiedSlots unions the slots of every booking', () => {
    expect(
      occupiedSlots([{ slots: ['09:00'] }, { slots: ['09:00', '10:00'] }]),
    ).toEqual(new Set(['09:00', '10:00']));
  });

  it('freeStartTimes needs `required` contiguous free slots', () => {
    expect(freeStartTimes(day, new Set(['09:30']), 2, 30)).toEqual(['10:00']);
    expect(freeStartTimes(day, new Set(), 4, 30)).toEqual(['09:00']);
  });

  it('windowSlots answers the occupied window, or null when it does not fit', () => {
    expect(windowSlots(day, '09:30', 2, 30)).toEqual(['09:30', '10:00']);
    expect(windowSlots(day, '10:30', 2, 30)).toBeNull();
  });
});

describe('blocks past midnight (spec 57)', () => {
  const night = {
    date: '2026-12-31',
    slots: ['23:30', '24:00', '24:30'],
  };

  it('a window runs into the next day', () => {
    expect(windowSlots(['23:00', '23:30', '24:00'], '23:30', 2, 30)).toEqual([
      '23:30',
      '24:00',
    ]);
  });

  it('a date shares blocks with the day before and the day after', () => {
    expect(datesSharingBlocks('2027-01-01')).toEqual([
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
  });

  it.each([
    ['its own day', '2026-12-31', ['23:30', '24:00', '24:30']],
    ['the next day', '2027-01-01', ['00:00', '00:30']],
    ['the day before', '2026-12-30', ['47:30', '48:00', '48:30']],
  ])('reads the slots of a booking from %s', (_, date, slots) => {
    expect(slotsFrom(date, night)).toEqual(slots);
  });

  it('writes each block with its real date', () => {
    expect(blocksOf(night)).toEqual([
      '2026-12-31T23:30',
      '2027-01-01T00:00',
      '2027-01-01T00:30',
    ]);
  });
});
