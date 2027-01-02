const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');

// A Cold-water kit order from /swim, paid with Stripe Checkout and shipped to the buyer.
// status: pending (checkout open) → paid-unfulfilled → shipped; pending → expired.
const partSchema = new mongoose.Schema({ id: String, supplierName: String, supplierUrl: String, supplierCost: Number }, { _id: false });
// supplier: what to buy for ONE unit of this line (a bundle has several parts); snapshot at checkout.
const lineSchema = new mongoose.Schema({ id: String, label: String, unitPrice: Number, quantity: Number, amount: Number, supplier: { type: [partSchema], default: [] }, unitSupplierCost: Number }, { _id: false });
const addressSchema = new mongoose.Schema({ line1: String, line2: String, city: String, state: String, postal_code: String, country: String }, { _id: false });

const gearOrderSchema = new mongoose.Schema({
  _id: { type: String, default: uuidv4 },
  items: { type: [lineSchema], required: true },
  subtotal: { type: Number, required: true }, // dollars
  shipping: { type: Number, required: true }, // dollars
  total: { type: Number, required: true }, // dollars
  status: { type: String, enum: ['pending', 'paid-unfulfilled', 'shipped', 'expired'], default: 'pending' },
  email: { type: String },
  name: { type: String },
  phone: { type: String },
  shippingName: { type: String },
  shippingAddress: { type: addressSchema },
  amountPaid: { type: Number }, // dollars, as Stripe reports it
  stripeSessionId: { type: String },
  stripePaymentIntentId: { type: String },
  expiresAt: { type: Date },
  paidAt: { type: Date },
  receiptSentAt: { type: Date },
  shippedAt: { type: Date },
  trackingNumber: { type: String },
  carrier: { type: String },
  supplierOrderId: { type: String }, // e.g. the Amazon order number
  shippedEmailSentAt: { type: Date },
}, { timestamps: true });

gearOrderSchema.index({ status: 1, createdAt: -1 });
gearOrderSchema.index({ stripeSessionId: 1 });

module.exports = mongoose.model('GearOrder', gearOrderSchema);
