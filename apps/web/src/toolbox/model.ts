import { allMentionID, type Member, type Message, type Pat, type Prank, type State } from '../protocol.ts';
import { quoteMessage } from '../messages.ts';

export const tabLimit = 9;
export const tools = ['calculator', 'stopwatch', 'countdown'] as const;
export type Tool = (typeof tools)[number];
export type ToolTab = { id: string; tool: Tool; title?: string };
export type Tabs = { items: ToolTab[]; active?: string };
export type TabAction =
  | { type: 'reset' }
  | { type: 'open'; tab: ToolTab }
  | { type: 'select' | 'close' | 'only'; id: string }
  | { type: 'move'; id: string; to: string }
  | { type: 'rename'; id: string; title: string };

export function tabsReducer(state: Tabs, action: TabAction): Tabs {
  if (action.type === 'reset') return { items: [] };
  if (action.type === 'open') {
    if (state.items.length >= tabLimit) return state;
    return { items: [...state.items, action.tab], active: action.tab.id };
  }
  const index = state.items.findIndex(tab => tab.id === action.id);
  if (index < 0) return state;
  const items = state.items.slice();
  const tab = items[index];
  switch (action.type) {
    case 'select': return { items, active: tab.id };
    case 'only': return { items: [tab], active: tab.id };
    case 'close':
      items.splice(index, 1);
      return { items, active: state.active === tab.id ? (items[index] ?? items[index - 1])?.id : state.active };
    case 'move': {
      const next = items.findIndex(other => other.id === action.to);
      if (next < 0 || next === index) return state;
      items.splice(index, 1);
      items.splice(next, 0, tab);
      break;
    }
    case 'rename': items[index] = { ...tab, title: action.title.trim() || undefined }; break;
  }
  return { items, active: state.active };
}

export type Toast = {
  id: string; sender: Member; kind: 'direct' | 'mention' | 'pat' | 'prank';
  channel?: string; excerpt?: string;
};

export function toastFor(event: Message | Pat | Prank, state: State): Toast | undefined {
  const sender = event.sender;
  if (sender.id === state.self) return;
  // Pranks have neither a message ID nor a channel. Never retain their payload.
  if (event.type === 'prank') return { id: crypto.randomUUID(), sender, kind: 'prank' };
  const channel = state.channels.find(item => item.id === event.channel);
  if (!channel) return;
  const id = JSON.stringify([event.channel, event.id]);
  if (event.type === 'pat') {
    if (event.target.id === state.self) return { id, sender, kind: 'pat', channel: channel.id };
    return;
  }
  // Replies already carry a mandatory mention of the original author.
  const mentioned = event.mentions?.some(m => m.id === allMentionID || m.id === state.self);
  if (!channel.direct_peer && !mentioned) return;
  return { id, sender, kind: channel.direct_peer ? 'direct' : 'mention', channel: channel.id,
    excerpt: quoteMessage(event).text };
}
