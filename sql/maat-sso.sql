-- Additive migration matching MaatSsoBinding in schema.prisma.
-- Apply once to the verified Postiz database using the native owner.
BEGIN;
CREATE TABLE "MaatSsoBinding" (
    "issuer" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "validUntil" TIMESTAMP(3),
    CONSTRAINT "MaatSsoBinding_pkey" PRIMARY KEY ("issuer", "subject"),
    CONSTRAINT "MaatSsoBinding_userId_fkey" FOREIGN KEY ("userId")
      REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "MaatSsoBinding_userId_idx" ON "MaatSsoBinding" ("userId");
COMMIT;
