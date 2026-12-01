import { ForbiddenException, Injectable } from '@nestjs/common';
import { forTenant, tenantTransaction, type Prisma, type TenantClient } from '@fitflow/db';
import { todayIn } from '@fitflow/shared';
import { currentContext } from '../common/request-context';
import { PrismaService } from './prisma.service';

/**
 * Gym-scoped database access for the current request. Every query is limited to the
 * caller's gym by the app (gymId injection) and by PostgreSQL row-level security.
 */
@Injectable()
export class TenantDbService {
  constructor(private readonly prisma: PrismaService) {}

  /** Gym id of the current request; throws 403 for callers without a gym (e.g. super-admin). */
  get gymId(): string {
    const gymId = currentContext().gymId;
    if (!gymId) throw new ForbiddenException('This action needs a gym context');
    return gymId;
  }

  /** Prisma client scoped to the current gym (cached for the request). */
  get client(): TenantClient {
    const ctx = currentContext();
    const gymId = this.gymId;
    ctx.tenantClient ??= forTenant(this.prisma, gymId);
    return ctx.tenantClient as TenantClient;
  }

  /** The gym's time zone (e.g. "Asia/Kolkata"), cached for the request. */
  async timezone(): Promise<string> {
    const ctx = currentContext();
    if (!ctx.gymTimezone) {
      // Gym is the tenant itself (no RLS), so the raw client is fine for this one lookup.
      const gym = await this.prisma.gym.findUniqueOrThrow({
        where: { id: this.gymId },
        select: { timezone: true },
      });
      ctx.gymTimezone = gym.timezone;
    }
    return ctx.gymTimezone;
  }

  /** Today's date ("YYYY-MM-DD") in the gym's time zone, cached for the request. */
  async today(): Promise<string> {
    const ctx = currentContext();
    ctx.gymToday ??= todayIn(await this.timezone());
    return ctx.gymToday;
  }

  /**
   * Interactive transaction under RLS for the current gym. Inside `fn`, gymId is NOT
   * auto-injected: pass `this.gymId` explicitly in where/data.
   */
  transaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return tenantTransaction(this.prisma, this.gymId, fn);
  }
}
