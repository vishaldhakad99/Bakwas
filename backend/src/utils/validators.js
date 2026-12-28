import { z } from 'zod';

export const requestOtpSchema = z.object({
  body: z.object({
    countryCode: z.string().min(1, 'Country code is required').regex(/^\+[1-9]\d{0,3}$/, 'Invalid country code format, e.g. +91, +1'),
    mobileNumber: z.string().min(6, 'Mobile number must be at least 6 digits').max(15, 'Mobile number too long').regex(/^\d+$/, 'Mobile number must contain digits only'),
    purpose: z.enum(['register', 'login', 'change_phone']).default('login').optional()
  })
});

export const verifyOtpSchema = z.object({
  body: z.object({
    countryCode: z.string().min(1),
    mobileNumber: z.string().min(6),
    otp: z.string().length(6, 'OTP must be exactly 6 digits'),
    deviceId: z.string().min(1, 'Device ID is required'),
    deviceInfo: z.object({
      deviceName: z.string().optional(),
      browser: z.string().optional(),
      os: z.string().optional()
    }).optional(),
    fullName: z.string().max(50).optional(),
    username: z.string().min(3).max(30).regex(/^[a-zA-Z0-9_]+$/, 'Username can only contain alphanumeric and underscores').optional(),
    purpose: z.enum(['register', 'login', 'change_phone']).default('login').optional()
  })
});

export const refreshTokenSchema = z.object({
  body: z.object({
    refreshToken: z.string().min(1, 'Refresh token required'),
    deviceId: z.string().min(1, 'Device ID is required')
  })
});

export const updateProfileSchema = z.object({
  body: z.object({
    fullName: z.string().min(1).max(50).optional(),
    username: z.string().min(3).max(30).regex(/^[a-zA-Z0-9_]+$/).optional(),
    about: z.string().max(140).optional()
  })
});

export const updatePrivacySchema = z.object({
  body: z.object({
    lastSeen: z.enum(['everyone', 'contacts', 'nobody']).optional(),
    online: z.enum(['everyone', 'same_as_last_seen']).optional(),
    avatar: z.enum(['everyone', 'contacts', 'nobody']).optional(),
    about: z.enum(['everyone', 'contacts', 'nobody']).optional(),
    readReceipts: z.boolean().optional()
  })
});

export const changePhoneSchema = z.object({
  body: z.object({
    newCountryCode: z.string().min(1),
    newMobileNumber: z.string().min(6),
    otp: z.string().length(6)
  })
});

export const createGroupSchema = z.object({
  body: z.object({
    name: z.string().min(1, 'Group name required').max(100),
    description: z.string().max(500).optional(),
    participantIds: z.array(z.string()).min(1, 'Must select at least one participant')
  })
});

export const addGroupMemberSchema = z.object({
  body: z.object({
    userId: z.string().min(1, 'User ID is required'),
    role: z.enum(['admin', 'member']).default('member')
  })
});

export const sendMessageSchema = z.object({
  body: z.object({
    conversationId: z.string().optional(),
    recipientId: z.string().optional(), // for direct chat if conversation not created yet
    messageType: z.enum(['text', 'image', 'video', 'audio', 'document', 'pdf']).default('text'),
    content: z.string().max(10000).optional().default(''),
    media: z.object({
      url: z.string().optional(),
      publicId: z.string().optional(),
      mimeType: z.string().optional(),
      fileName: z.string().optional(),
      fileSize: z.number().optional(),
      duration: z.number().optional(),
      thumbnail: z.string().optional()
    }).optional(),
    replyToId: z.string().optional(),
    forwarded: z.boolean().optional()
  })
});

export const messageActionSchema = z.object({
  body: z.object({
    emoji: z.string().max(16).optional(),
    newContent: z.string().max(10000).optional()
  })
});

export const getOrCreateConversationSchema = z.object({
  body: z.object({
    recipientId: z.string().min(1, 'Recipient ID is required')
  })
});

export const addGroupMembersSchema = z.object({
  body: z.object({
    userIds: z.array(z.string().min(1)).min(1, 'At least one user ID is required')
  })
});

export const updateGroupSchema = z.object({
  body: z.object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
    settings: z.object({
      onlyAdminsCanSend: z.boolean().optional(),
      onlyAdminsCanEditInfo: z.boolean().optional()
    }).optional()
  })
});

export const initiateCallSchema = z.object({
  body: z.object({
    receiverId: z.string().min(1, 'Receiver ID is required'),
    callType: z.enum(['voice', 'video']).default('voice'),
    conversationId: z.string().nullable().optional()
  })
});

export const updateCallStatusSchema = z.object({
  body: z.object({
    status: z.enum(['initiated', 'ringing', 'accepted', 'rejected', 'missed', 'ended', 'busy']),
    endReason: z.enum([
      'completed',
      'declined',
      'timeout',
      'network_error',
      'busy',
      'cancelled',
      'caller_ended'
    ]).nullable().optional()
  })
});

export const addContactSchema = z.object({
  body: z.object({
    phoneNumber: z.string().min(5).max(25).optional(),
    contactPhone: z.string().min(5).max(25).optional(),
    countryCode: z.string().min(1).max(6).optional(),
    customName: z.string().min(1, 'Contact name is required').max(60),
    notes: z.string().max(300).optional()
  }).refine((data) => Boolean(data.phoneNumber || data.contactPhone), {
    message: 'Mobile phone number is required'
  })
});

export const targetUserActionSchema = z.object({
  body: z.object({
    targetUserId: z.string().min(1, 'Target user ID is required'),
    reason: z.string().max(300).optional()
  })
});

export const reportUserSchema = z.object({
  body: z.object({
    reportedUserId: z.string().min(1, 'Reported user ID is required'),
    reason: z.string().min(2, 'Please specify a reason').max(500)
  })
});

export const pushSubscriptionSchema = z.object({
  body: z.object({
    subscription: z.object({
      endpoint: z.string().url('Invalid push endpoint URL'),
      keys: z.object({
        p256dh: z.string().min(1),
        auth: z.string().min(1)
      })
    })
  })
});
