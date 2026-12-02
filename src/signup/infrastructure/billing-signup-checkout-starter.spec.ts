import { ok, err } from '../../shared/domain/result';
import { InvalidPlan } from '../../billing/domain/billing.errors';
import { StartCheckoutUseCase } from '../../billing/application/use-cases/start-checkout.use-case';
import { BillingSignupCheckoutStarter } from './billing-signup-checkout-starter';

const build = (execute: jest.Mock) =>
  new BillingSignupCheckoutStarter({
    execute,
  } as unknown as StartCheckoutUseCase);

describe('BillingSignupCheckoutStarter (spec 35)', () => {
  it('asks for the plan with the email of the owner and answers the payment page', async () => {
    const execute = jest.fn().mockResolvedValue(
      ok({
        checkoutUrl: 'https://pay.example/c',
        externalPaymentId: 'pre_1',
      }),
    );
    expect(
      await build(execute).start({ planId: 'pro', email: 'ana@example.com' }),
    ).toBe('https://pay.example/c');
    expect(execute).toHaveBeenCalledWith({
      planId: 'pro',
      payerEmail: 'ana@example.com',
    });
  });

  it('answers null, and does not reject, when billing refuses', async () => {
    const execute = jest.fn().mockResolvedValue(err(new InvalidPlan('x')));
    expect(
      await build(execute).start({ planId: 'pro', email: 'a@b.co' }),
    ).toBeNull();
  });

  it('answers null, and does not reject, when the gateway fails', async () => {
    const execute = jest
      .fn()
      .mockRejectedValue(
        new Error('Both payer and collector must be real or test users'),
      );
    expect(
      await build(execute).start({ planId: 'pro', email: 'a@b.co' }),
    ).toBeNull();
  });
});
