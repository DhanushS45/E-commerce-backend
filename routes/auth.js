const express = require("express")
const bcrypt = require("bcryptjs")
const jwt = require("jsonwebtoken")
const { body, validationResult } = require("express-validator")
const db = require("../config/database")
const { authenticateToken } = require("../middleware/auth")

const router = express.Router()

// Generate JWT token
const generateToken = (user) => {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || "7d" },
  )
}

// User registration
router.post(
  "/signup",
  [
    body("email").isEmail().normalizeEmail().withMessage("Valid email is required"),
    body("password").isLength({ min: 6 }).withMessage("Password must be at least 6 characters"),
    body("name").trim().isLength({ min: 2 }).withMessage("Name must be at least 2 characters"),
  ],
  async (req, res) => {
    try {
      // Check validation errors
      const errors = validationResult(req)
      if (!errors.isEmpty()) {
        return res.status(400).json({
          error: "Validation failed",
          details: errors.array(),
        })
      }

      const { email, password, name } = req.body

      // Check if user already exists
      db.get("SELECT id FROM users WHERE email = ?", [email], async (err, existingUser) => {
        if (err) {
          console.error("Database error:", err)
          return res.status(500).json({ error: "Database error" })
        }

        if (existingUser) {
          return res.status(409).json({ error: "User already exists with this email" })
        }

        try {
          // Hash password
          const saltRounds = 10
          const hashedPassword = await bcrypt.hash(password, saltRounds)

          // Insert new user
          db.run(
            "INSERT INTO users (email, password, name, role) VALUES (?, ?, ?, ?)",
            [email, hashedPassword, name, "user"],
            function (err) {
              if (err) {
                console.error("Database error:", err)
                return res.status(500).json({ error: "Failed to create user" })
              }

              // Get the created user
              db.get("SELECT id, email, name, role FROM users WHERE id = ?", [this.lastID], (err, user) => {
                if (err) {
                  console.error("Database error:", err)
                  return res.status(500).json({ error: "Failed to retrieve user" })
                }

                // Generate token
                const token = generateToken(user)

                res.status(201).json({
                  message: "User created successfully",
                  user: {
                    id: user.id,
                    email: user.email,
                    name: user.name,
                    role: user.role,
                  },
                  token,
                })
              })
            },
          )
        } catch (hashError) {
          console.error("Password hashing error:", hashError)
          res.status(500).json({ error: "Failed to process password" })
        }
      })
    } catch (error) {
      console.error("Signup error:", error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

// User login
router.post(
  "/login",
  [
    body("email").isEmail().normalizeEmail().withMessage("Valid email is required"),
    body("password").notEmpty().withMessage("Password is required"),
  ],
  async (req, res) => {
    try {
      // Check validation errors
      const errors = validationResult(req)
      if (!errors.isEmpty()) {
        return res.status(400).json({
          error: "Validation failed",
          details: errors.array(),
        })
      }

      const { email, password } = req.body

      // Find user by email
      db.get("SELECT * FROM users WHERE email = ?", [email], async (err, user) => {
        if (err) {
          console.error("Database error:", err)
          return res.status(500).json({ error: "Database error" })
        }

        if (!user) {
          return res.status(401).json({ error: "Invalid email or password" })
        }

        try {
          // Compare password
          const isValidPassword = await bcrypt.compare(password, user.password)

          if (!isValidPassword) {
            return res.status(401).json({ error: "Invalid email or password" })
          }

          // Generate token
          const token = generateToken(user)

          res.json({
            message: "Login successful",
            user: {
              id: user.id,
              email: user.email,
              name: user.name,
              role: user.role,
            },
            token,
          })
        } catch (compareError) {
          console.error("Password comparison error:", compareError)
          res.status(500).json({ error: "Authentication failed" })
        }
      })
    } catch (error) {
      console.error("Login error:", error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

// Get current user profile
router.get("/profile", authenticateToken, (req, res) => {
  db.get("SELECT id, email, name, role, created_at FROM users WHERE id = ?", [req.user.id], (err, user) => {
    if (err) {
      console.error("Database error:", err)
      return res.status(500).json({ error: "Database error" })
    }

    if (!user) {
      return res.status(404).json({ error: "User not found" })
    }

    res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        createdAt: user.created_at,
      },
    })
  })
})

// Verify token endpoint
router.get("/verify", authenticateToken, (req, res) => {
  res.json({
    valid: true,
    user: {
      id: req.user.id,
      email: req.user.email,
      name: req.user.name,
      role: req.user.role,
    },
  })
})

// Logout endpoint (client-side token removal)
router.post("/logout", authenticateToken, (req, res) => {
  res.json({ message: "Logout successful. Please remove token from client." })
})

module.exports = router
