import { Server, Socket } from 'socket.io';
import { parse as parseCookie } from 'cookie';
import { Session, User, InterviewSession } from '../models';
import { hashToken } from '../utils/crypto';
import { env } from '../config/env';

interface RoomParticipant {
  socketId: string;
  userId: string;
  name: string;
  role: 'candidate' | 'interviewer';
  admitted: boolean;
  joinedAt: Date;
}

interface SocketAuth {
  userId: string;
  sessionId: string;
  sessionTokenHash: string;
}

// In-memory active room tracking: roomCode -> Map of socketId -> RoomParticipant.
const activeRooms = new Map<string, Map<string, RoomParticipant>>();

function emitRoomError(socket: Socket, code: string, message: string): void {
  socket.emit('room_error', { code, message });
}

export function setupInterviewSockets(io: Server): void {
  // A Socket.IO connection is accepted only when its cookie/token maps to a
  // live, non-revoked database session belonging to an active user.
  io.use(async (socket: Socket, next) => {
    try {
      let rawToken: string | undefined =
        typeof socket.handshake.auth?.token === 'string'
          ? socket.handshake.auth.token
          : undefined;

      if (!rawToken && socket.handshake.headers.cookie) {
        const cookies = parseCookie(socket.handshake.headers.cookie);
        rawToken = cookies[env.SESSION_COOKIE_NAME];
      }

      if (!rawToken) {
        return next(new Error('Authentication required'));
      }

      const tokenHash = hashToken(rawToken);
      const session = await Session.findOne({
        sessionTokenHash: tokenHash,
        revokedAt: null,
        expiresAt: { $gt: new Date() },
      });

      if (!session) {
        return next(new Error('Invalid or expired session'));
      }

      const user = await User.findById(session.userId);
      if (!user || user.accountStatus !== 'active') {
        return next(new Error('Account is not authorized'));
      }

      const auth: SocketAuth = {
        userId: user._id.toString(),
        sessionId: session._id.toString(),
        sessionTokenHash: tokenHash,
      };

      socket.data.auth = auth;
      socket.data.user = {
        id: auth.userId,
        name: user.name,
        email: user.email,
        role: user.role,
      };

      return next();
    } catch (error) {
      // Fail closed: a database/authentication error must never create a guest socket.
      console.error('Socket authentication failed:', error);
      return next(new Error('Unable to authenticate socket connection'));
    }
  });

  io.on('connection', (socket: Socket) => {
    let currentRoom: string | null = null;
    let participantRole: 'candidate' | 'interviewer' = 'candidate';
    let isRoomHost = false;

    // Re-check the database session before processing every client event. This
    // makes logout, password reset/change, expiry, and account suspension take
    // effect for already-connected sockets as well as new connections.
    socket.use((_packet, next) => {
      void (async () => {
        try {
          const auth = socket.data.auth as SocketAuth | undefined;
          if (!auth) {
            socket.disconnect(true);
            return next(new Error('Authentication required'));
          }

          const session = await Session.findOne({
            _id: auth.sessionId,
            userId: auth.userId,
            sessionTokenHash: auth.sessionTokenHash,
            revokedAt: null,
            expiresAt: { $gt: new Date() },
          });
          const user = session ? await User.findById(auth.userId) : null;

          if (!session || !user || user.accountStatus !== 'active') {
            socket.disconnect(true);
            return next(new Error('Session is no longer valid'));
          }

          socket.data.user = {
            id: user._id.toString(),
            name: user.name,
            email: user.email,
            role: user.role,
          };
          return next();
        } catch (error) {
          console.error('Socket session revalidation failed:', error);
          socket.disconnect(true);
          return next(new Error('Unable to verify socket session'));
        }
      })();
    });

    // Join only an existing interview for which the authenticated user is a
    // participant. The server derives role/host status from the database.
    socket.on('join_room', async (data: { roomCode?: string } | undefined) => {
      try {
        if (currentRoom) {
          return emitRoomError(socket, 'ALREADY_IN_ROOM', 'This socket has already joined an interview room.');
        }

        const roomCode = typeof data?.roomCode === 'string' ? data.roomCode.trim() : '';
        if (!roomCode || roomCode.length > 80 || !/^[a-zA-Z0-9_-]+$/.test(roomCode)) {
          return emitRoomError(socket, 'INVALID_ROOM', 'A valid interview room code is required.');
        }

        const interviewSession = await InterviewSession.findOne({ roomCode });
        if (!interviewSession) {
          return emitRoomError(socket, 'ROOM_NOT_FOUND', 'Interview room was not found.');
        }

        if (['completed', 'cancelled', 'expired'].includes(interviewSession.status)) {
          return emitRoomError(socket, 'ROOM_CLOSED', 'This interview room is no longer active.');
        }

        const userId = socket.data.user?.id as string | undefined;
        if (!userId) {
          return emitRoomError(socket, 'UNAUTHORIZED', 'Authentication is required to join this room.');
        }

        const isCandidate = interviewSession.candidateId.toString() === userId;
        const isInterviewer = interviewSession.interviewerId?.toString() === userId;
        if (!isCandidate && !isInterviewer) {
          return emitRoomError(socket, 'FORBIDDEN', 'You are not a participant in this interview.');
        }

        participantRole = isInterviewer ? 'interviewer' : 'candidate';
        // A scheduled interviewer is the host. For a self-practice session
        // without an assigned interviewer, the owning candidate hosts it.
        isRoomHost = isInterviewer || !interviewSession.interviewerId;

        if (!activeRooms.has(roomCode)) {
          activeRooms.set(roomCode, new Map());
        }
        const roomParticipants = activeRooms.get(roomCode)!;
        const participant: RoomParticipant = {
          socketId: socket.id,
          userId,
          name: socket.data.user.name,
          role: participantRole,
          admitted: isRoomHost,
          joinedAt: new Date(),
        };

        currentRoom = roomCode;
        roomParticipants.set(socket.id, participant);
        await socket.join(roomCode);

        socket.emit('session_details', {
          title: interviewSession.title,
          jobRole: interviewSession.jobRole,
          interviewerName: interviewSession.interviewerName,
          candidateName: interviewSession.candidateName,
        });

        if (!isRoomHost) {
          socket.emit('waiting_room_status', {
            status: 'waiting',
            message: 'Waiting for the assigned interviewer to admit you to the interview...',
          });
          socket.to(roomCode).emit('candidate_waiting', {
            id: socket.id,
            name: participant.name,
            role: participantRole,
            timestamp: new Date().toISOString(),
          });
        } else {
          socket.emit('host_joined', { message: 'You have joined as the authorized room host.' });
          if (interviewSession.status === 'scheduled') {
            interviewSession.status = 'waiting';
            await interviewSession.save();
          }

          const waitingList = [...roomParticipants.values()]
            .filter((item) => !item.admitted)
            .map((item) => ({
              id: item.socketId,
              name: item.name,
              role: item.role,
              timestamp: item.joinedAt.toISOString(),
            }));
          if (waitingList.length) socket.emit('waiting_room_list', waitingList);
        }

        broadcastRoster(io, roomCode);
      } catch (error) {
        console.error('Socket room join failed:', error);
        emitRoomError(socket, 'ROOM_JOIN_FAILED', 'Unable to join this interview room.');
      }
    });

    // Only the database-authorized host can admit a waiting candidate in the
    // same room. A client cannot grant itself host privileges.
    socket.on('admit_candidate', async (data: { candidateSocketId?: string } | undefined) => {
      if (!currentRoom || !isRoomHost) {
        return emitRoomError(socket, 'FORBIDDEN', 'Only the assigned room host can admit participants.');
      }

      const roomParticipants = activeRooms.get(currentRoom);
      const candidateSocketId = data?.candidateSocketId;
      const candidate = candidateSocketId ? roomParticipants?.get(candidateSocketId) : undefined;
      if (!candidate || candidate.role !== 'candidate' || candidate.admitted) {
        return emitRoomError(socket, 'INVALID_PARTICIPANT', 'The selected waiting candidate is not in this room.');
      }

      candidate.admitted = true;
      io.to(candidate.socketId).emit('candidate_admitted', {
        admitted: true,
        roomCode: currentRoom,
      });

      try {
        const session = await InterviewSession.findOne({ roomCode: currentRoom });
        if (session && session.status !== 'completed' && session.status !== 'cancelled') {
          session.status = 'in_progress';
          if (!session.startedAt) session.startedAt = new Date();
          await session.save();
        }
      } catch (error) {
        console.error('Failed to update admitted interview status:', error);
      }

      io.to(candidate.socketId).emit('ready_for_webrtc', {
        initiatorSocketId: socket.id,
        targetSocketId: candidate.socketId,
      });
      socket.emit('ready_for_webrtc', {
        initiatorSocketId: socket.id,
        targetSocketId: candidate.socketId,
      });
      broadcastRoster(io, currentRoom);
    });

    const relayToAdmittedParticipants = (
      event: 'webrtc_offer' | 'webrtc_answer' | 'ice_candidate',
      payload: Record<string, unknown>,
      targetSocketId?: string
    ) => {
      if (!currentRoom) return;
      const roomParticipants = activeRooms.get(currentRoom);
      const sender = roomParticipants?.get(socket.id);
      if (!sender?.admitted) return;

      if (targetSocketId) {
        const target = roomParticipants?.get(targetSocketId);
        if (!target || !target.admitted || target.socketId === socket.id) return;
        io.to(target.socketId).emit(event, { ...payload, senderSocketId: socket.id });
        return;
      }

      roomParticipants?.forEach((participant) => {
        if (participant.admitted && participant.socketId !== socket.id) {
          io.to(participant.socketId).emit(event, { ...payload, senderSocketId: socket.id });
        }
      });
    };

    socket.on('webrtc_offer', (data: { offer?: unknown; targetSocketId?: string } | undefined) => {
      if (!data?.offer || typeof data.offer !== 'object') return;
      relayToAdmittedParticipants('webrtc_offer', { offer: data.offer }, data.targetSocketId);
    });

    socket.on('webrtc_answer', (data: { answer?: unknown; targetSocketId?: string } | undefined) => {
      if (!data?.answer || typeof data.answer !== 'object') return;
      relayToAdmittedParticipants('webrtc_answer', { answer: data.answer }, data.targetSocketId);
    });

    socket.on('ice_candidate', (data: { candidate?: unknown; targetSocketId?: string } | undefined) => {
      if (!data?.candidate || typeof data.candidate !== 'object') return;
      relayToAdmittedParticipants('ice_candidate', { candidate: data.candidate }, data.targetSocketId);
    });

    socket.on('sync_question', (data: { questionIndex?: number } | undefined) => {
      if (!currentRoom || !isRoomHost || !Number.isInteger(data?.questionIndex)) return;
      socket.to(currentRoom).emit('sync_question', { questionIndex: data!.questionIndex });
    });

    socket.on('sync_stage', (data: { stage?: string } | undefined) => {
      if (!currentRoom || !isRoomHost || typeof data?.stage !== 'string' || data.stage.length > 40) return;
      socket.to(currentRoom).emit('sync_stage', { stage: data.stage });
    });

    socket.on('sync_code', (data: { code?: string } | undefined) => {
      const participant = currentRoom ? activeRooms.get(currentRoom)?.get(socket.id) : undefined;
      if (!currentRoom || !participant?.admitted || typeof data?.code !== 'string' || data.code.length > 50000) return;
      socket.to(currentRoom).emit('sync_code', { code: data.code });
    });

    socket.on('chat_message', (data: { text?: string } | undefined) => {
      const participant = currentRoom ? activeRooms.get(currentRoom)?.get(socket.id) : undefined;
      const text = typeof data?.text === 'string' ? data.text.trim() : '';
      if (!currentRoom || !participant?.admitted || !text || text.length > 2000) return;

      io.to(currentRoom).emit('chat_message', {
        id: `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        senderId: socket.id,
        senderName: participant.name,
        senderRole: participant.role,
        text,
        timestamp: new Date().toISOString(),
      });
    });

    socket.on('end_call', async () => {
      if (!currentRoom || !isRoomHost) {
        return emitRoomError(socket, 'FORBIDDEN', 'Only the authorized room host can end this interview.');
      }

      try {
        await InterviewSession.findOneAndUpdate(
          { roomCode: currentRoom },
          { status: 'completed', endedAt: new Date() }
        );
        io.to(currentRoom).emit('call_ended', {
          endedBy: participantRole,
          message: 'The interview session has concluded.',
        });
      } catch (error) {
        console.error('Failed to end interview room:', error);
        emitRoomError(socket, 'END_CALL_FAILED', 'Unable to end this interview right now.');
      }
    });

    socket.on('disconnect', () => {
      if (!currentRoom) return;
      const roomParticipants = activeRooms.get(currentRoom);
      if (!roomParticipants) return;

      roomParticipants.delete(socket.id);
      if (roomParticipants.size === 0) {
        activeRooms.delete(currentRoom);
      } else {
        socket.to(currentRoom).emit('participant_left', { socketId: socket.id });
        broadcastRoster(io, currentRoom);
      }
    });
  });
}

function broadcastRoster(io: Server, roomCode: string): void {
  const participantsMap = activeRooms.get(roomCode);
  if (!participantsMap) return;

  const roster = [...participantsMap.values()].map((participant) => ({
    id: participant.socketId,
    name: participant.name,
    role: participant.role,
    isAdmitted: participant.admitted,
    joinedAt: participant.joinedAt.toISOString(),
  }));

  io.to(roomCode).emit('participants_update', roster);
}
