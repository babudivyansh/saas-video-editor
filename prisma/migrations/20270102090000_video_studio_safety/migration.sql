-- Video Studio safety and follow-up actions: the saved last picture, when the
-- user confirmed they may use the people in a start image, and dismissed clips.
ALTER TABLE "VideoJob" ADD COLUMN "lastFrameKey" TEXT,
ADD COLUMN "consentAt" TIMESTAMP(3),
ADD COLUMN "hiddenAt" TIMESTAMP(3);
