const express = require("express")
const { query, param, validationResult } = require("express-validator")
const db = require("../config/database")

const router = express.Router()

// Get all products with optional filtering and pagination
router.get(
  "/",
  [
    query("page").optional().isInt({ min: 1 }).withMessage("Page must be a positive integer"),
    query("limit").optional().isInt({ min: 1, max: 100 }).withMessage("Limit must be between 1 and 100"),
    query("search").optional().trim().isLength({ max: 100 }).withMessage("Search term too long"),
    query("category").optional().trim().isLength({ max: 50 }).withMessage("Category name too long"),
    query("minPrice").optional().isFloat({ min: 0 }).withMessage("Minimum price must be non-negative"),
    query("maxPrice").optional().isFloat({ min: 0 }).withMessage("Maximum price must be non-negative"),
    query("sortBy")
      .optional()
      .isIn(["name", "price", "created_at", "stock"])
      .withMessage("Sort by must be name, price, created_at, or stock"),
    query("sortOrder").optional().isIn(["asc", "desc"]).withMessage("Sort order must be asc or desc"),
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

      // Extract query parameters with defaults
      const page = Number.parseInt(req.query.page) || 1
      const limit = Number.parseInt(req.query.limit) || 12
      const search = req.query.search || ""
      const category = req.query.category || ""
      const minPrice = Number.parseFloat(req.query.minPrice) || 0
      const maxPrice = Number.parseFloat(req.query.maxPrice) || Number.MAX_VALUE
      const sortBy = req.query.sortBy || "created_at"
      const sortOrder = req.query.sortOrder || "desc"
      const offset = (page - 1) * limit

      // Build WHERE clause
      const whereConditions = ["stock > 0"] // Only show products in stock
      const queryParams = []

      if (search) {
        whereConditions.push("(name LIKE ? OR description LIKE ?)")
        queryParams.push(`%${search}%`, `%${search}%`)
      }

      if (category) {
        whereConditions.push("category = ?")
        queryParams.push(category)
      }

      if (minPrice > 0) {
        whereConditions.push("price >= ?")
        queryParams.push(minPrice)
      }

      if (maxPrice < Number.MAX_VALUE) {
        whereConditions.push("price <= ?")
        queryParams.push(maxPrice)
      }

      const whereClause = whereConditions.length > 0 ? `WHERE ${whereConditions.join(" AND ")}` : ""

      // Build ORDER BY clause
      const orderClause = `ORDER BY ${sortBy} ${sortOrder.toUpperCase()}`

      // Get total count for pagination
      const countQuery = `SELECT COUNT(*) as total FROM products ${whereClause}`

      db.get(countQuery, queryParams, (err, countResult) => {
        if (err) {
          console.error("Database error:", err)
          return res.status(500).json({ error: "Failed to fetch product count" })
        }

        const totalProducts = countResult.total
        const totalPages = Math.ceil(totalProducts / limit)

        // Get products with pagination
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
            filters: {
              search,
              category,
              minPrice: minPrice > 0 ? minPrice : null,
              maxPrice: maxPrice < Number.MAX_VALUE ? maxPrice : null,
              sortBy,
              sortOrder,
            },
          })
        })
      })
    } catch (error) {
      console.error("Products fetch error:", error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

// Get single product by ID
router.get("/:id", [param("id").isInt({ min: 1 }).withMessage("Product ID must be a positive integer")], (req, res) => {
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

    db.get(
      "SELECT id, name, description, price, image, category, stock, created_at, updated_at FROM products WHERE id = ?",
      [productId],
      (err, product) => {
        if (err) {
          console.error("Database error:", err)
          return res.status(500).json({ error: "Failed to fetch product" })
        }

        if (!product) {
          return res.status(404).json({ error: "Product not found" })
        }

        res.json({
          product,
        })
      },
    )
  } catch (error) {
    console.error("Product fetch error:", error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// Get product categories
router.get("/categories/list", (req, res) => {
  try {
    db.all(
      "SELECT DISTINCT category FROM products WHERE category IS NOT NULL AND category != '' ORDER BY category",
      [],
      (err, categories) => {
        if (err) {
          console.error("Database error:", err)
          return res.status(500).json({ error: "Failed to fetch categories" })
        }

        const categoryList = categories.map((row) => row.category)
        res.json({
          categories: categoryList,
        })
      },
    )
  } catch (error) {
    console.error("Categories fetch error:", error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// Search products (alternative endpoint for search functionality)
router.get(
  "/search/:term",
  [param("term").trim().isLength({ min: 1, max: 100 }).withMessage("Search term must be 1-100 characters")],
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

      const searchTerm = req.params.term
      const limit = Number.parseInt(req.query.limit) || 10

      db.all(
        `
        SELECT id, name, description, price, image, category, stock, created_at
        FROM products 
        WHERE (name LIKE ? OR description LIKE ? OR category LIKE ?) 
        AND stock > 0
        ORDER BY 
          CASE 
            WHEN name LIKE ? THEN 1
            WHEN description LIKE ? THEN 2
            ELSE 3
          END,
          name ASC
        LIMIT ?
      `,
        [`%${searchTerm}%`, `%${searchTerm}%`, `%${searchTerm}%`, `%${searchTerm}%`, `%${searchTerm}%`, limit],
        (err, products) => {
          if (err) {
            console.error("Database error:", err)
            return res.status(500).json({ error: "Failed to search products" })
          }

          res.json({
            searchTerm,
            products,
            count: products.length,
          })
        },
      )
    } catch (error) {
      console.error("Product search error:", error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

// Get featured/popular products
router.get("/featured/list", (req, res) => {
  try {
    const limit = Number.parseInt(req.query.limit) || 6

    db.all(
      `
      SELECT id, name, description, price, image, category, stock, created_at
      FROM products 
      WHERE stock > 0
      ORDER BY created_at DESC
      LIMIT ?
    `,
      [limit],
      (err, products) => {
        if (err) {
          console.error("Database error:", err)
          return res.status(500).json({ error: "Failed to fetch featured products" })
        }

        res.json({
          products,
          count: products.length,
        })
      },
    )
  } catch (error) {
    console.error("Featured products fetch error:", error)
    res.status(500).json({ error: "Internal server error" })
  }
})

module.exports = router
