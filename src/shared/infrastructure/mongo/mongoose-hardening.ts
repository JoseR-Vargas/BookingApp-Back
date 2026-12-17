// ===== MONGOOSE ENDURECIDO =====
// A second barrier behind the zod schemas (spec 42): a filter whose value carries a `$` operator is
// wrapped in `$eq`, so a value that came from a request is matched as data, never run as a query.
// The operators the repositories write on purpose are marked with `trusted(...)` from mongoose.
import { set } from 'mongoose';

/** Turns `sanitizeFilter` on for every connection and model of the process. */
export function hardenMongoose(): void {
  set('sanitizeFilter', true);
}
