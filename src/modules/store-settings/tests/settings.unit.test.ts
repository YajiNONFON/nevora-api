import { describe, expect, it } from "vitest";
import { applyPatch } from "../domain/settings.entity";
import { MobileMoneyAccountMissingError, OnlinePaymentMethodRequiredError, PickupPaymentOptionError } from "../domain/settings.errors";
import { assertConsistent, paymentAccountsChanged, readinessIssues } from "../domain/settings.rules";
import { toPublicView, toSettingsView } from "../settings.mappers";
import { publicStoreSchema, updateSettingsBody } from "../settings.dto";
import { freshSettings, readySettings } from "./settings.fixtures";

describe("applyPatch", () => {
  it("changes only what is sent and leaves the input untouched", () => {
    const current = readySettings();
    const next = applyPatch(current, { identity: { name: "Autre" }, pickup: { depositPercent: 50 }, paymentAccounts: { mtn_momo: { holder: "Koffi Test" } } });
    expect(next.identity).toEqual({ ...current.identity, name: "Autre" });
    expect(next.pickup).toEqual({ ...current.pickup, depositPercent: 50 });
    expect(next.paymentAccounts.mtn_momo).toEqual({ number: "+22997000001", holder: "Koffi Test" });
    expect(next.paymentAccounts.moov_money).toEqual(current.paymentAccounts.moov_money);
    expect(current.identity.name).toBe("NÉVORA");
  });

  it("can clear an optional field with null", () => {
    const withLogo = applyPatch(readySettings(), { identity: { logoUrl: "https://cdn.test/logo.png" } });
    expect(applyPatch(withLogo, { identity: { logoUrl: null } }).identity.logoUrl).toBeNull();
  });
});

describe("assertConsistent", () => {
  it("accepts a complete configuration and a fresh, empty one", () => {
    expect(() => assertConsistent(readySettings())).not.toThrow();
    expect(() => assertConsistent(freshSettings())).not.toThrow();
  });

  it("refuses a Mobile Money method without its number or holder", () => {
    const noNumber = applyPatch(freshSettings(), { paymentMethods: { mtn_momo: true }, paymentAccounts: { mtn_momo: { holder: "Awa Test" } } });
    expect(() => assertConsistent(noNumber)).toThrow(MobileMoneyAccountMissingError);
    const noHolder = applyPatch(freshSettings(), { paymentMethods: { moov_money: true }, paymentAccounts: { moov_money: { number: "+22996000002" } } });
    expect(() => assertConsistent(noHolder)).toThrow(MobileMoneyAccountMissingError);
  });

  it("lets cash be on without any account", () => {
    expect(() => assertConsistent(applyPatch(freshSettings(), { paymentMethods: { cash: true } }))).not.toThrow();
  });

  it("refuses a pickup journey with no moment to pay", () => {
    const next = applyPatch(readySettings(), { pickup: { payOnline: false, payAtPickup: false } });
    expect(() => assertConsistent(next)).toThrow(PickupPaymentOptionError);
    // Pickup turned off: the two switches no longer matter.
    expect(() => assertConsistent(applyPatch(next, { checkoutModes: { pickup: false } }))).not.toThrow();
  });

  it("refuses journeys that take an online payment when no Mobile Money method is on", () => {
    const noMethods = { paymentMethods: { mtn_momo: false, moov_money: false } };
    expect(() => assertConsistent(applyPatch(readySettings(), noMethods))).toThrow(OnlinePaymentMethodRequiredError);
    // Pickup paid only at the desk needs no online payment.
    const deskOnly = applyPatch(freshSettings(), { checkoutModes: { pickup: true }, pickup: { payOnline: false } });
    expect(() => assertConsistent(deskOnly)).not.toThrow();
    // …but paying online at pickup does.
    expect(() => assertConsistent(applyPatch(deskOnly, { pickup: { payOnline: true } }))).toThrow(OnlinePaymentMethodRequiredError);
  });
});

