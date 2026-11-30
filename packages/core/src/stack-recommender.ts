import type {
  HardwarePlatform,
  KnowledgeBase,
  StackRule,
  WorkloadType,
} from "./schema.js";

export interface StackRecommendationResult {
  matchedExact: boolean;
  platform: HardwarePlatform;
  workload: WorkloadType;
  stack: StackRule;
  fallbackNote?: string;
}

export function recommendStack(
  kb: KnowledgeBase,
  platform: HardwarePlatform,
  workload: WorkloadType,
): StackRecommendationResult {
  const exact = kb.stacks.find(
    (s) => s.platform === platform && s.workload === workload,
  );
  if (exact) {
    return { matchedExact: true, platform, workload, stack: exact };
  }

  // Fallback to best available rule for the same hardware platform
  const samePlatform = kb.stacks.find((s) => s.platform === platform);
  if (samePlatform) {
    return {
      matchedExact: false,
      platform,
      workload,
      stack: samePlatform,
      fallbackNote: `No specialized "${workload}" rule exists for "${platform}"; returning the primary "${samePlatform.workload}" stack for this platform.`,
    };
  }

  // Final fallback to universal CPU/desktop foundation
  const fallback = kb.stacks[0];
  if (!fallback) {
    throw new Error("No stack rules loaded in knowledge base");
  }
  return {
    matchedExact: false,
    platform,
    workload,
    stack: fallback,
    fallbackNote: "Returned default stack rule.",
  };
}
