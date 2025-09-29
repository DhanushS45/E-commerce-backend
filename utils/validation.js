const { body } = require("express-validator")

// Common validation rules
const emailValidation = body("email").isEmail().normalizeEmail().withMessage("Please provide a valid email address")

const passwordValidation = body("password")
  .isLength({ min: 6 })
  .withMessage("Password must be at least 6 characters long")
  .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/)
  .withMessage("Password must contain at least one uppercase letter, one lowercase letter, and one number")

const nameValidation = body("name")
  .trim()
  .isLength({ min: 2, max: 50 })
  .withMessage("Name must be between 2 and 50 characters")
  .matches(/^[a-zA-Z\s]+$/)
  .withMessage("Name can only contain letters and spaces")

// Validation rule sets
const signupValidation = [emailValidation, passwordValidation, nameValidation]

const loginValidation = [
  body("email").isEmail().normalizeEmail().withMessage("Valid email is required"),
  body("password").notEmpty().withMessage("Password is required"),
]

const productValidation = [
  body("name").trim().isLength({ min: 1, max: 100 }).withMessage("Product name is required (max 100 chars)"),
  body("description").optional().isLength({ max: 500 }).withMessage("Description too long (max 500 chars)"),
  body("price").isFloat({ min: 0.01 }).withMessage("Price must be a positive number"),
  body("category").optional().trim().isLength({ max: 50 }).withMessage("Category too long (max 50 chars)"),
  body("stock").optional().isInt({ min: 0 }).withMessage("Stock must be a non-negative integer"),
]

module.exports = {
  signupValidation,
  loginValidation,
  productValidation,
  emailValidation,
  passwordValidation,
  nameValidation,
}
