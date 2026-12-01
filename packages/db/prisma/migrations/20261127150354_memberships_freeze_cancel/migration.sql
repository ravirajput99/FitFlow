-- AlterTable
ALTER TABLE "Gym" ADD COLUMN     "openingHours" TEXT;

-- AlterTable
ALTER TABLE "Membership" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "frozenDays" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "frozenFrom" DATE,
ADD COLUMN     "joiningFeePaise" INTEGER NOT NULL DEFAULT 0;
