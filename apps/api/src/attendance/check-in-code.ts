import { createHmac, timingSafeEqual } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';

/**
 * The member app's check-in QR: `FF1.<memberId>.<expiry seconds>.<signature>`. It changes
 * every couple of minutes, so a screenshot or a printed copy stops working soon after.
 * A desk scanner types it into the same box as a member code.
 */
const PREFIX = 'FF1.';
export const CHECK_IN_CODE_TTL_SECONDS = 120;

const sign = (secret: string, memberId: string, exp: number) =>
  createHmac('sha256', secret)
    .update(`check-in.${memberId}.${exp}`)
    .digest('base64url')
    .slice(0, 22);

export function issueCheckInCode(secret: string, memberId: string, now = Date.now()) {
  const exp = Math.floor(now / 1000) + CHECK_IN_CODE_TTL_SECONDS;
  return {
    code: `${PREFIX}${memberId}.${exp}.${sign(secret, memberId, exp)}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

/** The member ID in a valid app code; null if `code` is not an app code at all. */
export function memberIdFromCheckInCode(
  secret: string,
  code: string,
  now = Date.now(),
): string | null {
  if (!code.startsWith(PREFIX)) return null;
  const [memberId = '', expText = '', signature = ''] = code.slice(PREFIX.length).split('.');
  const exp = Number(expText);
  const expected = Buffer.from(sign(secret, memberId, exp));
  const given = Buffer.from(signature);
  if (
    !Number.isInteger(exp) ||
    given.length !== expected.length ||
    !timingSafeEqual(given, expected)
  ) {
    throw new BadRequestException('This QR code is not valid');
  }
  if (exp * 1000 < now) {
    throw new BadRequestException('This QR code has expired. Ask the member to open it again.');
  }
  return memberId;
}
