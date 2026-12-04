ALTER TABLE "Settings"
ALTER COLUMN "name" SET DEFAULT 'Bimbel Agape';

UPDATE "Settings"
SET "name" = 'Bimbel Agape'
WHERE "name" = 'Ruang Tumbuh';
