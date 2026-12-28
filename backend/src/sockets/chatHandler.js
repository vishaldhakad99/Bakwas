import mongoose from 'mongoose';
import { Message } from '../models/Message.js';
import { Conversation } from '../models/Conversation.js';
import { Group } from '../models/Group.js';
import { BlockedUser } from '../models/BlockedUser.js';
import { onlineUsers } from './presenceHandler.js';
import { sendPushToUser } from '../services/notification.service.js';
import { isValidObjectId } from '../utils/objectId.js';
import { logger } from '../utils/logger.js';

export const registerChatHandlers = (io, socket) => {
  const userId = socket.user._id;

  // Join a conversation room only after verifying participant membership
  socket.on('conversation:join', async (conversationId) => {
    try {
      if (!isValidObjectId(conversationId)) return;
      const isMember = await Conversation.exists({ _id: conversationId, participants: userId });
      if (isMember) {
        socket.join(`conv_${conversationId}`);
      }
    } catch (err) {
      logger.warn('Socket conversation:join check failed:', err.message);
    }
  });

  // Leave a conversation room
  socket.on('conversation:leave', (conversationId) => {
    if (conversationId) {
      socket.leave(`conv_${conversationId}`);
    }
  });

  // Typing indicators (scoped to joined rooms)
  socket.on('typing:start', ({ conversationId } = {}) => {
    if (!conversationId || !socket.rooms.has(`conv_${conversationId}`)) return;
    socket.to(`conv_${conversationId}`).emit('typing:status', {
      conversationId,
      userId,
      isTyping: true,
      userName: socket.user.fullName
    });
  });

  socket.on('typing:stop', ({ conversationId } = {}) => {
    if (!conversationId || !socket.rooms.has(`conv_${conversationId}`)) return;
    socket.to(`conv_${conversationId}`).emit('typing:status', {
      conversationId,
      userId,
      isTyping: false
    });
  });

  // Real-time message dispatch
  socket.on('message:send', async (data, callback) => {
    try {
      const { conversationId, content, messageType = 'text', media, replyToId, tempId } = data || {};

      if (!isValidObjectId(conversationId)) {
        if (typeof callback === 'function') callback({ error: 'Invalid conversation ID' });
        return;
      }

      const conversation = await Conversation.findOne({
        _id: conversationId,
        participants: userId
      });

      if (!conversation) {
        if (typeof callback === 'function') callback({ error: 'Conversation not found' });
        return;
      }

      if (conversation.type === 'direct') {
        const peerId = conversation.participants.find((p) => p.toString() !== userId.toString());
        if (peerId) {
          const isBlocked = await BlockedUser.exists({
            $or: [
              { blockerId: userId, blockedUserId: peerId },
              { blockerId: peerId, blockedUserId: userId }
            ]
          });
          if (isBlocked) {
            if (typeof callback === 'function') callback({ error: 'Communication is blocked between these users' });
            return;
          }
        }
      }

      if (conversation.type === 'group' && conversation.group) {
        const group = await Group.findById(conversation.group).select('admins settings').lean();
        if (group?.settings?.onlyAdminsCanSend) {
          const isAdmin = group.admins.some((aId) => aId.toString() === userId.toString());
          if (!isAdmin) {
            if (typeof callback === 'function') callback({ error: 'Only admins can send messages in this group' });
            return;
          }
        }
      }

      const otherParticipants = conversation.participants.filter(
        (p) => p.toString() !== userId.toString()
      );

      // Check online status for automatic 'delivered' status
      const hasOnlineRecipient = otherParticipants.some(
        (p) => onlineUsers.has(p.toString()) && onlineUsers.get(p.toString()).size > 0
      );

      const initialStatus = hasOnlineRecipient ? 'delivered' : 'sent';

      const deliveryStatus = otherParticipants.map((p) => ({
        user: p,
        status: (onlineUsers.has(p.toString()) && onlineUsers.get(p.toString()).size > 0) ? 'delivered' : 'sent',
        updatedAt: new Date()
      }));

      const message = await Message.create({
        conversationId,
        sender: userId,
        messageType,
        content: content || '',
        media: media || {},
        replyTo: replyToId || null,
        status: initialStatus,
        deliveryStatus
      });

      // Update conversation
      conversation.lastMessage = message._id;
      conversation.updatedAt = new Date();

      for (const pId of otherParticipants) {
        const idx = (conversation.unreadCounts || []).findIndex(
          (u) => u.user.toString() === pId.toString()
        );
        if (idx !== -1) {
          conversation.unreadCounts[idx].count += 1;
        } else {
          conversation.unreadCounts.push({ user: pId, count: 1 });
        }
      }
      await conversation.save();

      const populatedMessage = await Message.findById(message._id)
        .populate('sender', 'fullName username avatar')
        .populate({
          path: 'replyTo',
          select: 'content sender messageType media',
          populate: { path: 'sender', select: 'fullName username' }
        });

      // Broadcast to active conversation room and participant rooms without duplicate packets
      const targetRooms = [
        `conv_${conversationId}`,
        ...conversation.participants.map((p) => `user_${p.toString()}`)
      ];
      io.to(targetRooms).emit('message:receive', {
        message: populatedMessage,
        tempId
      });

      // Update conversation list/badges for participants
      for (const pId of conversation.participants) {
        io.to(`user_${pId.toString()}`).emit('conversation:updated', {
          conversationId,
          lastMessage: populatedMessage,
          unreadCountIncrement: pId.toString() === userId.toString() ? 0 : 1
        });
      }

      // Offline push notification
      for (const pId of otherParticipants) {
        const isOnline = onlineUsers.has(pId.toString()) && onlineUsers.get(pId.toString()).size > 0;
        if (!isOnline) {
          sendPushToUser(pId, {
            type: 'message',
            title: socket.user.fullName,
            body: messageType === 'text' ? content : `Sent a ${messageType}`,
            data: { conversationId, messageId: message._id }
          }).catch(() => {});
        }
      }

      if (typeof callback === 'function') {
        callback({ success: true, message: populatedMessage, tempId });
      }
    } catch (err) {
      logger.error('Socket message:send error:', err.message);
      if (typeof callback === 'function') callback({ error: err.message });
    }
  });

  // Mark messages as delivered (Double Grey Ticks)
  socket.on('message:delivered', async ({ messageId, conversationId, senderId } = {}) => {
    try {
      if (!isValidObjectId(messageId) || !isValidObjectId(conversationId)) return;

      const userObjectId = new mongoose.Types.ObjectId(userId);
      await Message.updateOne(
        {
          _id: messageId,
          conversationId,
          status: 'sent',
          'deliveryStatus.user': userObjectId
        },
        {
          $set: {
            status: 'delivered',
            'deliveryStatus.$[elem].status': 'delivered',
            'deliveryStatus.$[elem].updatedAt': new Date()
          }
        },
        {
          arrayFilters: [{ 'elem.user': userObjectId }]
        }
      );

      const targetRooms = [`conv_${conversationId}`];
      if (isValidObjectId(senderId)) {
        targetRooms.push(`user_${senderId.toString()}`);
      }

      io.to(targetRooms).emit('message:status_updated', {
        messageId,
        conversationId,
        status: 'delivered',
        userId
      });
    } catch (err) {
      logger.error('Error updating delivery status:', err.message);
    }
  });

  // Mark messages as read (Double Blue Ticks)
  socket.on('message:read', async ({ conversationId, messageIds } = {}) => {
    try {
      if (!isValidObjectId(conversationId)) return;

      const conversation = await Conversation.findOne({
        _id: conversationId,
        participants: userId
      }).select('participants').lean();

      if (!conversation) return;

      if (Array.isArray(messageIds) && messageIds.length > 0) {
        const validMessageIds = messageIds.filter((id) => isValidObjectId(id));
        if (validMessageIds.length > 0) {
          const userObjectId = new mongoose.Types.ObjectId(userId);
          await Message.updateMany(
            {
              _id: { $in: validMessageIds },
              conversationId,
              sender: { $ne: userObjectId }
            },
            {
              $set: {
                status: 'read',
                'deliveryStatus.$[elem].status': 'read',
                'deliveryStatus.$[elem].updatedAt': new Date()
              }
            },
            {
              arrayFilters: [{ 'elem.user': userObjectId }]
            }
          );

          const targetRooms = [
            `conv_${conversationId}`,
            ...conversation.participants.map((p) => `user_${p.toString()}`)
          ];

          io.to(targetRooms).emit('message:read_receipt', {
            conversationId,
            readBy: userId,
            messageIds: validMessageIds,
            readAt: new Date()
          });
        }
      }

      // Reset unread count for user
      await Conversation.updateOne(
        { _id: conversationId, 'unreadCounts.user': userId },
        { $set: { 'unreadCounts.$.count': 0 } }
      );
    } catch (err) {
      logger.error('Error updating read status:', err.message);
    }
  });

  // Message reaction
  socket.on('message:react', async ({ messageId, conversationId, emoji } = {}) => {
    try {
      if (!isValidObjectId(messageId)) return;
      if (emoji && (typeof emoji !== 'string' || emoji.length > 16)) return;

      const message = await Message.findById(messageId);
      if (!message) return;

      const convId = message.conversationId.toString();
      if (conversationId && convId !== conversationId.toString()) return;

      const conversation = await Conversation.findOne({
        _id: convId,
        participants: userId
      }).select('participants').lean();
      if (!conversation) return;

      const existingIndex = message.reactions.findIndex((r) => r.user.toString() === userId.toString());
      if (!emoji) {
        if (existingIndex !== -1) message.reactions.splice(existingIndex, 1);
      } else {
        if (existingIndex !== -1) {
          message.reactions[existingIndex].emoji = emoji;
          message.reactions[existingIndex].createdAt = new Date();
        } else {
          message.reactions.push({ user: userId, emoji, createdAt: new Date() });
        }
      }
      await message.save();

      const targetRooms = [
        `conv_${convId}`,
        ...conversation.participants.map((p) => `user_${p.toString()}`)
      ];

      io.to(targetRooms).emit('message:reaction_updated', {
        messageId,
        reactions: message.reactions
      });
    } catch (err) {
      logger.error('Error reacting to message:', err.message);
    }
  });
};
