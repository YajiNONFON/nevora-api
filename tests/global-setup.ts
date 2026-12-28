import { resetTestDatabase } from "./support/test-db";

export default async function setup(): Promise<void> {
  await resetTestDatabase();
}
