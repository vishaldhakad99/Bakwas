import { Call } from '../models/Call.js';
import { BlockedUser } from '../models/BlockedUser.js';
import { logger } from '../utils/logger.js';
import { isValidObjectId } from '../utils/objectId.js';
import { sendPushToUser } from '../services/notification.service.js';

// Map of userId -> { callId, peerId, socketId }
const activeCalls = new Map();

const finalizeCallRecord = async (callId, status, reason) => {
  if (!isValidObjectId(callId)) return;
  try {
    const call = await Call.findById(callId);
    if (!call || call.status === 'ended') return;

    const endedAt = new Date();
    call.status = status;
    call.endedAt = endedAt;
    call.durationSeconds = call.acceptedAt
      ? Math.max(0, Math.round((endedAt - call.acceptedAt) / 1000))
      : 0;
    call.endReason = reason || 'completed';
    await call.save();
  } catch (err) {
    logger.warn('Failed to finalize call record:', err.message);
  }
};

export const registerCallHandlers = (io, socket) => {
  const userId = socket.user._id;

  // Caller initiates call
  socket.on('call:initiate', async (data = {}) => {
    try {
      const { receiverId, callType, callId } = data;
      if (!isValidObjectId(receiverId) || !isValidObjectId(callId)) return;
      if (receiverId.toString() === userId.toString()) return;

      const isBlocked = await BlockedUser.exists({
        $or: [
          { blockerId: userId, blockedUserId: receiverId },
          { blockerId: receiverId, blockedUserId: userId }
        ]
      });
      if (isBlocked) {
        socket.emit('call:ended', { callId, reason: 'declined' });
        await finalizeCallRecord(callId, 'rejected', 'declined');
        return;
      }

      // Check if receiver is in an active call
      if (activeCalls.has(receiverId)) {
        const existing = activeCalls.get(receiverId);
        const existingCall = await Call.findById(existing.callId).lean();
        if (existingCall && (existingCall.status === 'initiated' || existingCall.status === 'ringing' || existingCall.status === 'accepted')) {
          socket.emit('call:busy', { receiverId, callId });
          await Call.findByIdAndUpdate(callId, { status: 'busy', endReason: 'busy', endedAt: new Date() });
          return;
        }
        activeCalls.delete(receiverId);
      }

      activeCalls.set(userId, { callId, peerId: receiverId, socketId: socket.id });
      activeCalls.set(receiverId, { callId, peerId: userId, socketId: null });

      // Relay call request to receiver's private room
      io.to(`user_${receiverId}`).emit('call:incoming', {
        callId,
        callType,
        caller: {
          _id: socket.user._id,
          fullName: socket.user.fullName,
          username: socket.user.username,
          avatar: socket.user.avatar
        }
      });

      // Send push notification for incoming call
      sendPushToUser(receiverId, {
        type: 'call',
        title: `Incoming ${callType} call`,
        body: `${socket.user.fullName} is calling you on BAKWAS...`,
        data: { callId, callType }
      }).catch(() => {});
    } catch (err) {
      logger.error('Error initiating call:', err.message);
    }
  });

  // Receiver sends ringing signal back to caller
  socket.on('call:ringing', ({ callerId, callId } = {}) => {
    if (!callerId || !callId) return;
    io.to(`user_${callerId}`).emit('call:ringing', { callId });
    if (isValidObjectId(callId)) {
      Call.findByIdAndUpdate(callId, { status: 'ringing' }).catch(() => {});
    }
  });

  // Receiver accepts call
  socket.on('call:accept', async ({ callerId, callId } = {}) => {
    if (!callerId || !callId) return;
    activeCalls.set(userId, { callId, peerId: callerId, socketId: socket.id });
    io.to(`user_${callerId}`).emit('call:accepted', { callId, receiverId: userId });
    if (isValidObjectId(callId)) {
      await Call.findByIdAndUpdate(callId, { status: 'accepted', acceptedAt: new Date() }).catch(() => {});
    }
  });

  // WebRTC SDP Offer relay
  socket.on('call:offer', ({ to, offer, callId } = {}) => {
    if (!to || !offer) return;
    io.to(`user_${to}`).emit('call:offer', {
      offer,
      from: userId,
      callId
    });
  });

  // WebRTC SDP Answer relay
  socket.on('call:answer', ({ to, answer, callId } = {}) => {
    if (!to || !answer) return;
    io.to(`user_${to}`).emit('call:answer', {
      answer,
      from: userId,
      callId
    });
  });

  // WebRTC ICE Candidate relay
  socket.on('call:ice-candidate', ({ to, candidate, callId } = {}) => {
    if (!to || !candidate) return;
    io.to(`user_${to}`).emit('call:ice-candidate', {
      candidate,
      from: userId,
      callId
    });
  });

  // Call rejection
  socket.on('call:reject', async ({ callerId, callId } = {}) => {
    activeCalls.delete(callerId);
    activeCalls.delete(userId);

    if (callerId) {
      io.to(`user_${callerId}`).emit('call:rejected', { callId });
    }

    await finalizeCallRecord(callId, 'rejected', 'declined');
  });

  // End call
  socket.on('call:end', async ({ peerId, callId, reason } = {}) => {
    activeCalls.delete(userId);
    if (peerId) activeCalls.delete(peerId);

    if (peerId) {
      io.to(`user_${peerId}`).emit('call:ended', { callId, reason });
    }

    await finalizeCallRecord(callId, 'ended', reason || 'completed');
  });

  // Clean up only the peer involved in the disconnected socket's active call
  socket.on('disconnect', async () => {
    const active = activeCalls.get(userId);
    if (active && (!active.socketId || active.socketId === socket.id)) {
      activeCalls.delete(userId);
      if (active.peerId) {
        activeCalls.delete(active.peerId);
        io.to(`user_${active.peerId}`).emit('call:ended', {
          callId: active.callId,
          reason: 'network_error'
        });
      }
      await finalizeCallRecord(active.callId, 'ended', 'network_error');
    }
  });
};
