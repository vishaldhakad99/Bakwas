import mongoose from 'mongoose';
import { Group } from '../models/Group.js';
import { GroupMember } from '../models/GroupMember.js';
import { Conversation } from '../models/Conversation.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/apiError.js';
import { ApiResponse } from '../utils/apiResponse.js';
import { persistUploadedFile } from '../services/mediaStorage.service.js';

const validateObjectId = (id, label = 'ID') => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(400, `Invalid ${label}`);
  }
};

export const createGroup = async (req, res, next) => {
  try {
    const { name, description, participantIds } = req.body;
    const userId = req.user._id;

    const validOtherIds = participantIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
    const existingUsers = await User.find({
      _id: { $in: validOtherIds },
      isDeleted: false
    }).select('_id').lean();

    const allParticipantIds = Array.from(
      new Set([userId.toString(), ...existingUsers.map((u) => u._id.toString())])
    );

    const group = await Group.create({
      name: name.trim(),
      description: description ? description.trim() : '',
      creator: userId,
      admins: [userId]
    });

    // Add group members
    const memberDocs = allParticipantIds.map((pId) => ({
      groupId: group._id,
      userId: pId,
      role: pId === userId.toString() ? 'admin' : 'member',
      addedBy: userId
    }));

    await GroupMember.insertMany(memberDocs);

    // Create group conversation
    const conversation = await Conversation.create({
      type: 'group',
      participants: allParticipantIds,
      group: group._id,
      unreadCounts: allParticipantIds.map((pId) => ({ user: pId, count: 0 }))
    });

    const populatedGroup = await Group.findById(group._id).populate('creator admins', 'fullName username avatar');

    return res.status(201).json(
      new ApiResponse(201, {
        group: populatedGroup,
        conversationId: conversation._id
      }, 'Group created successfully')
    );
  } catch (error) {
    next(error);
  }
};

export const addGroupMembers = async (req, res, next) => {
  try {
    const { groupId } = req.params;
    const { userIds } = req.body;
    const userId = req.user._id;

    validateObjectId(groupId, 'group ID');
    if (!Array.isArray(userIds) || userIds.length === 0) {
      throw new ApiError(400, 'Please provide at least one user ID to add');
    }

    const group = await Group.findById(groupId);
    if (!group) throw new ApiError(404, 'Group not found');

    const isAdmin = group.admins.some((aId) => aId.toString() === userId.toString());
    if (!isAdmin) {
      throw new ApiError(403, 'Only group admins can add members');
    }

    const conversation = await Conversation.findOne({ group: groupId });
    if (!conversation) throw new ApiError(404, 'Group conversation not found');

    const validCandidateIds = userIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
    const validUsers = await User.find({
      _id: { $in: validCandidateIds },
      isDeleted: false
    }).select('_id').lean();

    const existingParticipantSet = new Set(conversation.participants.map((p) => p.toString()));

    for (const targetUser of validUsers) {
      const targetIdStr = targetUser._id.toString();
      const exists = await GroupMember.exists({ groupId, userId: targetUser._id });
      if (!exists) {
        await GroupMember.create({
          groupId,
          userId: targetUser._id,
          role: 'member',
          addedBy: userId
        });

        if (!existingParticipantSet.has(targetIdStr)) {
          conversation.participants.push(targetUser._id);
          conversation.unreadCounts.push({ user: targetUser._id, count: 0 });
          existingParticipantSet.add(targetIdStr);
        }
      }
    }

    await conversation.save();

    return res.status(200).json(new ApiResponse(200, null, 'Members added successfully'));
  } catch (error) {
    next(error);
  }
};

