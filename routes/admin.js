const express = require("express")
const { body, param, query, validationResult } = require("express-validator")
const db = require("../config/database")
const { authenticateToken, requireAdmin } = require("../middleware/auth")
const { productValidation } = require("../utils/validation")

const router = express.Router()

// All admin routes require authentication and admin role
router.use(authenticateToken)
router.use(requireAdmin)

// Dashboard statistics
router.get("/dashboard/stats", (req, res) => {
  try {
    // Get various statistics in parallel
    const queries = {
      totalProducts: "SELECT COUNT(*) as count FROM products",
      totalUsers: "SELECT COUNT(*) as count FROM users WHERE role = 'user'",
      totalOrders: "SELECT COUNT(*) as count FROM orders",
      totalRevenue: "SELECT SUM(total_amount) as total FROM orders WHERE status != 'cancelled'",
      lowStockProducts: "SELECT COUNT(*) as count FROM products WHERE stock < 10",
      recentOrders: `
        SELECT COUNT(*) as count FROM orders 
        WHERE created_at >= datetime('now', '-7 days')
      `,
    }

    const stats = {}
    let completedQueries = 0
    const totalQueries = Object.keys(queries).length

    for (const [key, query] of Object.entries(queries)) {
      db.get(query, [], (err, result) => {
        if (err) {
          console.error(`Database error for ${key}:`, err)
          stats[key] = 0
        } else {
          stats[key] = result.count || result.total || 0
        }

        completedQueries++
        if (completedQueries === totalQueries) {
          res.json({
            dashboard: {
              totalProducts: stats.totalProducts,
              totalUsers: stats.totalUsers,
              totalOrders: stats.totalOrders,
              totalRevenue: Number.parseFloat((stats.totalRevenue || 0).toFixed(2)),
              lowStockProducts: stats.lowStockProducts,
              recentOrders: stats.recentOrders,
            },
          })
        }
      })
    }
  } catch (error) {
    console.error("Dashboard stats error:", error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// Get all products for admin (including out of stock)
router.get("/products", (req, res) => {
  try {
    const page = Number.parseInt(req.query.page) || 1
    const limit = Number.parseInt(req.query.limit) || 20
    const search = req.query.search || ""
    const category = req.query.category || ""
    const sortBy = req.query.sortBy || "created_at"
    const sortOrder = req.query.sortOrder || "desc"
    const offset = (page - 1) * limit

    // Build WHERE clause
    const whereConditions = []
    const queryParams = []

    if (search) {
      whereConditions.push("(name LIKE ? OR description LIKE ?)")
      queryParams.push(`%${search}%`, `%${search}%`)
    }

    if (category) {
      whereConditions.push("category = ?")
      queryParams.push(category)
    }

    const whereClause = whereConditions.length > 0 ? `WHERE ${whereConditions.join(" AND ")}` : ""
    const orderClause = `ORDER BY ${sortBy} ${sortOrder.toUpperCase()}`

    // Get total count
    db.get(`SELECT COUNT(*) as total FROM products ${whereClause}`, queryParams, (err, countResult) => {
      if (err) {
        console.error("Database error:", err)
        return res.status(500).json({ error: "Failed to fetch product count" })
      }

      const totalProducts = countResult.total
      const totalPages = Math.ceil(totalProducts / limit)

      // Get products
      const productsQuery = `
        SELECT id, name, description, price, image, category, stock, created_at, updated_at
        FROM products 
        ${whereClause} 
        ${orderClause} 
        LIMIT ? OFFSET ?
      `

      db.all(productsQuery, [...queryParams, limit, offset], (err, products) => {
        if (err) {
          console.error("Database error:", err)
          return res.status(500).json({ error: "Failed to fetch products" })
        }

        res.json({
          products,
          pagination: {
            currentPage: page,
            totalPages,
            totalProducts,
            hasNextPage: page < totalPages,
            hasPrevPage: page > 1,
            limit,
          },
        })
      })
    })
  } catch (error) {
    console.error("Admin products fetch error:", error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// Create new product
router.post("/products", productValidation, (req, res) => {
  try {
    // Check validation errors
    const errors = validationResult(req)
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: "Validation failed",
        details: errors.array(),
      })
    }

    const { name, description, price, image, category, stock = 0 } = req.body

    db.run(
      "INSERT INTO products (name, description, price, image, category, stock) VALUES (?, ?, ?, ?, ?, ?)",
      [name, description || "", price, image || "", category || "", stock],
      function (err) {
        if (err) {
          console.error("Database error:", err)
          return res.status(500).json({ error: "Failed to create product" })
        }

        // Get the created product
        db.get("SELECT * FROM products WHERE id = ?", [this.lastID], (err, product) => {
          if (err) {
            console.error("Database error:", err)
            return res.status(500).json({ error: "Failed to retrieve created product" })
          }

          res.status(201).json({
            message: "Product created successfully",
            product,
          })
        })
      },
    )
  } catch (error) {
    console.error("Create product error:", error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// Update product
router.put(
  "/products/:id",
  [param("id").isInt({ min: 1 }).withMessage("Product ID must be a positive integer"), ...productValidation],
  (req, res) => {
    try {
      // Check validation errors
      const errors = validationResult(req)
      if (!errors.isEmpty()) {
        return res.status(400).json({
          error: "Validation failed",
          details: errors.array(),
        })
      }

      const productId = Number.parseInt(req.params.id)
      const { name, description, price, image, category, stock } = req.body

      // Check if product exists
      db.get("SELECT id FROM products WHERE id = ?", [productId], (err, product) => {
        if (err) {
          console.error("Database error:", err)
          return res.status(500).json({ error: "Failed to check product" })
        }

        if (!product) {
          return res.status(404).json({ error: "Product not found" })
        }

        // Update product
        db.run(
          `UPDATE products 
           SET name = ?, description = ?, price = ?, image = ?, category = ?, stock = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [name, description || "", price, image || "", category || "", stock || 0, productId],
          (err) => {
            if (err) {
              console.error("Database error:", err)
              return res.status(500).json({ error: "Failed to update product" })
            }

            // Get updated product
            db.get("SELECT * FROM products WHERE id = ?", [productId], (err, updatedProduct) => {
              if (err) {
                console.error("Database error:", err)
                return res.status(500).json({ error: "Failed to retrieve updated product" })
              }

              res.json({
                message: "Product updated successfully",
                product: updatedProduct,
              })
            })
          },
        )
      })
    } catch (error) {
      console.error("Update product error:", error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

// Delete product
router.delete(
  "/products/:id",
  [param("id").isInt({ min: 1 }).withMessage("Product ID must be a positive integer")],
  (req, res) => {
    try {
      // Check validation errors
      const errors = validationResult(req)
      if (!errors.isEmpty()) {
        return res.status(400).json({
          error: "Validation failed",
          details: errors.array(),
        })
      }

      const productId = Number.parseInt(req.params.id)

      // Check if product exists
      db.get("SELECT id, name FROM products WHERE id = ?", [productId], (err, product) => {
        if (err) {
          console.error("Database error:", err)
          return res.status(500).json({ error: "Failed to check product" })
        }

        if (!product) {
          return res.status(404).json({ error: "Product not found" })
        }

        // Delete product (this will also delete related cart items due to foreign key constraints)
        db.run("DELETE FROM products WHERE id = ?", [productId], (err) => {
          if (err) {
            console.error("Database error:", err)
            return res.status(500).json({ error: "Failed to delete product" })
          }

          res.json({
            message: "Product deleted successfully",
            deletedProduct: {
              id: productId,
              name: product.name,
            },
          })
        })
      })
    } catch (error) {
      console.error("Delete product error:", error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

// Get all orders for admin
router.get("/orders", (req, res) => {
  try {
    const page = Number.parseInt(req.query.page) || 1
    const limit = Number.parseInt(req.query.limit) || 20
    const status = req.query.status || ""
    const sortBy = req.query.sortBy || "created_at"
    const sortOrder = req.query.sortOrder || "desc"
    const offset = (page - 1) * limit

    // Build WHERE clause
    const whereConditions = []
    const queryParams = []

    if (status) {
      whereConditions.push("o.status = ?")
      queryParams.push(status)
    }

    const whereClause = whereConditions.length > 0 ? `WHERE ${whereConditions.join(" AND ")}` : ""
    const orderClause = `ORDER BY o.${sortBy} ${sortOrder.toUpperCase()}`

    // Get total count
    db.get(`SELECT COUNT(*) as total FROM orders o ${whereClause}`, queryParams, (err, countResult) => {
      if (err) {
        console.error("Database error:", err)
        return res.status(500).json({ error: "Failed to fetch order count" })
      }

      const totalOrders = countResult.total
      const totalPages = Math.ceil(totalOrders / limit)

      // Get orders with user information
      const ordersQuery = `
        SELECT 
          o.id, o.user_id, o.total_amount, o.status, o.created_at, o.updated_at,
          u.name as user_name, u.email as user_email
        FROM orders o
        JOIN users u ON o.user_id = u.id
        ${whereClause} 
        ${orderClause} 
        LIMIT ? OFFSET ?
      `

      db.all(ordersQuery, [...queryParams, limit, offset], (err, orders) => {
        if (err) {
          console.error("Database error:", err)
          return res.status(500).json({ error: "Failed to fetch orders" })
        }

        res.json({
          orders,
          pagination: {
            currentPage: page,
            totalPages,
            totalOrders,
            hasNextPage: page < totalPages,
            hasPrevPage: page > 1,
            limit,
          },
        })
      })
    })
  } catch (error) {
    console.error("Admin orders fetch error:", error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// Update order status
router.put(
  "/orders/:id/status",
  [
    param("id").isInt({ min: 1 }).withMessage("Order ID must be a positive integer"),
    body("status")
      .isIn(["pending", "processing", "shipped", "delivered", "cancelled"])
      .withMessage("Invalid order status"),
  ],
  (req, res) => {
    try {
      // Check validation errors
      const errors = validationResult(req)
      if (!errors.isEmpty()) {
        return res.status(400).json({
          error: "Validation failed",
          details: errors.array(),
        })
      }

      const orderId = Number.parseInt(req.params.id)
      const { status } = req.body

      // Check if order exists
      db.get("SELECT id, status as current_status FROM orders WHERE id = ?", [orderId], (err, order) => {
        if (err) {
          console.error("Database error:", err)
          return res.status(500).json({ error: "Failed to check order" })
        }

        if (!order) {
          return res.status(404).json({ error: "Order not found" })
        }

        // Update order status
        db.run(
          "UPDATE orders SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
          [status, orderId],
          (err) => {
            if (err) {
              console.error("Database error:", err)
              return res.status(500).json({ error: "Failed to update order status" })
            }

            res.json({
              message: "Order status updated successfully",
              order: {
                id: orderId,
                previousStatus: order.current_status,
                newStatus: status,
              },
            })
          },
        )
      })
    } catch (error) {
      console.error("Update order status error:", error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

// Get all users for admin
router.get("/users", (req, res) => {
  try {
    const page = Number.parseInt(req.query.page) || 1
    const limit = Number.parseInt(req.query.limit) || 20
    const search = req.query.search || ""
    const offset = (page - 1) * limit

    // Build WHERE clause
    const whereConditions = ["role != 'admin'"] // Don't show admin users
    const queryParams = []

    if (search) {
      whereConditions.push("(name LIKE ? OR email LIKE ?)")
      queryParams.push(`%${search}%`, `%${search}%`)
    }

    const whereClause = `WHERE ${whereConditions.join(" AND ")}`

    // Get total count
    db.get(`SELECT COUNT(*) as total FROM users ${whereClause}`, queryParams, (err, countResult) => {
      if (err) {
        console.error("Database error:", err)
        return res.status(500).json({ error: "Failed to fetch user count" })
      }

      const totalUsers = countResult.total
      const totalPages = Math.ceil(totalUsers / limit)

      // Get users
      const usersQuery = `
        SELECT id, email, name, role, created_at
        FROM users 
        ${whereClause} 
        ORDER BY created_at DESC
        LIMIT ? OFFSET ?
      `

      db.all(usersQuery, [...queryParams, limit, offset], (err, users) => {
        if (err) {
          console.error("Database error:", err)
          return res.status(500).json({ error: "Failed to fetch users" })
        }

        res.json({
          users,
          pagination: {
            currentPage: page,
            totalPages,
            totalUsers,
            hasNextPage: page < totalPages,
            hasPrevPage: page > 1,
            limit,
          },
        })
      })
    })
  } catch (error) {
    console.error("Admin users fetch error:", error)
    res.status(500).json({ error: "Internal server error" })
  }
})

module.exports = router
