import { z } from "zod";

const httpUrl = z.url({ protocol: /^https?$/, error: "Expected an HTTP or HTTPS URL" });
const postgresUrl = z.url({
  protocol: /^postgres(?:ql)?$/,
  error: "Expected a PostgreSQL connection URL",
});

export const envSchema = z
  .object({
    DATABASE_URL: postgresUrl,
    WORKFLOW_POSTGRES_URL: optionalSetting(postgresUrl),
    WORKFLOW_QUEUE_NAMESPACE: z
      .string()
      .regex(/^[a-z][a-z0-9]*$/, "Use lowercase letters and digits, starting with a letter")
      .optional(),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    // Rate-limit state; unset = kept in Postgres instead.
    REDIS_URL: optionalSetting(
      z.url({ protocol: /^rediss?$/, error: "Expected a redis:// or rediss:// URL" }),
    ),
    // Behind a reverse proxy: take the client IP from X-Forwarded-For (only then).
    TRUST_PROXY: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    // Development prints readable lines; "json" forces the production format.
    LOG_FORMAT: optionalSetting(z.enum(["pretty", "json"])),
    LOG_LEVEL: optionalSetting(
      z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]),
    ),
    // Worker threads per PDF parse; unset = cores - 1 (max 8), 1 = sequential.
    PDF_PARSE_CONCURRENCY: optionalSetting(z.coerce.number().int().min(1).max(64)),
    APP_ORIGIN: httpUrl.transform((url) => new URL(url).origin).default("http://localhost:5173"),
    BETTER_AUTH_URL: optionalSetting(httpUrl),
    BETTER_AUTH_SECRET: optionalSetting(z.string().min(32)),
    GOOGLE_CLIENT_ID: optionalSetting(z.string().trim().min(1)),
    GOOGLE_CLIENT_SECRET: optionalSetting(z.string().trim().min(1)),
    ADMIN_EMAIL: z.email().transform((email) => email.toLowerCase()),
    // Outgoing mail (member invites). Unset = no emails are sent.
    SMTP_SERVICE: optionalSetting(z.string().trim().min(1)),
    SMTP_PORT: z.coerce.number().int().min(1).max(65_535).default(465),
    SMTP_EMAIL: optionalSetting(z.string().trim().min(1)),
    SMTP_EMAIL_PASSWORD: optionalSetting(z.string().min(1)),
    SMTP_FROM: optionalSetting(z.string().trim().min(1)),
  })
  .superRefine(({ GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, BETTER_AUTH_SECRET }, ctx) => {
    if (Boolean(GOOGLE_CLIENT_ID) !== Boolean(GOOGLE_CLIENT_SECRET)) {
      ctx.addIssue({
        code: "custom",
        path: [GOOGLE_CLIENT_ID ? "GOOGLE_CLIENT_SECRET" : "GOOGLE_CLIENT_ID"],
        message: "Set both Google credentials to enable Google sign-in",
      });
    }
    if (GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET && !BETTER_AUTH_SECRET) {
      ctx.addIssue({
        code: "custom",
        path: ["BETTER_AUTH_SECRET"],
        message: "Required when Google sign-in is enabled",
      });
    }
  });

export const env = parseEnv(process.env);
export const appOrigin = env.APP_ORIGIN;
/** Outgoing mail is configured (host and login). */
export const mailEnabled = Boolean(env.SMTP_SERVICE && env.SMTP_EMAIL && env.SMTP_EMAIL_PASSWORD);

function optionalSetting<T extends z.ZodType>(schema: T) {
  return z.preprocess((value) => (value === "" ? undefined : value), schema.optional());
}

function parseEnv(input: NodeJS.ProcessEnv) {
  const result = envSchema.safeParse(input);
  if (result.success) return result.data;

  const issues = result.error.issues.map(({ path, message }) => `- ${path.join(".")}: ${message}`);
  throw new Error(`Invalid server environment\n${issues.join("\n")}`);
}
