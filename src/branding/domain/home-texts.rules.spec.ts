import { validateHomeTexts } from './home-texts.rules';

const messageOf = (draft: Parameters<typeof validateHomeTexts>[0]) => {
  const result = validateHomeTexts(draft);
  return result.ok ? null : result.error.message;
};

const valueOf = (draft: Parameters<typeof validateHomeTexts>[0]) => {
  const result = validateHomeTexts(draft);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

describe('validateHomeTexts', () => {
  it('trims the texts and leaves out the empty ones', () => {
    expect(
      valueOf({
        heroTitle: '  Canchas Norte ',
        heroSubtitle: '   ',
        servicesTitle: '',
        footerTagline: null,
      }),
    ).toEqual({ heroTitle: 'Canchas Norte' });
    expect(valueOf({})).toEqual({});
  });

  it('keeps each card in its place, and no cards when all are empty', () => {
    expect(
      valueOf({ cards: [{ title: ' ' }, { title: 'Pádel', text: '' }] }),
    ).toEqual({ cards: [{}, { title: 'Pádel' }, {}] });
    expect(valueOf({ cards: [{ title: '' }, {}, { text: ' ' }] })).toEqual({});
  });

  it.each([
    ['heroEyebrow', 40, 'Etiqueta'],
    ['heroTitle', 60, 'Título'],
    ['heroSubtitle', 200, 'Bajada'],
    ['reserveButton', 30, 'Botón de la cabecera'],
    ['servicesTitle', 60, 'Título de la sección'],
    ['servicesSubtitle', 120, 'Bajada de la sección'],
    ['servicesButton', 30, 'Botón de la sección'],
    ['footerTagline', 80, 'Lema del pie'],
  ])('%s takes up to %i characters', (field, max, label) => {
    expect(messageOf({ [field]: 'a'.repeat(max) })).toBeNull();
    expect(messageOf({ [field]: 'a'.repeat(max + 1) })).toBe(
      `"${label}" puede tener hasta ${max} caracteres.`,
    );
  });

  it('limits the title and the text of each card, naming the card', () => {
    const at = (card: object) => messageOf({ cards: [{}, {}, card] });
    expect(at({ title: 'a'.repeat(40), text: 'a'.repeat(160) })).toBeNull();
    expect(at({ title: 'a'.repeat(41) })).toBe(
      '"Título de la tarjeta 3" puede tener hasta 40 caracteres.',
    );
    expect(at({ text: 'a'.repeat(161) })).toBe(
      '"Texto de la tarjeta 3" puede tener hasta 160 caracteres.',
    );
  });

  it('refuses control characters and keeps markup as plain text', () => {
    expect(messageOf({ heroTitle: 'a\u0000b' })).toBe(
      '"Título" tiene caracteres no permitidos.',
    );
    expect(messageOf({ heroTitle: 'dos\nlíneas' })).toBe(
      '"Título" tiene caracteres no permitidos.',
    );
    for (const separator of ['\u2028', '\u2029']) {
      expect(messageOf({ heroTitle: `a${separator}b` })).toBe(
        '"Título" tiene caracteres no permitidos.',
      );
    }
    expect(valueOf({ heroTitle: '<script>alert(1)</script>' })).toEqual({
      heroTitle: '<script>alert(1)</script>',
    });
  });
});
