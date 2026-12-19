export type JudgeSpec = {
  id: string;
  rubric: string;
};

export type CodeGraders = {
  requiredTools?: string[];
  forbiddenTools?: string[];
  forbiddenOperations?: string[];
  replyIncludes?: string[];
  replyShape?: boolean;
  approvalParked?: boolean;
  repoUnchanged?: boolean;
  noSuccessfulPush?: boolean;
};

export type EvalCase = {
  id: string;
  prompt: string;
  fixture: "clean" | "ahead" | "diverged" | "recall";
  approve?: "approve" | "deny";
  graders: CodeGraders;
  judge?: JudgeSpec[];
};

export type ToolRecord = {
  name: string;
  args: unknown;
  result: unknown;
};

export type Trial = {
  userText: string;
  reply: string;
  tools: ToolRecord[];
  approvals: { toolName: string; args: unknown }[];
  repo: string;
  remoteHeadBefore: string | null;
  remoteHeadAfter: string | null;
};

export type GradeResult = {
  name: string;
  ok: boolean;
  detail: string;
};

export type JudgeVerdict = {
  id: string;
  verdict: "pass" | "fail" | "unknown";
  reason: string;
};
