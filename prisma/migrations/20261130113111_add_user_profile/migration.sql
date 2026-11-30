-- AlterTable
ALTER TABLE "User" ADD COLUMN     "avatarBase64" TEXT,
ADD COLUMN     "avatarMime" TEXT,
ADD COLUMN     "country" TEXT,
ADD COLUMN     "dateOfBirth" DATE,
ADD COLUMN     "phone" TEXT;
