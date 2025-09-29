const sqlite3 = require("sqlite3").verbose()
const bcrypt = require("bcryptjs")
const path = require("path")
const fs = require("fs")

// Ensure database directory exists
const dbDir = path.join(__dirname, "../database")
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true })
}

const dbPath = path.join(dbDir, "ecommerce.db")
const db = new sqlite3.Database(dbPath)

// Enable foreign keys
db.run("PRAGMA foreign_keys = ON")

// Create tables
const createTables = () => {
  return new Promise((resolve, reject) => {
    db.serialize(() => {
      // Users table
      db.run(`
        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          email TEXT UNIQUE NOT NULL,
          password TEXT NOT NULL,
          name TEXT NOT NULL,
          role TEXT DEFAULT 'user' CHECK(role IN ('user', 'admin')),
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `)

      // Products table
      db.run(`
        CREATE TABLE IF NOT EXISTS products (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          description TEXT,
          price DECIMAL(10,2) NOT NULL,
          image TEXT,
          category TEXT,
          stock INTEGER DEFAULT 0,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `)

      // Cart items table
      db.run(`
        CREATE TABLE IF NOT EXISTS cart_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          product_id INTEGER NOT NULL,
          quantity INTEGER NOT NULL DEFAULT 1,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
          FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE,
          UNIQUE(user_id, product_id)
        )
      `)

      // Orders table
      db.run(`
        CREATE TABLE IF NOT EXISTS orders (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          total_amount DECIMAL(10,2) NOT NULL,
          status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'processing', 'shipped', 'delivered', 'cancelled')),
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        )
      `)

      // Order items table
      db.run(
        `
        CREATE TABLE IF NOT EXISTS order_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          order_id INTEGER NOT NULL,
          product_id INTEGER NOT NULL,
          quantity INTEGER NOT NULL,
          price DECIMAL(10,2) NOT NULL,
          FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE,
          FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
        )
      `,
        (err) => {
          if (err) reject(err)
          else resolve()
        },
      )
    })
  })
}

// Seed initial data
const seedData = async () => {
  return new Promise(async (resolve, reject) => {
    try {
      // Create admin user
      const adminPassword = await bcrypt.hash("admin123", 10)
      db.run(
        `
        INSERT OR IGNORE INTO users (email, password, name, role) 
        VALUES (?, ?, ?, ?)
      `,
        ["admin@glowlogics.com", adminPassword, "Admin User", "admin"],
      )

      // Sample products
      const products = [
        [
          "Wireless Bluetooth Headphones",
          "High-quality wireless headphones with noise cancellation",
          79.99,
          "/wireless-bluetooth-headphones.png",
          "Electronics",
          50,
        ],
        [
          "Smart Fitness Watch",
          "Track your fitness goals with this advanced smartwatch",
          199.99,
          "/smart-fitness-watch.png",
          "Electronics",
          30,
        ],
        [
          "Organic Cotton T-Shirt",
          "Comfortable and sustainable organic cotton t-shirt",
          29.99,
          "/organic-cotton-t-shirt.png",
          "Clothing",
          100,
        ],
        [
          "Stainless Steel Water Bottle",
          "Eco-friendly insulated water bottle",
          24.99,
          "/stainless-steel-bottle.png",
          "Accessories",
          75,
        ],
        [
          "Leather Laptop Bag",
          "Professional leather laptop bag for business",
          89.99,
          "/leather-laptop-bag.png",
          "Accessories",
          25,
        ],
      ]

      const stmt = db.prepare(`
        INSERT OR IGNORE INTO products (name, description, price, image, category, stock) 
        VALUES (?, ?, ?, ?, ?, ?)
      `)

      products.forEach((product) => {
        stmt.run(product)
      })

      stmt.finalize((err) => {
        if (err) reject(err)
        else resolve()
      })
    } catch (error) {
      reject(error)
    }
  })
}

// Initialize database
const initDatabase = async () => {
  try {
    console.log("🔄 Initializing database...")
    await createTables()
    console.log("✅ Tables created successfully")

    await seedData()
    console.log("✅ Sample data inserted successfully")

    console.log("🎉 Database initialization complete!")
  } catch (error) {
    console.error("❌ Database initialization failed:", error)
  } finally {
    db.close()
  }
}

initDatabase()
