export interface SiteConfig {
  /** Public brand name for this knowledge base */
  name: string;
  /** Short tagline */
  tagline: string;
  /** Umbrella domain (easy 1-line swap between smartasacrow.com / smartlikeacrow.com / custom) */
  umbrellaDomain: string;
  /** Subdomain prefix for this knowledge base */
  subdomain: string;
  /** Canonical website URL */
  siteUrl: string;
  /** Canonical remote Streamable HTTP MCP endpoint */
  mcpUrl: string;
  /** Public GitHub repository URL (update once repo is created) */
  repoUrl: string;
  /** Default freshness warning threshold in days */
  staleThresholdDays: number;
}

const UMBRELLA_DOMAIN = process.env.LOCALMAXXING_UMBRELLA_DOMAIN ?? "smartlikeacrow.com";
const SUBDOMAIN = process.env.LOCALMAXXING_SUBDOMAIN ?? "localai";
const SITE_URL = process.env.LOCALMAXXING_SITE_URL ?? `https://${SUBDOMAIN}.${UMBRELLA_DOMAIN}`;

export const siteConfig: SiteConfig = {
  name: "LocalMaxxing",
  tagline: "Data-first local AI inference wiki, hardware decision engine, and MCP.",
  umbrellaDomain: UMBRELLA_DOMAIN,
  subdomain: SUBDOMAIN,
  siteUrl: SITE_URL,
  mcpUrl: process.env.LOCALMAXXING_MCP_URL ?? `${SITE_URL}/mcp`,
  repoUrl: process.env.LOCALMAXXING_REPO_URL ?? "https://github.com/CrowBe/localmaxxing",
  staleThresholdDays: 90,
};
