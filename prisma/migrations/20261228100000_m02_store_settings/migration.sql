-- CreateTable
CREATE TABLE "store_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "tagline" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "whatsapp" TEXT,
    "address" TEXT NOT NULL DEFAULT '',
    "logoUrl" TEXT,
    "primaryColor" TEXT NOT NULL DEFAULT '#2557d6',
    "domain" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Africa/Porto-Novo',
    "modePrepaid" BOOLEAN NOT NULL DEFAULT false,
    "modePickup" BOOLEAN NOT NULL DEFAULT false,
    "modePayOnDelivery" BOOLEAN NOT NULL DEFAULT false,
    "pickupReservationHours" INTEGER NOT NULL DEFAULT 48,
    "pickupPayOnline" BOOLEAN NOT NULL DEFAULT true,
    "pickupPayAtPickup" BOOLEAN NOT NULL DEFAULT true,
    "pickupDepositPercent" INTEGER NOT NULL DEFAULT 30,
    "confirmWithoutFee" BOOLEAN NOT NULL DEFAULT false,
    "methodMtnMomo" BOOLEAN NOT NULL DEFAULT false,
    "methodMoovMoney" BOOLEAN NOT NULL DEFAULT false,
    "methodCash" BOOLEAN NOT NULL DEFAULT false,
    "mtnNumber" TEXT NOT NULL DEFAULT '',
    "mtnHolder" TEXT NOT NULL DEFAULT '',
    "moovNumber" TEXT NOT NULL DEFAULT '',
    "moovHolder" TEXT NOT NULL DEFAULT '',
    "targetMargin" INTEGER NOT NULL DEFAULT 40,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "store_settings_pkey" PRIMARY KEY ("id"),
    -- One shop, one row.
    CONSTRAINT "store_settings_single_row" CHECK ("id" = 1)
);

-- AddForeignKey
ALTER TABLE "store_settings" ADD CONSTRAINT "store_settings_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "staff_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
