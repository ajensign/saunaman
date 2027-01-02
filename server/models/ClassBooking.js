const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');

// One checkout for one or more spots in a ClassSession.
// status: pending (checkout open, spots held) → paid | expired; paid → refunded.
const classBookingSchema = new mongoose.Schema({
  _id: { type: String, default: uuidv4 },
  classSession: { type: String, ref: 'ClassSession', required: true },
  name: { type: String, required: true },
  email: { type: String, required: true },
  phone: { type: String, required: true },
  quantity: { type: Number, required: true },
  unitPrice: { type: Number, required: true }, // dollars
  amount: { type: Number, required: true }, // dollars
  status: { type: String, enum: ['pending', 'paid', 'expired', 'refunded'], default: 'pending' },
  waiverAcceptedAt: { type: Date, required: true },
  stripeSessionId: { type: String },
  stripePaymentIntentId: { type: String },
  expiresAt: { type: Date }, // when the Stripe Checkout session stops accepting payment
  paidAt: { type: Date },
  refundedAt: { type: Date },
  confirmationSentAt: { type: Date },
  overCapacity: { type: Boolean, default: false }, // paid after its hold was released
}, { timestamps: true });

classBookingSchema.index({ classSession: 1, status: 1 });
classBookingSchema.index({ stripeSessionId: 1 });

module.exports = mongoose.model('ClassBooking', classBookingSchema);
