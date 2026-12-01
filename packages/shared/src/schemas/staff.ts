import { z } from 'zod';
import { indianMobileSchema, optionalField as optional } from './common';

/** Roles that can be given from the staff screen. Owners are created with the gym. */
export const STAFF_ROLE_KEYS = ['MANAGER', 'RECEPTIONIST', 'TRAINER'] as const;
export type StaffRoleKey = (typeof STAFF_ROLE_KEYS)[number];

const password = z.string().min(8, 'Use at least 8 characters').max(128);

/**
 * Trainers log in to the app with their mobile number (OTP); everyone else logs in to the
 * web panel with email + password. A trainer may also get an email + password for the web.
 */
export const staffCreateSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required').max(80),
    roleKey: z.enum(STAFF_ROLE_KEYS),
    phone: optional(indianMobileSchema, 'create'),
    email: optional(z.email('Enter a valid email').trim().toLowerCase(), 'create'),
    password: optional(password, 'create'),
  })
  .superRefine((s, ctx) => {
    if (s.roleKey === 'TRAINER' && !s.phone) {
      ctx.addIssue({
        code: 'custom',
        path: ['phone'],
        message: 'Trainers log in with their mobile',
      });
    }
    if (s.roleKey !== 'TRAINER' && !s.email) {
      ctx.addIssue({ code: 'custom', path: ['email'], message: 'Staff log in with an email' });
    }
    if (s.email && !s.password) {
      ctx.addIssue({ code: 'custom', path: ['password'], message: 'Set a password for the email' });
    }
    if (s.password && !s.email) {
      ctx.addIssue({ code: 'custom', path: ['email'], message: 'A password needs an email' });
    }
  });
export type StaffCreate = z.output<typeof staffCreateSchema>;

/** Switch a login off or on, or set a new password. Both end the person's sessions. */
export const staffUpdateSchema = z
  .object({ isActive: z.boolean(), password })
  .partial()
  .refine((s) => s.isActive !== undefined || s.password !== undefined, 'Nothing to change');
export type StaffUpdate = z.output<typeof staffUpdateSchema>;

export interface StaffDto {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  roleKey: string | null;
  roleName: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

/** For pickers (member's trainer, PT sale, class trainer): just enough to show a name. */
export interface TrainerOption {
  id: string;
  name: string;
}
