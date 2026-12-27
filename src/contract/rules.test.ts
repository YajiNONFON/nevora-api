import { describe, expect, it } from "vitest";
import { depositAmount, isPhone, normalizePhone, quoteOrder } from "./rules";

describe("phone", () => {
  it("keeps digits and a leading plus", () => {
    expect(normalizePhone(" +229 01 97 00 00 01 ")).toBe("+2290197000001");
    expect(normalizePhone("0197-00-00-01")).toBe("0197000001");
  });
  it("accepts 8 to 15 digits only", () => {
    expect(isPhone("+229 01 97 00 00 01")).toBe(true);
    expect(isPhone("12 34")).toBe(false);
    expect(isPhone("abcdefghij")).toBe(false);
  });
});

describe("quoteOrder", () => {
  const base = { subtotal: 20000, deliveryFee: 1500, depositPercent: 20 };
  it("prepaid: products and fee now", () => {
    expect(quoteOrder({ ...base, mode: "prepaid" })).toEqual({ subtotal: 20000, deliveryFee: 1500, total: 21500, deposit: 0, dueNow: 21500, dueLater: 0 });
  });
  it("pay on delivery: fee now, products at handover", () => {
    expect(quoteOrder({ ...base, mode: "pay_on_delivery" })).toMatchObject({ total: 21500, dueNow: 1500, dueLater: 20000 });
  });
  it("pickup has no delivery fee; paid online everything is due now", () => {
    expect(quoteOrder({ ...base, mode: "pickup", pickupPayment: "online" })).toMatchObject({ deliveryFee: 0, total: 20000, dueNow: 20000, dueLater: 0 });
  });
  it("pickup paid at the desk: the deposit now, the rest at pickup", () => {
    expect(quoteOrder({ ...base, mode: "pickup", pickupPayment: "at_pickup" })).toMatchObject({ deposit: 4000, dueNow: 4000, dueLater: 16000 });
    expect(quoteOrder({ ...base, mode: "pickup", pickupPayment: "at_pickup", depositPercent: 0 })).toMatchObject({ deposit: 0, dueNow: 0, dueLater: 20000 });
  });
  it("rounds the deposit to 50 FCFA and never above the total", () => {
    expect(depositAmount(8500, 30)).toBe(2550);
    expect(depositAmount(40, 90)).toBe(40);
  });
});
