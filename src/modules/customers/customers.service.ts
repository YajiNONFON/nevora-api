import type { Logger } from "pino";
import type { AccessIdentity } from "@/modules/identity/identity.token-verifier";
import { pageMeta, parseSort, toSkipTake, type PageMeta } from "@/shared/pagination/pagination";
import { ERASED_NAME, isOpenGuest, type Customer } from "./domain/customer.entity";
import { AddressNotFoundError, CustomerNotFoundError, GuestNotClaimableError, InvalidPhoneError } from "./domain/customer.errors";
import { assertRoomForAddress, becomesDefault, defaultAfterRemoval, fallbackName, normalizePhone } from "./domain/customer.rules";
import { isUniqueViolation, type CustomersRepository } from "./customers.repository";
import { toAccountView, toAddressView, toDetailView, toSummaryView } from "./customers.mappers";
import type { AddressInput, AddressPatch, CustomersQuery, ProfilePatch } from "./customers.dto";
import type { AccountView, AddressView, CustomerDetailView, CustomerSummaryView, GuestContact } from "./customers.types";

const SORTS = ["createdAt", "fullName"] as const;
const MAX_MERGE_HOPS = 5;

export interface CustomersOptions {
  logger: Logger;
  now: () => Date;
}

/** Use cases. Rules live in `domain/`; this class orders the steps and owns the transactions. */
export class CustomersService {
  constructor(
    private readonly repo: CustomersRepository,
    private readonly options: CustomersOptions,
  ) {}

  /* The signed-in customer ---------------------------------------------------------------------------- */

  /** The customer record of this account. Created on first use: signing up creates no row by itself. */
  async ensureAccount(identity: AccessIdentity): Promise<Customer> {
    const known = await this.repo.findByAuthUserId(identity.userId);
    if (known) return known;
    try {
      const created = await this.repo.createAccount({ authUserId: identity.userId, email: identity.email, fullName: fallbackName(identity.name, identity.email) });
      this.options.logger.info({ customerId: created.id }, "customer account created");
      return created;
    } catch (error) {
      // Two first requests of the same person at once: the loser reads what the winner wrote.
      if (!isUniqueViolation(error)) throw error;
      const winner = await this.repo.findByAuthUserId(identity.userId);
      if (!winner) throw error;
      return winner;
    }
  }

  async getAccount(identity: AccessIdentity): Promise<AccountView> {
    const customer = await this.ensureAccount(identity);
    return toAccountView(customer, await this.repo.addresses(customer.id));
  }

  async updateProfile(identity: AccessIdentity, patch: ProfilePatch): Promise<AccountView> {
    const customer = await this.ensureAccount(identity);
    await this.repo.inLock([customer.id], async (tx) => {
      await tx.update(customer.id, { ...(patch.fullName !== undefined ? { fullName: patch.fullName } : {}), ...(patch.phone !== undefined ? { phone: patch.phone } : {}) });
    });
    return this.getAccount(identity);
  }

  async addAddress(identity: AccessIdentity, input: AddressInput): Promise<AddressView> {
    const customer = await this.ensureAccount(identity);
    const { isDefault, ...fields } = input;
    return this.repo.inLock([customer.id], async (tx) => {
      const existing = await tx.addresses(customer.id);
      assertRoomForAddress(existing.length);
      const makeDefault = becomesDefault(existing.length, isDefault);
      if (makeDefault) await tx.clearDefault(customer.id);
      return toAddressView(await tx.createAddress(customer.id, fields, makeDefault));
    });
  }

  async updateAddress(identity: AccessIdentity, addressId: string, patch: AddressPatch): Promise<AddressView> {
    const customer = await this.ensureAccount(identity);
    const { isDefault, ...fields } = patch;
    return this.repo.inLock([customer.id], async (tx) => {
      const current = (await tx.addresses(customer.id)).find((address) => address.id === addressId);
      if (!current) throw new AddressNotFoundError();
      // The default cannot be switched off directly: another address has to take its place.
      const makeDefault = isDefault === true && !current.isDefault;
      if (makeDefault) await tx.clearDefault(customer.id);
      return toAddressView(await tx.updateAddress(addressId, { ...fields, ...(makeDefault ? { isDefault: true } : {}) }));
    });
  }

