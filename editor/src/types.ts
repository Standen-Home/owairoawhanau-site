import type { Role } from './auth';

export interface Env {
  APP_ORIGIN: string;
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  NOTION_API_TOKEN: string;
  ROLE_CONFIG_JSON: string;
  NOTION_VERSION: string;
  NOTION_RESOURCE_DATA_SOURCE_ID: string;
  NOTION_EDIT_LOG_DATA_SOURCE_ID: string;
  PUBLIC_SITE_BASE_URL: string;
  GITHUB_TOKEN?: string;
  GITHUB_OWNER?: string;
  GITHUB_REPO?: string;
  GITHUB_WORKFLOW?: string;
  ENVIRONMENT?: string;
  LOCAL_TEST_BYPASS?: string;
  ASSETS?: Fetcher;
  VISIBILITY_CLAIMS?: DurableObjectNamespace;
}

export interface Actor { email: string; role: Role }
export interface ResourceFields {
  name: string;
  englishTitle: string;
  summary: string;
  websiteDescription: string;
  keywords: string;
  tags: string[];
  websiteBodyMarkdown: string;
}
