import { Prisma } from "@/generated/prisma/client";
import type { Db } from "@/shared/db/prisma";
import { isUniqueViolation } from "@/modules/identity/identity.repository";
import type { AddressFields, Customer, CustomerAddress } from "./domain/customer.entity";

export { isUniqueViolation };

export type CustomerChanges = Partial<Pick<Customer, "fullName" | "email" | "phone" | "mergedIntoId" | "authUserId" | "anonymizedAt">>;

/** Everything that can be done while the customers involved are locked. Persistence only. */
export interface CustomerTransaction {
  get(id: string): Promise<Customer | null>;
  update(id: string, data: CustomerChanges): Promise<Customer>;
  addresses(customerId: string): Promise<CustomerAddress[]>;
  createAddress(customerId: string, fields: AddressFields, isDefault: boolean): Promise<CustomerAddress>;
  updateAddress(id: string, data: Partial<AddressFields> & { isDefault?: boolean }): Promise<CustomerAddress>;
  deleteAddress(id: string): Promise<void>;
  deleteAddresses(customerId: string): Promise<void>;
  clearDefault(customerId: string): Promise<void>;
  openGuestsByPhone(phone: string): Promise<Customer[]>;
  createGuest(input: { fullName: string; phone: string; email: string | null }): Promise<Customer>;
}

export interface CustomerFilter {
  q?: string | undefined;
}

export class CustomersRepository {
  constructor(private readonly db: Db) {}

  findByAuthUserId(authUserId: string): Promise<Customer | null> {
    return this.db.customer.findUnique({ where: { authUserId } });
  }

  find(id: string): Promise<Customer | null> {
    return this.db.customer.findUnique({ where: { id } });
  }

  addresses(customerId: string): Promise<CustomerAddress[]> {
    return this.db.customerAddress.findMany({ where: { customerId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  }

  createAccount(input: { authUserId: string; email: string; fullName: string }): Promise<Customer> {
    return this.db.customer.create({ data: input });
  }

  /** Real people only: erased and merged profiles are not listed. */
  async list(filter: CustomerFilter, sort: { field: "createdAt" | "fullName"; direction: "asc" | "desc" }, skip: number, take: number): Promise<{ items: Customer[]; total: number }> {
    const q = filter.q;
    const where: Prisma.CustomerWhereInput = {
      anonymizedAt: null,
      mergedIntoId: null,
      ...(q
        ? { OR: [{ fullName: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { phone: { contains: q.replace(/[\s.\-()]/g, "") } }] }
        : {}),
    };
    const [items, total] = await this.db.$transaction([
      this.db.customer.findMany({ where, orderBy: [{ [sort.field]: sort.direction }, { id: "asc" }], skip, take }),
      this.db.customer.count({ where }),
    ]);
    return { items, total };
  }

  /**
   * Runs `work` in a transaction with the given customers locked (in id order, so two callers never wait on each other
   * in a circle). `guestPhone` also takes a lock on that number, so two orders from the same new guest make one profile.
   */
  inLock<T>(ids: readonly string[], work: (tx: CustomerTransaction) => Promise<T>, options: { guestPhone?: string } = {}): Promise<T> {
    return this.db.$transaction(async (client) => {
      if (options.guestPhone) await client.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`customer-guest:${options.guestPhone}`}))`;
      const sorted = [...new Set(ids)].sort();
      if (sorted.length > 0) await client.$queryRaw`SELECT "id" FROM "customers" WHERE "id" = ANY(${sorted}::uuid[]) ORDER BY "id" FOR UPDATE`;
      return work({
        get: (id) => client.customer.findUnique({ where: { id } }),
        update: (id, data) => client.customer.update({ where: { id }, data }),
        addresses: (customerId) => client.customerAddress.findMany({ where: { customerId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
        createAddress: (customerId, fields, isDefault) => client.customerAddress.create({ data: { customerId, ...fields, isDefault } }),
        updateAddress: (id, data) => client.customerAddress.update({ where: { id }, data }),
        deleteAddress: async (id) => void (await client.customerAddress.delete({ where: { id } })),
        deleteAddresses: async (customerId) => void (await client.customerAddress.deleteMany({ where: { customerId } })),
        clearDefault: async (customerId) => void (await client.customerAddress.updateMany({ where: { customerId, isDefault: true }, data: { isDefault: false } })),
        openGuestsByPhone: (phone) => client.customer.findMany({ where: { phone, authUserId: null, mergedIntoId: null, anonymizedAt: null }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
        createGuest: (input) => client.customer.create({ data: input }),
      });
    });
  }
}
