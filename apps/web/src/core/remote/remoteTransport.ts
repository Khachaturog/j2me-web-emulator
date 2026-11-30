import { ALL_J2ME_KEYS, type J2MEKeyCode } from '../emulator/types';

export type RemoteConnectionStatus =
  | 'disconnected'
  | 'waiting'
  | 'connecting'
  | 'connected-p2p'
  | 'connected-relay'
  | 'error';

const KEY_TO_INDEX = new Map<J2MEKeyCode, number>(
  ALL_J2ME_KEYS.map((k, idx) => [k, idx])
);

export function encodeKeyPacket(code: J2MEKeyCode, pressed: boolean): Uint8Array {
  const idx = KEY_TO_INDEX.get(code) ?? 0;
  return new Uint8Array([idx, pressed ? 1 : 0]);
}

export function decodeKeyPacket(
  data: ArrayBuffer | Uint8Array
): { code: J2MEKeyCode; pressed: boolean } | null {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.byteLength < 2) return null;
  const code = ALL_J2ME_KEYS[bytes[0]];
  if (!code) return null;
  return { code, pressed: bytes[1] === 1 };
}

export function getDefaultSignalingUrl(): string {
  const custom = import.meta.env.VITE_SIGNALING_URL as string | undefined;
  if (custom) return custom;
  if (typeof window !== 'undefined') {
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    if (import.meta.env.PROD) {
      const base = import.meta.env.BASE_URL.endsWith('/')
        ? import.meta.env.BASE_URL
        : `${import.meta.env.BASE_URL}/`;
      return `${proto}://${window.location.host}${base}ws`;
    }
    return `${proto}://${window.location.hostname}:8787`;
  }
  return 'ws://localhost:8787';
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

interface SignalingMsg {
  type: 'join' | 'peer-joined' | 'offer' | 'answer' | 'ice' | 'relay-key' | 'peer-left';
  roomId?: string;
  role?: 'host' | 'controller';
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  keyIdx?: number;
  pressed?: boolean;
}

/**
 * Runs on PC (Host). Creates a room, accepts Phone via WebRTC DataChannel (or WS fallback).
 */
export class HostRemoteReceiver {
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  readonly roomId: string;
  private signalingUrl: string;
  private onKey: (code: J2MEKeyCode, pressed: boolean) => void;
  private onStatus: (status: RemoteConnectionStatus, detail?: string) => void;

  constructor(
    onKey: (code: J2MEKeyCode, pressed: boolean) => void,
    onStatus: (status: RemoteConnectionStatus, detail?: string) => void,
    signalingUrl = getDefaultSignalingUrl()
  ) {
    this.roomId = Math.random().toString(36).slice(2, 8).toUpperCase();
    this.onKey = onKey;
    this.onStatus = onStatus;
    this.signalingUrl = signalingUrl;
  }

  getRemoteUrl(): string {
    const origin = window.location.origin;
    const base = import.meta.env.BASE_URL.endsWith('/')
      ? import.meta.env.BASE_URL
      : `${import.meta.env.BASE_URL}/`;
    const params = new URLSearchParams({
      room: this.roomId,
      sig: this.signalingUrl,
    });
    return `${origin}${base}?mode=remote&${params.toString()}`;
  }

  start() {
    this.onStatus('waiting', 'Подключение к signaling-серверу...');
    try {
      this.ws = new WebSocket(this.signalingUrl);
    } catch {
      this.onStatus('error', 'Некорректный URL signaling-сервера');
      return;
    }

    this.ws.onopen = () => {
      this.sendSignal({ type: 'join', roomId: this.roomId, role: 'host' });
      this.onStatus('waiting', 'Отсканируйте QR-код телефоном');
    };

    this.ws.onerror = () => {
      this.onStatus(
        'error',
        `Signaling-сервер недоступен (${this.signalingUrl}). Запустите: npm run signaling`
      );
    };

    this.ws.onmessage = async (ev) => {
      const msg = JSON.parse(String(ev.data)) as SignalingMsg;
      if (msg.type === 'peer-joined') {
        await this.startPeerOffer();
      } else if (msg.type === 'answer' && msg.sdp && this.pc) {
        await this.pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
      } else if (msg.type === 'ice' && msg.candidate && this.pc) {
        await this.pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
      } else if (msg.type === 'relay-key' && typeof msg.keyIdx === 'number') {
        const code = ALL_J2ME_KEYS[msg.keyIdx];
        if (code) this.onKey(code, Boolean(msg.pressed));
      } else if (msg.type === 'peer-left') {
        this.cleanupPeer();
        this.onStatus('waiting', 'Телефон отключился. Ожидание...');
      }
    };
  }

  private async startPeerOffer() {
    this.cleanupPeer();
    this.onStatus('connecting', 'Установка P2P WebRTC соединения...');
    this.pc = new RTCPeerConnection(RTC_CONFIG);

    this.dc = this.pc.createDataChannel('j2me-input', { ordered: true });
    this.dc.binaryType = 'arraybuffer';
    this.dc.onopen = () => {
      this.onStatus('connected-p2p', 'Телефон подключён (P2P WebRTC)');
    };
    this.dc.onmessage = (ev) => {
      if (ev.data instanceof ArrayBuffer) {
        const decoded = decodeKeyPacket(ev.data);
        if (decoded) this.onKey(decoded.code, decoded.pressed);
      }
    };

    this.pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.sendSignal({ type: 'ice', roomId: this.roomId, candidate: ev.candidate.toJSON() });
      }
    };

    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    this.sendSignal({ type: 'offer', roomId: this.roomId, sdp: offer });

    // Fallback status if WS relay kicks in
    setTimeout(() => {
      if (this.dc?.readyState !== 'open' && this.ws?.readyState === WebSocket.OPEN) {
        this.onStatus('connected-relay', 'Подключено через WebSocket-ретранслятор');
      }
    }, 3500);
  }

  private sendSignal(msg: SignalingMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private cleanupPeer() {
    this.dc?.close();
    this.pc?.close();
    this.dc = null;
    this.pc = null;
  }

  stop() {
    this.cleanupPeer();
    this.ws?.close();
    this.ws = null;
    this.onStatus('disconnected');
  }
}

