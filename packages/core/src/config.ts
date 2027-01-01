import * as z from "zod";

const cleanUrl = z.union([z.literal(""), z.url({ protocol: /^https?$/ })]).transform((url) => url.replace(/\/+$/, ""));

const repository = z.string().regex(/^[\w.-]+\/[\w.-]+$/, 'Expected "account/name"');

export const configSchema = z.object({
  siteUrl: cleanUrl.default("https://clonelab.sillageresearch.com"),
  githubRepo: z.union([z.literal(""), repository]).default(""),
  npmPackageName: z.string().regex(/^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/).default("clonelab-agents"),
  apiBaseUrl: cleanUrl.default(""),
  /** An llms.txt file that lists components of your own, for `clonelab match`. Empty: only the built-in list. */
  catalogUrl: cleanUrl.default(""),
  /** A site that this one belongs to, named once at the bottom of each page. Empty: nothing is shown. */
  libraryUrl: cleanUrl.default(""),
  /** Where to write to the person who runs this copy, at the bottom of each page. Empty: nothing is shown. */
  xAccount: z.union([z.literal(""), z.string().regex(/^\w{1,15}$/, "Expected an account name, without @")]).default(""),
  contactEmail: z.union([z.literal(""), z.email()]).default(""),
  /** Other projects of the same author. The privacy audit accepts their addresses, and no other. */
  otherRepos: z.array(repository).default([]),
});

export type CloneLabConfig = z.infer<typeof configSchema>;

/** clonelab.config.json, with environment variables on top when they are set. */
export function resolveConfig(file: unknown, env: Record<string, string | undefined> = {}): CloneLabConfig {
  const base = file !== null && typeof file === "object" ? (file as Record<string, unknown>) : {};
  const overrides = {
    siteUrl: env.CLONELAB_SITE_URL,
    githubRepo: env.CLONELAB_GITHUB_REPO,
    apiBaseUrl: env.CLONELAB_API_BASE_URL,
    catalogUrl: env.CLONELAB_CATALOG_URL,
    libraryUrl: env.CLONELAB_LIBRARY_URL,
  };
  return configSchema.parse({ ...base, ...Object.fromEntries(Object.entries(overrides).filter(([, value]) => value)) });
}
