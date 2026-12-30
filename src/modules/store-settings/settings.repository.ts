import type { StoreSettings as Row } from "@/generated/prisma/client";
import type { Db } from "@/shared/db/prisma";
import type { StoredSettings, StoreSettings } from "./domain/settings.entity";

const SINGLE_ROW = 1;
const DEFAULT_NAME = "NÉVORA";

const toStored = (row: Row): StoredSettings => ({
  settings: {
    identity: {
      name: row.name,
      tagline: row.tagline,
      description: row.description,
      email: row.email,
      phone: row.phone,
      whatsapp: row.whatsapp,
      address: row.address,
      logoUrl: row.logoUrl,
      primaryColor: row.primaryColor,
      domain: row.domain,
    },
    regional: { timezone: row.timezone },
    checkoutModes: { prepaid: row.modePrepaid, pickup: row.modePickup, pay_on_delivery: row.modePayOnDelivery },
    pickup: { reservationHours: row.pickupReservationHours, payOnline: row.pickupPayOnline, payAtPickup: row.pickupPayAtPickup, depositPercent: row.pickupDepositPercent },
    confirmWithoutFee: row.confirmWithoutFee,
    stockHoldMinutes: row.stockHoldMinutes,
    paymentMethods: { mtn_momo: row.methodMtnMomo, moov_money: row.methodMoovMoney, cash: row.methodCash },
    paymentAccounts: { mtn_momo: { number: row.mtnNumber, holder: row.mtnHolder }, moov_money: { number: row.moovNumber, holder: row.moovHolder } },
    targetMargin: row.targetMargin,
  },
  updatedAt: row.updatedAt,
  updatedById: row.updatedById,
});

const toColumns = (s: StoreSettings) => ({
  ...s.identity,
  timezone: s.regional.timezone,
  modePrepaid: s.checkoutModes.prepaid,
  modePickup: s.checkoutModes.pickup,
  modePayOnDelivery: s.checkoutModes.pay_on_delivery,
  pickupReservationHours: s.pickup.reservationHours,
  pickupPayOnline: s.pickup.payOnline,
  pickupPayAtPickup: s.pickup.payAtPickup,
  pickupDepositPercent: s.pickup.depositPercent,
  confirmWithoutFee: s.confirmWithoutFee,
  stockHoldMinutes: s.stockHoldMinutes,
  methodMtnMomo: s.paymentMethods.mtn_momo,
  methodMoovMoney: s.paymentMethods.moov_money,
  methodCash: s.paymentMethods.cash,
  mtnNumber: s.paymentAccounts.mtn_momo.number,
  mtnHolder: s.paymentAccounts.mtn_momo.holder,
  moovNumber: s.paymentAccounts.moov_money.number,
  moovHolder: s.paymentAccounts.moov_money.holder,
  targetMargin: s.targetMargin,
});

export interface SettingsTransaction {
  /** Reads the settings and keeps the row locked until the transaction ends. */
  loadForUpdate(): Promise<StoredSettings>;
  save(settings: StoreSettings, updatedById: string): Promise<StoredSettings>;
}

/** Persistence only. Which changes are allowed is decided by the domain rules, in the service. */
export class SettingsRepository {
  constructor(private readonly db: Db) {}

  /** The first call on a fresh database creates the single row with its defaults. Safe when two calls race. */
  private async ensureRow(db: Pick<Db, "storeSettings">): Promise<void> {
    await db.storeSettings.createMany({ data: [{ id: SINGLE_ROW, name: DEFAULT_NAME }], skipDuplicates: true });
  }

  async get(): Promise<StoredSettings> {
    await this.ensureRow(this.db);
    return toStored(await this.db.storeSettings.findUniqueOrThrow({ where: { id: SINGLE_ROW } }));
  }

  /** Two changes never run at the same time: the second waits for the first, then works on the result. */
  inTransaction<T>(work: (tx: SettingsTransaction) => Promise<T>): Promise<T> {
    return this.db.$transaction(async (tx) => {
      await this.ensureRow(tx);
      return work({
        loadForUpdate: async () => {
          await tx.$queryRaw`SELECT "id" FROM "store_settings" WHERE "id" = ${SINGLE_ROW} FOR UPDATE`;
          
          return toStored(await tx.storeSettings.findUniqueOrThrow({ where: { id: SINGLE_ROW } }));
        },
        save: async (settings, updatedById) => toStored(await tx.storeSettings.update({ where: { id: SINGLE_ROW }, data: { ...toColumns(settings), updatedById } })),
      });
    });
  }
}
