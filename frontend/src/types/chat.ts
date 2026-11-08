export interface GameRecommendation {
  gameId: number | null;
  rankPosition?: number;
  external_api_id?: string | null;
  title: string;
  rating: number | null;
  sessionLength: string | null;
  platforms: string[];
  matchRationale: string | null;
  description?: string;
  genre?: string;
  coverUrl?: string;
  difficulty?: string | null;
  playtime?: number | null;
}
export type TurnStatus = 'pending' | 'completed' | 'failed';
export interface Conversation {
  conversationId: string; title: string; status: 'active' | 'archived'; lastTurnNo: number;
  processing: boolean; createdAt: string; updatedAt: string;
}
export interface PersistentMessage {
  messageId: string; conversationId: string; turnNo: number; role: 'user' | 'assistant';
  requestId: string; status: TurnStatus; content: string | null; recommendation: GameRecommendation | null;
  errorCode: string | null; createdAt: string; completedAt: string | null;
}
export interface ConversationPage { conversations: Conversation[]; nextCursor: string | null }
export interface MessagePage { messages: PersistentMessage[]; nextBeforeTurn: number | null }
export interface ChatTurn { conversationId: string; requestId: string; turnNo: number; status: TurnStatus; messages: PersistentMessage[] }
export interface SendChatInput { requestId: string; expectedLastTurnNo: number; message: string; filter: string | null }
export interface ChatMessage {
  id: string; sender: 'user' | 'assistant'; text: string; timestamp: Date; recommendations?: GameRecommendation[];
  requestId?: string; turnNo?: number; status?: TurnStatus;
}
