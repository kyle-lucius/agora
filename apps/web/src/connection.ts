import {
  attachmentChunkLimit, attachmentLimit, channelProtocol, hostErrorKey, isHostOutdated, utf8,
  type AttachmentEvent, type AttachmentStart, type HostEvent, type HostVersion,
} from './protocol.ts';
import { agoraVersion } from './brand';
import { UIError, errorKey, type MessageKey } from './locales';

type CryptoResult = { value: unknown; error?: string };
type GoRuntime = { importObject: WebAssembly.Imports; run(instance: WebAssembly.Instance): Promise<void> };
const runtime = globalThis as typeof globalThis & {
  Go?: new () => GoRuntime;
  agoraCrypto?: (...args: unknown[]) => CryptoResult;
};
let loading: Promise<void> | undefined;

async function loadCrypto() {
  loading ??= (async () => {
    if (!runtime.Go) await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = `${import.meta.env.BASE_URL}crypto/wasm_exec.js`;
      script.onload = () => resolve();
      script.onerror = () => { script.remove(); reject(new UIError('cryptoLoad')); };
      document.head.append(script);
    });
    if (!runtime.Go) throw new UIError('cryptoLoad');
    const response = await fetch(`${import.meta.env.BASE_URL}crypto/agora.wasm`);
    if (!response.ok) throw new UIError('cryptoLoad');
    const go = new runtime.Go();
    const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), go.importObject);
    void go.run(instance).catch(() => { delete runtime.agoraCrypto; });
    if (!runtime.agoraCrypto) throw new UIError('cryptoLoad');
  })().catch(error => { loading = undefined; throw error; });
  return loading;
}

const cryptoErrors = new Map<string, MessageKey>([
  ['invalid_identity_input', 'invalidPasscodeLength'],
  ['fingerprint_mismatch', 'fingerprintMismatch'],
  ['invalid_handshake', 'invalidHandshake'],
  ['handshake_rejected', 'handshakeRejected'],
  ['identity_not_ready', 'identityNotReady'],
  ['send_limit', 'sendLimit'],
  ['invalid_frame', 'invalidFrame'],
  ['integrity_failed', 'integrityFailed'],
]);

function cryptoCall<T>(operation: string, ...args: unknown[]): T {
  const result = runtime.agoraCrypto?.(operation, ...args);
  if (!result) throw new UIError('cryptoUnavailable');
  if (result.error) throw new UIError(cryptoErrors.get(result.error) ?? 'protocolError');
  return result.value as T;
}

export function warmCrypto() {
  return loadCrypto();
}

type Callbacks = {
  verified(): void;
  party(value: {type:string; party:unknown}): void;
  event(value: HostEvent): void;
  closed(message: MessageKey, hostVersion?: string): void;
};

export class Connection {
  private socket: WebSocket;
  private phase: 'key' | 'handshake' | 'version' | 'ready' = 'key';
  private stopped = false;
  private timer: ReturnType<typeof setTimeout>;
  private uploadFrame?: { id: number; finish(error?: UIError): void };
  private fileChunks: Uint8Array<ArrayBuffer>[] = [];
  private fileBytes = 0;

  constructor(address: string, fingerprint: string, private callbacks: Callbacks) {
    // Open in the page in response to the user's click so Chromium can prompt.
    this.socket = new WebSocket(address);
    this.socket.binaryType = 'arraybuffer';
    this.timer = setTimeout(() => this.fail('connectionTimeout'), 20_000);
    this.socket.onmessage = ({ data }) => {
      if (this.stopped) return;
      try {
        if (!(data instanceof ArrayBuffer)) throw new UIError('invalidFrame');
        const bytes = new Uint8Array(data);
        if (this.phase === 'key') {
          this.phase = 'handshake';
          this.socket.send(cryptoCall<Uint8Array<ArrayBuffer>>('start', bytes, fingerprint));
        } else if (this.phase === 'handshake') {
          cryptoCall('finish', bytes);
          this.phase = 'version';
          this.sendEncrypted({ type: 'version' });
        } else {
          const json = new TextDecoder('utf-8', { fatal: true }).decode(cryptoCall<Uint8Array<ArrayBuffer>>('decrypt', bytes));
          const event = JSON.parse(json) as HostEvent | HostVersion | AttachmentEvent;
          if (this.phase === 'version') {
            if (event.type === 'attachment_ready' || event.type === 'attachment_chunk') throw new UIError('invalidFrame');
            this.checkVersion(event);
          } else if (event.type.startsWith('party_') && 'party' in event) {
            this.callbacks.party(event);
          } else if (event.type === 'attachment_ready') {
            if (this.uploadFrame?.id === event.request_id) this.uploadFrame.finish();
          } else if (event.type === 'attachment_chunk') {
            const data = Uint8Array.from(atob(event.data), char => char.charCodeAt(0));
            this.fileBytes += data.length;
            if (!data.length || data.length > attachmentChunkLimit || this.fileBytes > attachmentLimit) throw new UIError('invalidFrame');
            this.fileChunks.push(data);
          } else if (event.type !== 'version') {
            if (event.type === 'error' && this.uploadFrame && this.uploadFrame.id === event.request_id) {
              this.uploadFrame.finish(new UIError(hostErrorKey(event.code)));
              return;
            }
            if (event.type === 'message' && event.attachment) {
              const file = event.attachment;
              if (file.size !== this.fileBytes) throw new UIError('invalidFrame');
              file.blob = new Blob(this.fileChunks);
              this.fileChunks = [];
              this.fileBytes = 0;
              event.text ??= '';
            } else if (this.fileBytes) {
              throw new UIError('invalidFrame');
            }
            this.callbacks.event(event);
          }
        }
      } catch (error) {
        this.fail(errorKey(error, 'protocolError'));
      }
    };
    this.socket.onerror = () => this.fail('connectFailed');
    this.socket.onclose = () => this.fail(
      this.phase === 'ready' ? 'connectionClosed' : 'handshakeClosed',
    );
  }

