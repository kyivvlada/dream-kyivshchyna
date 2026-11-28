export type CommunityStatus = "single" | "multiple" | "undetermined";

export interface Project {
  n: number | null;
  code: string;
  name: string;
  sector: string | null;
  subsector: string | null;
  communityRaw: string | null;
  communityStatus: CommunityStatus;
  community: string | null;
  communities: string[];
  communityCode: string | null;
  territory: string | null;
  initiator: string | null;
  budget: number | null;
  activeCost: number | null;
  stage: string | null;
  portfolio: string | null;
  url: string | null;
  updated: string | null;
  updatedRaw: string | null;
  extra?: Record<string, string>;
  funded?: number | null; // забезпечене фінансування — якщо колонка є у файлі
  need?: number | null; // потреба у фінансуванні — якщо колонка є у файлі
}

export interface Snapshot {
  schema: number;
  date: string;
  sourceFile: string;
  sourceUrl: string;
  importedAt: string;
  summary: {
    title: string | null;
    notes: { label: string; text: string }[];
    links: { label: string; url: string }[];
    declared: Record<string, number>;
    dreamAggregateBudget: number | null;
    sectorTable?: { sector: string; count: number; budget: number | null; dreamAggregate: number | null }[];
  };
  sourceFormat?: string;
  sourceModified?: string | null;
  sheets?: { included: string; excluded: string | null };
  changeLog?: Record<string, string>[];
  toVerify?: Record<string, string>[];
  checks: { label: string; ok: boolean; detail: string }[];
  issues: string[];
  included: Project[];
  excluded: Project[];
}

export interface Filters {
  q: string;
  sector: string | null;
  subsector: string | null;
  community: string | null; // назва громади або спецключ
  initiator: string | null;
  stage: string | null;
  geo: CommunityStatus | null;
  bmin: number | null; // індекс у BUDGET_EDGES
  bmax: number | null;
  district: string | null; // КАТОТТГ району
  metric: string | null; // показник карти
  cmp: string | null; // дата зрізу для порівняння
}

export const EMPTY_FILTERS: Filters = {
  q: "", sector: null, subsector: null, community: null, initiator: null,
  stage: null, geo: null, bmin: null, bmax: null,
  district: null, metric: null, cmp: null,
};

export type View = "overview" | "sectors" | "projects" | "excluded" | "changes" | "hromady" | "about" | "project";
