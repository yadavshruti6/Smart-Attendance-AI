const express = require('express');
const {
    getProfile,
    updateProfile,
    uploadProfilePhoto,
    changePassword
} = require('../controllers/teacherController');
const { protect } = require('../middleware/authMiddleware');
const { teacherUploader } = require('../middleware/uploadMiddleware');
const { validateProfileUpdate, validateRequest } = require('../utils/validators');

const router = express.Router();

router.use(protect);

router.get('/profile', getProfile);
router.put('/profile', validateProfileUpdate, validateRequest, updateProfile);
router.post('/profile/photo', teacherUploader.single('profilePhoto'), uploadProfilePhoto);
router.put('/change-password', changePassword);

module.exports = router;
