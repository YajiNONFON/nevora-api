import { z } from "zod";

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
    /** Comma-separated origins. Empty means no browser origin is allowed (server-to-server only). */
    CORS_ORIGINS: z
      .string()
      .default("")
      .transform((value) =>
        value
          .split(",")
          .map((origin) => origin.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.url())),
    /** Git commit of the running build, shown by /health (Render sets RENDER_GIT_COMMIT; map it to this name). */
    COMMIT_SHA: z.string().default("dev"),
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),

    /** Pooled PostgreSQL connection (Supabase pooler). */
    DATABASE_URL: z.string().min(1).optional(),
    /** Supabase project URL, e.g. https://abcdefgh.supabase.co. Tokens must be issued by it. */
    SUPABASE_URL: z.url().optional(),
    /** Only for projects still on the legacy shared JWT secret (HS256). Leave empty with the newer signing keys. */
    SUPABASE_JWT_SECRET: z.string().min(16).optional(),
    /** The first person who signs in with this e-mail becomes the OWNER, but only while the team is empty. */
    BOOTSTRAP_OWNER_EMAIL: z.email().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === "test") return;
    for (const key of ["DATABASE_URL", "SUPABASE_URL"] as const) {
      if (!env[key]) ctx.addIssue({ code: "custom", path: [key], message: "Obligatoire en dehors des tests." });
    }
  });

export type Env = z.infer<typeof schema>;

/** Validates the environment once, at start-up. The process must not boot with a broken configuration. */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  // An empty value in .env (KEY=) means "not set".
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ""));
  const result = schema.safeParse(cleaned);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`).join("; ");
    throw new Error(`Invalid environment: ${problems}`);
  }
  return result.data;
}
