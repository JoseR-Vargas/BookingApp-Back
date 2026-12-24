import { BusinessIndexFacts, isIndexable } from './indexable-business';

/** A business that can take bookings: every condition holds. */
const open: BusinessIndexFacts = {
  slug: 'norte',
  active: true,
  isDefault: false,
  accessOpen: true,
  trialBlocked: false,
  serviceCount: 1,
};

describe('isIndexable (spec 45)', () => {
  it('indexes an active, non-default, open business with services and no trial block', () => {
    expect(isIndexable(open)).toBe(true);
  });

  it('does not index a suspended business', () => {
    expect(isIndexable({ ...open, active: false })).toBe(false);
  });

  it('does not index the default business', () => {
    expect(isIndexable({ ...open, isDefault: true })).toBe(false);
  });

  it('does not index a business the access gate keeps closed', () => {
    expect(isIndexable({ ...open, accessOpen: false })).toBe(false);
  });

  it('does not index a business that reached the cap of its trial', () => {
    expect(isIndexable({ ...open, trialBlocked: true })).toBe(false);
  });

  it('does not index a business without services', () => {
    expect(isIndexable({ ...open, serviceCount: 0 })).toBe(false);
  });
});