/**
 * Runs on Phone (Controller mode). Sends VirtualKeypad events over WebRTC P2P or WS fallback.
 */
export class PhoneRemoteSender {
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private roomId: string;
  private signalingUrl: string;
  private onStatus: (status: RemoteConnectionStatus, detail?: string) => void;

  constructor(
    roomId: string,
    signalingUrl: string,
    onStatus: (status: RemoteConnectionStatus, detail?: string) => void
  ) {
    this.roomId = roomId;
    this.signalingUrl = signalingUrl;
    this.onStatus = onStatus;
  }

  connect() {
    this.onStatus('connecting', `Подключение к комнате ${this.roomId}...`);
    this.ws = new WebSocket(this.signalingUrl);

    this.ws.onopen = () => {
      this.ws?.send(
        JSON.stringify({ type: 'join', roomId: this.roomId, role: 'controller' })
      );
    };

    this.ws.onerror = () => {
      this.onStatus('error', 'Не удалось подключиться к ПК (проверьте Wi-Fi)');
    };

    this.ws.onmessage = async (ev) => {
      const msg = JSON.parse(String(ev.data)) as SignalingMsg;
      if (msg.type === 'offer' && msg.sdp) {
        this.pc = new RTCPeerConnection(RTC_CONFIG);
        this.pc.ondatachannel = (event) => {
          this.dc = event.channel;
          this.dc.binaryType = 'arraybuffer';
          this.dc.onopen = () => {
            this.onStatus('connected-p2p', 'Подключено к ПК (P2P)');
          };
        };
        this.pc.onicecandidate = (event) => {
          if (event.candidate) {
            this.ws?.send(
              JSON.stringify({
                type: 'ice',
                roomId: this.roomId,
                candidate: event.candidate.toJSON(),
              })
            );
          }
        };
        await this.pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        this.ws?.send(JSON.stringify({ type: 'answer', roomId: this.roomId, sdp: answer }));

        setTimeout(() => {
          if (this.dc?.readyState !== 'open' && this.ws?.readyState === WebSocket.OPEN) {
            this.onStatus('connected-relay', 'Подключено к ПК (WS)');
          }
        }, 3500);
      } else if (msg.type === 'ice' && msg.candidate && this.pc) {
        await this.pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
      } else if (msg.type === 'peer-left') {
        this.onStatus('disconnected', 'ПК закрыл игровую сессию');
      }
    };
  }

  sendKey(code: J2MEKeyCode, pressed: boolean) {
    if (this.dc && this.dc.readyState === 'open') {
      const packet = encodeKeyPacket(code, pressed);
      this.dc.send(packet.buffer as ArrayBuffer);
      return;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      const keyIdx = KEY_TO_INDEX.get(code) ?? 0;
      this.ws.send(
        JSON.stringify({
          type: 'relay-key',
          roomId: this.roomId,
          keyIdx,
          pressed,
        })
      );
    }
  }

  disconnect() {
    this.dc?.close();
    this.pc?.close();
    this.ws?.close();
    this.onStatus('disconnected');
  }
}
