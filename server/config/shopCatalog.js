// Sauna Man shop catalog: the one place to add products or change prices and shipping.
// Each product: id (stable, used in carts/orders), name, category, price (dollars),
// description, image (optional https URL or /path), available (false = "Coming soon", not purchasable).
// swimAddOn: true also offers it as a pickup add-on on the /swim request form.
// Zero-inventory fulfillment: supplierName / supplierUrl / supplierCost (dollars, estimate) say where to
// buy it for the customer (e.g. Amazon, shipped to their address). A bundle lists supplierItems
// (ids of the products to buy) instead; its cost is the sum of those. supplierUrl '' = not set yet.
const SHOP_CATALOG = {
  categories: ['Swim', 'Sauna'],
  products: [
    { id: 'thermal-cap', name: 'Neoprene thermal swim cap', category: 'Swim', price: 30, available: true, swimAddOn: true,
      supplierName: 'TEQIN 2.5mm neoprene chin-strap swim cap', supplierUrl: '', supplierCost: 15.99,
      description: 'Adds warmth for your head in 50s °F water, so you can stay focused on your stroke.' },
    { id: 'goggles', name: 'Open-water goggles (tinted, anti-fog)', category: 'Swim', price: 30, available: true, swimAddOn: true,
      supplierName: 'Aegend swim goggles', supplierUrl: '', supplierCost: 9.99,
      description: 'A wide, tinted, anti-fog lens makes it easier to spot buoys and the pier while sighting, even into low sun.' },
    { id: 'ear-plugs', name: 'Moldable silicone ear plugs', category: 'Swim', price: 10, available: true, swimAddOn: true,
      supplierName: "Mack's Pillow Soft silicone ear plugs (6 pair)", supplierUrl: '', supplierCost: 3.97,
      description: 'Keeps cold water out of your ears.' },
    { id: 'full-kit', name: 'Full cold-water kit', category: 'Swim', price: 65, available: true,
      supplierItems: ['thermal-cap', 'goggles', 'ear-plugs'],
      description: 'Thermal cap, open-water goggles and ear plugs together.' },
    { id: 'wool-sauna-hat', name: 'Wool sauna hat', category: 'Sauna', price: 32, available: false,
      description: 'A classic felted wool hat for the sauna.' },
    { id: 'towel-poncho', name: 'Hooded terry towel poncho', category: 'Sauna', price: 65, available: false,
      description: 'A hooded terry poncho for changing on the beach and warming up between rounds.' },
  ],
  maxQuantityPerItem: 10,
  shipping: { flat: 8, freeAt: 60, countries: ['US'], label: 'US shipping' }, // freeAt: subtotal in dollars
  shipsWithin: '3–5 business days',
};

// What to buy from suppliers for one unit of a product: [{ id, supplierName, supplierUrl, supplierCost }].
function supplierParts(productId, catalog = SHOP_CATALOG) {
  const p = catalog.products.find(x => x.id === productId);
  if (!p) return [];
  if (Array.isArray(p.supplierItems)) return p.supplierItems.flatMap(id => supplierParts(id, catalog));
  return [{ id: p.id, supplierName: p.supplierName || '', supplierUrl: p.supplierUrl || '', supplierCost: Number(p.supplierCost) || 0 }];
}

module.exports = { SHOP_CATALOG, supplierParts };