describe("paymentAccountsChanged", () => {
  it("is true only when a number or a holder differs", () => {
    const before = readySettings();
    expect(paymentAccountsChanged(before, applyPatch(before, { targetMargin: 50, identity: { name: "X Y" } }))).toBe(false);
    expect(paymentAccountsChanged(before, applyPatch(before, { paymentAccounts: { moov_money: { number: "+22961000003" } } }))).toBe(true);
    expect(paymentAccountsChanged(before, applyPatch(before, { paymentAccounts: { moov_money: { number: before.paymentAccounts.moov_money.number } } }))).toBe(false);
  });
});

describe("readinessIssues", () => {
  it("lists what is missing on a fresh shop and nothing on a ready one", () => {
    expect(readinessIssues(freshSettings())).toHaveLength(2);
    expect(readinessIssues(readySettings())).toEqual([]);
  });
});

describe("views", () => {
  const stored = { settings: readySettings(), updatedAt: new Date("2026-12-28T09:00:00Z"), updatedById: null };

  it("never exposes payment accounts, margin or internal switches to the public", () => {
    const view = toPublicView(stored);
    expect(publicStoreSchema.strict().parse(view)).toEqual(view);
    const text = JSON.stringify(view);
    for (const secret of ["Awa Test", "96000002", "targetMargin", "confirmWithoutFee", "paymentAccounts"]) expect(text).not.toContain(secret);
    expect(view.regional).toEqual({ timezone: "Africa/Porto-Novo", currency: "XOF", locale: "fr-BJ" });
  });

  it("gives the team everything plus readiness and the last change", () => {
    const view = toSettingsView(stored);
    expect(view.paymentAccounts.mtn_momo.holder).toBe("Awa Test");
    expect(view.targetMargin).toBe(40);
    expect(view.readiness).toEqual([]);
    expect(view.updatedAt).toBe("2026-12-28T09:00:00.000Z");
  });
});

describe("updateSettingsBody", () => {
  const parse = (body: unknown) => updateSettingsBody.safeParse(body);

  it("refuses an empty change and unknown fields", () => {
    expect(parse({}).success).toBe(false);
    expect(parse({ identity: {} }).success).toBe(true);
    expect(parse({ identity: { nom: "x" } }).success).toBe(false);
    expect(parse({ currency: "EUR" }).success).toBe(false);
    expect(parse({ regional: { currency: "EUR" } }).success).toBe(false);
  });

  it("checks formats: colour, domain, logo, timezone, phone, percentages", () => {
    expect(parse({ identity: { primaryColor: "bleu" } }).success).toBe(false);
    expect(parse({ identity: { primaryColor: "#ABCDEF" } }).data).toEqual({ identity: { primaryColor: "#abcdef" } });
    expect(parse({ identity: { domain: "https://boutique.test" } }).success).toBe(false);
    expect(parse({ identity: { domain: "Boutique.Exemple.com" } }).data).toEqual({ identity: { domain: "boutique.exemple.com" } });
    expect(parse({ identity: { domain: null } }).success).toBe(true);
    expect(parse({ identity: { logoUrl: "http://insecure.test/a.png" } }).success).toBe(false);
    expect(parse({ identity: { logoUrl: "javascript:alert(1)" } }).success).toBe(false);
    expect(parse({ regional: { timezone: "Mars/Olympus" } }).success).toBe(false);
    expect(parse({ regional: { timezone: "Africa/Lagos" } }).success).toBe(true);
    expect(parse({ identity: { phone: "abc" } }).success).toBe(false);
    expect(parse({ identity: { phone: "" } }).success).toBe(true);
    expect(parse({ pickup: { depositPercent: 91 } }).success).toBe(false);
    expect(parse({ pickup: { depositPercent: 12.5 } }).success).toBe(false);
    expect(parse({ pickup: { reservationHours: 0 } }).success).toBe(false);
    expect(parse({ targetMargin: -1 }).success).toBe(false);
    expect(parse({ stockHoldMinutes: 9 }).success).toBe(false);
    expect(parse({ stockHoldMinutes: 121 }).success).toBe(false);
    expect(parse({ stockHoldMinutes: 45 }).success).toBe(true);
  });
});
