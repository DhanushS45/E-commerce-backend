const jwt = require("jsonwebtoken")
const db = require("../config/database")

// Verify JWT token middleware
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers["authorization"]
  const token = authHeader && authHeader.split(" ")[1] // Bearer TOKEN

  if (!token) {
    return res.status(401).json({ error: "Access token required" })
  }

  jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ error: "Invalid or expired token" })
    }
    req.user = user
    next()
  })
}

// Verify admin role middleware
const requireAdmin = (req, res, next) => {
  if (req.user.role !== "admin") {
    return res.status(403).json({ error: "Admin access required" })
  }
  next()
}

// Get user from database by ID
const getUserById = (userId) => {
  return new Promise((resolve, reject) => {
    db.get("SELECT id, email, name, role, created_at FROM users WHERE id = ?", [userId], (err, row) => {
      if (err) reject(err)
      else resolve(row)
    })
  })
}

module.exports = {
  authenticateToken,
  requireAdmin,
  getUserById,
}
