export type MemoryCategory =
  | "identity"
  | "goal"
  | "preference"
  | "person"
  | "task"
  | "meeting"
  | "note";

export interface MemoryItem {
  id: string;
  category: MemoryCategory;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface AgentStep {
  title: string;
  status: "pending" | "in_progress" | "done" | "failed";
}

export interface ToolTraceItem {
  name: string;
  status: "running" | "done" | "error";
  summary?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "ultron";
  text: string;
  timestamp: string;
  needsGoogleAuth?: boolean;
  needsCalendarWriteScope?: boolean;
  pendingEvent?: CalendarEventDraft;
  sources?: { title: string; url: string }[];
  openUrl?: string;
  screenshotDataUrl?: string;
  tools?: ToolTraceItem[];
  steps?: AgentStep[];
}

export interface UltronTask {
  id: string;
  title: string;
  status: "running" | "pending" | "done";
  createdAt: string;
}

export interface CalendarEventDraft {
  summary: string;
  startIso: string;
  endIso: string;
  description?: string;
}

export interface CalendarEventItem {
  id: string;
  summary: string;
  start: string;
  end: string;
  location?: string;
  htmlLink?: string;
}

export interface YouTubeVideoItem {
  id: string;
  title: string;
  publishedAt: string;
  views: string;
  likes: string;
  commentsCount: string;
}

export interface YouTubeCommentItem {
  id: string;
  videoTitle: string;
  author: string;
  text: string;
  likes: number;
}

export interface YouTubeSummary {
  channelTitle: string;
  subscribers: string;
  totalViews: string;
  videoCount: string;
  latestVideos: YouTubeVideoItem[];
  topComments: YouTubeCommentItem[];
  aiSuggestions?: {
    videoIdeas: { title: string; hook: string }[];
    draftReplies: { commentId: string; author: string; original: string; draftReply: string }[];
  };
}
