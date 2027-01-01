import { featureGuides } from "./features-content.ts";

export function featureSectionIds(): string[] {
  return featureGuides.map((feature) => feature.id);
}

export function parseFeatureHash(hash: string, ids: string[] = featureSectionIds()): string | null {
  const id = hash.replace(/^#/, "").trim();
  return ids.includes(id) ? id : null;
}

export function openFeatureSection(openIds: readonly string[], id: string): string[] {
  return openIds.includes(id) ? [...openIds] : [...openIds, id];
}

export function toggleFeatureSection(openIds: readonly string[], id: string): string[] {
  return openIds.includes(id) ? openIds.filter((openId) => openId !== id) : [...openIds, id];
}

export function expandAllFeatureSections(ids: string[] = featureSectionIds()): string[] {
  return [...ids];
}

export function collapseAllFeatureSections(): string[] {
  return [];
}
