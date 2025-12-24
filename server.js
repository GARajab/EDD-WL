// server.js
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');
const multer = require('multer');
const path = require('path');
const WebSocket = require('ws');
const cors = require('cors');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

// Database connection
const pool = new Pool({
    user: 'your_user',
    host: 'localhost',
    database: 'wayleave_db',
    password: 'your_password',
    port: 5432,
});

// Middleware
app.use(cors());
app.use(express.json());
app.use('/uploads', express.static('uploads'));

// JWT secret
const JWT_SECRET = 'your-secret-key-change-in-production';

// WebSocket server for real-time notifications
const wss = new WebSocket.Server({ port: 8080 });
const clients = new Map();

wss.on('connection', (ws, req) => {
    const cpr = req.url.split('/').pop();
    clients.set(cpr, ws);
    
    ws.on('close', () => {
        clients.delete(cpr);
    });
});

// File upload configuration
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const uploadPath = 'uploads/';
        if (!fs.existsSync(uploadPath)) {
            fs.mkdirSync(uploadPath, { recursive: true });
        }
        cb(null, uploadPath);
    },
    filename: (req, file, cb) => {
        cb(null, `${Date.now()}-${file.originalname}`);
    }
});

const upload = multer({
    storage: storage,
    limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
    fileFilter: (req, file, cb) => {
        const allowedTypes = /pdf|doc|docx|xls|xlsx|jpg|jpeg|png/;
        const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
        const mimetype = allowedTypes.test(file.mimetype);
        
        if (extname && mimetype) {
            cb(null, true);
        } else {
            cb(new Error('Invalid file type'));
        }
    }
});

// Authentication middleware
const authenticate = async (req, res, next) => {
    const token = req.header('Authorization')?.replace('Bearer ', '');
    
    if (!token) {
        return res.status(401).json({ error: 'Access denied' });
    }
    
    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        const user = await pool.query(
            'SELECT * FROM users WHERE cpr = $1 AND is_active = true',
            [decoded.cpr]
        );
        
        if (user.rows.length === 0) {
            return res.status(401).json({ error: 'User not found' });
        }
        
        req.user = user.rows[0];
        next();
    } catch (error) {
        res.status(401).json({ error: 'Invalid token' });
    }
};

// Admin middleware
const isAdmin = (req, res, next) => {
    if (req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Admin access required' });
    }
    next();
};

// Send notification function
const sendNotification = (userCpr, title, message, type = 'info', recordId = null) => {
    // Save to database
    pool.query(
        `INSERT INTO notifications (user_cpr, title, message, type, related_record_id, related_table)
         VALUES ($1, $2, $3, $4, $5, 'wayleaves')`,
        [userCpr, title, message, type, recordId]
    );
    
    // Send real-time notification via WebSocket
    const ws = clients.get(userCpr);
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
            type: 'notification',
            data: { title, message, type, timestamp: new Date() }
        }));
    }
};

