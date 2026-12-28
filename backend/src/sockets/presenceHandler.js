import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { Message } from '../models/Message.js';
import { logger } from '../utils/logger.js';

// Global map: userId -> Set of socketIds
export const onlineUsers = new Map();
// Track users who hid their online visibility via privacy settings
const hiddenPresenceUsers = new Set();

export const registerPresenceHandlers = (io, socket) => {
  const userId = socket.user._id;

  if (socket.user.hidePresence) {
    hiddenPresenceUsers.add(userId);
  } else {
    hiddenPresenceUsers.delete(userId);
  }

  // Add socket to user's set of active sockets
  if (!onlineUsers.has(userId)) {
    onlineUsers.set(userId, new Set());
  }
  onlineUsers.get(userId).add(socket.id);

  // Join user's personal room for direct events
  socket.join(`user_${userId}`);

  // Mark user online in DB if this is their first active socket
  if (onlineUsers.get(userId).size === 1) {
    User.findByIdAndUpdate(userId, { isOnline: true }).catch((err) =>
      logger.error('Failed to update user isOnline true:', err.message)
    );

    if (!socket.user.hidePresence) {
      io.emit('user:presence', {
        userId,
        isOnline: true,
        lastSeen: new Date()
      });
    }

    // Mark pending offline messages as delivered (Double Grey Ticks)
    (async () => {
      try {
        const userObjectId = new mongoose.Types.ObjectId(userId);
        const pendingMessages = await Message.find({
          'deliveryStatus.user': userObjectId,
          status: 'sent'
        }).select('_id conversationId sender').lean();

        if (pendingMessages.length > 0) {
          const messageIds = pendingMessages.map((m) => m._id);
          await Message.updateMany(
            { _id: { $in: messageIds } },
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

          for (const msg of pendingMessages) {
            io.to([`conv_${msg.conversationId}`, `user_${msg.sender.toString()}`]).emit('message:status_updated', {
              messageId: msg._id,
              conversationId: msg.conversationId,
              status: 'delivered',
              userId
            });
          }
        }
      } catch (err) {
        logger.error('Error updating pending message deliveries:', err.message);
      }
    })();
  }

  // Handle client query for online status of users (capped at 100 IDs per request)
  socket.on('presence:check', (userIds, callback) => {
    if (typeof callback === 'function' && Array.isArray(userIds)) {
      const result = {};
      userIds.slice(0, 100).forEach((id) => {
        if (typeof id === 'string') {
          result[id] =
            !hiddenPresenceUsers.has(id) &&
            onlineUsers.has(id) &&
            onlineUsers.get(id).size > 0;
        }
      });
      callback(result);
    }
  });

  // Disconnect handler
  socket.on('disconnect', () => {
    if (onlineUsers.has(userId)) {
      onlineUsers.get(userId).delete(socket.id);

      if (onlineUsers.get(userId).size === 0) {
        onlineUsers.delete(userId);
        const lastSeen = new Date();

        User.findByIdAndUpdate(userId, { isOnline: false, lastSeen }).catch((err) =>
          logger.error('Failed to update user isOnline false:', err.message)
        );

        if (!hiddenPresenceUsers.has(userId)) {
          io.emit('user:presence', {
            userId,
            isOnline: false,
            lastSeen
          });
        }
        hiddenPresenceUsers.delete(userId);
      }
    }
  });
};
