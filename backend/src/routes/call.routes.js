import { Router } from 'express';
import {
  getCallHistory,
  initiateCall,
  updateCallStatus
} from '../controllers/call.controller.js';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validation.middleware.js';
import { initiateCallSchema, updateCallStatusSchema } from '../utils/validators.js';

const router = Router();

router.use(verifyJWT);

router.get('/history', getCallHistory);
router.post('/initiate', validate(initiateCallSchema), initiateCall);
router.put('/:callId/status', validate(updateCallStatusSchema), updateCallStatus);

export default router;
