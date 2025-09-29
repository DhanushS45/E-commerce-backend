const sqlite3 = require("sqlite3").verbose()
const bcrypt = require("bcryptjs")
const path = require("path")

const dbPath = path.join(__dirname, "../database/ecommerce.db")
const db = new sqlite3.Database(dbPath)

const createAdmin = async () => {
  try {
    const email = "newadmin@glowlogics.com"
    const password = "newadmin123"
    const name = "New Admin"

    const hashedPassword = await bcrypt.hash(password, 10)

    db.run(
      `INSERT INTO users (email, password, name, role) VALUES (?, ?, ?, ?)`,
      [email, hashedPassword, name, "admin"],
      (err) => {
        if (err) {
          console.error("❌ Error creating admin:", err.message)
        } else {
          console.log("✅ New admin created successfully!")
          console.log(`📧 Email: ${email}`)
          console.log(`🔑 Password: ${password}`)
        }
        db.close()
      },
    )
  } catch (error) {
    console.error("❌ Error:", error)
    db.close()
  }
}

createAdmin()
