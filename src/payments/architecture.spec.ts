// The payments module is reusable: nothing in it may depend on the product that uses it (spec 29).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory()
      ? files(path)
      : path.endsWith('.ts')
        ? [path]
        : [];
  });

describe('the payments module', () => {
  it('imports nothing from the modules that use it', () => {
    const offenders = files(__dirname)
      .filter((path) => !path.endsWith('architecture.spec.ts'))
      .filter((path) =>
        /from '(\.\.\/)+(billing|bookings|catalog|tenancy|auth|owner|platform|signup)\//.test(
          readFileSync(path, 'utf8'),
        ),
      );
    expect(offenders).toEqual([]);
  });

  it('keeps the application and domain layers free of adapters and of the network', () => {
    const offenders = files(join(__dirname, 'application'))
      .concat(files(join(__dirname, 'domain')))
      .filter((path) => !path.endsWith('.contract.ts'))
      .filter((path) =>
        /from '(\.\.\/)+infrastructure\/|fetch\(/.test(
          readFileSync(path, 'utf8'),
        ),
      );
    expect(offenders).toEqual([]);
  });
});
