import mongoose from 'mongoose';
import { ApiError } from './apiError.js';

/**
 * Checks whether a value is a syntactically valid 24-hex MongoDB ObjectId.
 *
 * @param {unknown} id
 * @returns {boolean}
 */
export const isValidObjectId = (id) => {
  return typeof id === 'string'
    ? mongoose.Types.ObjectId.isValid(id)
    : id instanceof mongoose.Types.ObjectId;
};

/**
 * Throws a 400 ApiError when the supplied identifier is not a valid ObjectId.
 *
 * @param {unknown} id
 * @param {string} [label='resource ID']
 */
export const assertObjectId = (id, label = 'resource ID') => {
  if (!isValidObjectId(id)) {
    throw new ApiError(400, `Invalid ${label}`);
  }
};

/**
 * Filters an array down to unique, valid ObjectId string values.
 *
 * @param {unknown[]} ids
 * @returns {string[]}
 */
export const filterValidObjectIds = (ids = []) => {
  if (!Array.isArray(ids)) return [];
  return Array.from(
    new Set(
      ids
        .map((id) => (id ? String(id).trim() : ''))
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
    )
  );
};
