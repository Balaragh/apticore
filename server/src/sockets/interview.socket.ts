import { Server, Socket } from 'socket.io';
import { parse as parseCookie } from 'cookie';
import { z } from 'zod';
import { Session, User, InterviewSession } from '../models';
import { hashToken, verifyGuestToken } from '../utils/crypto';
import { env } from '../config/env';

interface RoomParticipant {
  socketId: string;
  userId?: string;
  name: string;
  role: 'candidate' | 'interviewer';
  admitted: boolean;
  isHost: boolean;
  joinedAt: Date;
}

const CLOSED_INTERVIEW_STATUSES = new Set(['completed', 'cancelled', 'expired']);

// ─── Event Payload Validation Schemas ────────────────────────────────────────
const joinRoomSchema = z.object({
  roomCode: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{4,64}$/, 'Invalid roomCode format.'),
  name: z.string().trim().max(100).optional(),
});

const targetCandidateSchema = z.object({
  candidateSocketId: z.string().trim().min(1).max(128),
});

const sdpSchema = z.object({
  type: z.enum(['offer', 'pranswer', 'answer', 'rollback']),
  sdp: z.string().min(1).max(65536),
});

const webrtcOfferSchema = z.object({
  offer: sdpSchema,
  targetSocketId: z.string().trim().min(1).max(128).optional(),
  messageId: z.string().trim().max(128).optional(),
});

const webrtcAnswerSchema = z.object({
  answer: sdpSchema,
  targetSocketId: z.string().trim().min(1).max(128).optional(),
  messageId: z.string().trim().max(128).optional(),
});

const iceCandidateSchema = z.object({
  candidate: z
    .object({
      candidate: z.string().max(4096),
      sdpMid: z.string().max(256).nullable().optional(),
      sdpMLineIndex: z.number().int().min(0).max(64).nullable().optional(),
      usernameFragment: z.string().max(256).nullable().optional(),
    })
    .refine((obj) => JSON.stringify(obj).length <= 8192, 'ICE candidate payload too large.'),
  targetSocketId: z.string().trim().min(1).max(128).optional(),
  messageId: z.string().trim().max(128).optional(),
});

const syncQuestionSchema = z.object({
  questionIndex: z.number().int().min(0).max(500),
});

const syncStageSchema = z.object({
  stage: z.enum([
    'intro',
    'technical',
    'coding',
    'system-design',
    'behavioral',
    'qa',
    'wrap-up',
  ]),
});

const syncCodeSchema = z.object({
  code: z.string().max(50000),
});

const chatMessageSchema = z.object({
  text: z.string().trim().min(1).max(1000),
});

// In-memory active room tracking: roomCode -> Map of socketId -> RoomParticipant
const activeRooms = new Map<string, Map<string, RoomParticipant>>();

export interface SocketRateLimitOptions {
  windowMs?: number;
  maxEvents?: number;
}

