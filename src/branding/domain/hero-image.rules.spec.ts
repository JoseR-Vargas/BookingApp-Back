import { InvalidHeroImageError } from './branding.errors';
import { MAX_IMAGE_BYTES } from './image.rules';
import { validateHeroFile, validateHeroSettings } from './hero-image.rules';

const SETTINGS_ERROR = 'El ajuste de la foto de fondo no es válido.';
const FILE_ERROR = 'La foto de fondo debe ser PNG, JPG o WebP de hasta 200 KB.';

const jpeg = (size: number): Buffer => {
  const bytes = Buffer.alloc(size);
  Buffer.from([0xff, 0xd8, 0xff]).copy(bytes);
  return bytes;
};

const messageOf = (result: { ok: boolean; error?: Error }) => {
  expect(result.ok).toBe(false);
  expect(result.error).toBeInstanceOf(InvalidHeroImageError);
  return result.error?.message;
};

describe('validateHeroSettings', () => {
  it.each(['soft', 'medium', 'strong'])(
    'accepts the intensity %s',
    (intensity) => {
      const result = validateHeroSettings({
        focus: { x: 0, y: 100, z: 5 },
        intensity,
      });
      expect(result).toEqual({
        ok: true,
        value: { focus: { x: 0, y: 100 }, intensity },
      });
    },
  );

  it.each([
    [{ focus: { x: -1, y: 0 }, intensity: 'soft' }],
    [{ focus: { x: 0, y: 101 }, intensity: 'soft' }],
    [{ focus: { x: 1.5, y: 0 }, intensity: 'soft' }],
    [{ focus: { x: '5', y: 0 }, intensity: 'soft' }],
    [{ focus: { x: 5 }, intensity: 'soft' }],
    [{ focus: null, intensity: 'soft' }],
    [{ focus: { x: 5, y: 5 }, intensity: 'toString' }],
    [{ focus: { x: 5, y: 5 } }],
  ])('rejects %j', (draft) => {
    expect(messageOf(validateHeroSettings(draft))).toBe(SETTINGS_ERROR);
  });
});

describe('validateHeroFile', () => {
  it('accepts an image of exactly 200 KB', () => {
    expect(validateHeroFile('image/jpeg', jpeg(MAX_IMAGE_BYTES)).ok).toBe(true);
  });

  it.each([
    ['too big', 'image/jpeg', jpeg(MAX_IMAGE_BYTES + 1)],
    ['empty', 'image/jpeg', Buffer.alloc(0)],
    ['of another type', 'image/png', jpeg(64)],
    ['an SVG', 'image/svg+xml', Buffer.from('<svg/>')],
  ])('rejects a file that is %s', (_case, mimeType, data) => {
    expect(messageOf(validateHeroFile(mimeType, data))).toBe(FILE_ERROR);
  });
});
