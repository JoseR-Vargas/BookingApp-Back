import { AdminUser } from '../../domain/admin-user';

/** Who an authenticated admin request is: always an account (spec 41 removed the shared key). */
export type AdminActor = { kind: 'session'; user: AdminUser };

/** The part of the request the guard and the session controller share. */
export interface AdminRequest {
  headers: Record<string, string | string[] | undefined>;
  method?: string;
  adminActor?: AdminActor;
}
