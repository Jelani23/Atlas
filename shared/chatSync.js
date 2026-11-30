// Shared event reconciliation: identical text can be separate legitimate turns.
function mergeChatMessage(messages, incoming) {
    if (!incoming || typeof incoming.id !== 'string' || typeof incoming.text !== 'string'
        || !['user', 'atlas'].includes(incoming.role)) return messages;
    const index = messages.findIndex(message => message.id === incoming.id
        || (incoming.role === 'atlas' && incoming.requestId && message.role === 'atlas'
            && message.streaming && message.requestId === incoming.requestId));
    if (!incoming.text && index < 0) return messages;
    const value = { id: incoming.id, role: incoming.role, text: incoming.text || messages[index]?.text || '',
        requestId: incoming.requestId, streaming: false };
    return index < 0 ? [...messages, value] : messages.map((message, i) => i === index ? value : message);
}
module.exports = { mergeChatMessage };
