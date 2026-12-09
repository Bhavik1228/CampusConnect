export type TaskStatus =
  | 'queued'
  | 'assigned'
  | 'in_progress'
  | 'waiting'
  | 'blocked'
  | 'awaiting_review'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type AgentStatus = 'idle' | 'active' | 'blocked' | 'completed' | 'failed';

export type AgentRole =
  | 'Frontend Developer'
  | 'Backend Developer'
  | 'Database Engineer'
  | 'Security Engineer'
  | 'UI/UX Engineer'
  | 'QA Engineer'
  | 'Testing Engineer'
  | 'Documentation Engineer'
  | 'Integration Engineer'
  | 'Mobile Developer'
  | 'Research Engineer'
  | 'Performance Engineer'
  | 'DevOps Engineer'
  | 'Accessibility Engineer'
  | 'API Engineer'
  | 'Data Engineer'
  | 'Content Engineer'
  | 'Developer Experience Engineer';

export interface AgentRecord {
  id: string;
  name: string;
  model: string;
  role: AgentRole;
  sessionId: string | null;
  status: AgentStatus;
  currentTaskId: string | null;
  completedTaskCount: number;
  failedTaskCount: number;
  startTime: string | null;
  elapsedTimeMs: number | null;
  lastActivityAt: string | null;
}

export interface TaskRecord {
  id: string;
  title: string;
  description: string;
  priority: 'low' | 'medium' | 'high' | 'critical';
  status: TaskStatus;
  assignedAgentId: string | null;
  opusPrompt: string | null;
  workerPrompt: string | null;
  dependencies: string[];
  creationTime: string;
  startTime: string | null;
  completionTime: string | null;
  elapsedTimeMs: number | null;
  completionReport: string | null;
  files: string[];
  acceptanceCriteria: string[];
}

export interface OrchestrationState {
  version: string;
  createdAt: string;
  lastUpdatedAt: string;
  agents: AgentRecord[];
  tasks: TaskRecord[];
  totalTasks: number;
  queuedTasks: number;
  assignedTasks: number;
  inProgressTasks: number;
  waitingTasks: number;
  blockedTasks: number;
  awaitingReviewTasks: number;
  completedTasks: number;
  failedTasks: number;
  cancelledTasks: number;
  totalAgents: number;
  activeAgents: number;
  idleAgents: number;
  blockedAgents: number;
  completedAgents: number;
  failedAgents: number;
}
