import type { TenantClient } from '@fitflow/db';
import { fieldError } from '../common/zod';

/**
 * A trainer ID from the client must be an active Trainer login of this gym (foreign-key
 * checks skip RLS, so another gym's user ID would otherwise be accepted).
 */
export async function assertActiveTrainer(client: TenantClient, id: string, field = 'trainerId') {
  const trainer = await client.user.findFirst({
    where: { id, isActive: true, role: { key: 'TRAINER' } },
    select: { id: true },
  });
  if (!trainer) throw fieldError(field, 'Pick an active trainer');
}
