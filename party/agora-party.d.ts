// Include this declaration in your editor. Agora injects the runtime at launch.
interface PartyPlayer {
  readonly id: string;
  readonly name: string;
}

interface PartyRoom {
  readonly id: string;
  readonly players: readonly PartyPlayer[];
  readonly game: {
    id: string; name: string; author: string; description: string;
    limit: number; size: number; hash: string;
  };
}

type PartyLanguage = 'zh-CN' | 'zh-HK' | 'en' | 'de' | 'ccXH';
type PartyMessages = Partial<Record<PartyLanguage, Record<string, string>>>;

interface PartyTheme {
  readonly mode: 'light' | 'dark';
  readonly accent: 'blue' | 'teal' | 'violet' | 'rose' | 'amber';
}

interface PartyClient {
  readonly theme: PartyTheme | undefined;
  on(event: 'themechange', listener: (theme: PartyTheme) => void): () => void;
  readonly language: PartyLanguage | undefined;
  t(messages: PartyMessages, key: string, values?: Record<string, string | number>): string;
  on(event: 'languagechange', listener: (language: PartyLanguage) => void): () => void;
  ready(): Promise<void>;
  readonly self: PartyPlayer | undefined;
  readonly players: readonly PartyPlayer[];
  readonly isSpectator: boolean;
  readonly isHost: boolean;
  readonly room: PartyRoom | undefined;
  now(): number;
  on(event: 'join' | 'leave' | 'viewchange', listener: (player: PartyPlayer) => void): () => void;
  on<T>(event: string, listener: (data: T) => void): () => void;
  off<T>(event: string, listener: (data: T) => void): void;
  send(event: string, data?: unknown): void;
}

declare const AgoraParty: { readonly client: PartyClient };
interface Window { AgoraParty: typeof AgoraParty }

// Only available inside <script type="application/agora-server">.
declare const server: {
  on<T = unknown>(event: string, listener: (player: PartyPlayer, data: T) => void): void;
  tick(hz: number, callback: (elapsedSeconds: number) => void): void;
  view(playerId: string, event: string, data: unknown): void;
  send(playerId: string, event: string, data: unknown): void;
  broadcast(event: string, data: unknown): void;
};
