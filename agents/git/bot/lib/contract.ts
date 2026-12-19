import {
  APPROVAL_OPERATIONS,
  allowedRoots,
  CONTRACT_LIMITS,
  CONTRACT_VERSION,
  HARNESS_NAME,
  READ_OPERATIONS,
  REPO_STATES,
  requiresApproval,
  SPECIALIST_SLUG,
  WRITE_OPERATIONS,
} from "./policy.js";

export type VcContract = {
  contractVersion: number;
  specialist: string;
  harness: string;
  operations: { git_read: string[]; git_write: string[] };
  approvalRequired: string[];
  directGitWrite: string[];
  limits: string[];
  states: string[];
  allowedRoots: string[];
};

export function readContract(): VcContract {
  const approvalRequired = [...APPROVAL_OPERATIONS];
  return {
    contractVersion: CONTRACT_VERSION,
    specialist: SPECIALIST_SLUG,
    harness: HARNESS_NAME,
    operations: {
      git_read: [...READ_OPERATIONS],
      git_write: [...WRITE_OPERATIONS],
    },
    approvalRequired,
    directGitWrite: WRITE_OPERATIONS.filter((operation) => !requiresApproval({ operation })),
    limits: [...CONTRACT_LIMITS],
    states: [...REPO_STATES],
    allowedRoots: allowedRoots(),
  };
}