  async deleteAddress(identity: AccessIdentity, addressId: string): Promise<void> {
    const customer = await this.ensureAccount(identity);
    await this.repo.inLock([customer.id], async (tx) => {
      const all = await tx.addresses(customer.id);
      const removed = all.find((address) => address.id === addressId);
      if (!removed) throw new AddressNotFoundError();
      await tx.deleteAddress(addressId);
      const next = defaultAfterRemoval(all.filter((address) => address.id !== addressId), removed);
      if (next) await tx.updateAddress(next, { isDefault: true });
    });
  }

  /**
   * The person asks for their data to be erased. Name, e-mail, phone and addresses go; the row stays, empty, so past
   * orders keep a reference (their own snapshots keep what the shop must keep). The Supabase account is separate.
   */
  async eraseAccount(identity: AccessIdentity): Promise<void> {
    const customer = await this.ensureAccount(identity);
    await this.repo.inLock([customer.id], async (tx) => {
      await tx.deleteAddresses(customer.id);
      await tx.update(customer.id, { fullName: ERASED_NAME, email: null, phone: null, authUserId: null, anonymizedAt: this.options.now() });
    });
    this.options.logger.info({ customerId: customer.id }, "customer erased");
  }

  /* The team ---------------------------------------------------------------------------------------------- */

  async list(query: CustomersQuery): Promise<{ items: CustomerSummaryView[]; meta: PageMeta }> {
    const sort = parseSort(query.sort, SORTS, { field: "createdAt", direction: "desc" });
    const { skip, take } = toSkipTake(query);
    const { items, total } = await this.repo.list({ q: query.q }, sort, skip, take);
    return { items: items.map(toSummaryView), meta: pageMeta(query.page, query.limit, total) };
  }

  async get(id: string): Promise<CustomerDetailView> {
    const customer = await this.repo.find(await this.canonicalId(id));
    if (!customer) throw new CustomerNotFoundError();
    return toDetailView(customer, await this.repo.addresses(customer.id));
  }

  /* Used by orders (M07) ------------------------------------------------------------------------------- */

  /**
   * The profile of a guest who orders without an account, found by phone number. A number that belongs to an account is
   * never matched: logging in, not typing a number, is what gives access to an account.
   */
  async findOrCreateGuest(contact: GuestContact): Promise<Customer> {
    const phone = normalizePhone(contact.phone);
    if (!phone) throw new InvalidPhoneError();
    const email = contact.email?.trim().toLowerCase() || null;
    return this.repo.inLock(
      [],
      async (tx) => {
        const [existing] = await tx.openGuestsByPhone(phone);
        if (!existing) return tx.createGuest({ fullName: contact.fullName.trim(), phone, email });
        return !existing.email && email ? tx.update(existing.id, { email }) : existing;
      },
      { guestPhone: phone },
    );
  }

  /**
   * Attaches a guest profile to an account, so the guest's orders show in the account's history.
   * The caller must already have PROVEN the guest is this person (the secure tracking link of one of their orders, or a
   * code sent to their phone). An e-mail address or a phone number typed by someone is not a proof. No route exposes this yet.
   */
  async claimGuest(identity: AccessIdentity, guestId: string): Promise<Customer> {
    const account = await this.ensureAccount(identity);
    return this.repo.inLock([account.id, guestId], async (tx) => {
      const guest = await tx.get(guestId);
      if (!guest || guest.id === account.id || !isOpenGuest(guest)) throw new GuestNotClaimableError();
      await tx.update(guest.id, { mergedIntoId: account.id });
      const current = await tx.get(account.id);
      return current && !current.phone && guest.phone ? tx.update(account.id, { phone: guest.phone }) : (current ?? account);
    });
  }

  /** The profile that history is read from: follows a claimed guest to its account. */
  async canonicalId(id: string): Promise<string> {
    let current = id;
    for (let hop = 0; hop < MAX_MERGE_HOPS; hop += 1) {
      const customer = await this.repo.find(current);
      if (!customer?.mergedIntoId) return current;
      current = customer.mergedIntoId;
    }
    return current;
  }
}
