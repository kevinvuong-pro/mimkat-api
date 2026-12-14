import { WsException } from '@nestjs/websockets';

export interface CallSignalPayload {
  conversationId: string;
  kind: 'end' | 'offer' | 'answer' | 'ice-candidate';
  description?: { sdp: string; type: 'offer' | 'answer' };
  candidate?: { candidate: string; sdpMid?: null | string; sdpMLineIndex?: null | number };
}

export interface ParsedCallSignal {
  conversationId: string;
  kind: CallSignalPayload['kind'];
  description?: { sdp: string; type: 'offer' | 'answer' };
  candidate?: { candidate: string; sdpMid?: null | string; sdpMLineIndex?: null | number };
}

export function parseCallSignal(payload: CallSignalPayload): ParsedCallSignal {
  if (
    !payload ||
    typeof payload.conversationId !== 'string' ||
    !payload.conversationId.trim() ||
    payload.conversationId.length > 64 ||
    !['offer', 'answer', 'ice-candidate', 'end'].includes(payload.kind)
  ) {
    throw new WsException('Invalid call signal');
  }

  const conversationId = payload.conversationId.trim();

  let description: ParsedCallSignal['description'];
  if (payload.kind === 'offer' || payload.kind === 'answer') {
    if (
      !payload.description ||
      typeof payload.description !== 'object' ||
      typeof payload.description.sdp !== 'string' ||
      !payload.description.sdp ||
      payload.description.sdp.length > 100_000 ||
      payload.description.type !== payload.kind
    ) {
      throw new WsException('Invalid session description');
    }
    description = { sdp: payload.description.sdp, type: payload.description.type };
  }

  let candidate: ParsedCallSignal['candidate'];
  if (payload.kind === 'ice-candidate') {
    const cand = payload.candidate;
    const validSdpMid =
      cand?.sdpMid === undefined ||
      cand.sdpMid === null ||
      (typeof cand.sdpMid === 'string' && cand.sdpMid.length <= 64);
    const validSdpMLineIndex =
      cand?.sdpMLineIndex === undefined ||
      cand.sdpMLineIndex === null ||
      (typeof cand.sdpMLineIndex === 'number' &&
        Number.isInteger(cand.sdpMLineIndex) &&
        cand.sdpMLineIndex >= 0 &&
        cand.sdpMLineIndex <= 64);

    if (
      !cand ||
      typeof cand !== 'object' ||
      typeof cand.candidate !== 'string' ||
      cand.candidate.length > 4096 ||
      !validSdpMid ||
      !validSdpMLineIndex
    ) {
      throw new WsException('Invalid ICE candidate');
    }

    candidate = {
      candidate: cand.candidate,
      ...(cand.sdpMid !== undefined ? { sdpMid: cand.sdpMid } : {}),
      ...(cand.sdpMLineIndex !== undefined ? { sdpMLineIndex: cand.sdpMLineIndex } : {}),
    };
  }

  return {
    conversationId,
    kind: payload.kind,
    ...(description ? { description } : {}),
    ...(candidate ? { candidate } : {}),
  };
}
