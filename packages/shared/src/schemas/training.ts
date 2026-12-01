import { z } from 'zod';
import {
  emptyToUndefined,
  isoDateSchema,
  optionalField as optional,
  paginationQuerySchema,
  type FieldMode,
} from './common';

// ---------------------------------------------------------------- exercise library

export const MUSCLE_GROUPS = [
  'CHEST',
  'BACK',
  'SHOULDERS',
  'ARMS',
  'LEGS',
  'CORE',
  'CARDIO',
  'FULL_BODY',
] as const;
export type MuscleGroup = (typeof MUSCLE_GROUPS)[number];
export const MUSCLE_GROUP_LABELS: Record<MuscleGroup, string> = {
  CHEST: 'Chest',
  BACK: 'Back',
  SHOULDERS: 'Shoulders',
  ARMS: 'Arms',
  LEGS: 'Legs',
  CORE: 'Core',
  CARDIO: 'Cardio',
  FULL_BODY: 'Full body',
};

function exerciseFields(mode: FieldMode) {
  return {
    name: z.string().trim().min(1, 'Name is required').max(80),
    muscleGroup: z.enum(MUSCLE_GROUPS),
    equipment: optional(z.string().trim().max(60), mode),
    instructions: optional(z.string().trim().max(1000), mode),
    /** A how-to video (YouTube etc.). Only http(s) links: shown as a link in the apps. */
    videoUrl: optional(z.url({ protocol: /^https?$/, error: 'Enter a web link' }).max(300), mode),
  };
}

export const exerciseCreateSchema = z.object(exerciseFields('create'));
export type ExerciseCreate = z.output<typeof exerciseCreateSchema>;

export const exerciseUpdateSchema = z
  .object({ ...exerciseFields('update'), isActive: z.boolean() })
  .partial();
export type ExerciseUpdate = z.output<typeof exerciseUpdateSchema>;

export const exerciseListQuerySchema = paginationQuerySchema.extend({
  search: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  muscleGroup: z.preprocess(emptyToUndefined, z.enum(MUSCLE_GROUPS).optional()),
  status: z.enum(['active', 'inactive', 'all']).default('active'),
});
export type ExerciseListQuery = z.output<typeof exerciseListQuerySchema>;

export interface ExerciseDto {
  id: string;
  name: string;
  muscleGroup: MuscleGroup;
  equipment: string | null;
  instructions: string | null;
  videoUrl: string | null;
  isActive: boolean;
}

