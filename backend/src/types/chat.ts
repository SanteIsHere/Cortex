export type ConversationStatus = 'active' | 'archived';
export type ChatRole = 'user' | 'assistant';
export type ChatMessageStatus = 'pending' | 'completed' | 'failed';
export interface ChatIdentity { uid: string; email?: string | null }
export interface ConversationDto {
  conversationId: string;
  title: string;
  status: ConversationStatus;
  lastTurnNo: number;
  processing: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface ChatRecommendationSnapshot {
  recommendationId?: number | null;
  rankPosition?: number;
  playtime?: number | null;
  gameId: number | null;
  external_api_id?: string | null;
  api_source?: 'igdb' | 'rawg';
  title: string;
  rating: number | null;
  sessionLength: string | null;
  platforms: string[];
  matchRationale: string | null;
  description?: string;
  genre?: string;
  coverUrl?: string;
  difficulty?: string | null;
}
export interface ChatMessageDto {
  messageId: string;
  conversationId: string;
  turnNo: number;
  role: ChatRole;
  requestId: string;
  status: ChatMessageStatus;
  content: string | null;
  recommendations: ChatRecommendationSnapshot[];
  errorCode: string | null;
  createdAt: string;
  completedAt: string | null;
}
export interface ConversationPage { conversations: ConversationDto[]; nextCursor: string | null }
export interface MessagePage { messages: ChatMessageDto[]; nextBeforeTurn: number | null }

export interface ChatProviderInput {
  ownerUserId: number;
  turnNo: number;
  attemptId: string;
  conversationId: string;
  requestId: string;
  message: string;
  filter: string | null;
  ignoreUserPreferences: boolean;
}
// Internal provider boundary: owner/attempt metadata is never sent to Gemini.
export type ChatProvider = (input: ChatProviderInput) => Promise<unknown>;
export interface TurnDto {
  conversationId: string;
  requestId: string;
  turnNo: number;
  status: ChatMessageStatus;
  messages: ChatMessageDto[];
}
export interface TurnReservation {
  turn: TurnDto;
  attemptId: string | null;
}