// 1. User Authentication Routes
app.post('/api/register', async (req, res) => {
    try {
        const { cpr, password, full_name, email, department } = req.body;
        
        // Check if CPR is valid (9 digits)
        if (!/^\d{9}$/.test(cpr)) {
            return res.status(400).json({ error: 'CPR must be 9 digits' });
        }
        
        // Hash password
        const salt = await bcrypt.genSalt(10);
        const passwordHash = await bcrypt.hash(password, salt);
        
        // Create user (only admin can do this in production)
        const result = await pool.query(
            `INSERT INTO users (cpr, password_hash, full_name, email, department, role)
             VALUES ($1, $2, $3, $4, $5, 'user')
             RETURNING id, cpr, full_name, email, role, department`,
            [cpr, passwordHash, full_name, email, department]
        );
        
        res.status(201).json(result.rows[0]);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

app.post('/api/login', async (req, res) => {
    try {
        const { cpr, password } = req.body;
        
        const result = await pool.query(
            'SELECT * FROM users WHERE cpr = $1 AND is_active = true',
            [cpr]
        );
        
        if (result.rows.length === 0) {
            return res.status(400).json({ error: 'Invalid credentials' });
        }
        
        const user = result.rows[0];
        const validPassword = await bcrypt.compare(password, user.password_hash);
        
        if (!validPassword) {
            return res.status(400).json({ error: 'Invalid credentials' });
        }
        
        // Update last login
        await pool.query(
            'UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = $1',
            [user.id]
        );
        
        // Generate token
        const token = jwt.sign(
            { cpr: user.cpr, role: user.role, name: user.full_name },
            JWT_SECRET,
            { expiresIn: '8h' }
        );
        
        res.json({
            token,
            user: {
                cpr: user.cpr,
                name: user.full_name,
                role: user.role,
                department: user.department,
                email: user.email
            }
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// 2. Wayleave Management Routes
app.post('/api/wayleaves', authenticate, async (req, res) => {
    try {
        const {
            wayleave_number,
            usp_number,
            rcc_number,
            msp_number,
            remarks
        } = req.body;
        
        // Only EDD Planning can create with status 'pending with EDD'
        const toEddDate = new Date();
        
        const result = await pool.query(
            `INSERT INTO wayleaves (
                wayleave_number, status, to_edd_date,
                usp_number, rcc_number, msp_number, remarks,
                created_by, last_updated_by
             ) VALUES ($1, 'pending with EDD', $2, $3, $4, $5, $6, $7, $7)
             RETURNING *`,
            [
                wayleave_number, toEddDate,
                usp_number, rcc_number, msp_number, remarks,
                req.user.cpr
            ]
        );
        
        // Log the action
        await pool.query(
            `INSERT INTO audit_logs (wayleave_id, user_cpr, action_type, field_name, new_value)
             VALUES ($1, $2, 'CREATE', 'status', 'pending with EDD')`,
            [result.rows[0].id, req.user.cpr]
        );
        
        // Send notification to Consultation Team
        const consultationUsers = await pool.query(
            "SELECT cpr FROM users WHERE department = 'Consultation Team'"
        );
        
        consultationUsers.rows.forEach(user => {
            sendNotification(
                user.cpr,
                'New Wayleave Created',
                `Wayleave ${wayleave_number} is now pending with EDD`,
                'info',
                result.rows[0].id
            );
        });
        
        res.status(201).json(result.rows[0]);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

app.put('/api/wayleaves/:id/status', authenticate, async (req, res) => {
    try {
        const { id } = req.params;
        const { status } = req.body;
        
        // Get current wayleave
        const current = await pool.query(
            'SELECT * FROM wayleaves WHERE id = $1',
            [id]
        );
        
        if (current.rows.length === 0) {
            return res.status(404).json({ error: 'Wayleave not found' });
        }
        
        const wayleave = current.rows[0];
        
        // Permission checks
        if (wayleave.status === 'pending with EDD') {
            // Only Consultation Team can change from 'pending with EDD'
            if (!req.user.department.includes('Consultation')) {
                return res.status(403).json({
                    error: 'Only Consultation Team can update from pending with EDD status'
                });
            }
        }
        
        let updateFields = ['status = $1', 'last_updated_by = $2'];
        let updateValues = [status, req.user.cpr];
        let paramCount = 3;
        
        // Update relevant dates based on status
        const now = new Date();
        if (status === 'sent to m.o.w') {
            updateFields.push(`to_mow_date = $${paramCount}`);
            updateValues.push(now);
            paramCount++;
        } else if (status === 'received from m.o.w') {
            updateFields.push(`received_from_mow_date = $${paramCount}`);
            updateValues.push(now);
            paramCount++;
        } else if (status === 'sent to Area Engineer') {
            updateFields.push(`sent_to_ae_date = $${paramCount}`);
            updateValues.push(now);
            paramCount++;
        }
        
        updateValues.push(id);
        
        const result = await pool.query(
            `UPDATE wayleaves 
             SET ${updateFields.join(', ')}, updated_at = CURRENT_TIMESTAMP
             WHERE id = $${paramCount}
             RETURNING *`,
            updateValues
        );
        
        // Log the status change
        await pool.query(
            `INSERT INTO audit_logs (wayleave_id, user_cpr, action_type, field_name, old_value, new_value)
             VALUES ($1, $2, 'UPDATE', 'status', $3, $4)`,
            [id, req.user.cpr, wayleave.status, status]
        );
        
        // Send notifications
        const usersToNotify = await pool.query(
            `SELECT cpr FROM users 
             WHERE department IN ('EDD Planning', 'Consultation Team', 'Area Engineers')
             AND cpr != $1`,
            [req.user.cpr]
        );
        
        usersToNotify.rows.forEach(user => {
            sendNotification(
                user.cpr,
                'Wayleave Status Updated',
                `Wayleave ${wayleave.wayleave_number} status changed from ${wayleave.status} to ${status} by ${req.user.full_name}`,
                'warning',
                id
            );
        });
        
        res.json(result.rows[0]);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

app.put('/api/wayleaves/:id', authenticate, async (req, res) => {
    try {
        const { id } = req.params;
        const updates = req.body;
        
        // Get current wayleave
        const current = await pool.query(
            'SELECT * FROM wayleaves WHERE id = $1',
            [id]
        );
        
        if (current.rows.length === 0) {
            return res.status(404).json({ error: 'Wayleave not found' });
        }
        
        const wayleave = current.rows[0];
        
        // If status is 'pending with EDD', only admin can edit
        if (wayleave.status === 'pending with EDD' && req.user.role !== 'admin') {
            return res.status(403).json({
                error: 'Cannot edit wayleave in "pending with EDD" status'
            });
        }
        
        // Build update query
        const updateFields = [];
        const updateValues = [];
        const auditLogs = [];
        let paramCount = 1;
        
        for (const [key, value] of Object.entries(updates)) {
            if (key === 'status') continue; // Status changes handled separately
            
            if (wayleave[key] !== value) {
                updateFields.push(`${key} = $${paramCount}`);
                updateValues.push(value);
                
                auditLogs.push({
                    field: key,
                    old: wayleave[key],
                    new: value
                });
                
                paramCount++;
            }
        }
        
        if (updateFields.length === 0) {
            return res.json({ message: 'No changes detected' });
        }
        
        updateFields.push('last_updated_by = $' + paramCount);
        updateValues.push(req.user.cpr);
        paramCount++;
        
        updateFields.push('updated_at = CURRENT_TIMESTAMP');
        
        updateValues.push(id);
        
        const result = await pool.query(
            `UPDATE wayleaves 
             SET ${updateFields.join(', ')}
             WHERE id = $${paramCount}
             RETURNING *`,
            updateValues
        );
        
        // Log all changes
        for (const log of auditLogs) {
            await pool.query(
                `INSERT INTO audit_logs (wayleave_id, user_cpr, action_type, field_name, old_value, new_value)
                 VALUES ($1, $2, 'UPDATE', $3, $4, $5)`,
                [id, req.user.cpr, log.field, log.old, log.new]
            );
        }
        
        // Send update notification
        sendNotification(
            wayleave.created_by,
            'Wayleave Updated',
            `Wayleave ${wayleave.wayleave_number} has been updated by ${req.user.full_name}`,
            'info',
            id
        );
        
        res.json(result.rows[0]);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

app.get('/api/wayleaves', authenticate, async (req, res) => {
    try {
        const {
            status,
            search,
            start_date,
            end_date,
            page = 1,
            limit = 20
        } = req.query;
        
        let query = `
            SELECT w.*, 
                   u1.full_name as created_by_name,
                   u2.full_name as updated_by_name,
                   COUNT(*) OVER() as total_count
            FROM wayleaves w
            LEFT JOIN users u1 ON w.created_by = u1.cpr
            LEFT JOIN users u2 ON w.last_updated_by = u2.cpr
            WHERE 1=1
        `;
        
        const queryParams = [];
        let paramCount = 1;
        
        // Filter by status
        if (status) {
            query += ` AND w.status = $${paramCount}`;
            queryParams.push(status);
            paramCount++;
        }
        
        // Search filter
        if (search) {
            query += ` AND (
                w.wayleave_number ILIKE $${paramCount} OR
                w.usp_number ILIKE $${paramCount} OR
                w.rcc_number ILIKE $${paramCount} OR
                w.msp_number ILIKE $${paramCount} OR
                w.remarks ILIKE $${paramCount}
            )`;
            queryParams.push(`%${search}%`);
            paramCount++;
        }
        
        // Date filter
        if (start_date) {
            query += ` AND w.to_edd_date >= $${paramCount}`;
            queryParams.push(start_date);
            paramCount++;
        }
        
        if (end_date) {
            query += ` AND w.to_edd_date <= $${paramCount}`;
            queryParams.push(end_date);
            paramCount++;
        }
        
        // Permission filter (non-admin see only their department's or created by them)
        if (req.user.role !== 'admin') {
            if (req.user.department === 'EDD Planning') {
                query += ` AND (w.created_by = $${paramCount} OR w.status = 'pending with EDD')`;
                queryParams.push(req.user.cpr);
                paramCount++;
            } else if (req.user.department === 'Consultation Team') {
                query += ` AND w.status != 'pending with EDD'`;
            }
        }
        
        // Order and pagination
        query += ` ORDER BY w.updated_at DESC
                   LIMIT $${paramCount} OFFSET $${paramCount + 1}`;
        
        const offset = (page - 1) * limit;
        queryParams.push(limit, offset);
        
        const result = await pool.query(query, queryParams);
        
        res.json({
            data: result.rows,
            total: result.rows.length > 0 ? parseInt(result.rows[0].total_count) : 0,
            page: parseInt(page),
            limit: parseInt(limit),
            totalPages: Math.ceil((result.rows.length > 0 ? parseInt(result.rows[0].total_count) : 0) / limit)
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// 3. File Upload Route
app.post('/api/wayleaves/:id/attachments', authenticate, upload.array('files'), async (req, res) => {
    try {
        const { id } = req.params;
        
        const attachments = [];
        for (const file of req.files) {
            const result = await pool.query(
                `INSERT INTO attachments (wayleave_id, file_name, file_path, file_type, file_size, uploaded_by)
                 VALUES ($1, $2, $3, $4, $5, $6)
                 RETURNING *`,
                [id, file.originalname, file.path, file.mimetype, file.size, req.user.cpr]
            );
            attachments.push(result.rows[0]);
        }
        
        // Log and notify
        await pool.query(
            `INSERT INTO audit_logs (wayleave_id, user_cpr, action_type, field_name, new_value)
             VALUES ($1, $2, 'ATTACHMENT_UPLOAD', 'files', $3)`,
            [id, req.user.cpr, `${req.files.length} files uploaded`]
        );
        
        res.status(201).json(attachments);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

// 4. Notifications Routes
app.get('/api/notifications', authenticate, async (req, res) => {
    try {
        const { unread } = req.query;
        
        let query = `
            SELECT n.*, w.wayleave_number
            FROM notifications n
            LEFT JOIN wayleaves w ON n.related_record_id = w.id
            WHERE n.user_cpr = $1
        `;
        
        const params = [req.user.cpr];
        
        if (unread === 'true') {
            query += ' AND n.is_read = false';
        }
        
        query += ' ORDER BY n.created_at DESC LIMIT 50';
        
        const result = await pool.query(query, params);
        res.json(result.rows);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.put('/api/notifications/:id/read', authenticate, async (req, res) => {
    try {
        await pool.query(
            'UPDATE notifications SET is_read = true WHERE id = $1 AND user_cpr = $2',
            [req.params.id, req.user.cpr]
        );
        res.json({ message: 'Notification marked as read' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// 5. Admin Routes
app.put('/api/admin/users/:cpr', authenticate, isAdmin, async (req, res) => {
    try {
        const { cpr } = req.params;
        const updates = req.body;
        
        const updateFields = [];
        const updateValues = [];
        let paramCount = 1;
        
        for (const [key, value] of Object.entries(updates)) {
            if (key === 'password') {
                const salt = await bcrypt.genSalt(10);
                const passwordHash = await bcrypt.hash(value, salt);
                updateFields.push(`password_hash = $${paramCount}`);
                updateValues.push(passwordHash);
            } else {
                updateFields.push(`${key} = $${paramCount}`);
                updateValues.push(value);
            }
            paramCount++;
        }
        
        updateValues.push(cpr);
        
        const result = await pool.query(
            `UPDATE users 
             SET ${updateFields.join(', ')}
             WHERE cpr = $${paramCount}
             RETURNING id, cpr, full_name, email, role, department, is_active`,
            updateValues
        );
        
        res.json(result.rows[0]);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

// 6. Dashboard Statistics
app.get('/api/dashboard/stats', authenticate, async (req, res) => {
    try {
        const stats = await pool.query(`
            SELECT 
                COUNT(*) as total_wayleaves,
                COUNT(CASE WHEN status = 'pending with EDD' THEN 1 END) as pending_edd,
                COUNT(CASE WHEN status = 'sent to m.o.w' THEN 1 END) as sent_mow,
                COUNT(CASE WHEN status = 'received from m.o.w' THEN 1 END) as received_mow,
                COUNT(CASE WHEN status = 'sent to Area Engineer' THEN 1 END) as sent_ae,
                AVG(current_duration_days) as avg_duration_days,
                MAX(current_duration_days) as max_duration_days
            FROM wayleaves
            WHERE created_at >= CURRENT_DATE - INTERVAL '30 days'
        `);
        
        const recentActivity = await pool.query(`
            SELECT w.wayleave_number, w.status, w.updated_at,
                   u.full_name as updated_by_name,
                   al.action_type, al.timestamp
            FROM audit_logs al
            JOIN wayleaves w ON al.wayleave_id = w.id
            JOIN users u ON al.user_cpr = u.cpr
            ORDER BY al.timestamp DESC
            LIMIT 10
        `);
        
        res.json({
            stats: stats.rows[0],
            recentActivity: recentActivity.rows
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Start server
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});