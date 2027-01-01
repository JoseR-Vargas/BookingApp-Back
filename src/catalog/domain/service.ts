import { ServicePricing } from '../../shared/domain/service-pricing';

export interface Service {
  id: string;
  name: string;
  description: string;
  /** By the hour (spec 56): the price of ONE hour. */
  price: number;
  /** Minutes. By the hour: the minimum a client books. */
  duration: number;
  pricing: ServicePricing;
  /** Minutes, only by the hour: the maximum a client books. */
  maxDuration: number | null;
  /** Ids of the professionals that offer the service. */
  professionals: string[];
  icon: string;
  active: boolean;
}

/** Everything a new service is stored with, but its id. */
export type NewService = Omit<Service, 'id'>;

/** The fields an edit may change. */
export type ServicePatch = Partial<
  Pick<
    Service,
    | 'name'
    | 'description'
    | 'price'
    | 'duration'
    | 'pricing'
    | 'maxDuration'
    | 'professionals'
    | 'active'
  >
>;