/** Offered to a new gym with one click, so the library doesn't start empty. */
export const STARTER_EXERCISES: { name: string; muscleGroup: MuscleGroup; equipment?: string }[] = [
  { name: 'Barbell Bench Press', muscleGroup: 'CHEST', equipment: 'Barbell' },
  { name: 'Incline Dumbbell Press', muscleGroup: 'CHEST', equipment: 'Dumbbells' },
  { name: 'Dumbbell Fly', muscleGroup: 'CHEST', equipment: 'Dumbbells' },
  { name: 'Cable Crossover', muscleGroup: 'CHEST', equipment: 'Cable' },
  { name: 'Push-up', muscleGroup: 'CHEST' },
  { name: 'Deadlift', muscleGroup: 'BACK', equipment: 'Barbell' },
  { name: 'Lat Pulldown', muscleGroup: 'BACK', equipment: 'Machine' },
  { name: 'Seated Cable Row', muscleGroup: 'BACK', equipment: 'Cable' },
  { name: 'Bent-over Barbell Row', muscleGroup: 'BACK', equipment: 'Barbell' },
  { name: 'Pull-up', muscleGroup: 'BACK' },
  { name: 'Overhead Press', muscleGroup: 'SHOULDERS', equipment: 'Barbell' },
  { name: 'Dumbbell Shoulder Press', muscleGroup: 'SHOULDERS', equipment: 'Dumbbells' },
  { name: 'Lateral Raise', muscleGroup: 'SHOULDERS', equipment: 'Dumbbells' },
  { name: 'Face Pull', muscleGroup: 'SHOULDERS', equipment: 'Cable' },
  { name: 'Barbell Curl', muscleGroup: 'ARMS', equipment: 'Barbell' },
  { name: 'Hammer Curl', muscleGroup: 'ARMS', equipment: 'Dumbbells' },
  { name: 'Triceps Pushdown', muscleGroup: 'ARMS', equipment: 'Cable' },
  { name: 'Overhead Triceps Extension', muscleGroup: 'ARMS', equipment: 'Dumbbells' },
  { name: 'Back Squat', muscleGroup: 'LEGS', equipment: 'Barbell' },
  { name: 'Leg Press', muscleGroup: 'LEGS', equipment: 'Machine' },
  { name: 'Walking Lunge', muscleGroup: 'LEGS', equipment: 'Dumbbells' },
  { name: 'Romanian Deadlift', muscleGroup: 'LEGS', equipment: 'Barbell' },
  { name: 'Leg Extension', muscleGroup: 'LEGS', equipment: 'Machine' },
  { name: 'Leg Curl', muscleGroup: 'LEGS', equipment: 'Machine' },
  { name: 'Standing Calf Raise', muscleGroup: 'LEGS', equipment: 'Machine' },
  { name: 'Plank', muscleGroup: 'CORE' },
  { name: 'Crunch', muscleGroup: 'CORE' },
  { name: 'Hanging Leg Raise', muscleGroup: 'CORE' },
  { name: 'Russian Twist', muscleGroup: 'CORE' },
  { name: 'Treadmill', muscleGroup: 'CARDIO', equipment: 'Treadmill' },
  { name: 'Cycling', muscleGroup: 'CARDIO', equipment: 'Exercise bike' },
  { name: 'Rowing Machine', muscleGroup: 'CARDIO', equipment: 'Rower' },
  { name: 'Skipping', muscleGroup: 'CARDIO', equipment: 'Rope' },
  { name: 'Burpee', muscleGroup: 'FULL_BODY' },
  { name: 'Kettlebell Swing', muscleGroup: 'FULL_BODY', equipment: 'Kettlebell' },
  { name: 'Surya Namaskar', muscleGroup: 'FULL_BODY' },
];

// ---------------------------------------------------------------- workout and diet programs

export const PROGRAM_KINDS = ['WORKOUT', 'DIET'] as const;
export type ProgramKind = (typeof PROGRAM_KINDS)[number];

const workoutItemSchema = z.object({
  exerciseId: z.string().min(1, 'Pick an exercise').max(40),
  sets: z.coerce.number().int().min(1, 'At least 1 set').max(20),
  /** Free text: "10", "8-12", "30 sec". */
  reps: z.string().trim().min(1, 'Reps?').max(20),
  restSec: optional(z.coerce.number().int().min(0).max(600), 'create'),
  notes: optional(z.string().trim().max(200), 'create'),
});

export const workoutContentSchema = z.object({
  days: z
    .array(
      z.object({
        name: z.string().trim().min(1, 'Name the day').max(60),
        exercises: z.array(workoutItemSchema).min(1, 'Add an exercise').max(30),
      }),
    )
    .min(1, 'Add a day')
    .max(7),
});

export const dietContentSchema = z.object({
  meals: z
    .array(
      z.object({
        name: z.string().trim().min(1, 'Name the meal').max(60),
        /** e.g. "7:30 am" */
        time: optional(z.string().trim().max(20), 'create'),
        items: z.string().trim().min(1, 'What to eat?').max(500),
      }),
    )
    .min(1, 'Add a meal')
    .max(12),
});

const programBase = {
  name: z.string().trim().min(1, 'Name is required').max(80),
  notes: optional(z.string().trim().max(1000), 'create'),
};

/** Without memberId: a template. With memberId: that member's plan (replaces their current one). */
export const programCreateSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('WORKOUT'),
    ...programBase,
    memberId: optional(z.string().max(40), 'create'),
    content: workoutContentSchema,
  }),
  z.object({
    kind: z.literal('DIET'),
    ...programBase,
    memberId: optional(z.string().max(40), 'create'),
    content: dietContentSchema,
  }),
]);
export type ProgramCreate = z.output<typeof programCreateSchema>;