export function setupInterviewSockets(
  io: Server,
  options: SocketRateLimitOptions = {}
): void {
  const rateLimitWindowMs = options.windowMs ?? 5000;
  const rateLimitMaxEvents = options.maxEvents ?? 60;

  // ─── Handshake Authentication Middleware ─────────────────────────────────
  io.use(async (socket: Socket, next) => {
    try {
      let rawToken: string | undefined =
        typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : undefined;

      if (!rawToken && socket.handshake.headers.cookie) {
        const cookies = parseCookie(socket.handshake.headers.cookie);
        rawToken = cookies[env.SESSION_COOKIE_NAME];
      }

      const guestToken: string | undefined =
        (typeof socket.handshake.auth?.guestToken === 'string'
          ? socket.handshake.auth.guestToken
          : undefined) ||
        (typeof socket.handshake.query?.guestToken === 'string'
          ? socket.handshake.query.guestToken
          : undefined);

      // 1. Authenticated session token (cookie or explicit token)
      if (rawToken) {
        const tokenHash = hashToken(rawToken);
        const session = await Session.findOne({
          sessionTokenHash: tokenHash,
          revokedAt: null,
          expiresAt: { $gt: new Date() },
        });

        if (!session) {
          return next(new Error('AUTHENTICATION_FAILED: Invalid, revoked or expired session'));
        }

        const user = await User.findById(session.userId);
        if (!user || user.accountStatus !== 'active') {
          return next(new Error('AUTHENTICATION_FAILED: User account is inactive or disabled'));
        }

        socket.data.user = {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          role: user.role,
        };
        socket.data.sessionId = session._id.toString();
        socket.data.sessionExpiresAt = session.expiresAt.getTime();

        return next();
      }

      // 2. Cryptographically signed, room-scoped guest token
      if (guestToken) {
        const guestPayload = verifyGuestToken(guestToken, env.SESSION_SECRET);
        if (!guestPayload) {
          return next(
            new Error('AUTHENTICATION_FAILED: Invalid or expired guest authorization token')
          );
        }

        const guestSession = await InterviewSession.findOne({
          roomCode: guestPayload.roomCode,
        }).select('status');
        if (!guestSession || CLOSED_INTERVIEW_STATUSES.has(guestSession.status)) {
          return next(
            new Error('AUTHENTICATION_FAILED: Interview room is closed or unavailable')
          );
        }

        socket.data.guest = guestPayload;
        return next();
      }

      // 3. No valid authentication credential provided
      return next(
        new Error(
          'AUTHENTICATION_FAILED: Authentication required to connect to interview signaling server'
        )
      );
    } catch {
      return next(new Error('AUTHENTICATION_FAILED: Unable to verify credentials'));
    }
  });

  io.on('connection', (socket: Socket) => {
    let currentRoom: string | null = null;
    let participantRole: 'candidate' | 'interviewer' = 'candidate';
    let isParticipantHost = false;
    let verifiedParticipantName = 'Participant';

    // Per-socket sliding-window event rate limiter
    const eventTimestamps: number[] = [];
    const checkRateLimit = (): boolean => {
      const now = Date.now();
      while (eventTimestamps.length > 0 && now - eventTimestamps[0] > rateLimitWindowMs) {
        eventTimestamps.shift();
      }
      if (eventTimestamps.length >= rateLimitMaxEvents) {
        socket.emit('error', {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Too many real-time events. Please slow down.',
        });
        return false;
      }
      eventTimestamps.push(now);
      return true;
    };

    const removeFromCurrentRoom = () => {
      if (currentRoom && activeRooms.has(currentRoom)) {
        const roomParticipants = activeRooms.get(currentRoom)!;
        const removed = roomParticipants.delete(socket.id);
        socket.leave(currentRoom);

        if (roomParticipants.size === 0) {
          activeRooms.delete(currentRoom);
        } else if (removed) {
          socket.to(currentRoom).emit('participant_left', { socketId: socket.id });
          broadcastRoster(io, currentRoom);
        }
      }
      currentRoom = null;
      participantRole = 'candidate';
      isParticipantHost = false;
    };

    // Re-verifies that the socket's session or guest token is still active, unrevoked, and unexpired
    const verifyActiveAuth = async (): Promise<boolean> => {
      try {
        if (socket.data.user && socket.data.sessionId) {
          if (
            typeof socket.data.sessionExpiresAt === 'number' &&
            Date.now() > socket.data.sessionExpiresAt
          ) {
            throw new Error('SESSION_EXPIRED');
          }
          const activeSession = await Session.findOne({
            _id: socket.data.sessionId,
            revokedAt: null,
            expiresAt: { $gt: new Date() },
          }).select('_id userId');

          if (!activeSession) {
            throw new Error('SESSION_EXPIRED');
          }

          const activeUser = await User.findById(activeSession.userId).select('accountStatus');
          if (!activeUser || activeUser.accountStatus !== 'active') {
            throw new Error('ACCOUNT_INACTIVE');
          }
          return true;
        }

        if (socket.data.guest) {
          if (Date.now() > socket.data.guest.exp) {
            throw new Error('GUEST_TOKEN_EXPIRED');
          }
          return true;
        }
      } catch {
        // Handled below
      }

      socket.emit('error', {
        code: 'SESSION_EXPIRED',
        message: 'Your authentication session is no longer valid. Please reconnect.',
      });
      removeFromCurrentRoom();
      socket.disconnect(true);
      return false;
    };

    // Periodic check so revoked/expired sessions are disconnected even if socket sits idle
    const authRevalidationTimer = setInterval(() => {
      void verifyActiveAuth();
    }, 30000);
    authRevalidationTimer.unref();

    // Helper: verifies participant is currently in room and admitted, AND room interview is not closed
    const verifyAdmittedInOpenRoom = async (checkDbStatus = false): Promise<boolean> => {
      if (!currentRoom) return false;
      const room = activeRooms.get(currentRoom);
      if (!room) return false;
      const p = room.get(socket.id);
      if (!p || !p.admitted) return false;

      if (checkDbStatus) {
        const sessionDoc = await InterviewSession.findOne({ roomCode: currentRoom }).select('status');
        if (!sessionDoc || CLOSED_INTERVIEW_STATUSES.has(sessionDoc.status)) {
          socket.emit('error', {
            code: 'INTERVIEW_CLOSED',
            message: 'This interview session has concluded.',
          });
          removeFromCurrentRoom();
          return false;
        }
      }
      return true;
    };

    // ─── 1. Join Room with Strict Authorization & Anti-Enumeration ──────────
    socket.on('join_room', async (rawData: unknown) => {
      if (!checkRateLimit()) return;
      if (!(await verifyActiveAuth())) return;

      const parsed = joinRoomSchema.safeParse(rawData);
      if (!parsed.success) {
        socket.emit('error', {
          code: 'INVALID_ROOM_CODE',
          message: 'A valid roomCode is required.',
        });
        return;
      }

      const { roomCode } = parsed.data;

      try {
        const user = socket.data.user;
        const guest = socket.data.guest;

        // Guest tokens are strictly bound to a single roomCode — reject mismatch before DB lookup
        if (guest && guest.roomCode !== roomCode) {
          socket.emit('error', {
            code: 'ROOM_NOT_FOUND',
            message: 'Interview room not found or access denied.',
          });
          return;
        }

        const interviewSession = await InterviewSession.findOne({ roomCode });
        if (!interviewSession) {
          socket.emit('error', {
            code: 'ROOM_NOT_FOUND',
            message: 'Interview room not found or access denied.',
          });
          return;
        }

        let authorized = false;
        let determinedRole: 'candidate' | 'interviewer' = 'candidate';
        let isHost = false;

        if (user) {
          const isAdmin = user.role === 'admin';
          const isAssignedInterviewer =
            (interviewSession.interviewerId &&
              interviewSession.interviewerId.toString() === user.id) ||
            (Boolean(interviewSession.interviewerEmail) &&
              interviewSession.interviewerEmail.toLowerCase() === user.email?.toLowerCase());
          const isAssignedCandidate =
            interviewSession.candidateId.toString() === user.id ||
            (Boolean(interviewSession.candidateEmail) &&
              interviewSession.candidateEmail.toLowerCase() === user.email?.toLowerCase());

          if (isAdmin || isAssignedInterviewer) {
            authorized = true;
            isHost = true;
            determinedRole = 'interviewer';
          } else if (isAssignedCandidate) {
            authorized = true;
            isHost = false;
            determinedRole = 'candidate';
          }
        } else if (guest && guest.roomCode === roomCode) {
          authorized = true;
          determinedRole = guest.role === 'interviewer' ? 'interviewer' : 'candidate';
          isHost = determinedRole === 'interviewer';
        }

        if (!authorized) {
          // Uniform response prevents room existence enumeration
          socket.emit('error', {
            code: 'ROOM_NOT_FOUND',
            message: 'Interview room not found or access denied.',
          });
          return;
        }

        if (CLOSED_INTERVIEW_STATUSES.has(interviewSession.status)) {
          socket.emit('error', {
            code: 'INTERVIEW_CLOSED',
            message: 'This interview session has already ended or been cancelled.',
          });
          return;
        }

        // Leave any prior room cleanly before joining the new room
        if (currentRoom && currentRoom !== roomCode) {
          removeFromCurrentRoom();
        }

        currentRoom = roomCode;
        participantRole = determinedRole;
        isParticipantHost = isHost;

        verifiedParticipantName =
          (guest ? guest.name : undefined) ||
          (user ? user.name : undefined) ||
          (isHost ? 'Interviewer' : 'Candidate');

        if (!activeRooms.has(roomCode)) {
          activeRooms.set(roomCode, new Map());
        }
        const roomParticipants = activeRooms.get(roomCode)!;

        // Parse ICE servers from env
        let iceServers = [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
        ];
        if (env.ICE_SERVERS_JSON) {
          try {
            const parsedIce = JSON.parse(env.ICE_SERVERS_JSON);
            if (Array.isArray(parsedIce) && parsedIce.length > 0) {
              iceServers = parsedIce;
            }
          } catch {
            // Fall back to default STUN servers
          }
        }

        // Emit safe session details (never leak tokens or private notes)
        socket.emit('session_details', {
          title: interviewSession.title,
          jobRole: interviewSession.jobRole,
          interviewerName: interviewSession.interviewerName,
          candidateName: interviewSession.candidateName,
          role: determinedRole,
          isHost,
          iceServers,
        });

        socket.join(roomCode);

        // Host is admitted automatically; candidate is admitted automatically only if session is already in_progress
        const admitted = isHost || interviewSession.status === 'in_progress';

        const participant: RoomParticipant = {
          socketId: socket.id,
          userId: user?.id,
          name: verifiedParticipantName,
          role: determinedRole,
          admitted,
          isHost,
          joinedAt: new Date(),
        };

        roomParticipants.set(socket.id, participant);

        if (!admitted) {
          socket.emit('waiting_room_status', {
            status: 'waiting',
            message: 'Waiting for the interviewer to admit you to the interview room...',
          });

          // Notify only admitted host(s) in the room
          roomParticipants.forEach((p, targetId) => {
            if (p.isHost && targetId !== socket.id) {
              io.to(targetId).emit('candidate_waiting', {
                id: socket.id,
                name: verifiedParticipantName,
                role: determinedRole,
                timestamp: new Date().toISOString(),
              });
            }
          });
        } else if (isHost) {
          socket.emit('host_joined', { message: 'You have joined as room host.' });

          if (interviewSession.status === 'scheduled') {
            interviewSession.status = 'waiting';
            await interviewSession.save().catch(() => {});
          }

          // Inform host of any waiting participants
          const waitingList: Array<{ id: string; name: string; role: string; timestamp: string }> =
            [];
          roomParticipants.forEach((p) => {
            if (!p.admitted) {
              waitingList.push({
                id: p.socketId,
                name: p.name,
                role: p.role,
                timestamp: p.joinedAt.toISOString(),
              });
            }
          });
          if (waitingList.length > 0) {
            socket.emit('waiting_room_list', waitingList);
          }
        }

        broadcastRoster(io, roomCode);
      } catch {
        socket.emit('error', { code: 'SERVER_ERROR', message: 'Failed to join interview room.' });
      }
    });

    // ─── 2. Host Admits Participant ──────────────────────────────────────────
    socket.on('admit_candidate', async (rawData: unknown) => {
      if (!checkRateLimit()) return;
      if (!(await verifyActiveAuth())) return;

      const parsed = targetCandidateSchema.safeParse(rawData);
      if (!parsed.success) {
        socket.emit('error', {
          code: 'INVALID_PAYLOAD',
          message: 'A valid candidateSocketId is required.',
        });
        return;
      }

      if (!currentRoom || !isParticipantHost) {
        socket.emit('error', {
          code: 'FORBIDDEN',
          message: 'Only the authorized room host can admit candidates.',
        });
        return;
      }

      const sessionDoc = await InterviewSession.findOne({ roomCode: currentRoom });
      if (!sessionDoc || CLOSED_INTERVIEW_STATUSES.has(sessionDoc.status)) {
        socket.emit('error', {
          code: 'INTERVIEW_CLOSED',
          message: 'Cannot admit participants into a closed interview room.',
        });
        return;
      }

      const roomParticipants = activeRooms.get(currentRoom);
      if (!roomParticipants) return;

      const candidate = roomParticipants.get(parsed.data.candidateSocketId);
      if (!candidate || candidate.socketId === socket.id) {
        socket.emit('error', {
          code: 'PARTICIPANT_NOT_FOUND',
          message: 'Candidate is not in this waiting room.',
        });
        return;
      }

      candidate.admitted = true;

      io.to(candidate.socketId).emit('candidate_admitted', {
        admitted: true,
        roomCode: currentRoom,
      });

      if (sessionDoc.status === 'scheduled' || sessionDoc.status === 'waiting') {
        sessionDoc.status = 'in_progress';
        if (!sessionDoc.startedAt) {
          sessionDoc.startedAt = new Date();
        }
        await sessionDoc.save().catch(() => {});
      }

      // Notify admitted participants to start WebRTC negotiation
      roomParticipants.forEach((p, targetId) => {
        if (p.admitted) {
          io.to(targetId).emit('ready_for_webrtc', {
            initiatorSocketId: socket.id,
            targetSocketId: candidate.socketId,
          });
        }
      });

      broadcastRoster(io, currentRoom);
    });

    // ─── 2b. Host Denies Participant ─────────────────────────────────────────
    socket.on('deny_candidate', async (rawData: unknown) => {
      if (!checkRateLimit()) return;
      if (!(await verifyActiveAuth())) return;

      const parsed = targetCandidateSchema.safeParse(rawData);
      if (!parsed.success) {
        socket.emit('error', {
          code: 'INVALID_PAYLOAD',
          message: 'A valid candidateSocketId is required.',
        });
        return;
      }

      if (!currentRoom || !isParticipantHost) {
        socket.emit('error', {
          code: 'FORBIDDEN',
          message: 'Only the authorized room host can deny candidates.',
        });
        return;
      }

      const roomParticipants = activeRooms.get(currentRoom);
      if (!roomParticipants) return;

      const target = roomParticipants.get(parsed.data.candidateSocketId);
      if (!target || target.socketId === socket.id) return;

      io.to(target.socketId).emit('admission_denied', {
        roomCode: currentRoom,
        message: 'The host has declined admission to this interview room.',
      });

      roomParticipants.delete(target.socketId);
      const targetSock = io.sockets.sockets.get(target.socketId);
      targetSock?.leave(currentRoom);
      broadcastRoster(io, currentRoom);
    });

    // ─── 3. WebRTC Signalling: Offer (Admitted participants in open room only) ──
    socket.on('webrtc_offer', async (rawData: unknown) => {
      if (!checkRateLimit()) return;
      const parsed = webrtcOfferSchema.safeParse(rawData);
      if (!parsed.success) {
        socket.emit('error', {
          code: 'INVALID_SIGNALING_PAYLOAD',
          message: 'Invalid WebRTC offer payload.',
        });
        return;
      }

      if (!(await verifyAdmittedInOpenRoom(true))) return;

      const room = activeRooms.get(currentRoom!)!;
      const { offer, targetSocketId, messageId } = parsed.data;

      if (targetSocketId) {
        const target = room.get(targetSocketId);
        if (!target || !target.admitted || targetSocketId === socket.id) {
          socket.emit('error', {
            code: 'INVALID_TARGET',
            message: 'Target participant is not an admitted member of this room.',
          });
          return;
        }
        io.to(targetSocketId).emit('webrtc_offer', {
          offer,
          senderSocketId: socket.id,
          messageId,
        });
      } else {
        room.forEach((p, peerSocketId) => {
          if (p.admitted && peerSocketId !== socket.id) {
            io.to(peerSocketId).emit('webrtc_offer', {
              offer,
              senderSocketId: socket.id,
              messageId,
            });
          }
        });
      }
    });

    // ─── 4. WebRTC Signalling: Answer (Admitted participants in open room only) ──
    socket.on('webrtc_answer', async (rawData: unknown) => {
      if (!checkRateLimit()) return;
      const parsed = webrtcAnswerSchema.safeParse(rawData);
      if (!parsed.success) {
        socket.emit('error', {
          code: 'INVALID_SIGNALING_PAYLOAD',
          message: 'Invalid WebRTC answer payload.',
        });
        return;
      }

      if (!(await verifyAdmittedInOpenRoom(true))) return;

      const room = activeRooms.get(currentRoom!)!;
      const { answer, targetSocketId, messageId } = parsed.data;

      if (targetSocketId) {
        const target = room.get(targetSocketId);
        if (!target || !target.admitted || targetSocketId === socket.id) {
          socket.emit('error', {
            code: 'INVALID_TARGET',
            message: 'Target participant is not an admitted member of this room.',
          });
          return;
        }
        io.to(targetSocketId).emit('webrtc_answer', {
          answer,
          senderSocketId: socket.id,
          messageId,
        });
      } else {
        room.forEach((p, peerSocketId) => {
          if (p.admitted && peerSocketId !== socket.id) {
            io.to(peerSocketId).emit('webrtc_answer', {
              answer,
              senderSocketId: socket.id,
              messageId,
            });
          }
        });
      }
    });

    // ─── 5. WebRTC Signalling: ICE Candidate (Admitted participants only) ────
    socket.on('ice_candidate', async (rawData: unknown) => {
      if (!checkRateLimit()) return;
      const parsed = iceCandidateSchema.safeParse(rawData);
      if (!parsed.success) {
        socket.emit('error', {
          code: 'INVALID_SIGNALING_PAYLOAD',
          message: 'Invalid ICE candidate payload.',
        });
        return;
      }

      if (!(await verifyAdmittedInOpenRoom(true))) return;

      const room = activeRooms.get(currentRoom!)!;
      const { candidate, targetSocketId, messageId } = parsed.data;

      if (targetSocketId) {
        const target = room.get(targetSocketId);
        if (!target || !target.admitted || targetSocketId === socket.id) {
          socket.emit('error', {
            code: 'INVALID_TARGET',
            message: 'Target participant is not an admitted member of this room.',
          });
          return;
        }
        io.to(targetSocketId).emit('ice_candidate', {
          candidate,
          senderSocketId: socket.id,
          messageId,
        });
      } else {
        room.forEach((p, peerSocketId) => {
          if (p.admitted && peerSocketId !== socket.id) {
            io.to(peerSocketId).emit('ice_candidate', {
              candidate,
              senderSocketId: socket.id,
              messageId,
            });
          }
        });
      }
    });

    // ─── 6. Live Synchronisation: Question (Host only) ───────────────────────
    socket.on('sync_question', async (rawData: unknown) => {
      if (!checkRateLimit()) return;
      if (!(await verifyActiveAuth())) return;

      if (!isParticipantHost) {
        socket.emit('error', {
          code: 'FORBIDDEN',
          message: 'Only the room host can synchronize interview questions.',
        });
        return;
      }

      const parsed = syncQuestionSchema.safeParse(rawData);
      if (!parsed.success) {
        socket.emit('error', {
          code: 'INVALID_PAYLOAD',
          message: 'Invalid questionIndex payload.',
        });
        return;
      }

      if (!(await verifyAdmittedInOpenRoom(true))) return;

      const room = activeRooms.get(currentRoom!)!;
      room.forEach((p, peerSocketId) => {
        if (p.admitted && peerSocketId !== socket.id) {
          io.to(peerSocketId).emit('sync_question', {
            questionIndex: parsed.data.questionIndex,
          });
        }
      });
    });

    // ─── 7. Live Synchronisation: Stage (Host only) ──────────────────────────
    socket.on('sync_stage', async (rawData: unknown) => {
      if (!checkRateLimit()) return;
      if (!(await verifyActiveAuth())) return;

      if (!isParticipantHost) {
        socket.emit('error', {
          code: 'FORBIDDEN',
          message: 'Only the room host can synchronize interview stages.',
        });
        return;
      }

      const parsed = syncStageSchema.safeParse(rawData);
      if (!parsed.success) {
        socket.emit('error', {
          code: 'INVALID_PAYLOAD',
          message: 'Invalid interview stage payload.',
        });
        return;
      }

      if (!(await verifyAdmittedInOpenRoom(true))) return;

      const room = activeRooms.get(currentRoom!)!;
      room.forEach((p, peerSocketId) => {
        if (p.admitted && peerSocketId !== socket.id) {
          io.to(peerSocketId).emit('sync_stage', { stage: parsed.data.stage });
        }
      });
    });

    // ─── 8. Live Synchronisation: Shared Code (Admitted participants only) ───
    socket.on('sync_code', async (rawData: unknown) => {
      if (!checkRateLimit()) return;
      const parsed = syncCodeSchema.safeParse(rawData);
      if (!parsed.success) {
        socket.emit('error', {
          code: 'INVALID_PAYLOAD',
          message: 'Invalid or oversized code synchronization payload.',
        });
        return;
      }

      if (!(await verifyAdmittedInOpenRoom(true))) return;

      const room = activeRooms.get(currentRoom!)!;
      room.forEach((p, peerSocketId) => {
        if (p.admitted && peerSocketId !== socket.id) {
          io.to(peerSocketId).emit('sync_code', { code: parsed.data.code });
        }
      });
    });

    // ─── 9. In-room Chat (Admitted participants only; server-verified sender) ─
    socket.on('chat_message', async (rawData: unknown) => {
      if (!checkRateLimit()) return;
      const parsed = chatMessageSchema.safeParse(rawData);
      if (!parsed.success) {
        socket.emit('error', {
          code: 'INVALID_PAYLOAD',
          message: 'Chat message must be 1 to 1000 characters.',
        });
        return;
      }

      if (!(await verifyAdmittedInOpenRoom(true))) return;

      const message = {
        id: `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        senderId: socket.id,
        senderName: verifiedParticipantName,
        senderRole: participantRole,
        text: parsed.data.text,
        timestamp: new Date().toISOString(),
      };

      const room = activeRooms.get(currentRoom!)!;
      room.forEach((p, peerSocketId) => {
        if (p.admitted) {
          io.to(peerSocketId).emit('chat_message', message);
        }
      });
    });

    // ─── 10. Call Ending (Host only) ─────────────────────────────────────────
    socket.on('end_call', async () => {
      if (!checkRateLimit()) return;
      if (!(await verifyActiveAuth())) return;

      if (!currentRoom || !isParticipantHost) {
        socket.emit('error', {
          code: 'FORBIDDEN',
          message: 'Only the room host can end the interview session.',
        });
        return;
      }

      if (!(await verifyAdmittedInOpenRoom(false))) return;

      const roomToClose = currentRoom;

      await InterviewSession.findOneAndUpdate(
        { roomCode: roomToClose },
        { status: 'completed', endedAt: new Date() }
      ).catch(() => {});

      io.to(roomToClose).emit('call_ended', {
        endedBy: participantRole,
        message: 'The interview session has concluded.',
      });

      // Clean up all room membership so closed room cannot accept further signaling
      activeRooms.delete(roomToClose);
      io.in(roomToClose).socketsLeave(roomToClose);
      currentRoom = null;
    });

    // ─── 11. Disconnect Cleanup ──────────────────────────────────────────────
    socket.on('disconnect', () => {
      clearInterval(authRevalidationTimer);
      removeFromCurrentRoom();
    });
  });
}

function broadcastRoster(io: Server, roomCode: string) {
  const participantsMap = activeRooms.get(roomCode);
  if (!participantsMap) return;

  const roster: Array<{
    id: string;
    name: string;
    role: string;
    isAdmitted: boolean;
    joinedAt: string;
  }> = [];
  participantsMap.forEach((p) => {
    roster.push({
      id: p.socketId,
      name: p.name,
      role: p.role,
      isAdmitted: p.admitted,
      joinedAt: p.joinedAt.toISOString(),
    });
  });

  io.to(roomCode).emit('participants_update', roster);
}
