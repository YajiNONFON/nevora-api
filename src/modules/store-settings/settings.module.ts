import type { Router } from "express";
import { SettingsController } from "./settings.controller";
import { SettingsRepository } from "./settings.repository";
import { settingsRoutes } from "./settings.routes";
import { SettingsService } from "./settings.service";
import type { StoreSettingsDeps } from "./settings.types";

export interface StoreSettingsModule {
  router: Router;
  service: SettingsService;
}

/** Composition of the module. Other modules read the configuration through `service.getForTeam()` / `getPublic()`. */
export function createStoreSettingsModule(deps: StoreSettingsDeps): StoreSettingsModule {
  const service = new SettingsService(new SettingsRepository(deps.db), deps.logger);
  return { router: settingsRoutes(new SettingsController(service), deps.identity), service };
}
