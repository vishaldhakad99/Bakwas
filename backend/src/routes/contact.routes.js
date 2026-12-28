import { Router } from 'express';
import {
  getContacts,
  addContact,
  deleteContact,
  blockContact,
  unblockContact,
  getBlockedContacts,
  reportUser
} from '../controllers/contact.controller.js';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validation.middleware.js';
import {
  addContactSchema,
  targetUserActionSchema,
  reportUserSchema
} from '../utils/validators.js';

const router = Router();

router.use(verifyJWT);

router.get('/', getContacts);
router.post('/', validate(addContactSchema), addContact);
router.delete('/:contactId', deleteContact);
router.post('/block', validate(targetUserActionSchema), blockContact);
router.post('/unblock', validate(targetUserActionSchema), unblockContact);
router.get('/blocked', getBlockedContacts);
router.post('/report', validate(reportUserSchema), reportUser);

export default router;
