import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { INVALID_INPUT_MESSAGE, parseInput } from './parse-input';

const schema = z.object({
  name: z.string().max(5),
  notes: z.string().max(3).optional(),
  nested: z.object({ id: z.string() }).optional(),
});

/** What `parseInput` threw, as the HTTP body Nest would send. */
const failureOf = (input: unknown): unknown => {
  try {
    parseInput(schema, input);
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    return (error as BadRequestException).getResponse();
  }
  throw new Error('parseInput accepted the input');
};

describe('parseInput (spec 42, S1)', () => {
  it('answers the typed value and drops the unknown keys', () => {
    expect(
      parseInput(schema, { name: 'Ana', extra: 'x', $where: '1' }),
    ).toEqual({ name: 'Ana' });
  });

  it('answers 400 with the general message and the field names only', () => {
    expect(failureOf({ name: 'too long', notes: 'long' })).toEqual({
      statusCode: 400,
      message: INVALID_INPUT_MESSAGE,
      fields: ['name', 'notes'],
    });
    expect(INVALID_INPUT_MESSAGE).toBe('Datos inválidos.');
  });

  it('refuses an object where a text goes ({"$gt": ""})', () => {
    expect(failureOf({ name: { $gt: '' } })).toEqual({
      statusCode: 400,
      message: 'Datos inválidos.',
      fields: ['name'],
    });
  });

  it('names a nested problem by its own field name, once (like `phone` inside `client`)', () => {
    expect(
      failureOf({ name: 'too long', nested: { id: { $ne: null } } }),
    ).toEqual({
      statusCode: 400,
      message: 'Datos inválidos.',
      fields: ['name', 'id'],
    });
    expect(failureOf({ name: 1, notes: 2, nested: { id: 3 } })).toEqual(
      expect.objectContaining({ fields: ['name', 'notes', 'id'] }),
    );
  });

  it('answers 400 without fields when the input is not an object', () => {
    expect(failureOf('[1,2]')).toEqual({
      statusCode: 400,
      message: 'Datos inválidos.',
      fields: [],
    });
  });
});
