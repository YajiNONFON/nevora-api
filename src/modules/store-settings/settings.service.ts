import type { Logger } from "pino";
import type { StaffMember } from "@/modules/identity/domain/staff.entity";
import { can } from "@/modules/identity/domain/staff.permissions";
import { applyPatch, type SettingsPatch } from "./domain/settings.entity";
import { PaymentAccountsForbiddenError } from "./domain/settings.errors";
import { assertConsistent, paymentAccountsChanged } from "./domain/settings.rules";
import { toPublicView, toSettingsView } from "./settings.mappers";
import type { SettingsRepository } from "./settings.repository";
import type { PublicStoreView, SettingsView } from "./settings.types";

/** Use cases. Rules live in `domain/`; this class only orders the steps and owns the transaction. */
export class SettingsService {
  constructor(
    private readonly repo: SettingsRepository,
    private readonly logger: Logger,
  ) {}

  async getPublic(): Promise<PublicStoreView> {
    return toPublicView(await this.repo.get());
  }

  async getForTeam(): Promise<SettingsView> {
    return toSettingsView(await this.repo.get());
  }

  async update(patch: SettingsPatch, actor: StaffMember): Promise<SettingsView> {
    const saved = await this.repo.inTransaction(async (tx) => {
      const current = await tx.loadForUpdate();
      const next = applyPatch(current.settings, patch);
      assertConsistent(next);
      if (paymentAccountsChanged(current.settings, next) && !can(actor.role, "settings:payment-accounts")) throw new PaymentAccountsForbiddenError();
      return tx.save(next, actor.id);
    });
    this.logger.info({ staffId: actor.id, sections: Object.keys(patch) }, "store settings updated");
    return toSettingsView(saved);
  }
}