/** Full replace of name, notes and content; kind and member never change. */
export const programUpdateSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('WORKOUT'), ...programBase, content: workoutContentSchema }),
  z.object({ kind: z.literal('DIET'), ...programBase, content: dietContentSchema }),
]);
export type ProgramUpdate = z.output<typeof programUpdateSchema>;

export const programListQuerySchema = paginationQuerySchema.extend({
  kind: z.preprocess(emptyToUndefined, z.enum(PROGRAM_KINDS).optional()),
  /** Given: that member's programs, current first. Missing: the gym's templates. */
  memberId: z.preprocess(emptyToUndefined, z.string().max(40).optional()),
});
export type ProgramListQuery = z.output<typeof programListQuerySchema>;

/** Stored content: exercise names are copied in, so a later rename doesn't change old plans. */
export interface WorkoutContentDto {
  days: {
    name: string;
    exercises: {
      exerciseId: string;
      name: string;
      sets: number;
      reps: string;
      restSec?: number | null;
      notes?: string | null;
    }[];
  }[];
}
export type DietContentDto = z.output<typeof dietContentSchema>;

interface ProgramDtoBase {
  id: string;
  name: string;
  notes: string | null;
  memberId: string | null;
  /** false once replaced by a newer plan for the same member. */
  isActive: boolean;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
}
export type ProgramDto =
  | (ProgramDtoBase & { kind: 'WORKOUT'; content: WorkoutContentDto })
  | (ProgramDtoBase & { kind: 'DIET'; content: DietContentDto });

// ---------------------------------------------------------------- body measurements

const measure = (min: number, max: number) =>
  optional(
    z.coerce
      .number()
      .min(min, `At least ${min}`)
      .max(max, `At most ${max}`)
      .transform((n) => Math.round(n * 10) / 10),
    'create',
  );

export const MEASUREMENT_FIELDS = [
  'weightKg',
  'heightCm',
  'bodyFatPct',
  'chestCm',
  'waistCm',
  'hipsCm',
  'armCm',
  'thighCm',
] as const;
export type MeasurementField = (typeof MEASUREMENT_FIELDS)[number];
export const MEASUREMENT_LABELS: Record<MeasurementField, string> = {
  weightKg: 'Weight (kg)',
  heightCm: 'Height (cm)',
  bodyFatPct: 'Body fat (%)',
  chestCm: 'Chest (cm)',
  waistCm: 'Waist (cm)',
  hipsCm: 'Hips (cm)',
  armCm: 'Arm (cm)',
  thighCm: 'Thigh (cm)',
};

export const measurementCreateSchema = z
  .object({
    /** Defaults to today (gym time zone). */
    date: optional(isoDateSchema, 'create'),
    weightKg: measure(10, 400),
    heightCm: measure(50, 260),
    bodyFatPct: measure(1, 80),
    chestCm: measure(20, 300),
    waistCm: measure(20, 300),
    hipsCm: measure(20, 300),
    armCm: measure(5, 150),
    thighCm: measure(10, 200),
    notes: optional(z.string().trim().max(300), 'create'),
  })
  .refine((m) => MEASUREMENT_FIELDS.some((f) => m[f] !== undefined), {
    message: 'Enter at least one value',
    path: ['weightKg'],
  });
export type MeasurementCreate = z.output<typeof measurementCreateSchema>;

export type MeasurementDto = { id: string; memberId: string; date: string } & Record<
  MeasurementField,
  number | null
> & {
    /** From this weight and the latest height recorded on or before this date. */
    bmi: number | null;
    notes: string | null;
    recordedByName: string | null;
  };

/** Body-mass index, one decimal. */
export function bmi(weightKg: number, heightCm: number): number {
  const m = heightCm / 100;
  return Math.round((weightKg / (m * m)) * 10) / 10;
}
