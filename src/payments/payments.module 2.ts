// ===== PAYMENTS MODULE =====
// Composition root of the payment gateway (spec 29): the only place where its port is bound to an
// adapter. It knows nothing about plans, businesses or bookings: another product can import it as
// it is. `PAYMENT_GATEWAY` picks the adapter; a bad value (or a real gateway without credentials)
// throws here, at startup.
import { Logger, Module } from '@nestjs/common';
import { PAYMENT_GATEWAY } from './application/ports/payment-gateway.port';
import { selectPaymentGateway } from './infrastructure/payment-gateway.factory';

@Module({
  providers: [
    {
      provide: PAYMENT_GATEWAY,
      useFactory: () => {
        const logger = new Logger('PaymentsModule');
        return selectPaymentGateway(process.env, {
          warn: (message) => logger.warn(message),
        });
      },
    },
  ],
  exports: [PAYMENT_GATEWAY],
})
export class PaymentsModule {}
