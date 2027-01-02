const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');

// A drop-in group sauna class ("Classes" page). AJ posts these ad hoc from the admin dashboard.
// `reserved` counts spots held by paid bookings plus unexpired checkouts; it is only changed
// atomically ($inc) so capacity can never be oversold.
const classSessionSchema = new mongoose.Schema({
  _id: { type: String, default: uuidv4 },
  title: { type: String, required: true },
  start: { type: Date, required: true },
  duration: { type: Number, default: 60 }, // minutes
  location: {
    name: { type: String, required: true },
    address: { type: String, default: '' },
  },
  details: { type: String, default: '' },
  capacity: { type: Number, default: 12 },
  price: { type: Number, default: 30 }, // dollars per spot
  reserved: { type: Number, default: 0 },
  cancelled: { type: Boolean, default: false },
  cancelledAt: { type: Date },
}, { timestamps: true });

classSessionSchema.index({ start: 1 });

module.exports = mongoose.model('ClassSession', classSessionSchema);
