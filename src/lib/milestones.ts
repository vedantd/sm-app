import { v1Request } from "./api/compat";

export type Achievement = {
  id: string;
  title: string;
  description: string;
};

export type Milestone = Achievement & {
  current: number;
  target: number;
  earned: boolean;
};

export function getMilestones(signal?: AbortSignal) {
  return v1Request<{ownerId: string; milestones: Milestone[]}>("/me/milestones", "GET", undefined, undefined, signal);
}

/** Deterministic next goal: closest uncompleted milestone, catalog order on ties. */
export function nextMilestone(milestones: Milestone[]) {
  return milestones.filter(m => !m.earned && m.target > 0)
    .sort((a,b) => b.current / b.target - a.current / a.target)[0];
}
