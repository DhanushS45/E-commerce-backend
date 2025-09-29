const express = require("express")
const { body, param, validationResult } = require("express-validator")
const db = require("../config/database")
const { authenticateToken } = require("../middleware/auth")

const router = express.Router()

// All cart routes require authentication
router.use(authenticateToken)

// Get user's cart
router.get("/", (req, res) => {
  try {
    const userId = req.user.id

    const query = `
      SELECT 
        ci.id as cart_item_id,
        ci.quantity,
        ci.created_at as added_at,
        p.id as product_id,
        p.name,
        p.description,
        p.price,
        p.image,
        p.category,
        p.stock,
        (ci.quantity * p.price) as item_total
      FROM cart_items ci
      JOIN products p ON ci.product_id = p.id
      WHERE ci.user_id = ?
      ORDER BY ci.created_at DESC
    `

    db.all(query, [userId], (err, cartItems) => {
      if (err) {
        console.error("Database error:", err)
        return res.status(500).json({ error: "Failed to fetch cart items" })
      }

      // Calculate cart totals
      const subtotal = cartItems.reduce((sum, item) => sum + item.item_total, 0)
      const tax = subtotal * 0.08 // 8% tax
      const total = subtotal + tax

      res.json({
        cart: {
          items: cartItems,
          summary: {
            itemCount: cartItems.length,
            totalQuantity: cartItems.reduce((sum, item) => sum + item.quantity, 0),
            subtotal: Number.parseFloat(subtotal.toFixed(2)),
            tax: Number.parseFloat(tax.toFixed(2)),
            total: Number.parseFloat(total.toFixed(2)),
          },
        },
      })
    })
  } catch (error) {
    console.error("Cart fetch error:", error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// Add product to cart
router.post(
  "/",
  [
    body("productId").isInt({ min: 1 }).withMessage("Product ID must be a positive integer"),
    body("quantity").optional().isInt({ min: 1, max: 99 }).withMessage("Quantity must be between 1 and 99"),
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

      const userId = req.user.id
      const { productId, quantity = 1 } = req.body

      // First, check if product exists and has sufficient stock
      db.get("SELECT id, name, price, stock FROM products WHERE id = ?", [productId], (err, product) => {
        if (err) {
          console.error("Database error:", err)
          return res.status(500).json({ error: "Failed to check product" })
        }

        if (!product) {
          return res.status(404).json({ error: "Product not found" })
        }

        if (product.stock < quantity) {
          return res.status(400).json({
            error: "Insufficient stock",
            available: product.stock,
            requested: quantity,
          })
        }

        // Check if item already exists in cart
        db.get(
          "SELECT id, quantity FROM cart_items WHERE user_id = ? AND product_id = ?",
          [userId, productId],
          (err, existingItem) => {
            if (err) {
              console.error("Database error:", err)
              return res.status(500).json({ error: "Failed to check cart" })
            }

            if (existingItem) {
              // Update existing cart item
              const newQuantity = existingItem.quantity + quantity

              if (newQuantity > product.stock) {
                return res.status(400).json({
                  error: "Cannot add more items. Insufficient stock",
                  currentInCart: existingItem.quantity,
                  available: product.stock,
                  requested: quantity,
                })
              }

              db.run(
                "UPDATE cart_items SET quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                [newQuantity, existingItem.id],
                (err) => {
                  if (err) {
                    console.error("Database error:", err)
                    return res.status(500).json({ error: "Failed to update cart item" })
                  }

                  res.json({
                    message: "Cart item updated successfully",
                    cartItem: {
                      id: existingItem.id,
                      productId,
                      productName: product.name,
                      quantity: newQuantity,
                      price: product.price,
                      total: newQuantity * product.price,
                    },
                  })
                },
              )
            } else {
              // Add new cart item
              db.run(
                "INSERT INTO cart_items (user_id, product_id, quantity) VALUES (?, ?, ?)",
                [userId, productId, quantity],
                function (err) {
                  if (err) {
                    console.error("Database error:", err)
                    return res.status(500).json({ error: "Failed to add item to cart" })
                  }

                  res.status(201).json({
                    message: "Item added to cart successfully",
                    cartItem: {
                      id: this.lastID,
                      productId,
                      productName: product.name,
                      quantity,
                      price: product.price,
                      total: quantity * product.price,
                    },
                  })
                },
              )
            }
          },
        )
      })
    } catch (error) {
      console.error("Add to cart error:", error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

// Update cart item quantity
router.put(
  "/:id",
  [
    param("id").isInt({ min: 1 }).withMessage("Cart item ID must be a positive integer"),
    body("quantity").isInt({ min: 1, max: 99 }).withMessage("Quantity must be between 1 and 99"),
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

      const userId = req.user.id
      const cartItemId = Number.parseInt(req.params.id)
      const { quantity } = req.body

      // Check if cart item belongs to user and get product info
      const query = `
        SELECT ci.id, ci.product_id, p.name, p.price, p.stock
        FROM cart_items ci
        JOIN products p ON ci.product_id = p.id
        WHERE ci.id = ? AND ci.user_id = ?
      `

      db.get(query, [cartItemId, userId], (err, cartItem) => {
        if (err) {
          console.error("Database error:", err)
          return res.status(500).json({ error: "Failed to check cart item" })
        }

        if (!cartItem) {
          return res.status(404).json({ error: "Cart item not found" })
        }

        if (quantity > cartItem.stock) {
          return res.status(400).json({
            error: "Insufficient stock",
            available: cartItem.stock,
            requested: quantity,
          })
        }

        // Update cart item quantity
        db.run(
          "UPDATE cart_items SET quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
          [quantity, cartItemId],
          (err) => {
            if (err) {
              console.error("Database error:", err)
              return res.status(500).json({ error: "Failed to update cart item" })
            }

            res.json({
              message: "Cart item updated successfully",
              cartItem: {
                id: cartItemId,
                productId: cartItem.product_id,
                productName: cartItem.name,
                quantity,
                price: cartItem.price,
                total: quantity * cartItem.price,
              },
            })
          },
        )
      })
    } catch (error) {
      console.error("Update cart item error:", error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

// Remove item from cart
router.delete(
  "/:id",
  [param("id").isInt({ min: 1 }).withMessage("Cart item ID must be a positive integer")],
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

      const userId = req.user.id
      const cartItemId = Number.parseInt(req.params.id)

      // Check if cart item belongs to user
      db.get(
        "SELECT id, product_id FROM cart_items WHERE id = ? AND user_id = ?",
        [cartItemId, userId],
        (err, cartItem) => {
          if (err) {
            console.error("Database error:", err)
            return res.status(500).json({ error: "Failed to check cart item" })
          }

          if (!cartItem) {
            return res.status(404).json({ error: "Cart item not found" })
          }

          // Delete cart item
          db.run("DELETE FROM cart_items WHERE id = ?", [cartItemId], (err) => {
            if (err) {
              console.error("Database error:", err)
              return res.status(500).json({ error: "Failed to remove cart item" })
            }

            res.json({
              message: "Item removed from cart successfully",
              removedItem: {
                id: cartItemId,
                productId: cartItem.product_id,
              },
            })
          })
        },
      )
    } catch (error) {
      console.error("Remove cart item error:", error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

// Clear entire cart
router.delete("/", (req, res) => {
  try {
    const userId = req.user.id

    db.run("DELETE FROM cart_items WHERE user_id = ?", [userId], function (err) {
      if (err) {
        console.error("Database error:", err)
        return res.status(500).json({ error: "Failed to clear cart" })
      }

      res.json({
        message: "Cart cleared successfully",
        removedItems: this.changes,
      })
    })
  } catch (error) {
    console.error("Clear cart error:", error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// Get cart item count
router.get("/count", (req, res) => {
  try {
    const userId = req.user.id

    db.get(
      "SELECT COUNT(*) as count, SUM(quantity) as totalQuantity FROM cart_items WHERE user_id = ?",
      [userId],
      (err, result) => {
        if (err) {
          console.error("Database error:", err)
          return res.status(500).json({ error: "Failed to get cart count" })
        }

        res.json({
          itemCount: result.count || 0,
          totalQuantity: result.totalQuantity || 0,
        })
      },
    )
  } catch (error) {
    console.error("Cart count error:", error)
    res.status(500).json({ error: "Internal server error" })
  }
})

module.exports = router
