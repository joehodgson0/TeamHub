export type ConsentResponseRecord = {
  policyId: string;
  version: number;
  guardianUserId: string;
  response: "accepted" | "declined";
  createdAt: Date | string;
};

export type ConsentPolicySummary = {
  id: string;
  required: boolean;
  currentVersion: number;
};

function timeValue(value: Date | string): number {
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

export function latestConsentResponse(
  responses: ConsentResponseRecord[],
  policyId: string,
): ConsentResponseRecord | undefined {
  return responses
    .filter((response) => response.policyId === policyId)
    .sort((left, right) => timeValue(right.createdAt) - timeValue(left.createdAt))[0];
}

export function requiredConsentSatisfied(
  policy: ConsentPolicySummary,
  responses: ConsentResponseRecord[],
): boolean {
  if (!policy.required) return true;
  const latestCurrent = responses
    .filter((response) => response.policyId === policy.id && response.version === policy.currentVersion)
    .sort((left, right) => timeValue(right.createdAt) - timeValue(left.createdAt))[0];
  return latestCurrent?.response === "accepted";
}

export function outstandingConsentActions(params: {
  policies: ConsentPolicySummary[];
  responses: ConsentResponseRecord[];
}): Array<{ policyId: string; required: boolean; currentVersion: number }> {
  const outstanding: Array<{ policyId: string; required: boolean; currentVersion: number }> = [];
  for (const policy of params.policies) {
    const latestCurrent = params.responses
      .filter((response) => response.policyId === policy.id && response.version === policy.currentVersion)
      .sort((left, right) => timeValue(right.createdAt) - timeValue(left.createdAt))[0];
    if (policy.required) {
      if (latestCurrent?.response !== "accepted") {
        outstanding.push({ policyId: policy.id, required: true, currentVersion: policy.currentVersion });
      }
    } else if (!latestCurrent) {
      outstanding.push({ policyId: policy.id, required: false, currentVersion: policy.currentVersion });
    }
  }
  return outstanding;
}
