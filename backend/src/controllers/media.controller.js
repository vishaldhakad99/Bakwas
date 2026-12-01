import { persistUploadedFile } from '../services/mediaStorage.service.js';
import { getIceServers } from '../config/webrtc.js';
import { ApiError } from '../utils/apiError.js';
import { ApiResponse } from '../utils/apiResponse.js';

export const uploadMedia = async (req, res, next) => {
  try {
    if (!req.file) {
      throw new ApiError(400, 'No file uploaded');
    }

    const file = req.file;
    const { url, publicId } = await persistUploadedFile(file, req, {
      folder: 'bakwas/media'
    });

    return res.status(200).json(
      new ApiResponse(200, {
        url,
        publicId,
        fileName: file.originalname,
        mimeType: file.mimetype,
        fileSize: file.size
      }, 'Media uploaded successfully')
    );
  } catch (error) {
    next(error);
  }
};

export const getIceServersConfig = async (req, res, next) => {
  try {
    const servers = await getIceServers();
    return res.status(200).json(new ApiResponse(200, { iceServers: servers }));
  } catch (error) {
    next(error);
  }
};
