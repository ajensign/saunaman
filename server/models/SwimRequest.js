const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');

// A request for open-water swim coaching from /swim. No payment: AJ confirms a time, then arranges payment.
const itemSchema = new mongoose.Schema({ id: String, label: String, price: Number }, { _id: false });

const swimRequestSchema = new mongoose.Schema({
  _id: { type: String, default: uuidv4 },
  name: { type: String, required: true },
  email: { type: String, required: true },
  phone: { type: String, required: true },
  experience: { type: String, required: true },
  package: { type: itemSchema, required: true }, // price in dollars
  gear: { type: [itemSchema], default: [] },
  gearTotal: { type: Number, default: 0 }, // dollars
  estimatedTotal: { type: Number, required: true }, // dollars, package + gear
  availability: { type: String, required: true },
  goals: { type: String, default: '' },
  ownerEmailSentAt: { type: Date },
  confirmationSentAt: { type: Date },
}, { timestamps: true });

swimRequestSchema.index({ createdAt: -1 });

module.exports = mongoose.model('SwimRequest', swimRequestSchema);
