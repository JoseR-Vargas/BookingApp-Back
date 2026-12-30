// ===== MÓDULO DE RECORDATORIOS =====
// Composition root of the reminders (spec 24): the only place where its ports
// are bound to adapters. It reads the bookings of the business, its settings
// and its plan, and sends the reminders through WhatsApp or email.

import { Module } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import { BookingsModule } from '../bookings/bookings.module';
import { BillingModule } from '../billing/billing.module';
import { EmailModule } from '../email/email.module';
import { CLOCK } from '../shared/application/clock.port';
import { SystemClock } from '../shared/infrastructure/system.clock';
import { TenancyModule } from '../tenancy/tenancy.module';
import { BUSINESS_TIME } from './application/ports/business-time.port';
import {
  MESSAGE_SENDERS,
  MessageSender,
  MessageSenders,
} from './application/ports/message-sender.port';
import { REMINDER_PLAN } from './application/ports/reminder-plan.port';
import {
  REMINDERS_ROUND_LOG,
  REMINDERS_ROUND_POLICY,
  REMINDER_ROUND_LOCK,
} from './application/ports/reminder-round-lock.port';
import { GetReminderSettingsUseCase } from './application/use-cases/get-reminder-settings.use-case';
import { SaveReminderSettingsUseCase } from './application/use-cases/save-reminder-settings.use-case';
import { RunRemindersRoundUseCase } from './application/use-cases/run-reminders-round.use-case';
import { SendDueRemindersUseCase } from './application/use-cases/send-due-reminders.use-case';
import { SendReminderUseCase } from './application/use-cases/send-reminder.use-case';
import { RemindersRunController } from './infrastructure/http/reminders-run.controller';
import { RemindersController } from './infrastructure/http/reminders.controller';
import { reminderRoundLockOn } from './infrastructure/lock/mongo-reminder-round-lock';
import { EmailMessageSender } from './infrastructure/messaging/email-message-sender';
import { selectMessageSenders } from './infrastructure/messaging/message-sender.factory';
import { BillingReminderPlan } from './infrastructure/plan/billing-reminder-plan';
import { NestRemindersRoundLog } from './infrastructure/scheduler/nest-reminders-round-log';
import { remindersRoundPolicy } from './infrastructure/scheduler/reminders-round-policy';
import { RemindersScheduler } from './infrastructure/scheduler/reminders-scheduler';
import { SystemBusinessTime } from './infrastructure/time/system-business-time';

@Module({
  imports: [
    // The bookings of the business, its cancel links and its plan.
    BookingsModule,
    BillingModule,
    TenancyModule,
    // The mailer and the public URL of the app.
    EmailModule,
  ],
  controllers: [RemindersController, RemindersRunController],
  providers: [
    { provide: CLOCK, useClass: SystemClock },
    { provide: BUSINESS_TIME, useClass: SystemBusinessTime },
    // One sender per channel; the use case picks the one the client needs.
    {
      provide: MESSAGE_SENDERS,
      inject: [EmailMessageSender],
      useFactory: (email: MessageSender): MessageSenders =>
        selectMessageSenders(process.env, { email }),
    },
    { provide: REMINDER_PLAN, useClass: BillingReminderPlan },
    EmailMessageSender,
    BillingReminderPlan,
    GetReminderSettingsUseCase,
    SaveReminderSettingsUseCase,
    SendReminderUseCase,
    SendDueRemindersUseCase,
    // One round at a time across every instance, within the time budget (spec 46).
    {
      provide: REMINDER_ROUND_LOCK,
      useFactory: (connection: Connection) => reminderRoundLockOn(connection),
      inject: [getConnectionToken()],
    },
    {
      provide: REMINDERS_ROUND_POLICY,
      useFactory: () => remindersRoundPolicy(),
    },
    { provide: REMINDERS_ROUND_LOG, useClass: NestRemindersRoundLog },
    RunRemindersRoundUseCase,
    // The timer of the rounds where the process stays alive (not in serverless).
    RemindersScheduler,
  ],
  exports: [SendDueRemindersUseCase],
})
export class RemindersModule {}
