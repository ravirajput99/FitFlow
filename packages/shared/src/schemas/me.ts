import type { MembershipDto } from './membership';

/** The member app's home screen (`GET /v1/me/home`). */
export interface MemberHomeDto {
  member: { id: string; memberCode: string; fullName: string; phone: string };
  gym: { name: string; openingHours: string | null };
  /** Running or frozen, else the next one, else the last one; null if never bought a plan. */
  membership: MembershipDto | null;
  /** Personal-training packages still running, with sessions used. */
  ptPackages: MembershipDto[];
  duePaise: number;
  trainerName: string | null;
  lastCheckInAt: string | null;
}

/** Short-lived QR content for the check-in scanner at the desk. */
export interface CheckInCodeDto {
  code: string;
  expiresAt: string;
}