  private checkVersion(event: HostEvent | HostVersion) {
    // Released Hosts before version checks reject this pre-login request.
    if (event.type === 'error' && event.code === 'hello_required') {
      this.fail('hostVersionUnavailable');
      return;
    }
    if (event.type !== 'version') throw new UIError('protocolError');
    if (isHostOutdated(event.version, agoraVersion)) {
      this.fail('hostOutdated', event.version);
      return;
    }
    if (event.protocol !== channelProtocol) {
      this.fail('incompatibleProtocol');
      return;
    }
    this.phase = 'ready';
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.fail('authTimeout'), 30_000);
    this.callbacks.verified();
  }

  authenticate(name: string, passcode: string) {
    const password = utf8.encode(passcode);
    try {
      cryptoCall('derive', name, password);
      this.send({ ...cryptoCall<object>('proof', ''), type: 'hello', protocol: channelProtocol });
    } finally {
      password.fill(0);
    }
  }

  takeOver(challenge: string) {
    if (!/^[0-9a-f]{64}$/.test(challenge)) throw new UIError('invalidChallenge');
    this.send({ ...cryptoCall<object>('proof', challenge), type: 'takeover', challenge });
  }

  forgetIdentity() {
    clearTimeout(this.timer);
    cryptoCall('forget');
  }

  send(message: object) {
    if (this.stopped || this.phase !== 'ready' || this.socket.readyState !== WebSocket.OPEN) {
      throw new UIError('connectionUnavailable');
    }
    this.sendEncrypted(message);
  }

  async sendAttachment(start: AttachmentStart, file: File, id: number, progress: (sent: number) => void) {
    try {
      await this.sendUploadFrame({ ...start, request_id: id }, id);
      for (let offset = 0; offset < file.size; offset += attachmentChunkLimit) {
        const chunk = new Uint8Array(await file.slice(offset, offset + attachmentChunkLimit).arrayBuffer());
        await this.sendUploadFrame({ type: 'attachment_chunk', data: btoa(String.fromCharCode(...chunk)), request_id: id }, id);
        progress(offset + chunk.length);
      }
      this.send({ type: 'attachment_commit', request_id: id });
    } catch (error) {
      if (!this.stopped && this.socket.readyState === WebSocket.OPEN) this.sendEncrypted({ type: 'attachment_abort' });
      throw error;
    }
  }

  private sendUploadFrame(message: object, id: number) {
    return new Promise<void>((resolve, reject) => {
      const finish = (error?: unknown) => {
        clearTimeout(timer);
        this.uploadFrame = undefined;
        if (error) reject(error);
        else resolve();
      };
      const timer = setTimeout(() => finish(new UIError('attachmentInterrupted')), 20_000);
      this.uploadFrame = { id, finish };
      try { this.send(message); } catch (error) { finish(error); }
    });
  }

  private sendEncrypted(message: object) {
    this.socket.send(cryptoCall<Uint8Array<ArrayBuffer>>('encrypt', utf8.encode(JSON.stringify(message))));
  }

  close() {
    if (this.stopped) return;
    this.stopped = true;
    clearTimeout(this.timer);
    this.uploadFrame?.finish(new UIError('connectionUnavailable'));
    this.fileChunks = [];
    this.fileBytes = 0;
    this.socket.close();
    if (runtime.agoraCrypto) cryptoCall('reset');
  }

  private fail(message: MessageKey, hostVersion?: string) {
    if (this.stopped) return;
    this.close();
    this.callbacks.closed(message, hostVersion);
  }
}
