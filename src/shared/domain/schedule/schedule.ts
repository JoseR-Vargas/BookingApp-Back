/** 0 = Sunday ... 6 = Saturday, matching Date.prototype.getDay(). */
export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type DaySchedule =
  | { closed: true }
  /** `open` and `close` are 'HH:mm' wall-clock strings; `close` is exclusive. */
  | {
      closed: false;
      open: string;
      close: string;
      /**
       * Start times offered that day ('HH:mm', on the 30-minute grid, inside
       * [open, close), sorted). Absent = the global start interval applies.
       */
      starts?: string[];
    }
  /**
   * The 30-minute blocks attended that day (spec 54): block starts 'HH:mm',
   * sorted, at least one, not necessarily in a row. A full day has the 48.
   * Read it through `intervalsOf`, like the variant above.
   */
  | {
      closed: false;
      blocks: string[];
      /** As above, each one inside a block. */
      starts?: string[];
    };

/** A stretch without gaps of a day, in minutes since midnight; `end` (up to 1440) is exclusive. */
export interface OpenInterval {
  start: number;
  end: number;
}

/** A stretch as 'HH:mm' times; `close` is '24:00' at the end of the day. */
export interface OpenHours {
  open: string;
  close: string;
}

export interface WeeklySchedule {
  weekly: Record<DayOfWeek, DaySchedule>;
  slotIntervalMinutes: number;
  /** Minutes between the start times offered to the public; a multiple of 30. */
  startIntervalMinutes: number;
}
