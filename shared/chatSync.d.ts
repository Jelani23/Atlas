export interface ChatMessage { id: string; role: 'user' | 'atlas'; text: string; requestId?: string; streaming?: boolean }
export function mergeChatMessage(messages: ChatMessage[], incoming: unknown): ChatMessage[];