export const removeGroupMember = async (req, res, next) => {
  try {
    const { groupId, memberId } = req.params;
    const userId = req.user._id;

    validateObjectId(groupId, 'group ID');
    validateObjectId(memberId, 'member ID');

    const group = await Group.findById(groupId);
    if (!group) throw new ApiError(404, 'Group not found');

    const isAdmin = group.admins.some((aId) => aId.toString() === userId.toString());
    const isSelf = memberId === userId.toString();

    if (!isAdmin && !isSelf) {
      throw new ApiError(403, 'Permission denied');
    }

    if (group.creator.toString() === memberId && !isSelf) {
      throw new ApiError(403, 'Group creator cannot be removed by other admins');
    }

    await GroupMember.deleteOne({ groupId, userId: memberId });

    // Remove from admins if applicable and preserve at least one admin if members remain
    group.admins = group.admins.filter((aId) => aId.toString() !== memberId);
    if (group.admins.length === 0) {
      const nextMember = await GroupMember.findOne({ groupId }).sort({ joinedAt: 1 });
      if (nextMember) {
        nextMember.role = 'admin';
        await nextMember.save();
        group.admins.push(nextMember.userId);
      }
    }
    await group.save();

    // Remove from conversation
    await Conversation.updateOne(
      { group: groupId },
      {
        $pull: {
          participants: memberId,
          unreadCounts: { user: memberId }
        }
      }
    );

    return res.status(200).json(new ApiResponse(200, null, 'Member removed successfully'));
  } catch (error) {
    next(error);
  }
};

export const updateGroup = async (req, res, next) => {
  try {
    const { groupId } = req.params;
    const { name, description, settings } = req.body;
    const userId = req.user._id;

    validateObjectId(groupId, 'group ID');

    const group = await Group.findById(groupId);
    if (!group) throw new ApiError(404, 'Group not found');

    const isMember = await GroupMember.exists({ groupId, userId });
    if (!isMember) {
      throw new ApiError(403, 'You are not a member of this group');
    }

    const isAdmin = group.admins.some((aId) => aId.toString() === userId.toString());
    if (group.settings?.onlyAdminsCanEditInfo && !isAdmin) {
      throw new ApiError(403, 'Only admins can edit group info');
    }

    if (name) group.name = name.trim();
    if (description !== undefined) group.description = description.trim();
    if (settings && isAdmin) {
      group.settings = { ...group.settings.toObject(), ...settings };
    }

    await group.save();

    return res.status(200).json(new ApiResponse(200, group, 'Group updated successfully'));
  } catch (error) {
    next(error);
  }
};

export const updateGroupAvatar = async (req, res, next) => {
  try {
    const { groupId } = req.params;
    const userId = req.user._id;

    validateObjectId(groupId, 'group ID');
    if (!req.file) throw new ApiError(400, 'Image file required');

    const group = await Group.findById(groupId);
    if (!group) throw new ApiError(404, 'Group not found');

    const isMember = await GroupMember.exists({ groupId, userId });
    if (!isMember) {
      throw new ApiError(403, 'You are not a member of this group');
    }

    const isAdmin = group.admins.some((aId) => aId.toString() === userId.toString());
    if (group.settings?.onlyAdminsCanEditInfo && !isAdmin) {
      throw new ApiError(403, 'Only admins can change group avatar');
    }

    const { url: avatarUrl, publicId } = await persistUploadedFile(req.file, req, {
      folder: 'bakwas/groups',
      transformation: [{ width: 400, height: 400, crop: 'fill' }]
    });

    group.avatar = { url: avatarUrl, publicId };
    await group.save();

    return res.status(200).json(new ApiResponse(200, group.avatar, 'Group icon updated'));
  } catch (error) {
    next(error);
  }
};

export const getGroupMembers = async (req, res, next) => {
  try {
    const { groupId } = req.params;
    validateObjectId(groupId, 'group ID');

    const isMember = await GroupMember.exists({ groupId, userId: req.user._id });
    if (!isMember) {
      throw new ApiError(403, 'Access denied: you are not a member of this group');
    }

    const members = await GroupMember.find({ groupId })
      .populate('userId', 'fullName username formattedPhone avatar isOnline lastSeen')
      .sort({ role: 1, joinedAt: 1 })
      .lean();

    return res.status(200).json(new ApiResponse(200, members));
  } catch (error) {
    next(error);
  }
};
