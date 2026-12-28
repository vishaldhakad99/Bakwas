import { describe, it, expect, vi, afterEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import { DeviceSession } from '../src/models/DeviceSession.js';
import { generateAccessToken } from '../src/services/token.service.js';
import { errorHandler } from '../src/middlewares/error.middleware.js';
import { isValidObjectId, assertObjectId, filterValidObjectIds } from '../src/utils/objectId.js';
import { initKeepAlive, stopKeepAlive } from '../src/services/keepAlive.service.js';
import {
  initiateCallSchema,
  updateCallStatusSchema,
  addContactSchema,
  reportUserSchema,
  pushSubscriptionSchema,
  addGroupMembersSchema
} from '../src/utils/validators.js';

const mockAuthUser = () => {
  const mockUser = {
    _id: '507f1f77bcf86cd799439011',
    formattedPhone: '+919876543210',
    fullName: 'Test User',
    isDeleted: false
  };
  vi.spyOn(User, 'findById').mockResolvedValue(mockUser);
  vi.spyOn(DeviceSession, 'findOne').mockResolvedValue({
    _id: '507f1f77bcf86cd799439022',
    userId: mockUser._id,
    deviceId: 'dev_hardening',
    isActive: true,
    lastActiveAt: new Date()
  });
  return generateAccessToken(mockUser, 'dev_hardening');
};

describe('BAKWAS Backend Hardening & Regression Suite', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    stopKeepAlive();
    delete process.env.ENABLE_KEEP_ALIVE;
  });

  describe('1. ObjectId Utility Helpers', () => {
    it('Validates 24-hex ObjectId strings accurately', () => {
      expect(isValidObjectId('507f1f77bcf86cd799439011')).toBe(true);
      expect(isValidObjectId('not-an-id')).toBe(false);
      expect(isValidObjectId(null)).toBe(false);
    });

    it('assertObjectId throws 400 ApiError for malformed IDs', () => {
      expect(() => assertObjectId('bad-id', 'conversation ID')).toThrow('Invalid conversation ID');
      expect(() => assertObjectId('507f1f77bcf86cd799439011', 'conversation ID')).not.toThrow();
    });

    it('filterValidObjectIds deduplicates and removes invalid IDs', () => {
      const valid = '507f1f77bcf86cd799439011';
      const result = filterValidObjectIds([valid, ` ${valid} `, 'bad', '', null]);
      expect(result).toEqual([valid]);
    });
  });

  describe('2. Global Error Middleware Normalization', () => {
    const createMockRes = () => {
      const res = {};
      res.status = vi.fn().mockReturnValue(res);
      res.json = vi.fn().mockReturnValue(res);
      return res;
    };
    const mockReq = { method: 'GET', originalUrl: '/api/test' };

    it('Maps Mongoose CastError to HTTP 400', () => {
      const res = createMockRes();
      const err = Object.assign(new Error('Cast failed'), { name: 'CastError', path: '_id', value: 'xyz' });
      errorHandler(err, mockReq, res, vi.fn());
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: 'Invalid _id identifier' }));
    });

    it('Maps Mongo duplicate key error (11000) to HTTP 409', () => {
      const res = createMockRes();
      const err = Object.assign(new Error('E11000 duplicate'), { code: 11000, keyValue: { username: 'vishal' } });
      errorHandler(err, mockReq, res, vi.fn());
      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: 'Record already exists (username)' }));
    });

    it('Maps MulterError to HTTP 400', () => {
      const res = createMockRes();
      const err = Object.assign(new Error('File too large'), { name: 'MulterError' });
      errorHandler(err, mockReq, res, vi.fn());
      expect(res.status).toHaveBeenCalledWith(400);
    });
  });

  describe('3. KeepAlive Opt-In Quota Protection', () => {
    it('Stays disabled unless ENABLE_KEEP_ALIVE=true in production', () => {
      expect(initKeepAlive()).toBe(false);
    });
  });

  describe('4. Extended Zod Validation Schemas', () => {
    it('Validates call initiation and status updates', () => {
      expect(initiateCallSchema.safeParse({ body: { receiverId: '123', callType: 'audio' } }).success).toBe(false);
      expect(initiateCallSchema.safeParse({ body: { receiverId: '507f1f77bcf86cd799439011', callType: 'voice' } }).success).toBe(true);
      expect(updateCallStatusSchema.safeParse({ body: { status: 'accepted' } }).success).toBe(true);
      expect(updateCallStatusSchema.safeParse({ body: { status: 'unknown_state' } }).success).toBe(false);
    });

    it('Validates contact, report, group member, and push schemas', () => {
      expect(addContactSchema.safeParse({ body: { customName: 'Alice', phoneNumber: '+919876543210' } }).success).toBe(true);
      expect(addContactSchema.safeParse({ body: { customName: 'Alice' } }).success).toBe(false);
      expect(reportUserSchema.safeParse({ body: { reportedUserId: 'abc', reason: 'Spam' } }).success).toBe(true);
      expect(addGroupMembersSchema.safeParse({ body: { userIds: [] } }).success).toBe(false);
      expect(pushSubscriptionSchema.safeParse({
        body: {
          subscription: {
            endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
            keys: { p256dh: 'key1', auth: 'key2' }
          }
        }
      }).success).toBe(true);
    });
  });

  describe('5. Route ObjectId & Validation Guards', () => {
    it('Rejects invalid conversationId with 400', async () => {
      const token = mockAuthUser();
      const res = await request(app)
        .get('/api/chat/conversations/invalid-id/messages')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Invalid conversation ID');
    });

    it('Rejects invalid notificationId with 400', async () => {
      const token = mockAuthUser();
      const res = await request(app)
        .put('/api/notifications/bad-id/read')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Invalid notification ID');
    });

    it('Rejects invalid contactId on delete with 400', async () => {
      const token = mockAuthUser();
      const res = await request(app)
        .delete('/api/contacts/not-valid')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Invalid contact ID');
    });

    it('Rejects invalid callType on POST /api/calls/initiate', async () => {
      const token = mockAuthUser();
      const res = await request(app)
        .post('/api/calls/initiate')
        .set('Authorization', `Bearer ${token}`)
        .send({ receiverId: '507f1f77bcf86cd799439011', callType: 'hologram' });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Validation Failed');
    });
  });
});
