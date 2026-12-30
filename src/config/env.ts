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
    /** Extra hosts allowed for product image URLs, comma-separated (e.g. another CDN). Cloudinary is allowed through CLOUDINARY_CLOUD_NAME. */
    IMAGE_HOSTS: z
      .string()
      .default("")
      .transform((value) =>
        value
          .split(",")
          .map((host) => host.trim().toLowerCase())
          .filter(Boolean),
      )
      .pipe(z.array(z.string().regex(/^[a-z0-9.-]+$/, "Nom d’hôte attendu, sans https://"))),
    /** Product photos live on Cloudinary; the database only keeps their addresses. The cloud name is not a secret. */
    CLOUDINARY_CLOUD_NAME: z.string().regex(/^[A-Za-z0-9_-]+$/, "Nom de cloud Cloudinary attendu (lettres, chiffres, tiret).").optional(),
    /** Needed to sign photo uploads. Set them in Render only, never in the repository. */
    CLOUDINARY_API_KEY: z.string().regex(/^\d{6,20}$/, "Clé d’API Cloudinary attendue (chiffres).").optional(),
    CLOUDINARY_API_SECRET: z.string().min(10).optional(),
    /** Shared secret the scheduler sends (header X-Cron-Secret) to run timed jobs such as releasing expired stock reservations. */
    CRON_SECRET: z.string().min(24, "Au moins 24 caractères.").optional(),
    /** The first person who signs in with this e-mail becomes the OWNER, but only while the team is empty. */
    BOOTSTRAP_OWNER_EMAIL: z.email().optional(),
  })
  .superRefine((env, ctx) => {
    if (Boolean(env.CLOUDINARY_API_KEY) !== Boolean(env.CLOUDINARY_API_SECRET)) {
      ctx.addIssue({ code: "custom", path: ["CLOUDINARY_API_SECRET"], message: "Renseignez CLOUDINARY_API_KEY et CLOUDINARY_API_SECRET ensemble." });
    }
    if (env.NODE_ENV === "test") return;
    for (const key of ["DATABASE_URL", "SUPABASE_URL", "CLOUDINARY_CLOUD_NAME"] as const) {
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
