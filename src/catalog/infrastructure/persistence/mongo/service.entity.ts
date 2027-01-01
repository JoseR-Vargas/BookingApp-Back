import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { ServicePricing } from '../../../../shared/domain/service-pricing';
import { tenantScopePlugin } from '../../../../shared/infrastructure/mongo/tenant-scope.plugin';

/** A bookable service stored in the `services` collection. */
@Schema({ collection: 'services', versionKey: false })
export class ServiceRecord {
  /** Slug generated from the name; unique and immutable. */
  @Prop({ type: String, required: true })
  id: string;

  @Prop({ type: String, required: true })
  name: string;

  @Prop({ type: String, default: '' })
  description: string;

  /** Integer >= 0. By the hour (spec 56): the price of one hour. */
  @Prop({ type: Number, required: true })
  price: number;

  /** Minutes, integer between 5 and 480; by the hour, the minimum. */
  @Prop({ type: Number, required: true })
  duration: number;

  /** Absent in the services stored before spec 56: a fixed price. */
  @Prop({ type: String, required: false })
  pricing?: ServicePricing;

  /** Minutes: the maximum of a service by the hour. */
  @Prop({ type: Number, required: false })
  maxDuration?: number | null;

  /** Ids of the professionals that offer this service. */
  @Prop({ type: [String], default: [] })
  professionals: string[];

  @Prop({ type: String, default: 'fas fa-star' })
  icon: string;

  @Prop({ type: Boolean, default: true })
  active: boolean;

  /** The business this document belongs to (spec 18). */
  @Prop({ type: Types.ObjectId, required: false, index: true })
  tenantId?: Types.ObjectId;
}

export const ServiceSchema = SchemaFactory.createForClass(ServiceRecord);

// Every document belongs to a business, and every query is filtered by it (spec 18).
tenantScopePlugin(ServiceSchema);

ServiceSchema.index({ tenantId: 1, id: 1 }, { unique: true });
