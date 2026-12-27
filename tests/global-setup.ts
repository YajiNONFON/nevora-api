import { resetTestDatabase } from "./helpers/test-db";

export default async function setup(): Promise<void> {
  await resetTestDatabase();
}
