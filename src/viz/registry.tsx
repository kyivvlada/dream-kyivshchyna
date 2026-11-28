import React from "react";
import { AppCtx } from "../state";
import { View } from "../lib/types";
import { short, projectsWord, int } from "../lib/format";
import { sumBudget } from "../lib/data";
import {
  OverviewKpisBody, SectorBudgetBody, TopIncludedBody, TreemapBody, OverviewHromadyBody, BudgetBinsBody, StagesIncludedBody,
  SectorsChartBody, SectorCommunitiesBody, SectorSubsectorsBody, IncludedTableBody, ExcludedSectorsBody, ExcludedTopBody, ExcludedTableBody,
} from "../views/Views";
import {
  HromadyMapBody, HromadyRankingBody, HromadyTopBudgetBody, HromadyTopCountBody, HromadyTopNeedBody, HromadyDistrictsBody, HromadyOffMapBody,
} from "../views/Hromady";
import { METRICS } from "../lib/hromady";

/**
 * Реєстр візуалізацій. Ідентифікатор — постійний: на ньому тримаються посилання й коди вбудовування,
 * тому його не можна змінювати чи використовувати повторно. Нова візуалізація = новий запис тут
 * і <Viz id="…"/> у розділі; кнопка «Вбудувати» з’являється автоматично.
 */
export interface VizDef {
  id: string;
  section: View;
  kind: "chart" | "table" | "map" | "list" | "kpi";
  title: (c: AppCtx) => string;
  sub?: (c: AppCtx) => string;
  wide?: boolean;
  /** Чи має сенс режим порівняння двох зрізів (показ поруч). */
  compare?: boolean;
  Body: () => React.ReactElement | null;
}

const sel = (c: AppCtx) => (c.filters.sector ? ` · ${c.filters.sector}` : "");

export const VIZ: VizDef[] = [
  { id: "overviewKpis", section: "overview", kind: "kpi", title: () => "Портфель у цифрах", sub: (c) => `${int(c.included.length)} ${projectsWord(c.included.length)} у вибірці`, wide: true, compare: true, Body: () => <OverviewKpisBody /> },
  { id: "overviewSectorBudget", section: "overview", kind: "chart", title: () => "Бюджет за галузями", sub: (c) => `Сума заявлених бюджетів, ${short(sumBudget(c.included))} у вибірці. Натисніть на галузь, щоб відкрити її добірку.`, compare: true, Body: () => <SectorBudgetBody /> },
  { id: "overviewTop10", section: "overview", kind: "list", title: () => "Найдорожчі проєкти", sub: () => "Топ-10 за бюджетом у поточній вибірці", compare: true, Body: () => <TopIncludedBody /> },
  { id: "overviewTreemap", section: "overview", kind: "chart", title: () => "Як розподілено бюджет", sub: () => "Кожен прямокутник — проєкт, площа пропорційна бюджету. Групи — галузі; натисніть на заголовок групи, щоб відкрити галузь, або на прямокутник — щоб відкрити проєкт.", wide: true, Body: () => <TreemapBody /> },
  { id: "overviewHromady", section: "overview", kind: "chart", title: () => "Громади", sub: () => "Рейтинг визначених громад (топ-12)", compare: true, Body: () => <OverviewHromadyBody /> },
  { id: "overviewBudgetBins", section: "overview", kind: "chart", title: () => "Бюджетні діапазони", sub: () => "Кількість проєктів за розміром бюджету. Натисніть на стовпчик, щоб відфільтрувати.", compare: true, Body: () => <BudgetBinsBody /> },
  { id: "overviewStages", section: "overview", kind: "chart", title: () => "Стадії підготовки", sub: () => "Стадія підготовки документації в DREAM. Це не стадія будівництва.", compare: true, Body: () => <StagesIncludedBody /> },

  { id: "sectorsChart", section: "sectors", kind: "chart", title: () => "Галузі: кількість і бюджет", sub: () => "Натисніть на галузь, щоб відкрити її сторінку", wide: true, compare: true, Body: () => <SectorsChartBody /> },
  { id: "sectorCommunities", section: "sectors", kind: "chart", title: (c) => "Розподіл за громадами" + sel(c), sub: () => "Натисніть на громаду, щоб звузити добірку", compare: true, Body: () => <SectorCommunitiesBody /> },
  { id: "sectorTop10", section: "sectors", kind: "list", title: (c) => "Найдорожчі проєкти" + sel(c), sub: () => "За бюджетом проєкту", compare: true, Body: () => <TopIncludedBody /> },
  { id: "sectorSubsectors", section: "sectors", kind: "chart", title: (c) => "Підсектори" + sel(c), sub: () => "Натисніть, щоб відфільтрувати", compare: true, Body: () => <SectorSubsectorsBody /> },
  { id: "sectorTable", section: "sectors", kind: "table", title: (c) => "Усі проєкти" + sel(c), wide: true, Body: () => <IncludedTableBody /> },

  { id: "hromadyMap", section: "hromady", kind: "map", title: (c) => `Карта громад: ${(METRICS.find((m) => m.id === c.filters.metric) || METRICS[1]).label.toLowerCase()}`, sub: () => "Натисніть на громаду, щоб відкрити її панель", wide: true, Body: () => <HromadyMapBody /> },
  { id: "hromadyRanking", section: "hromady", kind: "table", title: () => "Рейтинг громад", wide: true, Body: () => <HromadyRankingBody /> },
  { id: "hromadyTopBudget", section: "hromady", kind: "chart", title: () => "Топ-10 громад за вартістю проєктів", sub: () => "Сума бюджетів проєктів, прив’язаних до однієї громади", compare: true, Body: () => <HromadyTopBudgetBody /> },
  { id: "hromadyTopCount", section: "hromady", kind: "chart", title: () => "Топ-10 громад за кількістю проєктів", compare: true, Body: () => <HromadyTopCountBody /> },
  { id: "hromadyTopNeed", section: "hromady", kind: "chart", title: () => "Топ-10 громад за потребою у фінансуванні", Body: () => <HromadyTopNeedBody /> },
  { id: "hromadyDistricts", section: "hromady", kind: "chart", title: () => "Розподіл за районами", sub: () => "Кожен проєкт враховано один раз. Обласні, київські й міжрайонні — окремими рядками сірим.", compare: true, Body: () => <HromadyDistrictsBody /> },
  { id: "hromadyOffMap", section: "hromady", kind: "list", title: () => "Проєкти поза картою громад і нестандартні прив’язки", sub: () => "Усе, що не зафарбовано на карті як проєкт однієї громади", wide: true, Body: () => <HromadyOffMapBody /> },

  { id: "projectsTable", section: "projects", kind: "table", title: () => "Проєкти портфеля", wide: true, Body: () => <IncludedTableBody /> },
  { id: "excludedSectors", section: "excluded", kind: "chart", title: () => "Галузевий розподіл виключених", sub: () => "Бюджет за галузями", compare: true, Body: () => <ExcludedSectorsBody /> },
  { id: "excludedTop10", section: "excluded", kind: "list", title: () => "Найдорожчі серед виключених", compare: true, Body: () => <ExcludedTopBody /> },
  { id: "excludedTable", section: "excluded", kind: "table", title: () => "Записи у фільтрі «Виключено»", wide: true, Body: () => <ExcludedTableBody /> },
];

export const vizById = (id: string) => VIZ.find((v) => v.id === id) || null;
